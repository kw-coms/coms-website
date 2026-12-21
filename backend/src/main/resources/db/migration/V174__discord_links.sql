CREATE TABLE discord_links (
    member_id BIGINT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    discord_id VARCHAR(20) UNIQUE,
    nonce VARCHAR(64) UNIQUE,
    expires_at BIGINT
);

CREATE TABLE discord_cohort_roles (
    generation VARCHAR(12) PRIMARY KEY,
    role_id VARCHAR(20) UNIQUE NOT NULL
);
