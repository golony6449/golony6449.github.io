# 3장. Zonal · SOME/IP SOA 전환과 Modern C++20 Drop-in 교체

> **다루는 범위**: COVESA VSS 3-way API 계약 및 검증기(`SCRUM-467`), Zonal Controller · `vsomeip` 기반 SOME/IP SOA(`SCRUM-468`), 핵심 모듈 Modern C++20 Drop-in 교체 및 실측 벤치마크(`SCRUM-469`)

---

## 1. 왜 만들었는가 — 설계 의도

2장까지는 VHAL Bridge가 CAN 버스에 직접 붙어 프레임을 읽고 썼다. 이는 **레거시 중앙 게이트웨이(CGW) 시대**의 직결 구조를 빠르게 검증하기에는 좋지만, 실제 차세대 SDV(Software-Defined Vehicle) 아키텍처에서는 두 가지 한계가 드러난다.

1. **Signal-to-Service 변환 계층의 부재**: 현대 차량 OS에서는 IVI나 HPC(High-Performance Computer) 애플리케이션이 하위 CAN 프레임 ID(`0x0A0`, `0x1B0`)나 바이트 오프셋을 알지 못해야 한다. 하위 영역의 **Zonal Controller**가 CAN-FD 신호를 모아 **SOME/IP 서비스**로 추상화해 올려주고, HPC는 **COVESA VSS(Vehicle Signal Specification)** 표준 트리(`Vehicle.Speed`, `Vehicle.Cabin.HVAC.Station.Row1.Driver.Temperature`)만 다뤄야 한다.
2. **Python 프로토타입의 실시간 병목**: 2장 Case 1에서 확인했듯, 1 ms 단위 CAN-FD 버스트가 쏟아지면 Python 인터프리터와 힙 할당·GC로 인해 마이크로초 단위 지연 스파이크(Max `671.1 us`)가 발생한다. 이를 **프로토콜과 외부 인터페이스는 그대로 유지한 채 핵심 실시간 모듈만 C++20으로 1:1 무중단 교체(Drop-in Replacement)** 해 Python 대비 성능 격차를 실측으로 증명하고자 했다.

---

## 2. 핵심 구현과 2019 쏘렌토 UM 실측 대조

### 2.1 COVESA VSS 3-way 계약과 자동 스키마 검증

사양 파일 간 불일치를 원천 차단하기 위해 3-way 계약 검증 파이프라인을 구성했다.

- `specs/vss/sdv_vehicle_vss.yaml`: Powertrain, Chassis/SbW, Cabin/HVAC, Body 4개 도메인의 표준 VSS 경로, 자료형, 단위, 허용 범위를 정의한다.
- `specs/vss/service_contracts.yaml`: 각 VSS 경로가 **CAN-FD (`hyundai_canfd.dbc`) ↔ SOME/IP (`service_id`, `method_id`, `msg_type`) ↔ AAOS VHAL (`property`, `vhal_id`)** 와 어떻게 1:1 대응되는지 묶는다.
- `src/ecu_emulator/core/vss_validator.py`: DBC에 없는 시그널, 잘못된 VSS 경로, VHAL ID 불일치, 엔드포인트 중복을 CI 단계에서 정적으로 검출해 불일치 0건을 보장한다.

### 2.2 AUTOSAR 16 B SOME/IP와 `ZonalController` ↔ `HpcVehicleOs`

`src/ecu_emulator/gateway/someip.py`는 AUTOSAR 표준 **16바이트 Big-Endian SOME/IP 헤더**(`ServiceID 2B | MethodID 2B | Length 4B | ClientID 2B | SessionID 2B | ProtoVer=0x01 | IfaceVer=0x01 | MsgType | RetCode`) 직렬화와 인프로세스/UDP 루프백 전송(`SomeIpBus`)을 구현한다. 실제 Linux `vsomeip` 배포 설정 JSON(`configs/vsomeip/zonal_controller.json`, `hpc_vehicle_os.json`, SD 멀티캐스트 `224.224.224.245:30490`)도 함께 제공한다.

| Service ID | 도메인 | 주요 Event (`0x8000` MSB) / Method | 방향 |
|---|---|---|---|
| `0x1001` | Powertrain / BMS | `0x8001` VehicleSpeedEvent, `0x8002` CurrentGearEvent, `0x8004` BatteryStateOfChargeEvent, `0x8007` BatteryRangeEvent | Zonal → HPC (`NOTIFICATION`) |
| `0x1002` | Chassis / SbW | `0x8001` SteeringAngleEvent, `0x8002` RoadWheelAngleEvent, `0x8004` SteeringFailSafeEvent | Zonal → HPC (`NOTIFICATION`) |
| `0x1003` | Cabin / e-HVAC | `SetHvacTargetTemp` (`0x0001` Method) 등 IVI 공조 제어 RPC | HPC → Zonal (`REQUEST` / `RESPONSE`) |
| `0x1004` | Body | 도어/바디 상태 이벤트 | Zonal → HPC (`NOTIFICATION`) |

전체 E2E 데이터 흐름은 두 방향으로 완성된다:
- **정방향**: `CAN-FD ECU → ZonalController (CRC16/Alive 검증 + Signal-to-Service) → SOME/IP Notification → HpcVehicleOs (VSS 트리 갱신) → SomeIpVhalBridge → AAOS VHAL`
- **역방향**: `AAOS IVI (HVAC_TEMPERATURE_SET) → SomeIpVhalBridge → HpcVehicleOs → SOME/IP Method Request → ZonalController → CAN-FD HVAC_CMD → DatcHvacEcu`

### 2.3 Modern C++20 핵심 모듈과 두 프로필 Parity 검증

- **`cpp/common`** (`e2e.hpp`, `ring_buffer.hpp`): Python `security.py`와 비트 일치하는 `constexpr crc16_ccitt`, `AliveCounterTracker`, 고정 크기 lock-free SPSC `RingBuffer<T, N>`을 구현했다.
- **`cpp/ecu_mdps_sbw`**: 100 Hz 조향/SbW 제어(저속 `8.0:1` ~ 고속 `18.0:1` 가변 조향비, Fail-Safe `16.0:1` / `60 km/h` 제한)를 C++20으로 구현하고 `CppMdpsSbwAdapter`(`src/ecu_emulator/core/cpp_bridge.py`)로 Python과 Drop-in 연결했다. **`hyundai_sdv_ev`뿐 아니라 `sorento_um_2019` 프로필에서도** Python `MdpsSbwEcu`와 비트 단위로 동일한 프레임·CRC16·LKA 오버라이드·`C1260` DTC를 출력한다.
- **`cpp/vhal_bridge`**: 용량 `4096`의 `RingBuffer<VhalSignalEvent, 4096>`과 `min_emit_interval_ms` 기반 O(1) Coalescing을 수행하는 `VhalCoalescer` 및 벤치마크 바이너리 `vhal_bridge_bench`를 구현했다.

---

## 3. 실험 · 트러블슈팅 · 벤치마크 결과

Windows(`MinGW-w64 g++ 16.2.0`, `cmake 4.4.4`, `-std=c++20` Release) 환경에서 CMake 빌드 및 `ctest` 단위 테스트, SOME/IP UDP 루프백 E2E 통합 테스트가 모두 통과했다.

### 10,000건 CAN/VHAL 플러딩 실측 벤치마크 (Python vs C++20)

동일 부하(`10,000`건 이벤트 플러딩, `min_emit_interval_ms = 20.0`, QPC 타이머 분해능 `100 ns = 0.1 us`) 실측 비교 결과는 다음과 같다.

| 구현체 / 모드 | 총 건수 | VHAL 반영 | Coalesced(병합) | 총 소요 (ms) | 처리량 (frames/s) | P50 (us) | P95 (us) | **P99 (us)** | Max (us) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **C++20 `VhalCoalescer` (Coalesce ON)** | 10,000 | 2,004 | 7,996 | 0.9880 | **10,121,457.49** | 0.1000 | 0.1000 | **0.1000** | 7.0000 |
| **C++20 `VhalCoalescer` (Coalesce OFF)** | 10,000 | 10,000 | 0 | 1.1934 | 8,379,420.14 | 0.1000 | 0.1000 | **0.1000** | 7.0000 |
| **Python `VhalBridge` (Coalesce ON)** | 10,000 | 15 | 9,985 | 268.0204 | **37,310.59** | 24.8000 | 38.7050 | **56.0000** | 671.1000 |
| **Python `VhalBridge` (Coalesce OFF)** | 10,000 | 10,000 | 0 | 289.2878 | 34,567.65 | 27.5000 | 36.1000 | **58.3010** | 128.2000 |

- **P99 지연시간 560배 단축**: Coalesce ON 기준 Python `56.0000 us` → C++20 `0.1000 us`, Max 지연 스파이크도 `671.1000 us` → `7.0000 us`로 억제되었다.
- **처리량 271배 향상 & 무손실**: `37,310.59 frames/s` → `10,121,457.49 frames/s`, `RingBuffer<VhalSignalEvent, 4096>` 동기 드레인 경로에서 `dropped_overflow_frames == 0`을 확인했다.
- **공정한 측정 범위 명시**: Python 측정에는 `cantools` DBC 디코딩과 CRC16/Alive 검증 비용이 포함되고, C++20 측정은 `RingBuffer` + `VhalCoalescer` 핵심 병합 파이프라인 단독 측정이다.

---

## 4. 근거 (이슈 키 · 레포 경로)

- **Jira 이슈 키**: `SCRUM-467` (`REQ-SOA-001`), `SCRUM-468` (`REQ-SOA-002`), `SCRUM-469` (`REQ-CPP-001`)
- **주요 경로 (`ecu-emulator`)**: `specs/vss/`, `configs/vsomeip/`, `src/ecu_emulator/gateway/`, `cpp/common/`, `cpp/ecu_mdps_sbw/`, `cpp/vhal_bridge/`, `docs/benchmarks/cpp20_dropin_benchmark.md`
