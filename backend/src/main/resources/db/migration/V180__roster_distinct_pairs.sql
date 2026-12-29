CREATE TABLE IF NOT EXISTS roster_distinct_pairs (
    lower_id BIGINT NOT NULL REFERENCES eligible_members(id) ON DELETE CASCADE,
    upper_id BIGINT NOT NULL REFERENCES eligible_members(id) ON DELETE CASCADE,
    PRIMARY KEY (lower_id, upper_id),
    CHECK (lower_id < upper_id)
);
CREATE INDEX IF NOT EXISTS idx_roster_distinct_upper ON roster_distinct_pairs (upper_id);
