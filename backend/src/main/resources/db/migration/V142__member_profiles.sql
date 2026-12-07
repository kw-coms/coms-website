-- A member's own profile page (/members/{studentId}): what they write about themselves and how it looks.
-- One row per member, created the first time they save. interests, links and featured_badges are JSON
-- arrays the service validates (fixed interest list, https links, badges the member has earned).
CREATE TABLE IF NOT EXISTS member_profiles (
    student_id VARCHAR(255) PRIMARY KEY REFERENCES members(student_id) ON DELETE CASCADE,
    headline VARCHAR(60) NOT NULL DEFAULT '',
    bio VARCHAR(500) NOT NULL DEFAULT '',
    interests VARCHAR(400) NOT NULL DEFAULT '[]',
    links VARCHAR(1200) NOT NULL DEFAULT '[]',
    color VARCHAR(16) NOT NULL DEFAULT 'blue',
    featured_badges VARCHAR(400) NOT NULL DEFAULT '[]',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
