-- QR scans of the golf-ball short link (jaceiverson.com/B). Separate D1 database from finds. Create and apply with:
--   wrangler d1 create golf-scans          (paste the printed id into wrangler.toml)
--   wrangler d1 execute golf-scans --remote --file=scans-schema.sql   (use --local for wrangler dev)
-- Location fields come from Cloudflare's IP lookup: city-level and approximate, not GPS.
CREATE TABLE IF NOT EXISTS scans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  scanned_at  TEXT NOT NULL DEFAULT (datetime('now')),   -- UTC
  ip_hash     TEXT,               -- same salted hash as finds.ip_hash, so a scan can be matched to a later find
  city        TEXT,
  region      TEXT,
  postal_code TEXT,
  country     TEXT,
  timezone    TEXT,
  lat         REAL,               -- approximate, from the IP
  lon         REAL,
  asn         INTEGER,
  network     TEXT,               -- carrier or ISP, e.g. T-Mobile USA
  colo        TEXT,               -- Cloudflare data center
  device      TEXT,               -- iPhone/iPad, Android, other device
  user_agent  TEXT,
  language    TEXT,               -- Accept-Language
  query       TEXT,               -- anything after /B?, in case different QR codes get tags later
  is_bot      INTEGER NOT NULL DEFAULT 0   -- link-preview bots: logged, but no Telegram ping
);
CREATE INDEX IF NOT EXISTS scans_time ON scans (scanned_at);
CREATE INDEX IF NOT EXISTS scans_ip_time ON scans (ip_hash, scanned_at);
