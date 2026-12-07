-- 알림 이메일 채널: 분야별 메일 수신 설정과, 커밋 뒤 예약 작업이 보내는 발송 대기열.
-- 공지·일정·전날 알림은 켜진 채로, 댓글·답글·처리 결과는 꺼진 채로 시작한다.
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_notice BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_club_event BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_event_reminder BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_comment_on_post BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_reply_on_comment BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS email_moderation BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS notification_email_outbox (
    id BIGSERIAL PRIMARY KEY,
    recipient_student_id VARCHAR(50) NOT NULL,
    category VARCHAR(30) NOT NULL,
    subject VARCHAR(200) NOT NULL,
    body VARCHAR(1000) NOT NULL,
    link_path VARCHAR(500),
    status VARCHAR(20) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMP NOT NULL,
    sent_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_due ON notification_email_outbox(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_recipient ON notification_email_outbox(recipient_student_id, status);
CREATE INDEX IF NOT EXISTS idx_notification_email_outbox_created ON notification_email_outbox(created_at);
