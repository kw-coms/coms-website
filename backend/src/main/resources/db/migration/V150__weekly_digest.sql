-- 주간 소식 메일: 회원이 직접 켜야 받는다(기본 꺼짐). 같은 주에 두 번 나가지 않도록 발송 대기열에 주 키를 둔다.
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_weekly_digest BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notification_email_outbox ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(100);
CREATE UNIQUE INDEX IF NOT EXISTS uk_notification_email_dedupe_key ON notification_email_outbox (dedupe_key);
