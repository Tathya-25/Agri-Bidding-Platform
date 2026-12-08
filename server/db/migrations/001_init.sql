-- 001_init: full MVP schema (see docs/ARCHITECTURE_AND_PLAN.md §3).
-- IDs are TEXT UUIDs, times are INTEGER epoch milliseconds, money is INTEGER rupees.
-- "Contractor" is not a role: it is derived from contracts.contractor_id.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('producer', 'bidder')),
  display_name  TEXT NOT NULL,
  org_name      TEXT,
  phone         TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,           -- SHA-256 of the cookie token; raw token never stored
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE legal_acceptances (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_key     TEXT NOT NULL CHECK (policy_key IN ('producer_terms', 'bidder_terms')),
  policy_version TEXT NOT NULL,
  context        TEXT NOT NULL CHECK (context IN ('registration', 'post_order', 'place_bid', 'accept_bid')),
  subject_id     TEXT,                   -- work order / bid id the acceptance was given for
  accepted_at    INTEGER NOT NULL,
  ip             TEXT,
  user_agent     TEXT
);
CREATE INDEX idx_legal_user ON legal_acceptances(user_id, accepted_at);

CREATE TABLE work_orders (
  id                   TEXT PRIMARY KEY,
  producer_id          TEXT NOT NULL REFERENCES users(id),
  title                TEXT NOT NULL,
  crop_type            TEXT NOT NULL,
  area_acres           REAL NOT NULL CHECK (area_acres > 0),
  village              TEXT NOT NULL,
  district             TEXT NOT NULL,
  state                TEXT NOT NULL,
  location_note        TEXT,
  description          TEXT,
  image_path           TEXT,             -- relative to DATA_DIR/uploads
  image_is_placeholder INTEGER NOT NULL DEFAULT 0 CHECK (image_is_placeholder IN (0, 1)),
  harvest_window_start INTEGER,
  harvest_window_end   INTEGER,
  bidding_closes_at    INTEGER NOT NULL,
  status               TEXT NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'assigned', 'closed', 'expired', 'cancelled')),
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  CHECK (harvest_window_end IS NULL OR harvest_window_start IS NULL OR harvest_window_end >= harvest_window_start)
);
CREATE INDEX idx_work_orders_status ON work_orders(status, bidding_closes_at);
CREATE INDEX idx_work_orders_producer ON work_orders(producer_id, status);

CREATE TABLE bids (
  id            TEXT PRIMARY KEY,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  bidder_id     TEXT NOT NULL REFERENCES users(id),
  amount_inr    INTEGER NOT NULL CHECK (amount_inr > 0),
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'accepted', 'rejected', 'expired')),
  created_at    INTEGER NOT NULL,
  decided_at    INTEGER,
  UNIQUE (work_order_id, bidder_id)
);
CREATE INDEX idx_bids_bidder ON bids(bidder_id, status);
-- At most one accepted bid per work order, enforced by the database itself.
CREATE UNIQUE INDEX uq_bids_one_accepted ON bids(work_order_id) WHERE status = 'accepted';

CREATE TABLE ai_recommendations (
  id            TEXT PRIMARY KEY,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  source        TEXT NOT NULL CHECK (source IN ('gemini', 'deterministic')),
  model         TEXT,
  payload_json  TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_ai_recommendations_order ON ai_recommendations(work_order_id, created_at);

CREATE TABLE contracts (
  id                   TEXT PRIMARY KEY,
  work_order_id        TEXT NOT NULL UNIQUE REFERENCES work_orders(id),
  bid_id               TEXT NOT NULL UNIQUE REFERENCES bids(id),
  producer_id          TEXT NOT NULL REFERENCES users(id),
  contractor_id        TEXT NOT NULL REFERENCES users(id),
  agreed_amount_inr    INTEGER NOT NULL CHECK (agreed_amount_inr > 0),
  status               TEXT NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'submitted_for_review', 'verified')),
  verification_outcome TEXT CHECK (verification_outcome IN ('done', 'half_done', 'not_done')),
  ai_recommendation_id TEXT REFERENCES ai_recommendations(id),
  created_at           INTEGER NOT NULL,
  submitted_at         INTEGER,
  verified_at          INTEGER,
  -- outcome is set exactly when the contract is verified
  CHECK ((status = 'verified') = (verification_outcome IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX idx_contracts_producer ON contracts(producer_id, status);
CREATE INDEX idx_contracts_contractor ON contracts(contractor_id, status);

CREATE TABLE completion_submissions (
  id            TEXT PRIMARY KEY,
  contract_id   TEXT NOT NULL UNIQUE REFERENCES contracts(id),
  contractor_id TEXT NOT NULL REFERENCES users(id),
  note          TEXT,
  submitted_at  INTEGER NOT NULL
);

CREATE TABLE submission_photos (
  id            TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES completion_submissions(id),
  file_name     TEXT NOT NULL,           -- relative to DATA_DIR/uploads
  -- svg+xml exists only for seeded placeholder proofs; the upload middleware rejects user SVGs.
  mime          TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/svg+xml')),
  size_bytes    INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_submission_photos_submission ON submission_photos(submission_id);

CREATE TABLE comments (
  id          TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id),
  author_id   TEXT NOT NULL REFERENCES users(id),
  body        TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_comments_contract ON comments(contract_id, created_at);

CREATE TABLE reviews (
  id            TEXT PRIMARY KEY,
  contract_id   TEXT NOT NULL UNIQUE REFERENCES contracts(id),
  producer_id   TEXT NOT NULL REFERENCES users(id),
  contractor_id TEXT NOT NULL REFERENCES users(id),
  rating        INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body          TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at    INTEGER NOT NULL
);
CREATE INDEX idx_reviews_contractor ON reviews(contractor_id, created_at);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  link       TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, created_at);
