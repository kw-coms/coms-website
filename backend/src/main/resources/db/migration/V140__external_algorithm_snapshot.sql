CREATE TABLE IF NOT EXISTS external_algorithm_snapshot (
    id INTEGER PRIMARY KEY,
    snapshot_json TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT ck_external_algorithm_snapshot_singleton CHECK (id = 1)
);
