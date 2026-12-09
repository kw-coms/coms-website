-- 모임 전용 사진첩: 앨범을 한 스터디·소모임에 묶는다. 모임은 지우지 않고 끝내는 방식이라 FK는 기본(삭제 막기)으로 둔다.
-- ON DELETE SET NULL은 쓰지 않는다: 비공개 모임 사진첩이 동아리 사진첩으로 바뀌어 버린다.
ALTER TABLE albums ADD COLUMN study_group_id BIGINT REFERENCES study_groups(id);
ALTER TABLE albums ADD COLUMN event_date DATE;
ALTER TABLE albums ADD CONSTRAINT ck_albums_group_or_activity CHECK (study_group_id IS NULL OR activity_id IS NULL);
ALTER TABLE albums ADD CONSTRAINT ck_albums_group_private CHECK (study_group_id IS NULL OR is_public = FALSE);
CREATE INDEX IF NOT EXISTS idx_albums_group ON albums(study_group_id, created_at);
