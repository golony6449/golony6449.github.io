# 부록 C. 참고 자료

본문에서 **문헌 기반**으로 표시한 내용의 출처와, 실측 기록이 있는 곳이다.

## 프로젝트

- 원본 레포(펌웨어, 그래프 도구, 공장 펌웨어 백업): <https://github.com/golony6449/balancing-robot-v1>
- 집필 노트: 원본 레포의 `docs/journal/`
- 실측 기록(시리얼 원문, 홈서버 CSV·SSE 로그): 원본 레포의 `docs/journal/data/`
- 공장 펌웨어 백업과 복원 방법: 원본 레포의 `backup/`

## 공장 펌웨어와 하드웨어 문서(3장, 16장)

- M5Stack, M5Bala2(공장 펌웨어, MIT): <https://github.com/m5stack/M5Bala2>
- M5Stack, M5Stack 라이브러리의 BALA2 예제: <https://github.com/m5stack/M5Stack/tree/master/examples/Modules/BALA2>
- M5Stack, Bala2 문서(모터 속도 레지스터 범위 −1023~1023): <https://docs.m5stack.com/en/app/bala2_fire>

## 라이브러리와 테스트

- M5Stack, M5Unified(이 책은 0.3.0): <https://github.com/m5stack/M5Unified>
  - 전원 상태 판정(`Power_Class`), IP5306 레지스터 읽기(`IP5306_Class`, 11장)
  - IMU 축 순서 변경 함수(`IMU_Class`, 5장)
- M5Stack, M5GFX(캔버스, 한글 폰트 `efontKR`, I2C 내부 뮤텍스, 2·7·10장): <https://github.com/m5stack/M5GFX>
- ThrowTheSwitch, Unity(PlatformIO `native` PC 단위 테스트 프레임워크, 17~20장): <https://github.com/ThrowTheSwitch/Unity>

## 도구

- Espressif, esptool: <https://github.com/espressif/esptool>
- PlatformIO: <https://platformio.org/>
- uv(`uvx`): <https://docs.astral.sh/uv/>

## ESP32와 FreeRTOS

- Espressif, ESP-IDF 파티션 표: <https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-guides/partition-tables.html>
- Espressif, ESP-IDF FreeRTOS(코어 고정 태스크, 틱): <https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/system/freertos.html>
- Espressif, ESP-IDF NVS 및 SPI 플래시 캐시 비활성화(19장): <https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/storage/nvs_flash.html>
- FreeRTOS 공식 문서(`vTaskDelayUntil`, 뮤텍스와 우선순위 상속): <https://www.freertos.org/>
- Espressif, Arduino ESP32 Wi-Fi API: <https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html>

## 웹·저장·보안 규격(15장, 18장, 19장)

- WHATWG, Server-Sent Events(`EventSource`, `text/event-stream`): <https://html.spec.whatwg.org/multipage/server-sent-events.html>
- SQLite, Write-Ahead Logging(WAL): <https://www.sqlite.org/wal.html>
- NIST, FIPS 180-4 (Secure Hash Standard, SHA-256): <https://csrc.nist.gov/pubs/fips/180-4/upd1/final>
- IETF, RFC 2104 (HMAC: Keyed-Hashing for Message Authentication): <https://datatracker.ietf.org/doc/html/rfc2104>
- IETF, RFC 4231 (Identifiers and Test Vectors for HMAC-SHA-224/256/384/512): <https://datatracker.ietf.org/doc/html/rfc4231>

## 이 사이트의 앞선 책

- 『웹 개발자를 위한 임베디드 입문』: <https://golony6449.github.io/embedded/>
- 『웹 개발자의 ESP32 도전기』: <https://golony6449.github.io/esp32/>
- 『보일러는 없었다: 웹 개발자의 SmartThings 온도조절기 제작기』: <https://golony6449.github.io/thermostat/>
