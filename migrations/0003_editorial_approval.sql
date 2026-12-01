-- An approval is a human editorial decision, not a score inferred from length.
-- Existing posts have no review row and therefore remain unpublished to visitors
-- until their source, rights, and unique contribution have been checked.
CREATE TABLE IF NOT EXISTS editorial_reviews (
  post_id TEXT PRIMARY KEY REFERENCES posts(id),
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  reviewed_at TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  content_origin TEXT NOT NULL CHECK (content_origin IN ('original', 'licensed', 'commentary')),
  rights_basis TEXT NOT NULL,
  value_added TEXT NOT NULL,
  ads_approved INTEGER NOT NULL DEFAULT 0 CHECK (ads_approved IN (0, 1)),
  CHECK (decision <> 'approved' OR (
    LENGTH(TRIM(reviewer)) >= 2 AND
    LENGTH(TRIM(rights_basis)) >= 10 AND
    LENGTH(TRIM(value_added)) >= 80
  ))
);

CREATE INDEX IF NOT EXISTS idx_editorial_reviews_decision ON editorial_reviews(decision, ads_approved);
