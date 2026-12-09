-- 1~10 ratings a member leaves on learning content. target_kind is an allowlisted kind (UNIT now; CTF and ALGORITHM can follow),
-- target_id is validated by the service against that kind's catalogue, so the table holds no foreign key for it.
CREATE TABLE content_ratings (
    id BIGSERIAL PRIMARY KEY,
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    target_kind VARCHAR(20) NOT NULL,
    target_id VARCHAR(80) NOT NULL,
    score SMALLINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_content_ratings_score CHECK (score BETWEEN 1 AND 10),
    CONSTRAINT uk_content_ratings_member_target UNIQUE (student_id, target_kind, target_id)
);

CREATE INDEX idx_content_ratings_target ON content_ratings(target_kind, target_id);
