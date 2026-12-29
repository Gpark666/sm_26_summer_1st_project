# Open Toilet Finder - Backend (Spring Boot & Java 21)

이 폴더는 **개방화장실 실시간 정보 공유 및 내비게이션 플랫폼**의 백엔드 REST API 서버 프로젝트입니다.

---

## 1. 기술 스택 & 요구사항

* **Java**: Java 21 LTS
* **Framework**: Spring Boot 3.2.5
* **Build Tool**: Gradle
* **ORM**: Spring Data JPA (Hibernate)
* **Database**: MySQL 8.0 이상
* **개발 도구**: Visual Studio Code (또는 IntelliJ IDEA)

---

## 2. 패키지 구조 및 역할

```text
backend/src/main/java/com/opentoilet/
├── OpenToiletApplication.java # Spring Boot 시작점 (main 메서드)
├── config/                    # 웹 환경설정 (CORS 설정, WebMvcConfigurer 등)
├── controller/                # REST API 엔드포인트 계층 (HTTP 요청 매핑)
├── service/                   # 비즈니스 로직 계층 (검색 계산, 제보 신뢰도 검증)
├── repository/                # 데이터 접근 계층 (Spring Data JPA 인터페이스)
├── entity/                    # MySQL 테이블 매핑 JPA 엔티티 객체
└── dto/                       # 요청(Request) 및 응답(Response) 전송 객체
```

---

## 3. 로컬 개발 환경 설정 가이드

### 데이터베이스

로컬 개발 DB 이름은 `open_toilet_devtest`입니다. 기본 설정과 local 프로필, 데이터 쓰기 확인 코드가 이 이름을 사용합니다. 기존 `open_toilet` 운영 DB에는 적용하지 마세요.

이미 DB가 있으면 먼저 스키마를 확인하고 기존 데이터와 테이블을 유지하세요. 기존 DB에 초기 SQL이나 수동 변경 SQL을 일괄 실행하지 마세요. 스키마 검증은 `ddl-auto: validate`로 수행합니다.

새 로컬 DB가 필요한 경우에만 다음 SQL로 빈 DB를 만든 뒤, 해당 DB를 선택하고 `src/main/resources/db/initial-schema.sql`을 한 번 실행하세요.

```sql
CREATE DATABASE open_toilet_devtest
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE open_toilet_devtest;
```

초기 SQL은 7개 테이블과 관계, 인덱스를 생성합니다. 기존 테이블이 있는 DB에는 사용하지 마세요. 기존 DB의 collation이 다르면 변경 전에 데이터 비교 및 UNIQUE 충돌 영향을 검토해야 합니다.

기존 `db/manual/` 파일은 과거 변경 이력입니다. 빈 DB의 신규 구축에는 통합 초기 SQL을 사용하세요. 기존 DB에서는 현재 컬럼과 제약 조건을 조회하고 필요한 변경만 검토하세요. 특히 `approval-status.sql`, `account-auth.sql`, 이미지 및 공공데이터 관련 ALTER는 중복 실행할 수 없습니다. `public-restroom-api-date-fix.sql`, `public-restroom-api-checkpoint-fix.sql`, `report-image-enum-fix.sql`은 해당 이전 타입이 남아 있을 때만 검토하세요.

기존 SQL의 의존 순서는 `00-base-tables.sql` → `issue-report-device-id.sql` → `issue-review-fields.sql` → `account-auth.sql` → `report-image.sql` → `approval-status.sql` → `public-restroom-api.sql`입니다. 타입 보정 파일은 이전 정의가 남아 있을 때만 별도로 검토합니다. 이 순서는 과거 파일을 검토할 때 참고하며, 통합 초기 SQL과 함께 실행하지 않습니다.

`public_restroom_sync_state`는 JPA Entity 대신 동기화 서비스의 JDBC SQL에서 사용합니다. Hibernate 검증은 인덱스와 외래키 전체의 존재를 보장하지 않으므로 해당 제약은 MySQL 메타데이터로 별도 확인하세요.

### 백엔드 실행

1. `src/main/resources/application-local.yml.template`을 필요시 같은 위치의 `application-local.yml`로 복사하세요.
2. 로컬 개발 계정의 `DB_USERNAME`, `DB_PASSWORD` 환경 변수를 설정하세요. `DB_URL`을 지정한다면 로컬 `open_toilet_devtest`를 가리키도록 하세요.
3. backend 디렉터리에서 다음 명령을 실행하세요.

```powershell
.\gradlew.bat bootRun --args="--spring.profiles.active=local"
```

4. `http://127.0.0.1:8080/api/v1/health`에서 DB 상태를 확인하세요.

로컬 실행 환경에는 `JWT_SECRET`도 설정해야 합니다. Base64로 인코딩된 암호학적 난수 32바이트 이상을 사용하고 저장소에 커밋하지 마세요. Docker Compose에서는 루트 `.env`에 설정합니다.

### 인증 API 테스트

Swagger UI는 `http://127.0.0.1:8080/swagger-ui/index.html`입니다. `POST /api/v1/auth/register` 또는 `/login`으로 받은 `accessToken`을 Swagger의 **Authorize** 창에 붙여넣으면 보호된 `/me`와 `/logout`을 시험할 수 있습니다. `POST /api/v1/auth/refresh`에는 `refreshToken`을 전달하세요. 갱신 후 이전 `refreshToken`은 재사용할 수 없습니다.

### 테이블 관계

- `toilet`은 화장실 기본 정보입니다. `toilet_report`, `issue_report`가 각각 화장실을 참조합니다.
- `app_user`는 계정이며 `auth_session`이 계정을 참조합니다. 제보와 오류 신고의 선택적 사용자 ID도 계정을 참조합니다.
- `app_user.status`는 `ACTIVE` 또는 `DISABLED`이며 비활성 계정은 로그인과 토큰 인증이 거부됩니다.
- `auth_session`은 Refresh Token 해시, 만료·마지막 사용·폐기 시각을 저장합니다. Refresh Token 원문은 DB에 저장하지 않습니다.
- `report_image`는 상태 제보 또는 오류 신고 중 하나와 선택적 소유자를 참조합니다.
- `public_restroom_sync_state`는 공공데이터 동기화 진행 상태를 저장합니다.

기존 DB에는 `ddl-auto: validate`가 컬럼을 추가하지 않습니다. 현재 스키마를 먼저 확인한 다음 `src/main/resources/db/manual/auth-refresh-session-migration.sql`을 한 번 적용하세요. 이 증분 SQL은 기존 사용자와 세션을 유지하며, 기존 세션은 새 형식으로 갱신할 수 없습니다. 이미 적용된 컬럼이나 인덱스가 있으면 해당 ALTER/CREATE를 다시 실행하지 마세요.

## 4. 코딩 컨벤션 & 가이드

1. **3계층 아키텍처 준수**:
   * Controller는 오직 요청 수신 및 DTO 응답만 담당합니다. 비즈니스 계산은 Service에 작성하세요.
   * Entity 객체를 직접 Controller의 반환값으로 쓰지 말고, 항상 DTO로 변환하여 반환합니다.
2. **명확한 주석 작성**:
   * 각 메서드와 클래스 상단에 어떤 동작을 수행하는지 간결한 주석을 달아주세요.
3. **Lombok 활용**:
   * `@Getter`, `@NoArgsConstructor(access = AccessLevel.PROTECTED)`, `@Builder` 등을 활용하여 불필요한 반복 코드를 줄입니다.
