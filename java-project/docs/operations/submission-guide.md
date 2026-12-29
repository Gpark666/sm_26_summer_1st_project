# 제출용 실행 안내서 (Submission Run Guide)

대학 프로젝트 제출 및 시연을 위한 실행 절차입니다.
검증 완료 상태: 백엔드 테스트 30건 통과, `bootJar` 성공, 웹 빌드 성공, 주요 API 동작 확인.

---

## 1. 사전 요구사항

| 항목 | 버전/내용 |
|---|---|
| JDK | 21 LTS (Temurin 권장) |
| MySQL | 8.0 이상, `open_toilet_devtest` 데이터베이스 |
| Node.js | 18 이상 (웹 프론트엔드용) |
| 네이버 지도 | `VITE_NAVER_MAP_CLIENT_ID` (선택 — 없으면 개략 지도 표시) |

### 환경 변수

백엔드 실행 전 아래 환경 변수를 설정합니다. (Windows PowerShell 예시)

```powershell
$env:DB_URL      = "jdbc:mysql://127.0.0.1:3306/open_toilet_devtest?useSSL=false&allowPublicKeyRetrieval=true&characterEncoding=UTF-8&serverTimezone=Asia/Seoul"
$env:DB_USERNAME = "<MySQL 계정>"
$env:DB_PASSWORD = "<MySQL 비밀번호>"

# 관리자 승인/신고 관리 API 테스트용 (시연 시 필요)
$env:ADMIN_USERNAME = "admin"
$env:ADMIN_PASSWORD = "<관리자 비밀번호>"
```

> 환경 변수가 없으면 서버가 기동되지 않습니다. `application-local.yml`을 만들어도 동일하게 동작합니다 (Git 제외 파일).

---

## 2. 중요: 프로젝트 경로는 반드시 영문이어야 합니다

프로젝트 폴더명이 한글(예: `JAVA응용프로젝트`)이면 **`gradlew test`와 `gradlew bootRun`이 실패**합니다.

- 원인: Gradle이 테스트/실행 클래스패스를 UTF-8 `@argfile`로 전달하는데, JDK 런처가 이를 시스템 인코딩(MS949)으로 읽어 한글 경로가 깨짐 (JDK-8321268)
- `java -jar` 직접 실행은 영향 없음

**해결 방법 (택1)**
1. 폴더명을 영문으로 변경 (예: `open-toilet-finder`) 후 IDE에서 다시 열기 — 권장
2. 영문 경로에 프로젝트 복사본 생성 후 거기서 빌드/실행

---

## 3. DB 마이그레이션 확인 (최초 1회)

`toilet` 테이블에 `approval_status` 컬럼이 없으면 서버가 기동되지 않습니다.
아래 스크립트를 MySQL에서 실행하세요 (기존 데이터는 `APPROVED`로 유지되며 삭제되지 않습니다).

```bash
mysql -u <계정> -p open_toilet_devtest < backend/src/main/resources/db/manual/approval-status.sql
```

확인:
```sql
SHOW COLUMNS FROM toilet LIKE 'approval_status';
-- 기대: enum('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'APPROVED'
```

---

## 4. 실행 방법

### 백엔드 (포트 8080)

```bash
cd backend

# 방법 A: 빌드된 jar 직접 실행 (권장, 경로 문제 없음)
java -jar build/libs/open-toilet-backend-0.0.1-SNAPSHOT.jar

# 방법 B: 영문 경로에서 Gradle 실행
./gradlew bootRun
```

정상 기동 확인:
```bash
curl http://localhost:8080/api/v1/health
# {"success":true,"data":{"status":"UP","database":"UP"}}
```

### 웹 프론트엔드 (포트 5173)

```bash
cd web
npm install   # 최초 1회
npm run dev
```

브라우저에서 `http://localhost:5173` 접속. `/api` 요청은 vite proxy를 통해 `localhost:8080`으로 전달됩니다.

프로덕션 미리보기로 시연하려면:
```bash
npm run build
npm run preview
```

---

## 5. 시연 가능 기능 체크리스트

| 기능 | 확인 방법 | 상태 |
|---|---|---|
| 주변/지역 검색 | 홈 검색창에 `아산`, `화장실` 등 입력 | 정상 (아산 154건, 화장실 53,575건) |
| 지도 마커 | 검색 결과 중 좌표 보유 항목이 지도/개략지도에 마커 표시 | 정상 (좌표 보유 데이터 약 2% — 아래 주의사항 참조) |
| 상세 조회 | 목록에서 화장실 선택 → 상세 정보, 운영시간, 최근 제보 | 정상 |
| 현장 제보 | 상세 페이지에서 휴지/위생/출입 상태 제보 | 정상 |
| 오류 신고 | 상세 페이지에서 위치/비밀번호 오류 신고 | 정상 |
| 내 제보 조회 | 마이페이지 → 내 제보 (X-Device-Id 기반) | 정상 |
| 관리자 승인 | `ADMIN_*` 환경변수 설정 후 `/admin/toilets/pending`, `/{id}/approve` | 정상 |
| 관리자 신고 관리 | `GET /toilets/issues`, `PATCH /toilets/issues/{id}/status` | 정상 |

### 관리자 API 호출 예시 (시연/테스트용)

```bash
# 승인 대기 목록
curl -u admin:<비밀번호> http://localhost:8080/api/v1/admin/toilets/pending

# 화장실 승인
curl -u admin:<비밀번호> -X PATCH http://localhost:8080/api/v1/admin/toilets/<id>/approve

# 신고 목록
curl -u admin:<비밀번호> "http://localhost:8080/api/v1/toilets/issues"

# 신고 상태 변경 (RESOLVED 시 화장실 정보 반영 가능)
curl -u admin:<비밀번호> -X PATCH "http://localhost:8080/api/v1/toilets/issues/<id>/status?status=RESOLVED" \
  -H "Content-Type: application/json" -d '{"reviewMemo":"확인 완료"}'
```

웹 UI의 관리자 페이지는 관리자 계정 로그인(베이직 인증) 후 이용합니다.

---

## 6. 시연 전 주의사항

1. **좌표 데이터**: 전체 54,605건 중 좌표 보유는 약 1,043건(2%)입니다. 검색 결과가 많아도 지도에 마커가 뜨는 항목은 좌표가 있는 것뿐입니다. 시연 시 `아산주유소`처럼 좌표가 확인된 항목을 사용하면 지도 표시까지 확인할 수 있습니다.
2. **네이버 지도**: `web/.env.local`의 `VITE_NAVER_MAP_CLIENT_ID`가 설정되어 있으면 실제 지도가 표시되고, 없으면 개략 지도(SchematicMap)로 대체 표시됩니다.
3. **관리자 계정**: `ADMIN_USERNAME`/`ADMIN_PASSWORD` 미설정 시 관리자 API는 401을 반환합니다. 시연 전 반드시 설정하세요.
4. **로컬 전용 설정**: `application-local.yml`, `.env.local` 등은 Git에 포함되지 않습니다. 제출 시 코드만 공유하면 상대방이 환경 변수를 직접 설정해야 합니다.
5. **한글 경로**: 위 2번 항목을 반드시 확인하세요. 제출 시 받은 폴더명이 한글이면 빌드/테스트가 실패합니다.
