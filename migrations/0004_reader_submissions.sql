-- Reader-written text submissions, moderation and reports.
-- Additive only: this migration creates new tables and indexes and does not
-- change, publish, or approve any existing post, review, comment, or vote.
-- Deploy the Worker that reads post_authorship only after this is applied.

-- Private review queue. Nothing here is public until an operator approves it,
-- at which point a posts row, an editorial_reviews row, and a post_authorship
-- row are created together.
CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'humor',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_name TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'write' CHECK (origin IN ('write', 'humor_lab')),
  ai_assisted INTEGER NOT NULL DEFAULT 0 CHECK (ai_assisted IN (0, 1)),
  rights_version TEXT NOT NULL,
  rights_confirmed_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'changes_requested')),
  status_token_hash TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  ip_hash TEXT,
  content_hash TEXT NOT NULL,
  spam_flags TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewer TEXT,
  public_reason TEXT,
  internal_note TEXT,
  post_id TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_submissions_status_time ON submissions(status, created_at);
CREATE INDEX IF NOT EXISTS idx_submissions_visitor_time ON submissions(visitor_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_ip_time ON submissions(ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_hash ON submissions(content_hash);

-- Who actually wrote a published post. Posts without a row here keep their
-- existing meaning (editorial material or AI-written fiction via
-- editorial_reviews.content_origin).
CREATE TABLE IF NOT EXISTS post_authorship (
  post_id TEXT PRIMARY KEY REFERENCES posts(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('reader')),
  submission_id TEXT NOT NULL UNIQUE REFERENCES submissions(id),
  display_name TEXT NOT NULL,
  ai_assisted INTEGER NOT NULL DEFAULT 0 CHECK (ai_assisted IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS content_reports (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('copyright', 'privacy', 'hate', 'sexual', 'spam', 'other')),
  detail TEXT,
  visitor_key TEXT NOT NULL,
  ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolver TEXT,
  UNIQUE (target_type, target_id, visitor_key)
);

CREATE INDEX IF NOT EXISTS idx_reports_status_time ON content_reports(status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_target ON content_reports(target_type, target_id, status);
CREATE INDEX IF NOT EXISTS idx_reports_visitor_time ON content_reports(visitor_key, created_at DESC);

-- Audit trail of every moderation decision (human or automatic).
CREATE TABLE IF NOT EXISTS moderation_actions (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_moderation_target ON moderation_actions(target_type, target_id, created_at DESC);
