-- "지금 403호": 동아리방에 붙은 QR을 찍은 회원이 방에 있는 것으로 보인다.
-- 방 코드는 해시만 저장하고(한 행), 체크인 기록은 30일 뒤 지운다.

CREATE TABLE room_checkin_code (
    id SMALLINT PRIMARY KEY,
    code_hash VARCHAR(64) NOT NULL,
    rotated_at TIMESTAMP NOT NULL,
    rotated_by_student_id VARCHAR(50) NOT NULL
);

CREATE TABLE room_presence (
    id BIGSERIAL PRIMARY KEY,
    student_id VARCHAR(50) NOT NULL,
    checked_in_at TIMESTAMP NOT NULL,
    left_at TIMESTAMP
);

CREATE INDEX idx_room_presence_student ON room_presence(student_id, checked_in_at DESC);
CREATE INDEX idx_room_presence_checked_in ON room_presence(checked_in_at);

CREATE TABLE room_presence_pref (
    student_id VARCHAR(50) PRIMARY KEY,
    hide_name BOOLEAN NOT NULL DEFAULT FALSE
);
