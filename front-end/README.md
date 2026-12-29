# CCTV 접근성 AI 프런트엔드

```text
src/
  App.tsx              앱 진입 컴포넌트
  app/layout/          화면 레이아웃과 사이드바
  app/screen/          라우트별 화면
  router/              화면 경로와 라우트
    loader/            실행 모드별 카메라 데이터 공급자 선택
  hook/                화면 상태, 사용자 동작, 비동기 요청 관리
  types/api/           카메라 데이터 및 Electron 세션 타입
  component/           화면 간 공유하는 UI
  features/services/   카메라 목록·등록, 확대, 라이브 배치, 설정, 재생 서비스와 테스트
  styles/              공통 및 화면별 CSS
  assets/              아이콘과 이미지
```

`front-end` 폴더에서 실행합니다.

| 명령 | 용도 |
| --- | --- |
| `npm run desktop` | 로컬 백엔드와 연결하는 Electron 앱 |
| `npm run desktop:demo` | 예시 카메라로 실행하는 Electron 앱 |
| `npm run dev` | 브라우저 개발 서버 |
| `npm test` | 기능별 단위 테스트 |
| `npm run build` | TypeScript 검사 및 웹 빌드 |
| `npm run lint` | 정적 분석 |

### 관리자 로그인과 관제 화면 접근

- 내장 서버를 처음 실행하면 `admin` 비밀번호를 설정합니다. 인증에 성공하면 라이브 관제 화면에서 등록된 카메라 영상을 연결합니다.
- **아이디 저장**은 다음 로그인 화면에 아이디를 채웁니다. **자동 로그인**은 Electron이 암호화해 저장한 세션 토큰을 서버에서 확인한 뒤 관제 화면을 엽니다.
- 30분간 입력이 없으면 영상과 세션을 유지하며 대기 상태를 표시합니다.
- **로그아웃**을 누르면 로그인 화면으로 돌아가고 자동 로그인이 해제됩니다. 저장한 아이디는 유지됩니다.

### 서버 PC와 사용자 PC를 따로 사용하는 경우

서버 PC에서 카메라를 연결하고 백엔드 인증 환경 변수를 설정한 뒤,
프로젝트 루트에서 다음 명령을 실행합니다 (Windows Git Bash 기준).

```bash
./.venv/Scripts/python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

사용자 PC에서 서버의 상태 페이지에 접속해 응답을 확인합니다. Electron은
시작할 때 Windows 사용자 환경 변수 `CCTV_SERVER_URL`을 읽습니다. 같은 LAN에서
예를 들어 서버 주소가 `192.168.1.20`이면 아래 명령을 사용자 PC에서 한 번 실행합니다.

```powershell
setx CCTV_SERVER_URL "http://192.168.1.20:8000"
```

앱을 완전히 종료한 뒤 다시 실행합니다. 저장된 로그인은 서버 주소별로 분리됩니다.
`CCTV_SERVER_URL`을 지정하지 않으면 Electron이 내장 서버를 시작합니다.
개발 환경에서는 [백엔드 설치 안내](../backend/README.md)에 따라 저장소 루트의 `.venv`를 준비하세요.
독립 설치본 제작용 `npm run make:desktop`은 별도로 빌드한 `front-end/build/backend/cctv-backend` 폴더가 필요합니다.
서버가 계속 실행되고 사용자 PC에서 API와 WebRTC 미디어 경로에 접근할 수 있어야 합니다.
실제 배포에서는 HTTPS를 사용하세요. 현재 백엔드는 재시작 시 카메라 목록을 초기화합니다.
