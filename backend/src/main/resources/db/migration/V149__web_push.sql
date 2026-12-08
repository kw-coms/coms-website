-- 표준 웹 푸시(RFC 8030/8291/8292): 기기별 구독과, 모든 인스턴스가 함께 쓰는 사이트 VAPID 키.
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    session_family VARCHAR(64),
    endpoint VARCHAR(1024) NOT NULL,
    p256dh VARCHAR(128) NOT NULL,
    auth VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL,
    last_success_at TIMESTAMP,
    failure_count INT NOT NULL DEFAULT 0,
    CONSTRAINT uk_web_push_subscriptions_endpoint UNIQUE (endpoint)
);

CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_member ON web_push_subscriptions(member_id);
CREATE INDEX IF NOT EXISTS idx_web_push_subscriptions_family ON web_push_subscriptions(session_family);

CREATE TABLE IF NOT EXISTS web_push_vapid_keys (
    id BIGINT PRIMARY KEY,
    public_key VARCHAR(128) NOT NULL,
    private_key VARCHAR(128) NOT NULL,
    created_at TIMESTAMP NOT NULL
);
