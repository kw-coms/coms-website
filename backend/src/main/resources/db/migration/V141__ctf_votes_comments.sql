CREATE TABLE IF NOT EXISTS ctf_tier_votes (
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    challenge_id VARCHAR(80) NOT NULL,
    tier SMALLINT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, challenge_id),
    CONSTRAINT ck_ctf_tier_vote_range CHECK (tier BETWEEN 1 AND 31)
);

CREATE INDEX IF NOT EXISTS idx_ctf_tier_votes_challenge ON ctf_tier_votes(challenge_id);

CREATE TABLE IF NOT EXISTS ctf_comments (
    id BIGSERIAL PRIMARY KEY,
    challenge_id VARCHAR(80) NOT NULL,
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ctf_comments_challenge ON ctf_comments(challenge_id, id);
