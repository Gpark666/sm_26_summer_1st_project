-- toilet.approval_status 컬럼 추가 (승인 워크플로우 도입에 따른 스키마 보정)
-- 기존 데이터는 모두 APPROVED로 유지되어 기존 조회 결과에 영향이 없습니다.
-- 참고: Hibernate가 네이티브 ENUM 타입을 기대하므로 ENUM으로 생성해야 한다.
ALTER TABLE toilet
    ADD COLUMN approval_status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'APPROVED';
