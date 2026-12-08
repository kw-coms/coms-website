-- Optimistic lock for members (Member.version). A save from a stale copy now fails with 409
-- instead of writing back an old role, password or token version.
ALTER TABLE members ADD COLUMN version BIGINT NOT NULL DEFAULT 0;
