-- Bytes of each community attachment, so a member's total can be capped. Existing rows count as 0.
ALTER TABLE community_post_images ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE community_post_videos ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE community_post_files ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
-- The cover image sits on the post row itself.
ALTER TABLE community_posts ADD COLUMN image_file_size BIGINT NOT NULL DEFAULT 0;
-- The deletion archive keeps the files on disk, so its rows carry the size too and keep counting toward the quota.
ALTER TABLE deleted_community_post_images ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
ALTER TABLE deleted_community_post_media ADD COLUMN file_size BIGINT NOT NULL DEFAULT 0;
