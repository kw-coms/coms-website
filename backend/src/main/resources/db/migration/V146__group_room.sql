ALTER TABLE study_groups ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'STUDY';
ALTER TABLE study_groups ADD CONSTRAINT ck_study_group_kind CHECK (kind IN ('STUDY', 'CLUB'));
-- Chat change counter. Bumped under the group row lock, so seq order is commit order.
ALTER TABLE study_groups ADD COLUMN room_seq BIGINT NOT NULL DEFAULT 0;

CREATE TABLE group_notices (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    author_member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    title VARCHAR(120) NOT NULL,
    body TEXT NOT NULL,
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_group_notices_group ON group_notices(group_id, pinned, id DESC);
CREATE INDEX idx_group_notices_author ON group_notices(author_member_id);

-- A deleted message and a purged member's message stay as a tombstone: empty body, no author.
CREATE TABLE group_messages (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    author_member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
    body VARCHAR(1000) NOT NULL,
    changed_seq BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP
);
CREATE INDEX idx_group_messages_group ON group_messages(group_id, id);
CREATE UNIQUE INDEX uk_group_messages_seq ON group_messages(group_id, changed_seq);
CREATE INDEX idx_group_messages_author ON group_messages(author_member_id);

CREATE TABLE group_read_states (
    id BIGSERIAL PRIMARY KEY,
    group_id BIGINT NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    last_read_message_id BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_group_read_state UNIQUE (group_id, member_id)
);
