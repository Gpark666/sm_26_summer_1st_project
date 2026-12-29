# 프론트 / 백엔드 / AI 로컬 통합

`integration/ai-mvp`에서 로컬 통합한 뒤 진단 기능을 제거하고 `ai-dev`로 정리했습니다.
프론트/백엔드 통합 원본: origin/front-end `13e1730`.
기존 AI 서버 파일 및 로컬 데이터는 유지했습니다.

## 연결 경로

```text
카메라 → 백엔드 영상 트랙 → WebRTC → 프론트 video
                  └→ JPEG /detect → AI 서버(router → services → app)
                  ← 클래스 / 좌표 / 신뢰도
프론트 → 인증된 GET /video/cameras/{id}/detections → 최신 결과 SVG 표시
```

- 백엔드는 기본 2 FPS로 분석하며 카메라당 진행 중 AI 요청을 최대 하나만 유지합니다.
- AI 응답을 기다리느라 영상 전송을 멈추지 않습니다. AI 실패는 unavailable로 반환합니다.
- 프론트는 재생 중인 카메라의 결과만 500ms 간격으로 조회합니다.
- 5초 이상 오래된 결과는 표시하지 않습니다. 박스는 원본 좌표와 contain 비율로 표시합니다.
- 결과는 최신 한 건을 메모리에 보관하며 이력/아카이빙은 구현하지 않았습니다.
- 프론트는 기존 객체명·사각형 박스를 표시하며 신뢰도 수치는 화면에서만 숨깁니다.
  신뢰도는 API 응답에 유지합니다. 추적 ID·이동 궤적·보간은 사용하지 않습니다.
- 정상 탐지 요청·결과 조회·세션 확인·OPTIONS 액세스 로그는 숨기고 오류는 유지합니다.
  세션 검증 성공은 DEBUG로, httpx는 WARNING으로 조정했습니다.
  전체 HTTP 액세스 로그가 필요하면 VERBOSE_HTTP_LOGS=1로 실행합니다.
- 이 MVP는 실시간 최신 결과 오버레이이며 WebRTC 표시 프레임과 정확히 동기화하지 않습니다.
- 현재 USB 장치를 연결마다 여는 백엔드 구조는 그대로입니다. 여러 창/클라이언트의
  동일 카메라 동시 연결은 별도 검증 및 공유 캡처 구조 개선이 필요합니다.

## 개발용 실행

Python 3.12, Node 24를 사용합니다. 저장소 루트에서 다음 의존성을 준비합니다.
AI-server 전용 가상환경은 이미 생성되어 있습니다.

```powershell
AI-server/.venv/Scripts/python.exe -m pip install -r AI-server/requirements.txt
AI-server/.venv/Scripts/python.exe -m pip install SQLAlchemy PyMySQL
npm --prefix front-end ci --ignore-scripts
```

--ignore-scripts는 웹 개발 검증용이며 Electron 배포본은 별도 의존성 준비가 필요합니다.
현재 lockfile에서 Windows Rolldown 바인딩 설치가 누락되면 front-end에서 다음을 실행합니다.
package.json/lockfile을 바꾸지 않는 로컬 보완입니다.

```powershell
New-Item -ItemType Directory -Force ../.local | Out-Null
npm pack @rolldown/binding-win32-x64-msvc@1.2.16 --pack-destination ../.local
New-Item -ItemType Directory -Force node_modules/@rolldown/binding-win32-x64-msvc | Out-Null
tar -xzf ../.local/rolldown-binding-win32-x64-msvc-1.2.16.tgz -C node_modules/@rolldown/binding-win32-x64-msvc --strip-components=1
```

터미널 1: AI 서버 (저장소 루트)

```powershell
$env:AI_MODEL = "$PWD/AI-server/models/yolo11n.pt"
AI-server/.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir AI-server --host 127.0.0.1 --port 8001
```

터미널 2: 백엔드 (저장소 루트)

```powershell
New-Item -ItemType Directory -Force .local | Out-Null
$env:DATABASE_URL = "sqlite:///" + "$PWD/.local/accounts.sqlite3".Replace('\', '/')
$env:CCTV_CAMERA_FILE = "$PWD/.local/cameras.json"
$env:AUTH_USERNAME = "개발 계정명"
$env:AUTH_PASSWORD = "직접 설정한 개발 비밀번호"
$env:AI_SERVER_URL = "http://127.0.0.1:8001"
$env:AI_DETECTION_FPS = "2"
AI-server/.venv/Scripts/python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

SQLite와 .local/cameras.json은 개발 전용입니다. 기존 카메라 설정과 사용자 DB를 덮어쓰지 않습니다.
계정이 이미 존재하면 환경변수로 비밀번호를 변경하지 않습니다.

터미널 3: 웹 프론트 (Node 24, front-end 폴더)

```powershell
npm run dev -- --host 127.0.0.1
```

로그인 후 USB 카메라가 목록에 없으면, 같은 계정의 토큰으로 POST /video/cameras/scan을 호출합니다.
네트워크 카메라는 POST /video/cameras로 등록합니다. 현재 프론트 서버 모드의 등록 폼은
원본 구현대로 미연동 상태이므로 API를 이용해야 합니다.
관제 화면에서 재생을 시작하면 백엔드가 AI에 프레임을 보내고 박스가 표시됩니다.

## 인증과 범위

프론트 → 백엔드 목록/등록/영상/탐지 결과 조회는 기존 DB 세션 토큰으로 보호합니다.
백엔드 → AI는 이번 로컬 통합에서 루프백 HTTP를 사용하며 별도 서비스 인증은 미구현입니다.
외부 서버 간 배포 전에 서비스 인증과 TLS 설정이 필요합니다.

## 검증 명령

```powershell
AI-server/.venv/Scripts/python.exe -m unittest discover -s backend/tests -v
```

실제 YOLO 가중치와 WILDTRACK 영상이 있으면 영상 트랙 → JPEG → AI API → 인증된
탐지 결과 조회 → 로그아웃 후 401 흐름을 ASGI로 검증합니다(실제 네트워크/물리 카메라는 아님).
AI 단위 테스트는 AI-server에서 `.venv/Scripts/python.exe -m unittest discover -s tests -v`로 실행합니다.
프론트는 Node 24에서 npm run build, npm test를 실행합니다.

확인 결과: 백엔드/통합 테스트 4개, AI 테스트 5개, 프론트 테스트 48개 통과.
Node 24 타입 검사 및 프로덕션 빌드 통과.
기존 backend-test의 front-end/index.html에 남아 있던 과거 충돌 표시/테스트 화면은
최신 React 진입 HTML 기준으로 정리했습니다.
물리 카메라를 연결한 브라우저 시각화, Electron 패키징 및 다중 클라이언트는 미검증입니다.

## 비활성 카메라 관련 피드백

USB 카메라 한 대와 AI 분석은 정상이며, 송출하지 않는 휴대폰 카메라가 함께 연결된
조건에서 영상 지연이 관측되었습니다. 해당 휴대폰 연결을 해제하면 개선됐습니다.
설정 화면 왕복에 따른 재연결 뒤에도 일시적으로 개선됐습니다.
진단용 통계 수집·화면·API는 담당자에게 이관하기 위해 제거했습니다.

백엔드 담당자는 응답 없는 장치의 열기/읽기 대기와 이벤트 루프 차단 여부를 확인하고,
장치별 연결 제한 시간·실패 처리·자원 해제·정상 스트림과의 격리를 검토해주세요.
프론트 담당자는 장치 연결/프레임 수신 실패를 정상 재생과 구분해 표시하고,
화면 이동·재시도 시 이전 연결이 남지 않는지 확인해주세요.
오류 장치가 있어도 정상 USB 영상과 AI 분석이 유지되는 것을 완료 기준으로 합니다.
정확한 병목 지점은 아직 확정하지 않았으며 하드웨어 성능 부족으로 단정하지 않습니다.
