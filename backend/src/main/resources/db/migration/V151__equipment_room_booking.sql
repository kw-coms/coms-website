-- 장비 대여와 403호 예약. 신청·예약은 학번이 아니라 회원 PK에 묶는다.
-- 회원이 지워지면 예약과 끝난 대여는 지우고, 아직 반납하지 않은 대여만 회원 없이(NULL) 남겨 재고로 센다.

CREATE TABLE equipment (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    quantity INT NOT NULL CHECK (quantity >= 0),
    available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL
);

CREATE TABLE equipment_loans (
    id BIGSERIAL PRIMARY KEY,
    -- 대여 기록이 있는 장비는 지울 수 없다(대여 중지로 대신한다).
    equipment_id BIGINT NOT NULL REFERENCES equipment(id),
    member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
    start_date DATE NOT NULL,
    due_date DATE NOT NULL,
    note VARCHAR(200) NOT NULL DEFAULT '',
    status VARCHAR(12) NOT NULL CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED')),
    requested_at TIMESTAMP NOT NULL,
    decided_at TIMESTAMP,
    returned_at TIMESTAMP,
    -- 반납·거절·취소로 끝난 때: 180일 보존의 기준.
    closed_at TIMESTAMP,
    overdue_notified_on DATE,
    CONSTRAINT ck_equipment_loans_dates CHECK (due_date >= start_date)
);

CREATE INDEX idx_equipment_loans_equipment ON equipment_loans(equipment_id, status);
CREATE INDEX idx_equipment_loans_member ON equipment_loans(member_id);

CREATE TABLE room_bookings (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    purpose VARCHAR(60) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL,
    CONSTRAINT ck_room_bookings_interval CHECK (end_at > start_at)
);

CREATE INDEX idx_room_bookings_time ON room_bookings(start_at, end_at);
CREATE INDEX idx_room_bookings_member ON room_bookings(member_id);

CREATE TABLE room_blocks (
    id BIGSERIAL PRIMARY KEY,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    reason VARCHAR(100) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL,
    CONSTRAINT ck_room_blocks_interval CHECK (end_at > start_at)
);

CREATE INDEX idx_room_blocks_time ON room_blocks(start_at, end_at);

-- 예약 겹침 검사를 직렬화하는 잠금용 한 행.
CREATE TABLE room_booking_gate (
    id SMALLINT PRIMARY KEY
);
INSERT INTO room_booking_gate (id) VALUES (1);
