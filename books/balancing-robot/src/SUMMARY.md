# Summary

[서문](introduction.md)

# 1부. 로봇이 왔다

- [1장 굽기 전에 백업부터: 로봇이 도착한 날](01-backup.md)
- [2장 켜 두면 바퀴가 돈다: 첫 펌웨어는 아무것도 하지 않는다](02-charge-only.md)
- [3장 고쳐 쓸까, 전부 만들까](03-build-it-all.md)
- [4장 AI 팀으로 일하기: 일감 그래프, 굽기 담당, 그래프 도구](04-ai-team.md)

# 2부. 기울기를 읽다

- [5장 중력은 길이 1짜리 화살표다: 가속도로 기울기 구하기](05-tilt.md)
- [6장 속도계로 주행거리계 만들기: 자이로 적분과 드리프트](06-drift.md)
- [7장 센서의 버릇을 재는 3초: 자이로 보정과 통계](07-calibration.md)

# 3부. 두 센서를 섞다

- [8장 등대를 2%만 믿는다: 상보 필터](08-complementary-filter.md)
- [9장 0.90, 0.98, 0.995를 한 줄에: 계수를 그래프로 고르다](09-alpha.md)

# 4부. 넘어지지 않는 구조

- [10장 크래시 없이 조용히 틀린다: 실시간 태스크와 뮤텍스](10-rtos.md)
- [11장 isCharging()이 거짓말을 한 날: 불리언 API와 비트 마스킹](11-is-charging.md)

# 5부. 홈서버로 흘려보내기

- [12장 버릴 줄 아는 큐: Wi-Fi 스트리밍 설계](12-streaming-design.md)
- [13장 펌웨어보다 주변에서 더 걸렸다: UDP 스트리밍 실기 확인](13-udp-on-device.md)
- [14장 1ms의 행방: 지터를 쫓다 하이젠버그를 만나다](14-heisenbug.md)
- [15장 그래프 화면을 붙이다: SSE, 받는 쪽과 보는 쪽 나누기](15-dashboard-sse.md)

# 6부. 바퀴가 돌고, 멈추고, 버티다

- [16장 바퀴를 처음 돌리다: 데드맨 스위치와 두 개의 "앞"](16-motor-direction.md)
- [17장 멈추는 법부터: 안전 게이트, 래치, 그리고 핸드오프](17-safety-gate.md)
- [18장 서명 있는 패킷과 한밤중의 429: HMAC-SHA256과 배포의 함정](18-hmac-and-quota.md)
- [19장 다시 굽지 않고 바꾸기: 양방향 무선 PID 통로](19-pid-channel.md)
- [20장 "근데 PID가 뭐야?": 각도 제어기와 200Hz 루프](20-angle-pid.md)
- [21장 처음 혼자 선 날: 데드존, -133 deg/s의 함정, 그리고 152초](21-first-stand.md)

# 7부. 밀어도 멈추고, 제자리에 서다

- [22장 바퀴 속도를 재다: 양자화 계단 잡음과 EMA 필터](22-wheel-speed.md)
- [23장 급가속으로 반대로 눕는다: 캐스케이드 제어와 속도 루프](23-cascade-control.md)
- [24장 50의 진동에서 4분 27초까지: 속도 루프 바닥 튜닝](24-tuning-4min.md)

---

- [부록 A. 용어집](appendix-a-glossary.md)
- [부록 B. 질문 노트와 감탄 노트](appendix-b-notes.md)
- [부록 C. 참고 자료](appendix-c-references.md)
