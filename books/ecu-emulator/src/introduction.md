# 서문: 왜 PC 안에 가상 자동차를 만들었는가

> **한 줄 요약**: 실차 ECU를 뜯거나 값비싼 HIL 장비를 들이지 않고도, PC 한 대에서 **2019 기아 쏘렌토 UM 실측 D-CAN(Classic CAN)** 부터 **차세대 CAN-FD · Zonal/SOME/IP SOA · AAOS VHAL · C++20 Drop-in · UDS/DoIP OTA · Traceability Matrix CI** 까지 한 줄기의 폐루프(Closed-Loop) 전장 플랫폼으로 엮어 낸 기록이다.

---

## 1. 두 개의 벽을 넘기 위한 가상 프레임카

웹 개발자로 일하다 자동차 소프트웨어(IVI/AAOS, SDV Vehicle OS, 통합진단) 영역을 공부하려 하면 곧바로 두 가지 벽을 만난다.

1. **실차 없는 폐루프의 부재**: 정적인 CAN 더미 프레임을 뿌리는 스크립트는 많지만, 운전자가 핸들과 페달을 밟고 IVI에서 공조 온도를 바꿀 때 차량 동역학·열역학·ECU 안전 로직이 맞물려 반응하는 **폐루프(Closed-Loop)** 환경은 개인 PC에서 만들기 어렵다.
2. **레거시와 차세대 아키텍처의 단절**: 현업은 여전히 2019년식 내연기관 플랫폼의 Classic CAN과 중앙 게이트웨이(CGW)를 유지보수하는 동시에, Zonal Controller · SOME/IP · COVESA VSS · DoIP OTA 기반의 차세대 SDV로 넘어가고 있다.

`ecu-emulator`는 이 간극을 메우기 위해 **Dual Vehicle Profile** 전략을 택했다. 동일한 50 Hz 물리 Plant 위에서 설정 파일(`configs/profiles/*.yaml`)만 바꿔 **Profile A (`sorento_um_2019`)** 와 **Profile B (`hyundai_sdv_ev`)** 를 전환하고, 내 차(2019 기아 쏘렌토 UM 2.2 디젤)에서 직접 스캔한 실측 D-CAN 데이터와 대조하며 검증했다.

> **개인정보 보호 원칙**: 모든 코드, 로그 샘플, 진단 사양, 테스트, 원고에는 실제 차량의 VIN(차대번호)을 일절 포함하지 않는다. 진단 응답 검증에는 더미 VIN `KN000000000000001`(17 ASCII bytes)만 사용한다.

---

## 2. 전체 시스템 아키텍처

```mermaid
flowchart TB
    subgraph HOST["Host / Cockpit & IVI"]
        UI["Web Digital Twin UI\n(핸들·페달 / 날씨·터널 / 고장주입)"]
        AAOS["AAOS IVI / VHAL\n(CarService + Debug App)"]
    end

    subgraph CORE["Virtual Frame-Car Backend"]
        PLANT["Layer 0: 50Hz Closed-Loop Plant\n(Exterior · Cabin Thermal · Steer-by-Wire)"]
        ECUS["Layer 1: Virtual ECUs\n(Powertrain/BMS · MDPS/SbW · DATC · BCM)"]
        BUS["Virtual CAN / CAN-FD Bus\n(E2E CRC-16 + Alive Counter)"]
        SDV["Layer 2~3: CGW / Zonal Controller\n↔ SOME/IP (COVESA VSS) ↔ HPC"]
        VHALB["VHAL Bridge\n(Coalescing · Timeout · E2E Filter)"]
        DIAG["Layer 4: UDS (ISO-TP) & DoIP Gateway\n(DTC · SecurityAccess · Virtual OTA)"]
        RTM["Layer 5: Pytest & RTM 100% CI"]
    end

    UI <-->|"WebSocket 20Hz"| PLANT
    PLANT <--> ECUS
    ECUS <--> BUS
    BUS <--> SDV
    SDV <--> VHALB
    VHALB <--> AAOS
    BUS <--> DIAG
    DIAG --> RTM
```

---

## 3. 한눈에 보는 Dual Profile 비교

| 구분 | Profile A (`sorento_um_2019`) | Profile B (`hyundai_sdv_ev`) |
|---|---|---|
| **아키텍처** | `legacy_distributed` (CGW/IGPM 분산형) | `zonal_centralized_sdv` (Zonal + HPC SOA) |
| **버스 / 물리계층** | Classic CAN 2.0B (`C-CAN 500k`, `M-CAN 100k`, `D-CAN 500k`) | CAN-FD (`500k / 2M`, 16~32 B, CRC-16 + Alive) + Automotive Ethernet |
| **파워트레인 / 변속** | 디젤 ICE (`EMS11/12`) + 기계식 `TCU_111` | EV VCU/BMS (`77.4 kWh`, 회생제동/DTE) + Shift-by-Wire (`> 5 km/h` 인터락) |
| **조향 / 공조** | MDPS (`SAS11`/`MDPS12`) + 엔진 연계 DATC | Steer-by-Wire (`8:1`~`18:1` 가변조향비) + Heat Pump e-HVAC |
| **IVI 연동 경로** | CAN → `VhalBridge` → AAOS VHAL | CAN-FD → `ZonalController` → SOME/IP → `HpcVehicleOs` → `SomeIpVhalBridge` → AAOS VHAL |
| **진단 프로토콜** | OBD-II(`0x7DF`) + UDS-on-CAN (ISO-TP) | DoIP (ISO 13400, TCP/UDP `13400`) → UDS-on-CAN-FD |

---

## 4. 이 책의 구성

- **1장 ~ 4장**: Phase 1부터 Phase 4까지 AGY 지라 워크플로우(설계 PL + 실행 PL + 주니어 + Qwen 검증)로 완성한 설계·구현·실측 수치를 근거와 함께 기록한다.
- **5장**: 풀오토로 구현한 직후, 웹 6년차 관점에서 낯선 용어를 자기 언어로 다시 번역하고 "CAN은 MQ가 아니다"처럼 비유를 교정한 학습 회고다.
- **6장**: 글로만 읽다 막혔을 때 웹 콕핏 v2에서 직접 운전·고장 주입·`ota.py` 2줄 깨뜨리기를 해 보며 풀어낸 실전 Q&A다.
- **7장**: 책상 위 Waveshare ESP32-S3 4.3인치 터치 보드를 `slcan`으로 연결해 3-탭 실물 계기판·FreeRTOS HIL ECU·UDS 스캐너를 띄우고 실기 굽기 트러블슈팅까지 마친 기록이다.
- **부록 A**: 출근길이나 면접 전에 한눈에 훑어볼 수 있는 [웹 개발자를 위한 SDV · IVI 용어집](appendix-a-glossary.md)이다.
