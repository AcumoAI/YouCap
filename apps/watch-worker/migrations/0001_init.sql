CREATE TABLE IF NOT EXISTS videos (
  short_id TEXT PRIMARY KEY,
  manifest_url TEXT NOT NULL,
  thumbnail_url TEXT,
  title TEXT NOT NULL,
  duration_sec REAL NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  manage_secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_videos_created_at ON videos (created_at DESC);
