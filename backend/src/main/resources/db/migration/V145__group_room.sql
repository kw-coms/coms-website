ALTER TABLE study_groups ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'STUDY';
ALTER TABLE study_groups ADD CONSTRAINT ck_study_group_kind CHECK (kind IN ('STUDY', 'CLUB'));

CREATE TABLE group_notices (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    author_student_id VARCHAR(50),
    title VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_group_notices_group ON group_notices(group_id, pinned DESC, id DESC);

CREATE TABLE group_messages (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    author_student_id VARCHAR(50) NOT NULL,
    body VARCHAR(1000) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_group_messages_group ON group_messages(group_id, id);
CREATE INDEX idx_group_messages_author ON group_messages(author_student_id);

CREATE TABLE group_read_states (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    last_read_message_id BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_group_read_state UNIQUE (group_id, member_id)
);
