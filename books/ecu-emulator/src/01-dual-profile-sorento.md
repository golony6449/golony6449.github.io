# 1장. Dual Profile 가상 버스와 2019 쏘렌토 UM 실측 대조

> **다루는 범위**: 모노레포 인프라(`SCRUM-458`), `ICanTransport` · Dual Profile DBC · E2E CRC16(`SCRUM-459`), 50 Hz 폐루프 Plant(`SCRUM-460`), 가상 ECU 4종(`SCRUM-461`), 웹 디지털 트윈 · Fault Injector · 실차 D-CAN Replayer(`SCRUM-462`)

---

## 1. 왜 만들었는가 — 설계 의도

전장 시스템을 시뮬레이션할 때 가장 흔히 저지르는 실수는 두 가지다. 첫째, "정해진 값만 주기적으로 쏘는 CAN 재생기"를 만들어 놓고 ECU 에뮬레이터라고 부르는 것이다. 이 방식으로는 운전자가 핸들을 꺾었을 때 내측/외측 바퀴 속도 차이가 나고, 빙판길에서 급가속할 때 ESC가 개입하며, 공조기(DATC)가 돌면 실내 온도가 떨어지고 동시에 EV 배터리의 주행가능거리(DTE)가 줄어드는 **물리적 인과관계(Closed-Loop)** 를 검증할 수 없다.

둘째, **과거 차량과 미래 차량을 따로 떼어놓고 학습하는 문제**다. 현업에서는 2019년형 내연기관차의 Classic CAN(8 B 페이로드, C-CAN/M-CAN/D-CAN 분리)과 차세대 EV SDV의 CAN-FD(64 B, E2E CRC-16 + Alive Counter, Shift-by-Wire, Steer-by-Wire)가 공존한다. 그래서 `ecu-emulator`는 처음부터 **하나의 50 Hz Plant와 하나의 `ICanTransport` 추상화 위에서 프로필만 바꿔 두 아키텍처를 모두 구동**하도록 설계했다.

또한 개발 환경 제약을 설계의 전제로 삼았다. Windows 16 GB RAM 환경과 Linux/WSL2 양쪽에서 커널 모듈(`vcan0`)이나 무거운 3D 엔진, 외부 데몬 없이도 `uv run --extra dev --extra phase1 pytest` 한 줄로 전체 버스와 ECU, 웹 콕핏까지 결정적으로(deterministic) 실행되고 검증되어야 했다.

---

## 2. 핵심 구현과 2019 쏘렌토 UM 실측 대조

### 2.1 Dual Vehicle Profile & `ICanTransport` 추상화

프로필 정의는 YAML 단일 진실 공급원(`configs/profiles/sorento_um_2019.yaml`, `configs/profiles/hyundai_sdv_ev.yaml`)에 두고 `src/ecu_emulator/core/profile.py`가 로드한다.

- **`sorento_um_2019` (Legacy Distributed Classic CAN)**: `c_can`(500 kbps, `hyundai_kia_generic.dbc`), `m_can`(100 kbps, `sorento_um_ext.dbc`), `d_can`(500 kbps)으로 나뉘며 내연기관 ICE, MDPS, 기계식 TCU, 엔진 냉각수 기반 DATC를 사용한다.
- **`hyundai_sdv_ev` (Zonal Centralized SDV EV)**: `chassis_fd`(500 kbps / 데이터 2 Mbps, `hyundai_canfd.dbc`, CAN-FD `can_fd: true`, `crc16_enabled: true`, `alive_counter_enabled: true`)와 `zonal_eth`(SOME/IP)로 구성되며 EV BMS, Steer-by-Wire, Shift-by-Wire, Heat Pump e-HVAC를 사용한다.

버스 계층(`src/ecu_emulator/core/transport.py`)은 `ICanTransport` 인터페이스로 4개 어댑터를 분리했다.

| 어댑터 클래스 | 용도 | 페이로드 가드 & 특징 |
|---|---|---|
| `InMemoryCanTransport` | 단위·통합 테스트 기본 버스 | Classic CAN `<= 8 B`, CAN-FD `<= 64 B` 검증(초과 시 `ValueError`), 프레임 히스토리 기록 |
| `UdpMulticastCanTransport` | WSL2 / Windows 다중 프로세스 통신 | 커널 `vcan` 없이 UDP 멀티캐스트/루프백(`127.0.0.1`) 지원 |
| `SocketCanTransport` | 네이티브 Linux `vcan0` | `python-can` `socketcan` 래퍼; 미지원 OS(Windows)에서 `open()` 시 명시적 `RuntimeError` |
| `SlcanTransport` | 추후 ESP32 USB-Serial HIL 연동 | ASCII `slcan`(`t<3hex><len><data>\r`) 인코더/디코더 내장 |

CAN-FD 프레임의 무결성을 지키는 E2E 보안 유틸(`src/ecu_emulator/core/security.py`)과 `DbcCodec`(`src/ecu_emulator/core/dbc_codec.py`)은 페이로드 레이아웃을 `[CRC16 (2 B Big-Endian, poly 0x1021, init 0xFFFF)] [Alive Counter (1 B, 0..255 wrap)] [Signals...]`로 고정했다. `DbcCodec.decode()`는 수신 시 CRC16 일치 여부와 `AliveCounterTracker.validate()`의 `(last + 1) & 0xFF` 연속성을 검증해 변조 프레임을 즉시 `ValueError`로 거부한다.

### 2.2 50 Hz 폐루프 Plant와 가상 ECU 4종

`src/ecu_emulator/plant/frame_car.py`의 `FrameCarPlant.step(dt=0.02)`는 매 20 ms(50 Hz)마다 세 하위 물리 모델을 한 번에 적분한다.

1. **`ExteriorPlant`** (`src/ecu_emulator/plant/exterior.py`): 차량 질량 `1950.0 kg`, 휠베이스 `2.78 m`, 윤거 `1.63 m` 기반 2D 자전거 모델이다. 조향 부호는 실차와 맞추어 **왼쪽 조향 `+`, 오른쪽 `-`** 로 통일했으며, 좌회전(`+`) 시 내측(좌측) 휠 속도가 외측(우측)보다 느려지는 4륜 휠 스피드 차이를 계산한다. 노면 마찰계수 μ(건조 `0.95`, 빗길 `0.60`, 빙판 `0.20`)에 따라 빙판 급가속·급제동 시 슬립률 초과로 `esc_active=True`가 되며, 터널 시나리오(`apply_tunnel_scenario(True)`)는 조도를 `100.0 lux`, 일사량을 `0.0 W/m²`로 전환한다.
2. **`CabinThermalPlant`** (`src/ecu_emulator/plant/cabin_thermal.py`): 열용량 `4500.0 J/K`, 기본 열전달 계수 `100.0 W/K`의 1차 열평형 ODE를 적분한다. 도어나 창문이 열리면 대류/환기 열손실이 **5배** 증가하고, Magnus-Tetens 이슬점 근사식으로 계산한 앞유리 김서림 지수 `fog_index >= 0.7`일 때 `defrost_needed=True`를 띄운다.
3. **`SteeringSbWPlant`** (`src/ecu_emulator/plant/steering_sbw.py`): 운전대(SFA)와 바퀴 랙(RWA)을 분리해 정차 시 `8.0:1`에서 `120 km/h` 이상 `18.0:1`까지 차속 감응형 가변 조향비를 적용한다. Fail-Safe 진입 시 조향비는 `16.0:1`로 고정되고 Limp-Home 상한 속도 `60.0 km/h`가 걸린다.

이 Plant를 감싸는 `src/ecu_emulator/ecus/orchestrator.py`의 `VehicleSimulation`은 4개 가상 ECU를 구동한다.

- `PowertrainEcu`: `sorento_um_2019`에서는 냉간 공회전 `800 rpm` · 냉각수 `32.0 °C` 및 8단 변속기(`0x00=N, 0x01..0x08=1~8단, 0x0E=R`)를 모사하고, `hyundai_sdv_ev`에서는 `77.4 kWh` HV 배터리 SOC·회생제동(감속 시 음수 `pack_power_kw`)·e-HVAC 부하 연동 DTE 계산과 **주행 중(`> 5.0 km/h`) R/P 변속을 거부하는 Shift-by-Wire 인터락**을 수행한다.
- `MdpsSbwEcu`: 차선 오차 비례 LKA 토크 오버레이(게인 `2.5 Nm/m`, 최대 `3.0 Nm`), 운전자 조향 토크 `>= 3.0 Nm` 시 즉각 해제되는 **Driver Override**, 듀얼 조향각 센서(`sas_ch1_deg` vs `sas_ch2_deg`) 편차 `> 5.0 deg` 시 Fail-Safe(Limp-Home) + **DTC `C1260`** 래치를 구현한다.
- `DatcHvacEcu` & `BcmEcu`: 실내온도·일사량 기반 PID 공조 제어 및 조도/강우/ESC 연동 오토 헤드램프·와이퍼·경고등을 처리한다.

### 2.3 2019 쏘렌토 UM 실측 D-CAN 데이터 대조

가장 중요하게 신경 쓴 부분은 `sorento_um_2019`의 신호 체계가 상상이 아니라 **`Vehicle-Telemetry` 프로젝트에서 실제 2019 기아 쏘렌토 UM 2.2 디젤 차량으로부터 스캔한 D-CAN 실측 데이터**와 일치하도록 맞춘 것이다. 발췌 로그(`logs/sample_dcan/sorento_2019_dcan_sample.jsonl`, 2026-10-31 17:00:13, `COM6`, `500k`)와 `src/ecu_emulator/tools/dcan_replayer.py`가 이를 증명한다.

| 실차 캡처 ID | 서비스 / 요청 | 실측 Raw 바이트 (발췌본) | 해석 공식 및 `DcanReplayer` 결과 |
|---|---|---|---|
| `0x7E0` → `0x7E8` | OBD-II Mode 01 `0C` (RPM) | `04 41 0C 0C 6A 55 55 55` | `(0x0C6A) / 4.0 = 794.5 rpm` |
| `0x7E1` → `0x7E9` | UDS `22 01 A0` (TCM, ISO-TP 42 B `0x2A`) | `10 2A 62 01 A0 ...` + FC `30 00 00` + CF `21`~`26` | `turbine_rpm = 742.0`, `output_shaft_rpm = 0.0`, `[13]=0x5D(93)` → `atf_temp_c = 53 °C`, `[20]=0x0B` → 레버 `P`, `[21]=0x00` → 기어 `N` |
| `0x771` → `0x779` | UDS `22 BC 04` (IGPM, ISO-TP 11 B `0x0B`) | `10 0B 62 BC 04 20 EB 84` + FC `30 00 00` + `21 C2 00 00 20 42 AA AA` | `[4]=0x00` (`passenger_locked=False`), `[5]=0x00` (`turn_left=False, turn_right=False`) |
| `0x7D1` → `0x7D9` | UDS `22 01 04` (ESC) | `Vehicle-Telemetry` 실측 공식 | `[11..14]` 4륜 휠속, `[25..26]` signed BE 조향각 `/10`(왼쪽 `+`, `0x7FFF` 무효), `[32..33]` 브레이크 압력 `(raw / 11126.0) * 100` |
| `0x7C6` → `0x7CE` | UDS `22 B0 02` (Cluster) | `Vehicle-Telemetry` 실측 공식 | `[4]` 연료량 `A / 2.0` L, `[6..8]` 24-bit 오도미터 km |
| `0x7A0` → `0x7A8` | UDS `22 B0 05` (BCM) | `Vehicle-Telemetry` 실측 공식 | `[4]` bit `0x04` 문 열림, `0x20` 미등, `0x40` AUTO 라이트, `0x80` 전조등 |

실차 캡처 파일에는 동글 연결 과정에서 섞여 들어오는 깨진 라인(`{"dir": "junk", "raw": "AA E8 07 25 ..."}`)도 1건 포함되어 있었고, `DcanReplayer`는 이를 예외로 터뜨리지 않고 `skipped_junk` 카운터만 올린 뒤 정상 프레임 15건의 ISO-TP 멀티프레임을 재조립해 디코딩한다.

---

## 3. 실험 · 트러블슈팅 · 벤치마크 결과

1. **50 Hz Plant 성능 및 물리 수렴성** (`tests/unit/test_plant_models.py`):
   - 50 Hz(`dt=0.02s`) 1,000 스텝(가상 주행 20초) 적분이 실측 **0.2초 미만**에 완료되어 실시간 여유율(CPU 15% 이하 목표)을 여유 있게 충족했다.
   - 외기 `35 °C` + 냉방 `3000 W` 조건에서 60초 적분 시 실내 온도가 `20 °C` 이하로 단조 수렴하고, 도어 개방 시 열전달 계수가 5배로 뛰며 외기 온도로 급격히 회귀함을 검증했다.
2. **가상 ECU 폐루프 및 안전 인터락** (`tests/integration/test_ecus_closed_loop.py`):
   - 두 프로필(`sorento_um_2019`, `hyundai_sdv_ev`) 모두 주기 TX 프레임이 해당 DBC로 왕복 디코딩됨을 확인했다.
   - 주행 중(`> 5 km/h`) R/P 변속 요청 거부, 운전자 토크 `>= 3.0 Nm` 시 LKA 오버라이드, 듀얼 SAS 불일치 주입 시 Fail-Safe + `C1260` DTC 생성이 검증되었다.
3. **실차 D-CAN Replayer 및 웹 디지털 트윈 콕핏** (`tests/integration/test_web_twin_and_tools.py`):
   - `DcanReplayer().replay_file("logs/sample_dcan/sorento_2019_dcan_sample.jsonl")` 실행 시 `total_frames=15`, `skipped_junk=1`, `rpm=794.5`, `turbine_rpm=742.0`, `atf_temp_c=53`, `gear_lever="P"`, `current_gear="N"`을 정확히 복원했다.
   - FastAPI + 20 Hz WebSocket 서버(`src/ecu_emulator/web_twin/app.py`)의 REST 조작(`/api/control`, `/api/fault`, `/api/replay`)과 WebSocket 상태 브로드캐스트가 정상 동작함을 확인했다.

---

## 4. 근거 (이슈 키 · 레포 경로)

- **Jira 이슈 키**: `SCRUM-458` (`REQ-INFRA-001`), `SCRUM-459` (`REQ-BUS-001`), `SCRUM-460` (`REQ-PLANT-001`), `SCRUM-461` (`REQ-ECU-001`), `SCRUM-462` (`REQ-TOOL-001`)
- **주요 경로 (`ecu-emulator`)**: `configs/profiles/`, `configs/dbc/`, `src/ecu_emulator/core/`, `src/ecu_emulator/plant/`, `src/ecu_emulator/ecus/`, `src/ecu_emulator/tools/`, `src/ecu_emulator/web_twin/`, `logs/sample_dcan/sorento_2019_dcan_sample.jsonl`
