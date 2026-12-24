ALTER TABLE study_sessions ADD COLUMN start_time VARCHAR(5);
ALTER TABLE study_sessions ADD COLUMN place VARCHAR(200);
ALTER TABLE study_sessions ADD COLUMN homework TEXT;
ALTER TABLE study_sessions ADD COLUMN homework_due_at TIMESTAMP;
ALTER TABLE study_sessions ADD COLUMN homework_reminded_at TIMESTAMP;

CREATE INDEX idx_group_events_study_session ON group_events(study_session_id);

-- A round made from a confirmed meeting starts with the meeting's own time and place, so the first edit in the new form does not blank them.
UPDATE study_sessions SET
    start_time = (SELECT TO_CHAR(MIN(e.starts_at), 'HH24:MI') FROM group_events e WHERE e.study_session_id = study_sessions.id),
    place = (SELECT MIN(e.place) FROM group_events e WHERE e.study_session_id = study_sessions.id)
WHERE EXISTS (SELECT 1 FROM group_events e WHERE e.study_session_id = study_sessions.id);

CREATE TABLE study_session_links (
    session_id BIGINT NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    label VARCHAR(120),
    url VARCHAR(500) NOT NULL,
    PRIMARY KEY (session_id, position)
);

CREATE TABLE study_homework_submissions (
    id BIGSERIAL PRIMARY KEY,
    session_id BIGINT NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
    -- The notes go with the account even when an older version of the server, which does not know this table, deletes it.
    student_id VARCHAR(50) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    note VARCHAR(1000),
    done_at TIMESTAMP NOT NULL,
    CONSTRAINT uk_study_homework_submission UNIQUE (session_id, student_id)
);
CREATE INDEX idx_study_homework_submissions_student ON study_homework_submissions(student_id);
