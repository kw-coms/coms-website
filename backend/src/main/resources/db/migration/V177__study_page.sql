ALTER TABLE study_groups ADD COLUMN audience VARCHAR(500);
ALTER TABLE study_groups ADD COLUMN preparation VARCHAR(1000);
-- The files of a study's rounds stay with the group until its leader opens them to every full member.
ALTER TABLE study_groups ADD COLUMN materials_open BOOLEAN NOT NULL DEFAULT FALSE;
-- What was done in the round. Every full member can read it, unlike the round's notes.
ALTER TABLE study_sessions ADD COLUMN log TEXT;
