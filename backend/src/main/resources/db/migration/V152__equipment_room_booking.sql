-- 장비 대여와 403호 예약. 신청·예약은 학번이 아니라 회원 PK에 묶고, 회원이 지워지면 함께 지운다.

CREATE TABLE equipment (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    quantity INT NOT NULL,
    available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL
);

CREATE TABLE equipment_loans (
    id BIGSERIAL PRIMARY KEY,
    equipment_id BIGINT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    due_date DATE NOT NULL,
    note VARCHAR(200) NOT NULL DEFAULT '',
    status VARCHAR(12) NOT NULL,
    requested_at TIMESTAMP NOT NULL,
    decided_at TIMESTAMP,
    returned_at TIMESTAMP,
    overdue_notified_on DATE
);

CREATE INDEX idx_equipment_loans_equipment ON equipment_loans(equipment_id, status);
CREATE INDEX idx_equipment_loans_member ON equipment_loans(member_id);

CREATE TABLE room_bookings (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    purpose VARCHAR(60) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL
);

CREATE INDEX idx_room_bookings_time ON room_bookings(start_at, end_at);
CREATE INDEX idx_room_bookings_member ON room_bookings(member_id);

CREATE TABLE room_blocks (
    id BIGSERIAL PRIMARY KEY,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    reason VARCHAR(100) NOT NULL DEFAULT '',
    created_by_name VARCHAR(100) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL
);

CREATE INDEX idx_room_blocks_time ON room_blocks(start_at, end_at);

-- 예약 겹침 검사를 직렬화하는 잠금용 한 행.
CREATE TABLE room_booking_gate (
    id SMALLINT PRIMARY KEY
);
INSERT INTO room_booking_gate (id) VALUES (1);
