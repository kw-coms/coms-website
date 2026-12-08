-- Profile v2: a member's own photo, the background they equip, and rewards the club hands out.
-- Badges and backgrounds earned from activity (CTF, study, community, attendance, hackathon) are computed on
-- read from those tables and are not stored here. Only what an operator creates or grants is.

-- Up to eight links (was four), each up to 200 characters, as a JSON array.
ALTER TABLE member_profiles ALTER COLUMN links SET DATA TYPE VARCHAR(2400);

-- The equipped profile background: a reward id the member has unlocked (bg:plain, bg:grid, ..., custom:<id>).
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS background VARCHAR(40) NOT NULL DEFAULT 'bg:plain';

-- The profile photo: two re-encoded square JPEGs (96 and 400 px). The original upload is never kept.
CREATE TABLE IF NOT EXISTS member_avatars (
    student_id VARCHAR(255) PRIMARY KEY REFERENCES members(student_id) ON DELETE CASCADE,
    small_name VARCHAR(80) NOT NULL,
    large_name VARCHAR(80) NOT NULL,
    updated_at TIMESTAMP NOT NULL
);

-- A reward an operator made for a contest or event: a badge or a profile background, with optional art.
CREATE TABLE IF NOT EXISTS custom_rewards (
    id BIGSERIAL PRIMARY KEY,
    type VARCHAR(16) NOT NULL CHECK (type IN ('BADGE', 'BACKGROUND')),
    name VARCHAR(40) NOT NULL,
    description VARCHAR(200) NOT NULL DEFAULT '',
    rarity VARCHAR(16) NOT NULL CHECK (rarity IN ('COMMON', 'RARE', 'EPIC', 'LEGENDARY')),
    art_key VARCHAR(40) NOT NULL,
    image_name VARCHAR(80),
    created_by_student_id VARCHAR(255),
    created_at TIMESTAMP NOT NULL
);

-- Who holds a custom reward. A member holds each reward at most once, and leaving the club removes their grants.
CREATE TABLE IF NOT EXISTS reward_grants (
    id BIGSERIAL PRIMARY KEY,
    reward_id BIGINT NOT NULL REFERENCES custom_rewards(id) ON DELETE CASCADE,
    student_id VARCHAR(255) NOT NULL REFERENCES members(student_id) ON DELETE CASCADE,
    reason VARCHAR(200) NOT NULL DEFAULT '',
    granted_by_student_id VARCHAR(255),
    granted_at TIMESTAMP NOT NULL,
    CONSTRAINT uk_reward_grants_member UNIQUE (reward_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_reward_grants_student ON reward_grants(student_id);
