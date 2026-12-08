-- "지금 403호": 동아리방에 붙은 QR을 찍은 회원이 방에 있는 것으로 보인다.
-- 방 코드는 해시만 저장하고(한 행), 체크인 기록은 30일 뒤 지운다.
-- 체크인 기록과 이름 숨기기 설정은 학번이 아니라 회원 PK에 묶고, 회원이 지워지면 함께 지운다.

-- The single code row exists from the start (no code yet), so rotating and checking in lock a row
-- that is always there. Who rotated it is in the audit log, not here.
CREATE TABLE room_checkin_code (
    id SMALLINT PRIMARY KEY,
    code_hash VARCHAR(64),
    rotated_at TIMESTAMP
);
INSERT INTO room_checkin_code (id) VALUES (1);

CREATE TABLE room_presence (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    checked_in_at TIMESTAMP NOT NULL,
    left_at TIMESTAMP
);

CREATE INDEX idx_room_presence_member ON room_presence(member_id, checked_in_at DESC);
-- One open stay per member, whatever the application does.
CREATE UNIQUE INDEX uq_room_presence_open ON room_presence(member_id) WHERE left_at IS NULL;
CREATE INDEX idx_room_presence_checked_in ON room_presence(checked_in_at);

CREATE TABLE room_presence_pref (
    member_id BIGINT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    hide_name BOOLEAN NOT NULL DEFAULT FALSE
);
