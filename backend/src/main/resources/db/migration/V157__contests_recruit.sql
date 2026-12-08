-- 외부 대회 일정(Codeforces·CTFtime)과 모집 모드·모집 알림 신청·모집 FAQ.

-- 모집 상태를 문구에서 추측하던 것을 관리자 설정으로 바꾼다. 기존 문구가 마감·종료를 뜻하면(옛 출입문 판정과 같은 기준) CLOSED, 나머지는 상시 모집이라 ALWAYS_OPEN 으로 옮긴다.
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS recruit_mode VARCHAR(20) NOT NULL DEFAULT 'ALWAYS_OPEN';
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS recruit_start_at TIMESTAMP;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS recruit_end_at TIMESTAMP;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS recruit_apply_url VARCHAR(240) NOT NULL DEFAULT '';
UPDATE site_settings SET recruit_mode = CASE
    WHEN recruitment_status LIKE '%마감%' OR recruitment_status LIKE '%종료%' THEN 'CLOSED'
    ELSE 'ALWAYS_OPEN' END;

CREATE TABLE IF NOT EXISTS external_contests (
    id BIGSERIAL PRIMARY KEY,
    source VARCHAR(20) NOT NULL,
    external_id VARCHAR(60) NOT NULL,
    title VARCHAR(200) NOT NULL,
    start_at TIMESTAMP WITH TIME ZONE NOT NULL,
    end_at TIMESTAMP WITH TIME ZONE NOT NULL,
    url VARCHAR(500) NOT NULL,
    category VARCHAR(20) NOT NULL,
    fetched_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uk_external_contests_source_id UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_external_contests_start ON external_contests(start_at);

-- 방문자 이메일(개인정보). 확인 전 신청은 3일, 확인된 신청은 모집 알림을 보낸 뒤 또는 늦어도 1년 뒤 지운다.
CREATE TABLE IF NOT EXISTS recruit_alert_subscribers (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    name VARCHAR(60) NOT NULL DEFAULT '',
    confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    confirm_token VARCHAR(64),
    unsubscribe_token VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    last_confirm_sent_at TIMESTAMP,
    -- 확인 메일은 요청 안에서 보내지 않고 이 표시를 보고 스케줄러가 보낸다(재시도 횟수·다음 시도 시각 포함).
    confirm_mail_pending BOOLEAN NOT NULL DEFAULT FALSE,
    confirm_mail_attempts INT NOT NULL DEFAULT 0,
    confirm_mail_next_at TIMESTAMP,
    confirm_token_issued_at TIMESTAMP,
    confirmed_at TIMESTAMP,
    notified_at TIMESTAMP,
    CONSTRAINT uk_recruit_alert_email UNIQUE (email),
    CONSTRAINT uk_recruit_alert_unsub UNIQUE (unsubscribe_token)
);
CREATE INDEX IF NOT EXISTS idx_recruit_alert_confirm_token ON recruit_alert_subscribers(confirm_token);

CREATE TABLE IF NOT EXISTS recruit_faq_items (
    id BIGSERIAL PRIMARY KEY,
    question VARCHAR(200) NOT NULL,
    answer VARCHAR(1000) NOT NULL,
    sort_order INT NOT NULL
);

INSERT INTO recruit_faq_items (question, answer, sort_order)
SELECT q, a, o FROM (
    SELECT '누가 지원할 수 있나요?' AS q, '컴퓨터와 소프트웨어에 관심 있는 광운대학교 학생이라면 전공과 학년에 관계없이 지원할 수 있습니다.' AS a, 1 AS o
    UNION ALL SELECT '실력이 없어도 되나요?', '괜찮습니다. 코딩이 처음인 부원도 기초 스터디부터 시작합니다. 경험보다 꾸준히 배우려는 마음이 더 중요합니다.', 2
    UNION ALL SELECT '회비는 얼마인가요?', '회비 금액과 납부 방법은 회비 안내 페이지(/dues)에서 확인할 수 있습니다.', 3
    UNION ALL SELECT '활동은 언제 하나요?', '정기 세미나와 스터디는 학기 중 주 단위로 진행하고, 일정은 동아리 달력에서 확인할 수 있습니다. 시간은 부원들과 맞춰 정합니다.', 4
    UNION ALL SELECT '지원 후 절차는 어떻게 되나요?', '지원서를 제출하면 운영진이 내용을 확인한 뒤 개별로 연락드립니다. 이후 오리엔테이션에 참여하고 스터디와 프로젝트 활동을 시작합니다.', 5
) seed
WHERE NOT EXISTS (SELECT 1 FROM recruit_faq_items);
