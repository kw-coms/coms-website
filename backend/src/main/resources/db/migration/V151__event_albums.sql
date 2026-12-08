-- 행사 사진첩: 앨범(활동에 하나씩 붙이거나 따로 만듦)과, 다시 인코딩한 표시용·썸네일 사진.
CREATE TABLE IF NOT EXISTS albums (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(120) NOT NULL,
    description VARCHAR(500),
    activity_id BIGINT,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_by_member_id BIGINT REFERENCES members(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL,
    CONSTRAINT uk_albums_activity UNIQUE (activity_id)
);

CREATE TABLE IF NOT EXISTS album_photos (
    id BIGSERIAL PRIMARY KEY,
    album_id BIGINT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    uploader_member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    uploader_name VARCHAR(60) NOT NULL,
    stored_name VARCHAR(80) NOT NULL,
    thumb_name VARCHAR(80) NOT NULL,
    size_bytes BIGINT NOT NULL,
    width INT NOT NULL,
    height INT NOT NULL,
    created_at TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_album_photos_album ON album_photos(album_id);
CREATE INDEX IF NOT EXISTS idx_album_photos_uploader ON album_photos(uploader_member_id, created_at);
