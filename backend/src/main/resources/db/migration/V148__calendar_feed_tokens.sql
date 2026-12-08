-- 폰 캘린더 구독 주소: 회원당 하나, 원문 토큰은 저장하지 않고 SHA-256 해시만 둔다.
CREATE TABLE IF NOT EXISTS calendar_feed_tokens (
    student_id VARCHAR(50) PRIMARY KEY,
    token_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_calendar_feed_token_hash ON calendar_feed_tokens (token_hash);
