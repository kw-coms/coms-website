-- 403호 예약을 즉시 확정에서 요청 후 운영진 승인으로 바꾼다.
-- 이미 있는 행은 모두 확정된 예약이므로 APPROVED로 채운다. REQUESTED와 APPROVED만 시간을 차지한다(겹침은 잠금 행 + 서비스에서 검사하며 DB 제약은 없다).
ALTER TABLE room_bookings ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'APPROVED';
-- 기본값 APPROVED는 남긴다: 앱 이미지를 이전 버전으로 되돌려도 상태 없이 넣는 옛 코드가 그대로 동작한다. 새 코드는 항상 status를 직접 정한다.
ALTER TABLE room_bookings ADD CONSTRAINT ck_room_bookings_status CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'));
ALTER TABLE room_bookings ADD COLUMN decided_by BIGINT REFERENCES members(id) ON DELETE SET NULL;
ALTER TABLE room_bookings ADD COLUMN decided_at TIMESTAMP;
ALTER TABLE room_bookings ADD COLUMN reject_reason VARCHAR(200);

CREATE INDEX idx_room_bookings_status_start ON room_bookings(status, start_at);
