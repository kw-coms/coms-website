-- 수상·대회 기록: 한 건이 한 팀의 결과다. 회원이 올린 기록은 PENDING 으로 시작해 운영진이 승인한다.
CREATE TABLE IF NOT EXISTS club_records (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    category VARCHAR(20) NOT NULL,
    awarded_on DATE NOT NULL,
    award VARCHAR(60) NOT NULL,
    medal VARCHAR(10) NOT NULL DEFAULT 'NONE',
    team_name VARCHAR(80),
    link_url VARCHAR(500),
    photo_name VARCHAR(80),
    thumb_name VARCHAR(80),
    status VARCHAR(10) NOT NULL,
    submitted_by_member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
    reject_reason VARCHAR(200),
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL,
    CONSTRAINT ck_club_records_category CHECK (category IN ('ALGORITHM', 'SECURITY', 'HACKATHON', 'CONTEST', 'OTHER')),
    CONSTRAINT ck_club_records_medal CHECK (medal IN ('GOLD', 'SILVER', 'BRONZE', 'NONE')),
    CONSTRAINT ck_club_records_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))
);

CREATE INDEX IF NOT EXISTS idx_club_records_status_date ON club_records(status, awarded_on);
CREATE INDEX IF NOT EXISTS idx_club_records_submitter ON club_records(submitted_by_member_id);

-- 팀원. 회원이면 member_id 로 이어지고, 외부인이거나 탈퇴한 사람은 이름만 남는다.
CREATE TABLE IF NOT EXISTS club_record_members (
    id BIGSERIAL PRIMARY KEY,
    record_id BIGINT NOT NULL REFERENCES club_records(id) ON DELETE CASCADE,
    member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
    display_name VARCHAR(60) NOT NULL,
    position INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_club_record_members_record ON club_record_members(record_id);
CREATE INDEX IF NOT EXISTS idx_club_record_members_member ON club_record_members(member_id);

-- 기수 아카이브: 숫자는 기존 데이터에서 계산하고, 운영진이 쓰는 한 줄 소개·대표 사진·연도만 저장한다.
CREATE TABLE IF NOT EXISTS club_cohorts (
    id BIGSERIAL PRIMARY KEY,
    generation VARCHAR(10) NOT NULL,
    active_year INT,
    summary VARCHAR(500),
    cover_name VARCHAR(80),
    cover_thumb_name VARCHAR(80),
    updated_at TIMESTAMP NOT NULL,
    CONSTRAINT uk_club_cohorts_generation UNIQUE (generation)
);
