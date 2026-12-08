-- 회비 현황: 학기별 회비 기간과, 회원별 납부 상태.
CREATE TABLE dues_periods (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    amount INTEGER NOT NULL,
    due_date DATE NOT NULL,
    guide_text VARCHAR(1000),
    last_reminded_on DATE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_dues_amount CHECK (amount >= 0)
);

CREATE TABLE dues_records (
    id BIGSERIAL PRIMARY KEY,
    period_id BIGINT NOT NULL REFERENCES dues_periods(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    status VARCHAR(10) NOT NULL DEFAULT 'UNPAID',
    paid_on DATE,
    -- 운영진만 보는 메모. 회원용 응답에는 절대 싣지 않는다.
    memo VARCHAR(500),
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_dues_record UNIQUE (period_id, member_id),
    CONSTRAINT ck_dues_status CHECK (status IN ('UNPAID', 'PAID', 'EXEMPT')),
    -- A payment date exists exactly when the row is PAID.
    CONSTRAINT ck_dues_paid_on CHECK ((status = 'PAID' AND paid_on IS NOT NULL) OR (status <> 'PAID' AND paid_on IS NULL))
);
CREATE INDEX idx_dues_records_member ON dues_records(member_id);
