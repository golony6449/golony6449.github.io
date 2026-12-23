# 4장. UDS/DoIP 통합진단 · 가상 OTA와 100% RTM 자동화 벤치

> **다루는 범위**: UDS(ISO 14229) + ISO-TP(ISO 15765-2) 멀티 ECU 진단 서버(`SCRUM-470`), DoIP(ISO 13400) 통합진단 게이트웨이 및 가상 OTA(`SCRUM-471`), Pytest 진단 자동화 벤치 및 Traceability Matrix CI 파이프라인(`SCRUM-472`), 개발기 집필 노트(`SCRUM-474`)

---

## 1. 왜 만들었는가 — 설계 의도

SDV OS 및 통합제어기 직무에서 가장 중요한 검증 역량은 **"표준 프로토콜(UDS / ISO-TP / DoIP)의 바이트 규격을 정확히 다루고, 장애·보안·OTA 시나리오를 요구사항 추적표(RTM)와 연결해 CI에서 자동 회귀 검증하는 능력"**이다.

단순히 `22 F1 90`에 하드코딩된 문자열만 응답하는 목(Mock) 서버로는 실제 통합진단 게이트웨이의 동작을 검증할 수 없다. 그래서 4장(Phase 4)은 다음 세 가지 원칙을 세워 구현했다.

1. **실시간 ECU 상태 & Fault Injector와의 직결**: 1장의 `FaultInjector`가 듀얼 조향각 센서 불일치(`> 5.0 deg`)를 주입해 `MdpsSbwEcu`가 Fail-Safe에 빠지면, 실제로 UDS `0x19 0x02 0xFF` 조회에서 `C1260`(`59 02 FF 52 60 00 09`)이 반환되고 `0x14 FF FF FF` 소거 시 Fail-Safe 상태까지 함께 해제되어야 한다.
2. **DoIP(Ethernet) ↔ UDS-on-CAN(ISO-TP) 양방향 게이트웨이 브리지**: 외부 진단기(`doipclient` 포함)가 TCP/UDP `13400` 포트로 들어오면 DoIP 8 B 헤더를 해석해 논리 주소(`0x0E00`, `0x0E04`, `0x0ED4`, `0x0EB3`)를 CAN 물리 ID(`0x7E0`, `0x7E4`, `0x7D4`, `0x7B3`)로 라우팅하고, 다시 ISO-TP 분할·재조립까지 거쳐 실제 OTA(`0x34 → 0x36 → 0x37 → 0x11`)로 소프트웨어 버전(`SW_1.0.0` → `SW_2.0.0`)을 올릴 수 있어야 한다.
3. **100% 요구사항 추적성(RTM) 강제**: `specs/traceability/requirements.yaml`에 Phase 1~4의 모든 핵심 요구사항 15건을 등록하고, `pytest --junitxml` 실행 결과를 `scripts/generate_rtm.py --fail-under 100`으로 결합해 단 한 건의 미검증·실패도 CI(`make test-rtm`)를 통과하지 못하게 막았다.

---

## 2. 핵심 구현과 2019 쏘렌토 UM 실측 대조

### 2.1 ISO 15765-2 (ISO-TP) & 멀티 ECU UDS (ISO 14229)

- **사양 단일 진실 공급원** (`specs/diagnostics/uds_services.yaml`): 기능 브로드캐스트 `0x7DF`와 9개 물리 ECU 어드레싱 테이블(`0x7E0/7E8` EMS/VCU, `0x7E1/7E9` TCU, `0x7E4/7EC` BMS, `0x7D4/7DC` MDPS/SbW, `0x7B3/7BB` DATC/e-HVAC, `0x7A0/7A8` CGW/Zonal GW, `0x7C6/7CE` Cluster, `0x7D1/7D9` ESC, `0x771/779` IGPM)을 정의했다.
- **ISO-TP 분할/재조립** (`src/ecu_emulator/diagnostics/isotp.py`): Classic CAN 기준 7 B 이하 페이로드는 Single Frame(`SF`), 8 B 이상은 First Frame(`FF`) + Flow Control CTS(`30 00 00`) + Consecutive Frame(`CF`, `SN` 1..15 순환)으로 분할·재조립한다.
- **DTC 변환기** (`src/ecu_emulator/diagnostics/dtc.py`): SAE J2012 / ISO 14229 규칙에 따라 `C1260` → `0x526000`, `U0100` → `0xC10000`, `P0500` → `0x050000`, `B1200` → `0x920000` 양방향 변환을 수행한다.
- **UDS 서비스 서버** (`src/ecu_emulator/diagnostics/uds_server.py`):
  - `0x10 0x03` Extended Session → `50 03 00 32 01 F4`
  - `0x22 F1 90` VIN → `62 F1 90` + 더미 VIN `KN000000000000001` (17 ASCII bytes)
  - `0x22 F1 95` SW Version → `62 F1 95` + `"SW_1.0.0"` (OTA 후 `"SW_2.0.0"`)
  - `0x27 0x01 / 0x02` SecurityAccess: 4 B XOR seed-key, 오답 1~2회는 NRC `7F 27 35`, **3회 연속 오답 시 NRC `7F 27 36`(Exceeded Number of Attempts) Lockout**
  - `0x31 0x01` RoutineControl: 조향각 영점 보정(`0x0201`), 공조 액추에이터 셀프테스트(`0x0202`)
  - `0x7DF` 기능 브로드캐스트 시 ISO 14229-1 규격에 따라 미지원/범위초과 NRC(`0x11, 0x12, 0x31, 0x7E, 0x7F`)를 자동 억제한다.

### 2.2 2019 쏘렌토 UM 실측 DID 대조 (`sorento_um_2019`)

`UdsEcuServer`는 `sorento_um_2019` 프로필의 제어기별 제조사 DID 응답을 `Vehicle-Telemetry` 실측 레이아웃과 바이트 단위로 일치시켰고, 1장에서 만든 `DcanReplayer.decode_sorento_uds()`로 다시 디코딩해 교차 검증했다.

| ECU (요청/응답) | DID | 실측 바이트 오프셋 & 공식 | 교차 검증 결과 |
|---|---|---|---|
| **TCU** (`0x7E1/0x7E9`) | `22 01 A0` | `[13] = ATF + 40`, `[20]` 레버(`0B=P, 0A=R, 09=N, 08=D`), `[21]` 기어단 | D단 주행 시 `[20]==0x08`, `[21]>=1` 일치 |
| **CGW/BCM** (`0x7A0/0x7A8`) | `22 B0 05` | `[4]` bit `0x04` 문 열림, `0x20` 미등, `0x40` AUTO 라이트, `0x80` 전조등 | 터널(`100 lux`) + 도어 열림 시 일치 |
| **IGPM** (`0x771/0x779`) | `22 BC 04` | `[4]` bit `0x04` 조수석 잠김, `[5]` `0x01`/`0x02` 좌/우 방향지시 레버 | 상태 주입 후 `passenger_locked`, `turn_left` 일치 |
| **ESC** (`0x7D1/0x7D9`) | `22 01 04` | `[11..14]` 4륜 휠속, `[25..26]` 조향각 `/10`, `[32..33]` 브레이크 | `PlantSnapshot` 실시간 34 B 응답 |
| **Cluster** (`0x7C6/0x7CE`) | `22 B0 02` | `[4]` 연료량 `A/2`, `[6..8]` 오도미터 | 실측 공식 9 B 응답 |

### 2.3 DoIP (ISO 13400) 게이트웨이와 가상 OTA (`0x34/0x36/0x37`)

`src/ecu_emulator/diagnostics/doip.py`의 `DoIpGatewayServer`는 ISO 13400 표준 8바이트 헤더(`02 FD <payload_type 2B> <length 4B>`)를 처리하는 asyncio UDP + TCP 서버다.

- **UDP Vehicle Identification (`0x0001`/`0x0003` → `0x0004`)**: 더미 VIN `KN000000000000001`과 게이트웨이 논리 주소(`0x0EA0`)를 응답한다.
- **TCP Routing Activation (`0x0005` → `0x0006`)**: 활성화 전 Diagnostic Message 수신 시 Diagnostic NACK `0x02`(`INVALID_SOURCE_ADDRESS`)로 차단하고, 활성화(`0x10 ROUTING_ACTIVATED`) 후에만 논리 주소(`0x0E00`→`0x7E0`, `0x0E04`→`0x7E4`, `0x0ED4`→`0x7D4`, `0x0EB3`→`0x7B3`)로 라우팅한다.
- **가상 OTA 파이프라인** (`src/ecu_emulator/diagnostics/ota.py`):
  1. `0x10 0x02` (Programming Session) + `0x27` (Security Unlock) 선행 검증 — 미충족 시 각각 NRC `0x7F`, `0x33` 반환.
  2. `0x34` (RequestDownload): 메모리 범위(`0x08000000`~`0x08FFFFFF`, 최대 1 MiB) 검증.
  3. `0x36` (TransferData): `blockSequenceCounter`(`1..255..0..1` wrap-around) 검증 — 순서 불일치 시 NRC `0x73` 반환.
  4. `0x37` (TransferExit): CRC-32 및 SHA-256 체크섬 검증 후 스테이징(ECU Reset 전까지는 기존 `SW_1.0.0` 유지, 체크섬 불일치 시 NRC `0x72`).
  5. `0x11` (ECU Reset): 스테이징된 펌웨어 활성화 → 이후 `0x22 F1 95` 조회 시 `SW_2.0.0` (BMS `SW_2.1.0`) 반환.

---

## 3. 실험 · 트러블슈팅 · 벤치마크 결과

1. **UDS / ISO-TP / DoIP / 외부 `doipclient` 상호운용 검증**:
   - `tests/diagnostics/test_uds_isotp.py` (8개 통과): `120 B` 페이로드 분할·재조립(`SN` 15→0 wrap), `0x27` 3회 오답 NRC `0x36` Lockout, `FaultInjector` `8.5 deg` 불일치 주입 후 `0x19 0x02 0xFF` → `59 02 FF 52 60 00 09` 조회 및 `0x14` 소거, 쏘렌토 실측 DID 3종(`01A0`/`B005`/`BC04`) 통과.
   - `tests/diagnostics/test_doip_ota.py` (5개 통과): 서드파티 라이브러리 **`doipclient.DoIPClient`** 로 게이트웨이에 접속해 VIN·SW Version 왕복 검증, BMS(`0x0E04`) 대상 520 B 이미지를 2 B 청크(260블록 이상 wrap-around) + SHA-256으로 업로드해 `SW_2.1.0` 업그레이드 성공.
2. **Requirements Traceability Matrix (RTM) 100% 파이프라인 결과**:
   - `scripts/generate_rtm.py`가 `specs/traceability/requirements.yaml`과 `pytest --junitxml` 결과를 결합해 `rtm_report.md`/`.html`을 자동 생성한다.
   - **실측 실행 결과**: `[RTM] 15/15 requirements PASS (100.00% coverage)` (`Total: 15`, `Passed: 15`, `Failed: 0`, `Missing/Skipped: 0`, `Observed JUnit Cases: 104`).

---

## 4. 근거 (이슈 키 · 레포 경로)

- **Jira 이슈 키**: `SCRUM-470` (`REQ-DIAG-001`), `SCRUM-471` (`REQ-DIAG-002`), `SCRUM-472` (`REQ-RTM-001`), `SCRUM-474`
- **주요 경로 (`ecu-emulator`)**: `specs/diagnostics/uds_services.yaml`, `src/ecu_emulator/diagnostics/`, `specs/traceability/requirements.yaml`, `scripts/generate_rtm.py`, `tests/diagnostics/`
