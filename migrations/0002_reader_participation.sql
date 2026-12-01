ALTER TABLE posts ADD COLUMN editor_note TEXT;
ALTER TABLE comments ADD COLUMN visitor_key TEXT;

CREATE INDEX IF NOT EXISTS idx_comments_visitor_time ON comments(visitor_key, created_at DESC);
