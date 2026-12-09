-- 403호 예약을 소모임/스터디 이름으로 할 수 있게 한다. 그룹이 사라져도 예약은 만든 회원의 것으로 남는다.
ALTER TABLE room_bookings ADD COLUMN study_group_id BIGINT REFERENCES study_groups(id) ON DELETE SET NULL;
CREATE INDEX idx_room_bookings_study_group ON room_bookings(study_group_id, start_at);
