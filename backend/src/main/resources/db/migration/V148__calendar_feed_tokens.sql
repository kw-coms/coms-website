-- 폰 캘린더 구독 주소: 회원당 하나, 원문 토큰은 저장하지 않고 SHA-256 해시만 둔다.
-- 학번이 아니라 회원 PK 에 묶어서, 탈퇴 뒤 같은 학번으로 다시 가입해도 옛 주소가 되살아나지 않는다.
CREATE TABLE IF NOT EXISTS calendar_feed_tokens (
    member_id BIGINT PRIMARY KEY REFERENCES members (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL,
    -- 비밀번호 변경·재설정·강제 로그아웃으로 회원의 token_version 이 바뀌면 이 주소도 함께 죽는다.
    member_token_version INT NOT NULL,
    created_at TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_calendar_feed_token_hash ON calendar_feed_tokens (token_hash);
