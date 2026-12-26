-- How a group looks: its colour (a profile colour token) and one picture kept as two JPEGs.
-- All nullable: a group that chose nothing is drawn from its id.
ALTER TABLE study_groups ADD COLUMN color VARCHAR(10);
ALTER TABLE study_groups ADD COLUMN picture_small_name VARCHAR(100);
ALTER TABLE study_groups ADD COLUMN picture_large_name VARCHAR(100);
ALTER TABLE study_groups ADD COLUMN picture_updated_at TIMESTAMP;
