CREATE TABLE IF NOT EXISTS ctf_solves (
    id BIGSERIAL PRIMARY KEY,
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    challenge_id VARCHAR(80) NOT NULL,
    solved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_ctf_solve UNIQUE (student_id, challenge_id)
);

CREATE INDEX IF NOT EXISTS idx_ctf_solves_challenge ON ctf_solves(challenge_id);
