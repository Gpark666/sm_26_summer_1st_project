# Backend workspace

백엔드 코드는 아래 역할 단위로 나눕니다. 프레임워크와 구현 방식은 담당자가 선택하되, 폴더의 책임과 의존성 방향은 지킵니다.

```text
routers -> services -> db
                  -> workers
```

- `config`: 실행 환경과 공통 설정
- `db`: 데이터베이스 연결과 데이터 접근
- `routers`: HTTP API의 입구
- `services`: 도메인·비즈니스 로직
- `workers`: 오래 걸리거나 비동기인 작업
- `units`: 여러 영역에서 재사용하는 작은 단위 기능

`routers`에 비즈니스 로직이나 직접적인 DB 쿼리를 넣지 않습니다. 공통 기능이 아닌 도메인 로직은 `services`에 둡니다.

**작업 중 추가 사항 공지**
1. fastapi의 패키지, uvicorn이 필요합니다.
pip install fastapi "uvicorn[standard]" sqlalchemy pymysql cryptography python-dotenv opencv-python aiortc av
위 코드를 사용해 install해주세요.

인증 사용자와 로그인 세션은 MySQL에 저장합니다. MySQL에 `mutsa` 데이터베이스를
만든 뒤, 서버 실행 전에 다음 환경 변수를 설정합니다.

```powershell
$env:DATABASE_URL = "mysql+pymysql://사용자:비밀번호@localhost:3306/mutsa?charset=utf8mb4"
$env:AUTH_USERNAME = "demo"
$env:AUTH_PASSWORD = "개발용 비밀번호"
```

첫 실행 시 `AUTH_USERNAME`과 `AUTH_PASSWORD`로 초기 사용자를 생성하고 비밀번호 해시만
DB에 저장합니다. 이후 로그인은 DB 계정을 확인합니다. 기존 사용자가 있으면 환경 변수로
비밀번호를 덮어쓰지 않습니다.

`POST /auth/token`에 `{"username":"demo","password":"개발용 비밀번호"}`를 보내면
로그인 세션 토큰을 발급합니다. 서버에는 토큰 원문이 아닌 해시를 저장하며, 같은 토큰을
요청의 `Authorization: Bearer <access_token>` 헤더에 넣어 사용합니다. 세션은 자동 만료되지
않고 `POST /auth/logout` 호출 시 폐기됩니다. 모든 `/video/*` 요청에도 이 토큰이 필요합니다.

프론트엔드는 사용자 입력이 30분 동안 없으면 화면 상태만 대기로 바꿉니다. 영상 연결과
로그인 세션은 계속 유지되며, 대기 상태에서 다시 입력하면 사용 중으로 돌아옵니다.
대기 상태 전환은 브라우저 화면의 상태 표시이며 서버 세션 만료 기능은 아닙니다.

2. 개인 로컬에 .venv를 설정해주세요(필요시)
3. python -m pip --version 로 터미널에서 제대로 venv로 뜨는지 확인 해주세요 / 파워셀에서도 (.venv) 붙는지 확인
ex> pip 26.2.2 from C:... \sm_26_summer_1st_project\.venv\Lib\site-packages\pip (python 3.14)
(.venv)

**추가2**
python -m pip install aiortc av

### DB 세션 인증과 카메라 접근 제어

| 요청 | 처리 내용 |
| --- | --- |
| `POST /auth/token` | 활성 계정의 비밀번호를 검증하고 세션 토큰을 발급합니다. DB에는 토큰의 SHA-256 해시를 저장합니다. |
| `GET /auth/session` | 세션 폐기 여부와 사용자 활성 상태를 확인하고 사용자명을 반환합니다. |
| `/video/*` | 카메라 목록 조회, 등록, 탐색 및 WebRTC 연결 요청에 유효한 Bearer 토큰을 요구합니다. |
| `POST /auth/logout` | 해당 세션에 폐기 시각을 기록합니다. 이후 같은 토큰으로 접근하면 HTTP 401을 반환합니다. |

### Windows Electron 연동

- 별도 서버는 위의 MySQL 설정을 사용합니다. 내장 서버는 Windows 사용자별 Electron 데이터 폴더의
  `local-backend/accounts.sqlite3`에 동일한 SQLAlchemy 사용자 및 세션 테이블을 만듭니다.
- 내장 서버는 최초 실행 시 앱에서 admin 비밀번호를 설정합니다. 이전 admin.bin이 있으면
  기존 비밀번호로 로그인할 때 검증한 뒤 계정을 이전합니다. 기존 JWT는 재사용하지 않습니다.
- `GET /auth/session`은 현재 Bearer 토큰의 사용자와 세션 상태를 검사합니다.
  자동 로그인 선택 시 Electron이 토큰을 암호화해 보관합니다. 로그아웃하면 해당 세션을 폐기합니다.
  자동 로그인 미선택 시 앱 정상 종료 시에도 세션 폐기를 요청합니다.
- 저장소 루트에서 Python 3.11 가상환경을 .venv에 준비하고
  `.venv/Scripts/python.exe -m pip install -r backend/requirements.txt` 실행 후
  `npm --prefix front-end run desktop`으로 내장 서버와 함께 실행합니다.
