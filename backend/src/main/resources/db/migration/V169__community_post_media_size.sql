-- Bytes of each community attachment, so a member's total can be capped. Existing rows count as 0.
ALTER TABLE community_post_images ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE community_post_videos ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE community_post_files ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
