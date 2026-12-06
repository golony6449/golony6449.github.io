# 11장 `isCharging()`이 거짓말을 한 날: 불리언 API와 비트 마스킹

4장에서 그래프 제목 한 줄로 찾은 구멍, 10장 마지막 상태 줄에 다시 찍힌 `bat=100 chg=0 mode=NORMAL`을 이 장에서 막는다. 작은 버그처럼 보였지만, 라이브러리를 세 겹 벗겨 전원 칩의 레지스터 1바이트까지 내려가 봤다. 그리고 안전장치의 원칙 하나를 얻었다. **모르면 막는다.**

## 11.1 무엇이 위험한가

> "372 먼저 할까? 이 단계는 크게 알아볼거 없지 않아?"

```text
t=14420 mode=NORMAL ax=-0.003 ay=0.876 az=0.479 ... tilt=-61.34 bat=100 chg=0 motor=ok ...
```

USB가 꽂혀 책상 위에 놓여 있는데, 배터리가 100%가 되자 `chg=0` → `mode=NORMAL` → 모터 허용이 됐다. 지금은 모터에 늘 속도 0만 보내니 괜찮다. 하지만 모터를 돌리기 시작하면 **책상 위에서 충전하다가 완충되는 순간 바퀴가 돌아 케이블을 감고 떨어지는** 사고가 된다.

## 11.2 소스를 열면 1분

M5Unified의 전원 코드를 열어 보니 원인이 한눈에 보였다(**실측**, 소스 확인).

```cpp
// M5Unified Power_Class.inl (IP5306 판정)
bool flag;
if (!Ip5306.getBatteryCharge(&flag)) { return charge_state_t::io_error; }
if (!flag)                           { return charge_state_t::disabled; }
if (!Ip5306.readChargeActive(&flag)) { return charge_state_t::io_error; }
if (!flag)                           { return charge_state_t::not_charging; }
if (!Ip5306.readChargeFull(&flag))   { return charge_state_t::io_error; }
return flag ? charge_state_t::full : charge_state_t::charging;
```

```cpp
bool Power_Class::isCharging(void) {
  return charge_states_any_charging.contains(getChargeState());
}
```

`getChargeState()`는 상태를 정확히 나눠 주고 있었다.

| 상황 | 상태 |
|---|---|
| USB 꽂힘 + 충전 중 | `charging` |
| **USB 꽂힘 + 만충** | **`full`** |
| USB 뽑힘 | `not_charging` |
| 충전 기능 꺼짐 | `disabled` |
| I2C 읽기 오류 등 | `io_error`, `undetermined` |

그런데 우리가 쓰던 `isCharging()`은 `charging`일 때만 `true`이고 **`full`일 때는 `false`**다. "지금 전류를 밀어 넣고 있진 않다"는 뜻으로는 틀린 답이 아니다. 문제는 질문이었다. 우리가 알고 싶은 것은 **"충전 중인가?"가 아니라 "USB 선이 꽂혀 있는가?"**였다.

> **웹 개발자 시선** — 결제 상태가 `PENDING / IN_PROGRESS / COMPLETED / FAILED` 네 가지인데, 불리언 헬퍼 `isInProgress()`만 보고 `COMPLETED`를 놓치는 버그다. 열거형을 불리언으로 뭉개면 정보가 사라진다. 질문이 잘못되면 API는 정직하게 틀린 안전 판정을 내린다.

## 11.3 래퍼 안에서는 무엇을 읽나

> "아까 충전중이랑 충전됨 신호를 읽었잖아. 이건 m5stack 모듈이 래핑해놔서 불리언으로 쓸수있는거지?
>
> 래퍼 안에서는 어떻게 값을 읽어?"

전원 칩(IP5306, I2C `0x75`)은 `true`/`false`를 보내지 않는다. 칩 안에 번호가 붙은 1바이트짜리 서랍(**레지스터**)들이 있고, 라이브러리가 그것을 세 겹으로 감싼다.

```text
우리 코드:   M5.Power.getChargeState()          → charge_state_t::full
   ↓ (1겹)  Power_Class                         → 칩 종류(IP5306 등) 차이를 숨김
   ↓ (2겹)  Ip5306.readChargeActive / Full()    → 1바이트 읽고 & 0x08 → bool
하드웨어:    I2C 0x75 칩의 0x70·0x71번지 레지스터 → 8비트 숫자 1바이트
```

맨 아래 코드다(**실측**).

```cpp
bool IP5306_Class::readChargeActive(bool* active) {
  uint8_t val = 0;
  if (!readRegister(0x70, &val, 1)) return false;  // 0x70번지 1바이트 읽기
  *active = (val & 0x08) != 0;                     // 3번 비트만 뽑기
  return true;
}

bool IP5306_Class::readChargeFull(bool* full) {
  uint8_t val = 0;
  if (!readRegister(0x71, &val, 1)) return false;  // 0x71번지 1바이트 읽기
  *full = (val & 0x08) != 0;                       // 3번 비트만 뽑기
  return true;
}
```

`val & 0x08`을 눈으로 따라가 보자. `0x70`에서 읽은 1바이트가 `0b0000_1010`이었다고 하자. 궁금한 것은 오른쪽에서 네 번째(0부터 세어 3번) 비트 하나뿐이다.

```text
  val   = 0 0 0 0 1 0 1 0
& 0x08  = 0 0 0 0 1 0 0 0   (3번 비트만 1인 마스크)
─────────────────────────
  결과   = 0 0 0 0 1 0 0 0   → 0이 아님 → true (USB 전원 들어옴)
```

USB를 뽑아 3번 비트가 0이 되면 결과도 0, `false`다.

| 레지스터 | 쓰는 비트 | 연산 | 뜻 |
|---|---|---|---|
| `0x00` | bit 4 | `& 0x10` | 충전 기능 켜짐 |
| `0x70` | bit 3 | `& 0x08` | **외부 전원(USB) 활성** |
| `0x71` | bit 3 | `& 0x08` | **만충 완료** |
| `0x78` | bit 7..4 | `>> 4` | 배터리 잔량 LED 4칸 패턴 |

> **감탄 노트** — 첫날(2장)의 "75%는 하드코딩이야?"의 진짜 답이 여기 있었다. `0x78` 레지스터는 전압을 재는 것이 아니라 **보조배터리 LED 4개 중 몇 개가 켜졌는지**를 알려 준다. 그래서 25% 단위다.

> **웹 개발자 시선** — IP5306은 작은 REST API 서버, 레지스터 번호는 엔드포인트, 1바이트 안의 비트는 권한 비트플래그(`READ | WRITE | ADMIN`)다. M5Unified는 그 비트플래그를 받아 깔끔한 `enum`으로 파싱해 주는 SDK 클라이언트다.

## 11.4 모르면 막는다

> "고고"

이 일은 모터·전원 안전장치 코드라 DeepSeek이 아니라 **시니어 서브에이전트**(Antigravity)가 구현했다. 4장의 원칙대로 안전 핵심 경로는 따로 다룬다. Qwen 검토 1회차 통과, 지적 0건이었다($0.0101, **실측**).

설계의 핵심은 USB 상태를 열거형(`UsbPowerState`)으로 받고, **오직 `Disconnected`일 때만 모터를 허용**하는 것이다. I2C 읽기 오류처럼 상태를 알 수 없는 `Unknown`도 막는다.

| B 버튼(유선) | USB 상태 | 모드 | 모터 | 화면 |
|---|---|---|---|---|
| 켜짐 | (무관) | 유선 | **정지** | 센서 화면 + 유선 표시 |
| 꺼짐 | 충전 중 | 충전 | **정지** | 충전 화면 + `CHARGING` |
| 꺼짐 | **만충** | **충전** | **정지** | 충전 화면 + **`CHARGED (USB)`** |
| 꺼짐 | **알 수 없음** | **충전** | **정지** | 충전 화면 + `USB UNKNOWN` |
| 꺼짐 | 뽑힘 | 일반 | 허용 | 센서 화면 |

허용 목록(allowlist)이다. "위험한 상태를 나열해서 막는" 대신 "안전하다고 확실한 상태 하나만 허용"한다. 새로운 상태가 생기거나 칩이 이상한 값을 줘도 기본은 막힘이다.

레포 `CLAUDE.md`의 규칙 문구도 고쳤다. "충전 중에는 충전 모드"에서 **"USB 전원이 연결되어 있으면(충전 중·만충·상태 불명 포함) 모터를 막고 충전 화면"**으로.

> **웹 개발자 시선** — 방화벽의 기본 거부(default deny), 인증 미들웨어의 "토큰을 검증할 수 없으면 401"과 같다. 인증 서버가 응답하지 않는다고 통과시키지 않는다.

## 11.5 확인과 M5Stack Fire의 개성

```text
usb_power: full (raw=3) motors_allowed=0
jitter: n=200 min_us=5000 avg_us=5000 max_us=5000 over=0 screen=1
t=11431 mode=CHARGING ... bat=100 chg=1 motor=ok gyro=-0.20 cal=measured filt=-62.29
```

USB 꽂힘 + 만충에서 `motors_allowed=0`, `mode=CHARGING`, `chg=1`(**실측**). 10장의 제어 주기도 그대로였다. 필자가 기기로 세 가지를 확인했다.

> "1. USB 꽂힌 지금 화면: 큰 배터리 + CHARGED (USB) + motor: stopped가 보이는지 응
> 2. 응
> 3. 응. 근데 뽑으면 재부팅 되고 그 후에 너가 말한 동작대로 움직여."

USB를 뽑는 순간 보드가 한 번 재부팅된 뒤 일반 화면으로 들어왔다(**실측**). 전원 경로가 USB 5V에서 배터리 승압으로 갈아타는 순간의 전압 강하, 또는 USB 시리얼 칩의 리셋 신호 흔들림이 후보다(**추정**). 1장의 "오 꺼졌어"와도 이어지는 이야기일지 모른다.

안전 관점에서는 오히려 장점이다. USB를 뽑으면 재부팅 → 4초 자이로 보정 → 배터리만으로 깨끗하게 출발한다. 다시 꽂으면 재부팅 없이 바로 `CHARGED (USB)`로 넘어가 모터를 막는다. 이로써 모터 단계의 안전 선행 조건이 미리 풀렸다.

## 알게 된 점

- 이름이 비슷한 두 상태(충전 중, USB 연결)를 섞으면 안전 규칙에 구멍이 난다.
- 열거형을 불리언으로 뭉개지 않는다. 필요한 질문에 맞는 값을 직접 본다.
- 라이브러리 아래에는 레지스터 1바이트와 비트 마스크가 있다. 한 번 내려가 보면 다른 의문(25% 단위)도 같이 풀린다.
- 안전장치는 허용 목록으로. 안전하다고 확실한 상태 하나만 허용하고, 모르면 막는다.
