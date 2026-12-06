# 부록 C. 참고 자료

본문에서 **문헌 기반**으로 표시한 내용의 출처와, 실측 기록이 있는 곳이다.

## 프로젝트

- 원본 레포(펌웨어, 그래프 도구, 공장 펌웨어 백업): <https://github.com/golony6449/balancing-robot-v1>
- 집필 노트: 원본 레포의 `docs/journal/`
- 실측 기록(시리얼 원문): 원본 레포의 `docs/journal/data/`
- 공장 펌웨어 백업과 복원 방법: 원본 레포의 `backup/`

## 공장 펌웨어 소스(3장)

- M5Stack, M5Bala2(공장 펌웨어, MIT): <https://github.com/m5stack/M5Bala2>
- M5Stack, M5Stack 라이브러리의 BALA2 예제: <https://github.com/m5stack/M5Stack/tree/master/examples/Modules/BALA2>

## 라이브러리

- M5Stack, M5Unified(이 책은 0.3.0): <https://github.com/m5stack/M5Unified>
  - 전원 상태 판정(`Power_Class`), IP5306 레지스터 읽기(`IP5306_Class`, 11장)
  - IMU 축 순서 변경 함수(`IMU_Class`, 5장)
- M5Stack, M5GFX(캔버스, 한글 폰트 `efontKR`, I2C 내부 뮤텍스, 2·7·10장): <https://github.com/m5stack/M5GFX>

## 도구

- Espressif, esptool: <https://github.com/espressif/esptool>
- PlatformIO: <https://platformio.org/>
- uv(`uvx`): <https://docs.astral.sh/uv/>

## ESP32와 FreeRTOS

- Espressif, ESP-IDF 파티션 표: <https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-guides/partition-tables.html>
- Espressif, ESP-IDF FreeRTOS(코어 고정 태스크, 틱): <https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/system/freertos.html>
- FreeRTOS 공식 문서(`vTaskDelayUntil`, 뮤텍스와 우선순위 상속): <https://www.freertos.org/>
- Espressif, Arduino ESP32 Wi-Fi API: <https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html>

## 이 사이트의 앞선 책

- 『웹 개발자를 위한 임베디드 입문』: <https://golony6449.github.io/embedded/>
- 『웹 개발자의 ESP32 도전기』: <https://golony6449.github.io/esp32/>
- 『보일러는 없었다: 웹 개발자의 SmartThings 온도조절기 제작기』: <https://golony6449.github.io/thermostat/>
