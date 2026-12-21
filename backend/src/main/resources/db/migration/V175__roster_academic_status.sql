ALTER TABLE eligible_members ADD COLUMN academic_status VARCHAR(12) NOT NULL DEFAULT 'AUTO'
    CHECK (academic_status IN ('AUTO', 'STUDENT', 'GRADUATE'));

CREATE TABLE discord_department_roles (
    department VARCHAR(100) PRIMARY KEY,
    role_id VARCHAR(20) UNIQUE,
    legacy_id VARCHAR(20) UNIQUE,
    CHECK (role_id IS NOT NULL OR legacy_id IS NOT NULL)
);
