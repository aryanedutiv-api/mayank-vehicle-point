-- Mayank Vehicle Point — Cloudflare D1 schema
-- Apply with: wrangler d1 execute mayank-vehicle-point-db --remote --file=./schema.sql
-- NOTE: There is deliberately NO price column anywhere. Prices are discussed
-- directly with the business on WhatsApp.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  mobile      TEXT NOT NULL UNIQUE,          -- 10-digit Indian mobile, digits only
  pin_salt    TEXT NOT NULL,
  pin_hash    TEXT NOT NULL,                 -- SHA-256(salt + PIN), hex
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT NOT NULL UNIQUE,          -- SHA-256 of the bearer token, hex
  role        TEXT NOT NULL CHECK (role IN ('customer', 'admin')),
  customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,                 -- ISO-8601 UTC
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS vehicles (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  type          TEXT NOT NULL CHECK (type IN ('car', 'bike')),
  brand         TEXT NOT NULL,
  model         TEXT NOT NULL,
  variant       TEXT NOT NULL DEFAULT '',
  year          INTEGER NOT NULL,
  fuel          TEXT NOT NULL DEFAULT '',    -- Petrol / Diesel / CNG / Electric / Hybrid
  transmission  TEXT NOT NULL DEFAULT '',    -- Manual / Automatic (cars)
  km_driven     INTEGER NOT NULL DEFAULT 0,
  owner_count   INTEGER NOT NULL DEFAULT 1,  -- 1st owner, 2nd owner, ...
  color         TEXT NOT NULL DEFAULT '',
  registration  TEXT NOT NULL DEFAULT '',    -- e.g. DL8C AB 1234
  insurance     TEXT NOT NULL DEFAULT '',    -- e.g. Comprehensive till Mar 2027
  features      TEXT NOT NULL DEFAULT '',    -- comma-separated or free text
  photo_urls    TEXT NOT NULL DEFAULT '[]',  -- JSON array of image URLs (text)
  description   TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'available'
                CHECK (status IN ('available', 'sold', 'hidden')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vehicles_status_type ON vehicles(status, type);
CREATE INDEX IF NOT EXISTS idx_vehicles_created ON vehicles(created_at DESC);

CREATE TABLE IF NOT EXISTS sell_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  mobile        TEXT NOT NULL,
  type          TEXT NOT NULL DEFAULT 'car' CHECK (type IN ('car', 'bike')),
  brand         TEXT NOT NULL DEFAULT '',
  model         TEXT NOT NULL DEFAULT '',
  year          INTEGER,
  km_driven     INTEGER,
  message       TEXT NOT NULL DEFAULT '',
  intent        TEXT NOT NULL DEFAULT 'sell' CHECK (intent IN ('sell', 'exchange')),
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sell_requests_created ON sell_requests(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Default settings. The business WhatsApp number (+91 7880525654, provided by
-- the owner) is seeded so Contact Us -> https://wa.me/917880525654 works out
-- of the box; the admin can change it anytime in Admin → Settings.
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('business_name', 'Mayank Vehicle Point'),
  ('tagline', 'BUY • SELL • EXCHANGE'),
  ('whatsapp', '917880525654'),
  ('phone', ''),
  ('address', ''),
  ('hours', '');
