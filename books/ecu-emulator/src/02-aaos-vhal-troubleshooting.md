# 2장. AAOS VHAL 양방향 연동과 시스템 트러블슈팅 3종

> **다루는 범위**: Windows AAOS ↔ WSL2 브리지(`SCRUM-463`), CAN ↔ VHAL 양방향 브리지(`SCRUM-464`), AAOS Car API 디버그 앱(`SCRUM-465`), 시스템 레벨 이슈 3종 재현 및 해결 리포트(`SCRUM-466`)

---

## 1. 왜 만들었는가 — 설계 의도

1장이 차량 내부 버스와 물리 모델을 완성하는 단계였다면, 2장은 그 시그널을 **Android Automotive OS(AAOS) 인포테인먼트(IVI)까지 연결하고, 실제 차량·IVI 통합 과정에서 터지는 시스템 레벨 장애를 정량적으로 재현·해결하는 단계**다.

설계에서 가장 먼저 해결해야 할 과제는 **테스트 가능성과 실환경 호환성의 공존**이었다. Windows 16 GB RAM PC에서는 Android Studio AAOS 에뮬레이터(RAM 4 GB)가 Windows 호스트에서 돌고, 가상 전장 시뮬레이터는 WSL2 Ubuntu에서 돈다. 반대로 GitHub Actions CI나 에뮬레이터가 꺼진 로컬 터미널에서는 `adb` 없이도 VHAL 전체 폐루프가 100% 돌아야 한다.

이를 위해 `IVhalClient` 추상 계층(`src/ecu_emulator/vhal_bridge/vhal_client.py`) 아래에 두 백엔드를 나란히 두었다.

1. **`AdbCarServiceVhalClient`**: 실제 Windows AAOS 에뮬레이터의 `adb shell cmd car_service get-property-value` / `inject-vhal-event`를 호출한다. `scripts/aaos_bridge.py`가 WSL2 ↔ Windows 간 ADB(`5037`)와 VHAL(`50051`) 포트 포워딩을 담당한다.
2. **`SocketVhalClient` + `MockAaosVhalServer` / `InMemoryVhalServer`**: TCP NDJSON 기반 경량 VHAL 에뮬레이터 서버(`src/ecu_emulator/vhal_bridge/mock_aaos.py`)로, 외부 AAOS 이미지 없이도 `AVAILABLE` / `UNAVAILABLE` / 양방향 구독 / 지연시간 측정까지 동일하게 검증한다.

또한 모든 VHAL Property ID와 단위 변환 규칙은 코드에 하드코딩하지 않고 `specs/vhal/property_mapping.yaml` 하나만 바라보도록(Single Source of Truth) 강제했다.

---

## 2. 핵심 구현과 2019 쏘렌토 UM 실측 대조

### 2.1 `property_mapping.yaml` 기반 양방향 VHAL Bridge

```mermaid
sequenceDiagram
    participant IVI as AAOS IVI (HVAC UI)
    participant VHAL as VHAL Bridge
    participant DATC as DATC ECU (PID)
    participant PLANT as Cabin Thermal Plant
    participant BMS as BMS ECU

    IVI->>VHAL: Set HVAC_TEMPERATURE_SET = 21.0°C
    VHAL->>DATC: CAN / SOME/IP 목표온도 명령
    PLANT-->>DATC: 현재 실내온도 · 외기 · 일사량
    DATC->>PLANT: 냉방 출력 Q_hvac
    DATC->>BMS: 공조 소비전력 보고
    BMS->>VHAL: SOC 감소 & DTE 갱신
    VHAL->>IVI: 실내온도 · 블로워 · DTE 반영
```

`src/ecu_emulator/vhal_bridge/mapping.py`와 `bridge.py`의 `VhalBridge`는 두 프로필의 CAN 시그널을 AAOS 표준 `VehicleProperty`로 양방향 변환한다.

- **ECU → IVI 경로**:
  - `PERF_VEHICLE_SPEED` (`0x11600207`): CAN은 `km/h`이지만 AAOS VHAL 표준 단위는 `m/s`이므로 정확히 `÷ 3.6` 변환을 수행한다.
  - `GEAR_SELECTION` (`0x11400400`): AAOS `VehicleGear` 비트마스크(`P=0x0004`, `R=0x0002`, `N=0x0001`, `D=0x0008`)로 매핑한다.
  - `PERF_STEERING_ANGLE` (`0x11600209`), `ENV_OUTSIDE_TEMPERATURE` (`0x11600703`), `DOOR_POS` (`0x16400B00`), EV 프로필 전용 `EV_BATTERY_LEVEL` (`0x11600309`), `RANGE_REMAINING` (`0x11600308`)를 갱신한다.
- **IVI → ECU 경로**:
  - AAOS IVI에서 `HVAC_TEMPERATURE_SET` (`0x15600503`), `HVAC_FAN_SPEED` (`0x15400500`), `HVAC_AC_ON` (`0x15200505`), `HVAC_RECIRC_ON` (`0x15200508`) 변경 이벤트가 들어오면 프로필에 따라 `HU_DATC_PE_00`(쏘렌토 UM) 또는 `HVAC_CMD`(SDV EV) CAN 프레임을 송신해 `DatcHvacEcu` PID 제어가 실제로 실내 온도를 내리도록 폐루프를 닫는다.

### 2.2 2019 쏘렌토 UM 실측 데이터와의 정합성

- **변속 레버 코드 대조**: 쏘렌토 UM `TCU`(`0x7E1/0x7E9`, `22 01 A0 [20]` 및 `TCU_111.G_SEL_DISP`)의 실측 레버 코드 `0x0B(P)`, `0x0A(R)`, `0x09(N)`, `0x08(D)`가 `can_gear_to_vhal()`을 통해 AAOS `VehicleGear`(`0x0004`, `0x0002`, `0x0001`, `0x0008`)로 오차 없이 변환된다.
- **조향각 부호 규약**: 쏘렌토 UM `ESC`(`0x7D1/0x7D9`, `22 01 04 [25..26]`)와 `SAS11.SAS_Angle`의 **왼쪽 `+` / 오른쪽 `-`** 부호 규칙이 Plant → ECU → VHAL `PERF_STEERING_ANGLE`까지 일관되게 유지된다.

### 2.3 AAOS 검증용 커스텀 Car API 디버그 앱 (`android/`)

Android 14(AAOS API 34, `useLibrary("android.car")`) 기반 Kotlin 디버그 앱을 구성했다. `VehiclePropertyCatalog.kt`는 `property_mapping.yaml`의 VHAL ID를 그대로 상수로 선언해 Python 테스트(`tests/unit/test_android_debug_app.py`)가 100% 일치를 자동 검증하며, `FailSafeAlertEvaluator.kt`는 조향 Fail-Safe(`LIMP_HOME`), 고속 변속 인터락(`INTERLOCK_REJECTED`), VHAL 지연 초과(`> 200 ms`) 및 P50/P99 통계를 판정한다.

---

## 3. 실험 · 트러블슈팅 · 벤치마크 결과

`VhalBridge`와 `FaultInjector`, `MockAaosVhalServer`를 연결해 실무에서 빈번한 **시스템 레벨 장애 3종**을 `scripts/repro_system_issues.py`로 재현하고 Before/After 수치를 실측했다.

### 3.1 Case 1: 1 ms CAN 버스 플러딩 시 VHAL 큐 적체 및 P99 지연 급증

- **실험 조건**: `hyundai_sdv_ev` / `WHEEL_SPEEDS`(`0x0A0`) **200프레임**을 **1.0 ms 간격(1,000 Hz)** 으로 플러딩하고, VHAL TCP IPC 왕복 지연이 호출당 **2.0 ms** 걸리는 상황.
- **원인**: 수신 주기(1 ms)보다 동기 `set_property()` 처리 시간(2 ms)이 길어 큐가 비워지지 않고 90개까지 백로그가 쌓였다.
- **해결**: `BridgeConfig(coalescing_enabled=True, min_emit_interval_ms=20.0)` 적용. `(prop_id, area_id)` 키별로 최신 값 O(1) 덮어쓰기(Signal Coalescing)를 수행하고, `_flush_loop`가 락 밖에서 IPC를 호출하도록 분리했다.

| 측정 지표 | Before (`coalescing=False`) | After (`coalescing=True`, `20 ms`) | 개선 결과 |
|---|---:|---:|---|
| VHAL `set_property` 호출 수 | 200 | 16 | **92.0% 감소** (184건 병합) |
| 최대 수신 큐 적체 깊이 | 90 | 2 | 큐 적체 해소 |
| 전체 드레인 완료 시간 | 521.19 ms | 306.57 ms | 실시간성 회복 |
| E2E P50 지연시간 | 120.04 ms | 12.16 ms | 89.87% 단축 |
| **E2E P99 지연시간** | **229.82 ms** | **22.19 ms** | **90.34% 단축** (`< 200 ms` 충족) |
| E2E 최대 지연시간 | 231.77 ms | 22.62 ms | 200 ms 목표 이내 |
| 최종 VHAL 차속 | 55.556 m/s (200 km/h) | 55.556 m/s (200 km/h) | 최종 값 손실 없음 |

### 3.2 Case 2: ECU 무응답(Bus Timeout) 시 Stale 값 잔존과 `UNAVAILABLE` / 복구 전파

- **실험 조건**: `FaultInjectingTransport`로 `MDPS`(`0x0EA`)와 `HVAC_STATUS`(`0x1B1`) 프레임을 선별 드랍 후 해제 (`ecu_timeout_s = 0.5`, 즉 500 ms).
- **원인**: 수신 콜백은 프레임이 끊기면 아예 불리지 않으므로, 타임아웃 감시가 없으면 IVI 화면에는 마지막 유효 값이 영원히 정상(`AVAILABLE`)처럼 남는 **Stale Data Hazard**가 발생한다.
- **해결**: `VhalBridge.check_timeouts()`가 500 ms 초과 메시지의 pending을 비우고 `PropertyStatus.UNAVAILABLE`을 즉시 전파하며, 프레임 재수신 시 Coalescing 대기 없이 즉시 `AVAILABLE`로 복구한다.

| 측정 지표 | Before (미감시) | After (`check_timeouts`, 500 ms) | 결과 |
|---|---:|---:|---|
| `MDPS` `UNAVAILABLE` 전파 | 미전파 (`False`) | **516.0 ms**에 전파 | 500 ms 직후 감지 |
| `DATC` `UNAVAILABLE` 전파 | 미전파 (`False`) | **516.0 ms**에 전파 | 500 ms 직후 감지 |
| Stale 데이터 노출 위험 | **존재 (`True`)** | **해소 (`False`)** | 안전 상태 전이 |
| 무관 ECU (`PERF_VEHICLE_SPEED`) | `AVAILABLE` | `AVAILABLE` | 정상 ECU 독립성 유지 |
| 드랍 해제 후 `MDPS` / `DATC` 복구 | - | **16.0 ms** / **141.0 ms** | 재수신 즉시 복구 |

### 3.3 Case 3: CAN-FD E2E CRC16 / Alive Counter 변조 유입 및 Fail-Safe 전파

- **실험 조건**: 정상 기준 프레임(`36.0 km/h = 10.0 m/s`, `15.0 deg`) 송신 후 `corrupt_crc_ids={0x0A0}` 3회(`250 km/h` 스푸핑) + `corrupt_alive_ids={0x0EA}` 3회(`450.0 deg` 스푸핑, CRC는 정상 재계산하되 Alive Counter만 점프) 총 **6개 오염 프레임** 주입.
- **해결**: `BridgeConfig(verify_e2e=True, e2e_fail_safe_threshold=3)` 활성화로 오염 프레임 100% 차단 및 연속 3회 오류 시 Fail-Safe 경고 콜백 발생.

| 측정 지표 | Before (`verify_e2e=False`) | After (`verify_e2e=True`) | 결과 |
|---|---:|---:|---|
| 차단된 오염 프레임 | 0 / 6 | 6 / 6 | **100.0% 차단** |
| VHAL 오염 값 유출 여부 | **유출 (`True`)** | **차단 (`False`)** | 정상 값 보존 |
| 최종 차속 / 조향각 | 69.444 m/s / 450.0 deg | **10.0 m/s / 15.0 deg** | 스푸핑 완전 무력화 |
| Fail-Safe 트립 ID | `[]` | `["0x0A0", "0x0EA"]` | 연속 3회 오류 전파 |

---

## 4. 근거 (이슈 키 · 레포 경로)

- **Jira 이슈 키**: `SCRUM-463` (`REQ-AAOS-001`), `SCRUM-464` (`REQ-VHAL-001`), `SCRUM-465` (`REQ-IVI-001`), `SCRUM-466` (`REQ-QA-001`)
- **주요 경로 (`ecu-emulator`)**: `src/ecu_emulator/vhal_bridge/`, `specs/vhal/property_mapping.yaml`, `scripts/aaos_bridge.py`, `scripts/repro_system_issues.py`, `android/`, `docs/troubleshooting/`
