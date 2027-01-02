# LOOP (비공식 QUADRO 제어판) 0.4.2

비공식 프로그램입니다. 사용 중 생긴 문제는 책임지지 않습니다. 처음에는 펌프가 없는 팬 하나로만 저장해 보세요.

## 처음 실행
1. aquasuite를 닫고 `Aquacomputer Service`를 중지합니다 (작업 관리자 > 서비스). 실행 중이면 LOOP는 읽기만 합니다.
2. `LOOP-Setup.exe`를 설치합니다. 서명이 없어 Windows가 경고할 수 있습니다.
3. 펌프가 꽂힌 단자를 고릅니다.
4. 냉각 > 부팅할 때에서 "팬 전체 조용하게"를 누르고 Quadro에 저장합니다.
5. 센서 화면에서 "모든 센서 켜기"를 누르고 Windows 권한 창에서 허용합니다. 다른 프로그램은 필요 없습니다.
6. 냉각 화면의 기준 온도에서 원하는 CPU·GPU 온도를 바로 고르고 저장합니다. 처음 저장할 때만 팬 하나가 15초쯤 스스로 확인 동작을 합니다.

센서 도우미는 `C:\Program Files\LOOP Sensor`에 설치되고 작업 스케줄러의 `LOOP Sensor`로 실행됩니다. LOOP를 지우기 전에 설정에서 끄세요.

문제가 생기면 설정 > 설정 백업의 맨 아래 항목으로 되돌리거나 aquasuite에서 다시 저장하세요.

## 키보드 (독거미 M75)
M75 커스텀 펌웨어(SMK 기반)가 들어 있는 키보드를 유선으로 연결하면 키보드 탭에서 설정합니다. 순정 펌웨어는 지원하지 않습니다.

- 키 배열: 그림에서 키를 누르고 새 기능을 고르면 바로 키보드 안에 저장됩니다.
- 조명: 효과, 색, 밝기, 속도, 절전 시간.
- 앱 연동: 게임이 켜지면 조명을 바꾸고 끄면 원래대로 돌립니다. PC 온도나 LOOP 알림에도 맞출 수 있습니다. LOOP가 켜져 있을 때만 됩니다.
- 매크로: 바꾸기 전에 Esc와 Enter를 5초 동안 같이 눌러 잠금을 풉니다.

vial.rocks나 SignalRGB와 동시에 켜 두면 서로 방해할 수 있으니 하나만 쓰세요.

## 마우스 (VXE R1 SE, SE+, SE+ Silent)
2.4GHz 수신기나 케이블로 연결하면 마우스 탭에서 설정합니다. ATK HUB는 필요 없고, 마우스 펌웨어는 바꾸지 않습니다. 블루투스로는 설정할 수 없습니다.

- 감도: DPI 8단계와 단계별 표시등 색. 버튼: 여섯 개 버튼에 마우스, 키보드, 미디어, 연타, 매크로 기능.
- 성능: 폴링레이트, 디바운스, LOD, 모션 싱크, 직선 보정, 리플 제어, 센서 성능, 절전, Windows 포인터 가속과 속도.
- 앱 연동: 프로그램이 켜지면 DPI와 폴링레이트를 바꾸고 꺼지면 되돌립니다. 측정: 실제 폴링레이트와 이중 클릭.
- 처음 연결할 때 읽은 설정을 LOOP 폴더의 `mouse`에 남기고, 쓴 값은 다시 읽어 확인합니다.

## 글꼴
제목과 큰 숫자는 스스로넷 설립체(establish Retrosans)로 보입니다. 꾸미기 > 제목 글꼴 > 글꼴 파일에서 가지고 있는 OTF, TTF, WOFF2 파일을 고르면 제목과 큰 숫자에 적용됩니다. 파일은 `%APPDATA%/LOOP`에만 복사됩니다.

## 업데이트
새 버전이 나오면 LOOP 위쪽에 업데이트 버튼이 뜹니다. 누르면 받아서 설치하고 다시 켜집니다.

릴리스하려면 `package.json`의 `version`을 올려 `main`에 올리면 됩니다. GitHub Actions가 설치 파일을 만들어 올립니다.

## 개발
    npm install
    npm run sim     # 장치 없이 가상 Quadro로 실행
    npm test        # 핵심 로직 테스트
    npm start       # 실제 장치로 실행
    npm run dist    # Windows 설치 파일 (Windows에서 실행)

- `main/protocol.js` 바이트 해석과 기록 / `main/device.js` USB / `main/service.js` 전송, 저장, 알림, 자동 전환
- `art/` 팬과 마우스 그림을 만드는 Blender 스크립트 (`pip install bpy` 뒤 `msdf.py`, `fan.py`, `mouse.py`, `pack.py` 순서), 결과는 `renderer/art`
- `main/mouse.js` VXE R1 SE 통신 / `renderer/mouse.js` 마우스 화면
- `main/keyboard.js` M75 통신과 앱 연동 조명 / `renderer/keyboard.js` 키보드 화면 / `renderer/m75fx.js` 펌웨어와 같은 조명 계산
- `renderer/` 화면. 설정과 백업은 `%APPDATA%/LOOP`에 있습니다.

프로토콜 정보: OpenAqua 문서(Apache-2.0), Linux aquacomputer_d5next 문서. 센서: LibreHardwareMonitorLib 0.9.6 (MPL-2.0), PawnIO. 글꼴: Pretendard, Chakra Petch, 그리고 Black Han Sans와 Krona One을 고쳐 만든 Loop Wide, Loop Num (모두 OFL). 제목 글꼴: 스스로넷 설립체(establish Retrosans), 원본 그대로 사용.
