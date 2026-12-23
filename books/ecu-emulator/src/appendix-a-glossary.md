# 부록 A. 웹 개발자를 위한 SDV · IVI 용어집

> **대상**: 웹 백엔드/프론트엔드 개발 경험은 있지만 차량 통신·AAOS·통합진단 약어가 아직 낯선 개발자  
> **원칙**: 억지 비유 대신 **실제 동작 원리**와 **웹 개발 개념과의 차이점**까지 한눈에 정리한다.

---

## 1. 약어 풀네임 한눈에 보기

| 약어 | 풀네임 (Full Name) | 한 줄 요약 | 규격 / 참고 |
|---|---|---|---|
| **ECU** | **E**lectronic **C**ontrol **U**nit | 차 안에 들어 있는 기능별 소형 컴퓨터(엔진, 브레이크, 핸들, 공조 등) | - |
| **CAN** | **C**ontroller **A**rea **N**etwork | 중앙 서버·저장소 없이 구리선 두 가닥(CAN-H/L)으로 흐르는 우선순위 기반 실시간 브로드캐스트 버스 (최대 8B, 500 kbps) | ISO 11898 |
| **CAN-FD** | **C**ontroller **A**rea **N**etwork with **F**lexible **D**ata-Rate | CAN의 데이터 구간 속도와 크기를 유연하게 확장한 규격 (최대 64B, 2~5 Mbps) | ISO 11898-1 |
| **E2E** | **E**nd-to-**E**nd Protection | 송신 ECU에서 수신 ECU까지 데이터 무결성과 최신성을 보장하는 보호 메커니즘 (`CRC-16` + `Alive Counter`) | AUTOSAR E2E |
| **IVI** | **I**n-**V**ehicle **I**nfotainment | 차량 중앙 디스플레이(내비, 공조 터치, 차량 설정, 오디오) | - |
| **AAOS** | **A**ndroid **A**utomotive **OS** | 폰 미러링(Android Auto)이 아니라 차량 자체에 OS로 탑재되는 자동차용 안드로이드 | Android Car |
| **VHAL** | **V**ehicle **H**ardware **A**bstraction **L**ayer | 제각각인 하위 CAN/차량 신호를 AAOS 표준 Key-Value(`VehicleProperty`)로 번역해 주는 추상화 어댑터 레이어 | Android VHAL |
| **IPC** | **I**nter-**P**rocess **C**ommunication | 같은 머신 안의 프로세스끼리 데이터를 주고받는 통로(Binder, gRPC, Socket). 메모리 직접 접근보다 훨씬 비쌈 | OS / Binder |
| **HPC** | **H**igh **P**erformance **C**omputer | 분산된 ECU 수십 개를 통합해 차량 SW를 총괄하는 중앙 고성능 컴퓨터 | SDV |
| **SOME/IP** | **S**calable service-**O**riented **M**iddlewar**E** over **IP** | 차량 이더넷(TCP/UDP) 위에서 16B 바이너리 헤더로 RPC(Method)·Pub/Sub(Event)·Service Discovery를 수행하는 경량 미들웨어 | AUTOSAR |
| **VSS** | **V**ehicle **S**ignal **S**pecification | 차종마다 다른 시그널 이름을 `Vehicle.Speed` 같은 공통 트리 경로로 표준화한 데이터 사전 | COVESA |
| **ISO-TP** | **ISO** **T**ransport **P**rotocol | 8바이트 CAN 프레임 위에 긴 메시지(17B VIN, 42B DID, OTA 이미지)를 분할(SF/FF/FC/CF)·재조립하는 전송 계층 | ISO 15765-2 |
| **UDS** | **U**nified **D**iagnostic **S**ervices | 제조사마다 달랐던 차량 진단·정비·OTA 명령을 1바이트 Service ID(`0x10`~`0x37`)로 통합한 표준 | ISO 14229 |
| **DoIP** | **D**iagnostics **o**ver **I**nternet **P**rotocol | UDS 명령을 CAN 대신 이더넷 TCP/UDP(포트 `13400`)로 전송·라우팅하는 규격 | ISO 13400 |
| **DTC** | **D**iagnostic **T**rouble **C**ode | ECU가 고장을 감지해 저장하는 표준 고장코드 (예: `C1260` 조향각 센서 이상) | ISO 14229 |
| **NRC** | **N**egative **R**esponse **C**ode | UDS 에러 응답(`7F <SID> <원인코드>`, HTTP 4xx/5xx에 해당) | ISO 14229 |
| **RTM** | **R**equirements **T**raceability **M**atrix | 요구사항(REQ) ↔ 설계(SPEC) ↔ 코드(CODE) ↔ 테스트(TC)를 100% 연결한 검증 증빙표 | ASPICE |
| **SIL** | **S**oftware-**i**n-the-**L**oop | 차체(Plant)와 ECU 모두 소프트웨어로 PC 안에서만 폐루프 검증하는 단계 | V-Model |
| **HIL** | **H**ardware-**i**n-the-**L**oop | 주변(Plant·도로·날씨)은 PC 시뮬레이터로 두고, 검증 대상 실제 하드웨어(ECU/ESP32)만 꽂아 실시간 검증하는 단계 | V-Model |

---

## 2. 웹 개발자가 가장 헷갈리기 쉬운 3가지 함정

1. **CAN은 메시지 큐(MQ)가 아니다**
   - Kafka/RabbitMQ처럼 중앙 브로커나 디스크/메모리 저장소가 없다. 그 순간 못 받으면 끝인 휘발성 **실시간 브로드캐스트 전선**(UDP 멀티캐스트 / 무전기 공용 채널에 가까움)이다.
   - 단, 동시 송신 시 메시지 ID가 작은 쪽(높은 우선순위)이 전기 신호로 이기고(비파괴 중재, Arbitration), 전선에 붙은 다른 ECU 중 하나가 하드웨어 ACK 비트를 찍어 줘야 전송이 끝난다.
2. **자동차의 E2E는 "프론트→백엔드 E2E 테스트"가 아니다**
   - AUTOSAR **E2E Protection**은 **CRC-16**(HMAC/체크섬처럼 비트 변조 탐지) + **Alive Counter**(0→255 순환, Nonce/Sequence처럼 프리징 재전송·누락 탐지)를 프레임에 실어 안전 신호를 보호하는 기술이다.
3. **AAOS는 "안드로이드 오토"가 아니다**
   - 안드로이드 오토는 스마트폰 화면을 차에 띄우는 미러링이고, **AAOS**는 차 자체에 깔려 공조·계기판·차량 제어를 `VHAL`로 직접 다루는 OS다.

---

## 3. 웹 개념 ↔ 차량 개념 1:1 대조표

| 웹 개발 개념 | 차량 / SDV 대응 개념 | `ecu-emulator` 구현 경로 |
|---|---|---|
| UDP 멀티캐스트 / 무전기 공용 채널 | **CAN / CAN-FD** 물리 버스 | `src/ecu_emulator/core/transport.py` |
| HMAC 체크섬 + Nonce/Sequence | **E2E 보호** (`CRC-16` + `Alive Counter`) | `src/ecu_emulator/core/security.py` |
| ORM 매핑 테이블 / DB 드라이버 | **VHAL** + `property_mapping.yaml` | `specs/vhal/property_mapping.yaml`, `src/ecu_emulator/vhal_bridge/bridge.py` |
| Throttle / Debounce | **Signal Coalescing / Rate Limiting** | `docs/troubleshooting/case1_can_flooding_coalescing.md` |
| Heartbeat TTL + Circuit Breaker | **Bus Timeout → `UNAVAILABLE` 전파·복구** | `docs/troubleshooting/case2_ecu_timeout_unavailable.md` |
| gRPC + Pub/Sub + Service Discovery | **SOME/IP** (16B 바이너리 헤더) | `src/ecu_emulator/gateway/someip.py` |
| OpenAPI / GraphQL 공통 스키마 | **COVESA VSS** (`Vehicle.Speed` 등) | `specs/vss/sdv_vehicle_vss.yaml` |
| 커널 고정 크기 순환 큐 (No-GC) | **C++20 링버퍼 (`RingBuffer<T, N>`)** | `cpp/common/include/ecu_emu/ring_buffer.hpp` |
| TCP 분할·재조립 (8B 제한 극복) | **ISO-TP** (SF / FF / FC / CF) | `src/ecu_emulator/diagnostics/isotp.py` |
| 관리자 REST API (`GET`/`PUT`/`DELETE`/Auth/Upload) | **UDS** (`0x22`/`0x2E`/`0x14`/`0x27`/`0x34~37`) | `src/ecu_emulator/diagnostics/uds_server.py`, `ota.py` |
| HTTP 4xx / 5xx 상태 코드 | **UDS NRC** (`0x33` 잠금, `0x36` 횟수 초과, `0x7F` 세션 미지원) | `src/ecu_emulator/diagnostics/ota.py` |
| L7 리버스 프록시 / 게이트웨이 | **DoIP Gateway** (TCP `13400` ↔ CAN UDS 라우팅) | `src/ecu_emulator/diagnostics/doip.py` |
| 감사 증빙용 커버리지 매트릭스 | **RTM** (`REQ ↔ SPEC ↔ CODE ↔ TC`) | `scripts/generate_rtm.py` |
| 주변 Mock + 타겟 1개만 진짜 컴포넌트 테스트 | **HIL** (PC Plant Mock + 실제 ESP32/ECU 1대) | `SCRUM-480` ~ `SCRUM-482` |

---

## 4. 전체 계층 한 줄 흐름

- **주행·공조 (레거시)**: `운전자/센서` → `ECU` → `CAN (8B)` → `VHAL Bridge` → `AAOS IVI`
- **주행·공조 (차세대 SDV)**: `운전자/센서` → `ECU` → `CAN-FD (64B, E2E)` → `Zonal Controller` → `SOME/IP (VSS)` → `HPC` → `VHAL (Coalescing)` → `AAOS IVI`
- **진단·OTA (레거시)**: `정비기` → `UDS` → `ISO-TP (분할/재조립)` → `CAN (D-CAN)` → `ECU`
- **진단·OTA (차세대 SDV)**: `정비기/OTA 서버` → `UDS` → `DoIP (TCP 13400)` → `HPC/Zonal Gateway` → `CAN-FD` → `ECU`
