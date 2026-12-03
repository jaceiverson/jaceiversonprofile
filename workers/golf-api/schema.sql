-- Found golf balls. Apply with:
--   wrangler d1 execute golf-finds --remote --file=schema.sql   (use --local for wrangler dev)
CREATE TABLE IF NOT EXISTS finds (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  course      TEXT NOT NULL,
  city        TEXT,
  state       TEXT,
  lat         REAL,
  lon         REAL,
  hole        INTEGER,            -- NULL when the finder wasn't sure
  spot        TEXT NOT NULL,      -- Tee box, Fairway, Rough, Bunker, Water, Trees, Green, Out of bounds, Other
  spot_detail TEXT,
  name        TEXT,
  note        TEXT,               -- private: not returned by GET /api/golf/finds
  found_on    TEXT NOT NULL,      -- YYYY-MM-DD
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  ip_hash     TEXT,               -- salted hash, only for rate limiting
  hidden      INTEGER NOT NULL DEFAULT 0  -- set to 1 to pull a spam entry off the map
);
CREATE INDEX IF NOT EXISTS finds_ip_time ON finds (ip_hash, created_at);
