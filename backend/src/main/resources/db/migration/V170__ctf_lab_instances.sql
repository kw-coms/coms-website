-- Live CTF lab instances (docs/ctf-live-labs.md sections 2 and 6). A row is kept after its instance stops:
-- the hourly start quota counts it, and its flag is still accepted for a short grace after the end.
CREATE TABLE IF NOT EXISTS ctf_lab_instance (
    id VARCHAR(16) PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    lab_id VARCHAR(32) NOT NULL,
    state VARCHAR(10) NOT NULL,
    -- member_id while running, NULL once stopped. Its unique constraint allows one running instance per member;
    -- this stands in for a partial unique index (member_id WHERE state = 'running'), which H2 does not have.
    running_member_id BIGINT,
    created_at TIMESTAMP NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    last_seen_at TIMESTAMP NOT NULL,
    CONSTRAINT uk_ctf_lab_instance_running UNIQUE (running_member_id),
    CONSTRAINT ck_ctf_lab_instance_state CHECK (
        (state = 'running' AND running_member_id IS NOT NULL AND running_member_id = member_id)
        OR (state = 'stopped' AND running_member_id IS NULL))
);

-- The hourly start count per member, and a member's instances when a flag is submitted.
CREATE INDEX IF NOT EXISTS idx_ctf_lab_instance_member ON ctf_lab_instance(member_id, created_at);
-- The global count of running instances.
CREATE INDEX IF NOT EXISTS idx_ctf_lab_instance_state ON ctf_lab_instance(state);

-- A start locks its one row (V171) first, so counting the running instances and inserting the new one
-- happen for one start at a time and the global cap cannot be raced past.
CREATE TABLE IF NOT EXISTS ctf_lab_start_lock (id SMALLINT PRIMARY KEY);
