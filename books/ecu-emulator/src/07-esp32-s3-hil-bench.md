# 7장. PC 가상 차량을 책상 위 실물 보드로 — ESP32-S3 (Waveshare 4.3B) HIL 벤치 구축기

> **한 줄 요약**: 1~6장까지 PC 안의 **SIL(Software-in-the-Loop)** 로 검증한 가상 차량에, 책상 위 실물 **Waveshare ESP32-S3-Touch-LCD-4.3B** 보드를 USB-Serial(`slcan`, `COM9`)로 붙여 **3-탭 실물 계기판·FreeRTOS HIL ECU·UDS 진단 스캐너(`SCRUM-480`~`482`)** 까지 완주하고 실기 굽기·폐루프 응답까지 검증한 기록이다.

---

## 1. 왜 실물 ESP32-S3를 붙였는가? (SIL에서 HIL로)

5장에서 정리한 것처럼 **HIL(Hardware-in-the-Loop)** 은 웹 개발 관점에서 보면 **하드웨어판 컴포넌트 테스트**다. 전체 자동차(실차)를 끌고 나오지 않고, 나머지 차량(물리 동역학·열역학·다른 ECU)은 PC가 가짜로 돌려주면서 **진짜 MCU 칩과 FreeRTOS·터치 LCD 한 개만 실제 하드웨어로 끼워 넣어 검증**하는 방식이다.

```mermaid
flowchart LR
    subgraph PC["PC (ecu-emulator)"]
        PLANT["50Hz Plant + Virtual ECUs"]
        WEB["Web Cockpit v2\n(http://127.0.0.1:8000)"]
        BRIDGE["SlcanHilBridge\n(Cluster / HIL Delegator / UDS Diag)"]
    end

    subgraph ESP["Waveshare ESP32-S3-Touch-LCD-4.3B (COM9)"]
        RXTX["USB-CDC slcan 115200 bps\n(g_tx_queue + Non-blocking RX)"]
        CORE["lib/hil_core (Pure C++17)\nslcan · PID/Fail-Safe · ISO-TP/UDS"]
        RTOS["FreeRTOS Core 0\n20Hz vTaskDelayUntil ECU Task"]
        LVGL["800x480 RGB LCD + GT911 Touch\nLVGL 8.4 3-Tab UI"]
    end

    WEB <--> PLANT
    PLANT <--> BRIDGE
    BRIDGE <-->|"slcan ASCII\n0x501~0x530, 0x7xx"| RXTX
    RXTX <--> CORE
    CORE <--> RTOS
    CORE <--> LVGL
```

- **대상 하드웨어**: Waveshare `ESP32-S3-Touch-LCD-4.3B`
  - MCU: `ESP32-S3-WROOM-1-N16R8` (LX7 듀얼 코어 240 MHz, 16 MB Flash, 8 MB OPI PSRAM)
  - 화면·터치: 4.3인치 800×480 RGB LCD + GT911 5점 정전식 터치 + CH422G I/O 익스팬더
  - 인터페이스: Native USB Serial/JTAG (`COM9`, `VID:PID=303A:1001`) → 별도 USB-CAN 어댑터 없이 USB 케이블 1개로 **Lawicel `slcan` (`t<3HEX><DLC><DATA>\r`, 115200 bps)** 양방향 통신

---

## 2. 단일 3-탭 통합 펌웨어 & 파일 충돌 0% 설계

기능마다 펌웨어를 매번 갈아 굽는 불편을 없애기 위해, 4.3인치 화면 상단에 LVGL 8.4 **`lv_tabview` 3개 탭**을 둔 단일 통합 펌웨어(`firmware/esp32_s3_hil/`)와 PC 측 `src/ecu_emulator/hil/` 패키지로 설계했다.

| 탭 / 일감 | PR | 역할 | 핵심 `slcan` CAN ID |
|---|---|---|---|
| **탭 1. Cluster & HVAC** (`SCRUM-480`) | PR #20 | PC→ESP32 속도·기어·EV SOC/DTE·실내/목표온도·`C1260` 경고등 표시 / ESP32 터치→PC 온도 ±0.5°C·기어 P/R/N/D·터널/빙판/고장초기화 전송 | `0x501`, `0x502`, `0x510` |
| **탭 2. HIL ECU** (`SCRUM-481`) | PR #21 | PC `VehicleSimulation(hil_ecu_mode="datc"\|"mdps")`가 내부 연산을 끄고 20 Hz 센서 송출 → ESP32 코어 0 **FreeRTOS `vTaskDelayUntil` 50 ms 태스크**가 DATC PID / MDPS Fail-Safe(`>5°` → `C1260`) 연산 후 회신 + 500 ms 워치독 + `lv_chart` 실시간 그래프 | `0x520`, `0x521` |
| **탭 3. UDS Scanner** (`SCRUM-482`) | PR #22 | 4.3인치 손바닥 정비기 — ECU 4종(`MDPS 0x7D4`, `EMS/VCU 0x7E0`, `DATC 0x7B3`, `CGW 0x7A0`) 선택, ISO-TP Single/Multi-Frame(17B 더미 VIN `KN000000000000001` 자동 Flow Control `0x30` 조립), `0x19`/`0x14`/`0x27`/`0x22` + 원클릭 고장 주입 | `0x530`, `0x7D4/7DC`, `0x7E0/7E8`, `0x7B3/7BB`, `0x7A0/7A8` |

### 하드웨어 독립 코어 분리 & 병렬 충돌 0% 기법
1. **순수 C++17 코어(`lib/hil_core/`) vs 보드 레이어(`src/`) 분리**:
   - `slcan_codec`, `hil_ecu_controller`, `uds_scanner_client`를 Arduino/LVGL 헤더 의존성 0%로 분리해, PC MinGW `g++` 호스트 단위 테스트 → Python `pytest` 통합 테스트 → `arduino-cli` ESP32-S3 크로스 컴파일의 3중 검증을 구축했다.
2. **Wave 1 → Wave 2 병렬 확장 훅**:
   - C++ 측은 `#if __has_include("ui_hil_ecu.h")` / `#if __has_include("ui_uds_scanner.h")` 매크로를, Python 측은 `SlcanHilBridge.register_frame_handler()`와 선택적 `import` 훅을 사용해 `SCRUM-481`과 `SCRUM-482`가 **파일 충돌 0건**으로 병렬 머지됐다.

---

## 3. 실기 굽기에서 잡은 핵심 트러블슈팅 2건

컴파일과 호스트 단위 테스트가 모두 통과해도, 실제 보드에 구워 시리얼 로그를 봐야만 잡히는 하드웨어 문제가 있다.

### 사례 A. 코어 3.3.13 고정 & `<Wire.h>` 충돌 원천 차단
- 선행 Waveshare 4.3B 프로젝트에서 실기 검증된 **`esp32:esp32@3.3.13`**(ESP-IDF #19070 RGB LCD 바운스 버퍼 흔들림 수정 버전)과 `ESP32_Display_Panel 1.0.0` + `lvgl 8.4` 캐시를 `scripts/esp32_build.py`가 자동 재사용하도록 구성했다.
- `ESP32_Display_Panel 1.0.0`이 내부적으로 ESP-IDF legacy I2C 드라이버를 설치하므로, 펌웨어 전체에서 `<Wire.h>`(신규 `driver_ng` 충돌로 부팅 패닉 유발)를 원천 배제하고, LVGL API는 `lvgl_port_lock()`/`lvgl_port_unlock()` 재귀 뮤텍스로, 시리얼 송신은 FreeRTOS `g_tx_queue`로 분리했다.

### 사례 B. 컴파일 PASS → 실기 부팅에서 잡은 `esp_panel_board_supported_conf.h` 누락
- Wave 1·2 머지 직후 통합 펌웨어를 처음 `COM9`에 구웠을 때, 컴파일(`604,250 bytes`)과 업로드는 모두 성공했지만 시리얼 부팅 로그에 아래 에러가 찍혔다:
  ```text
  [E][Panel][esp_panel_board.cpp:0055](init):
  No default board configuration detected.
  [E][Panel][esp_panel_board.cpp:0250](begin): Init failed
  ```
- **원인**: `ESP32_Display_Panel 1.0.0`은 스케치 디렉터리에 보드 선택 헤더(`esp_panel_board_supported_conf.h`)가 없으면 기본값이 "보드 미선택"으로 링크된다. 그 결과 `lvgl_port_init()`이 실패하면서 탭 초기화와 HIL 태스크 생성까지 건너뛰어졌다.
- **해결**: `firmware/esp32_s3_hil/esp_panel_board_supported_conf.h`에 공식 `BOARD_WAVESHARE_ESP32_S3_TOUCH_LCD_4_3_B` 설정 21줄을 추가하고 캐시를 비운 뒤 재업로드(`662,554 bytes`, Flash 21%)하자 즉시 실기 전체가 정상 기동됐다:
  ```text
  [I][Panel][esp_panel_board.cpp:0066](init): Initializing board (Waveshare:ESP32-S3-Touch-LCD-4.3-B)
  [I][Panel][esp_panel_board.cpp:0235](init): Board initialize success
  [I][Expander][esp_io_expander_ch422g.c:0075](esp_io_expander_new_i2c_ch422g): version: 0.1.0
  [I][Panel][esp_lcd_touch_gt911.c:0401](touch_gt911_read_cfg): TouchPad_ID:0x39,0x31,0x31
  [I][Panel][esp_lcd_touch_gt911.c:0402](touch_gt911_read_cfg): TouchPad_Config_Version:67
  [I][Panel][esp_panel_board.cpp:0463](begin): Board begin success
  [ecu-hil] ready (Waveshare 4.3B, 3-tab HIL)
  [verify] PASS: live ESP32-S3 FreeRTOS HIL responded (t5218...)
  ```
- PC에서 `0x501`(계기판)·`0x502`(공조)·`0x520`(DATC HIL 센서) `slcan` 프레임을 쏘자, **실제 ESP32-S3 FreeRTOS 20 Hz 제어 태스크가 PID를 연산해 `t5218...` (`HIL_ECU_ACTUATOR`) 프레임을 시리얼로 회신**하는 실기 폐루프 왕복까지 통과했다.

---

## 4. 바로 따라 해보는 실물 보드 체험 & "하나씩 깨뜨려 보기" 실습

### 4.1 웹 콕핏 + 4.3인치 실물 화면 동시 실행

1. **계기판 · 공조 · UDS 스캐너 동시 연동**:
   ```powershell
   uv run --extra phase1 --extra diagnostics --extra hil python -m ecu_emulator --profile hyundai_sdv_ev --web --slcan-port COM9
   ```
   - 브라우저(`http://127.0.0.1:8000`)에서 운전하면 책상 위 4.3인치 LCD 속도와 SOC/DTE가 같이 움직이고, 4.3인치 화면에서 공조 온도 `+/-`, 기어 `P/R/N/D`, 탭 3의 `SAS Mismatch (C1260)` · `Read DTC (0x19)` · `Unlock (0x27)`을 손가락으로 누르면 PC 웹 콕핏이 즉시 반응한다.
2. **실물 DATC PID ECU HIL 분리 모드**:
   ```powershell
   uv run --extra phase1 --extra diagnostics --extra hil python -m ecu_emulator --profile hyundai_sdv_ev --web --slcan-port COM9 --hil-ecu datc
   ```
   - PC 내부 DATC PID가 꺼지고, ESP32-S3 코어 0의 FreeRTOS 태스크가 직접 냉난방 출력을 계산해 PC 실내 온도를 수렴시킨다(탭 2에서 실시간 P/I/D 차트와 50 ms 주기 지터 확인).
3. **실물 MDPS Fail-Safe ECU HIL 분리 모드**:
   ```powershell
   uv run --extra phase1 --extra diagnostics --extra hil python -m ecu_emulator --profile hyundai_sdv_ev --web --slcan-port COM9 --hil-ecu mdps
   ```

### 4.2 내 것으로 만드는 3가지 "깨뜨려 보기" 실습

1. **500 ms 워치독 체감**: `--hil-ecu datc` 또는 `--hil-ecu mdps` 실행 중 보드의 **RESET 버튼을 누르거나 USB를 잠깐 뽑아** 본다 → 500 ms 뒤 PC `HilEcuDelegator`가 `hil_timeout` 안전 폴백(DATC 출력 0 W / MDPS `C1260` Limp-Home)으로 전환되는 걸 눈으로 확인한다.
2. **제어기 임계값 깨뜨리기**: `firmware/esp32_s3_hil/lib/hil_core/hil_ecu_controller.cpp`에서 MDPS 불일치 임계값(`5.0f`)이나 PID 안티와인드업 클램프를 바꿔 호스트 C++ 테스트(`test_hil_ecu_controller.cpp`)가 어떻게 깨지는지 본다.
3. **실물 스캐너에서 3회 잠금(`NRC 0x36`) 맞기**: `firmware/esp32_s3_hil/lib/hil_core/uds_scanner_client.cpp`의 `compute_security_key` 마스크(`0xA55A3CC3u`)를 1비트 바꿔 다시 구운 뒤(`python scripts/esp32_build.py --upload --port COM9`) 탭 3에서 `Unlock (0x27)`을 3번 눌러 보드의 UDS 콘솔에 `NRC 0x36 EXCEEDED_ATTEMPTS`가 뜨는 걸 체험한다.

---

## 5. 검증 결과 요약

- **구현 및 머지**: `SCRUM-480`(PR #20) · `SCRUM-481`(PR #21) · `SCRUM-482`(PR #22) 전부 AGY Gemini Flash 주니어(`--junior gemini`) + Qwen 검토로 완주 (DeepSeek `$0.00`, Qwen 합계 `$0.138`).
- **통합 검증**: Python HIL 통합 테스트 **11/11 PASSED**, ESP32-S3 `COM9` 실기 업로드(`662,554 B`) · `CH422G`/`GT911` 초기화 · FreeRTOS 20 Hz `t5218` 폐루프 응답 **PASS**.
