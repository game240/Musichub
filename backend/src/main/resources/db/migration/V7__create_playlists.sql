-- Custom playlists and ordered playlist items (duplicate tracks allowed per playlist)
CREATE TABLE playlist (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        VARCHAR(120) NOT NULL,
    description VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_playlist_user_updated
    ON playlist(user_id, updated_at DESC, id DESC);

CREATE TABLE playlist_item (
    id            BIGSERIAL PRIMARY KEY,
    playlist_id   BIGINT NOT NULL REFERENCES playlist(id) ON DELETE CASCADE,
    music_file_id BIGINT NOT NULL REFERENCES music_file(id) ON DELETE CASCADE,
    position      INT NOT NULL,
    added_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_playlist_item_order
    ON playlist_item(playlist_id, position ASC, id ASC);

CREATE INDEX idx_playlist_item_track
    ON playlist_item(playlist_id, music_file_id);
