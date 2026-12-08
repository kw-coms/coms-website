-- Custom opening options for groups.
ALTER TABLE study_groups ADD COLUMN join_mode VARCHAR(10) NOT NULL DEFAULT 'APPROVAL';
ALTER TABLE study_groups ADD CONSTRAINT ck_study_group_join_mode CHECK (join_mode IN ('OPEN', 'APPROVAL', 'INVITE'));
ALTER TABLE study_groups ADD COLUMN schedule_days VARCHAR(40);
ALTER TABLE study_groups ADD COLUMN start_time VARCHAR(5);
ALTER TABLE study_groups ADD COLUMN online_url VARCHAR(300);
ALTER TABLE study_groups ADD COLUMN level VARCHAR(20);
ALTER TABLE study_groups ADD COLUMN roadmap_node_id VARCHAR(80);
ALTER TABLE study_groups ADD COLUMN invite_code VARCHAR(64);
ALTER TABLE study_groups ADD COLUMN hidden BOOLEAN NOT NULL DEFAULT FALSE;

-- Date polls inside a group reuse meeting_polls.
ALTER TABLE meeting_polls ADD COLUMN study_group_id BIGINT REFERENCES study_groups(id) ON DELETE CASCADE;
CREATE INDEX idx_meeting_polls_group ON meeting_polls(study_group_id);

CREATE TABLE group_events (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    starts_at TIMESTAMP NOT NULL,
    place VARCHAR(200),
    source_poll_id BIGINT UNIQUE REFERENCES meeting_polls(id) ON DELETE SET NULL,
    -- the attendance round made when a study confirmed this meeting; editing the round moves the meeting too
    study_session_id BIGINT REFERENCES study_sessions(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_group_events_group ON group_events(group_id, starts_at);
