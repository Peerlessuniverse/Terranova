-- TERRA GRANUMA — Cloudflare D1 Initial Schema (1:1 parity with server.py SQLite)

CREATE TABLE IF NOT EXISTS pemain(
  id INTEGER PRIMARY KEY,
  data TEXT
);

CREATE TABLE IF NOT EXISTS receipt(
  id TEXT PRIMARY KEY,
  aksi TEXT,
  kota TEXT,
  pesan TEXT
);

CREATE TABLE IF NOT EXISTS akun(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  dibuat REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS sesi(
  token TEXT PRIMARY KEY,
  akun_id INTEGER NOT NULL REFERENCES akun(id),
  kedaluwarsa REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS pemain_akun(
  akun_id INTEGER PRIMARY KEY REFERENCES akun(id),
  data TEXT
);

CREATE TABLE IF NOT EXISTS config_version(
  version INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version INTEGER NOT NULL,
  actor TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS lapak(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  penjual_id INTEGER NOT NULL,
  barang TEXT NOT NULL,
  gram INTEGER NOT NULL,
  harga INTEGER NOT NULL,
  status TEXT NOT NULL,
  pembeli_id INTEGER,
  dibuat REAL NOT NULL,
  selesai REAL
);

CREATE TABLE IF NOT EXISTS toko(
  penjual_id INTEGER PRIMARY KEY,
  nama TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  buka INTEGER NOT NULL DEFAULT 0,
  diperbarui REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  akun_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  rating INTEGER NOT NULL,
  message TEXT NOT NULL,
  consent INTEGER NOT NULL,
  created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS sponsor(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  paket TEXT NOT NULL,
  logo BLOB NOT NULL,
  logo_mime TEXT NOT NULL,
  mulai REAL NOT NULL,
  selesai REAL NOT NULL,
  dibuat REAL NOT NULL,
  catatan TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS event_sponsor(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sponsor_id INTEGER NOT NULL,
  judul TEXT NOT NULL,
  deskripsi TEXT NOT NULL DEFAULT '',
  jenis TEXT NOT NULL,
  nilai INTEGER NOT NULL,
  mulai REAL NOT NULL,
  selesai REAL NOT NULL,
  dibuat REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS donasi_gc(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  akun_id INTEGER NOT NULL,
  gc INTEGER NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  oleh TEXT NOT NULL,
  waktu REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS blokir(
  akun_id INTEGER PRIMARY KEY,
  alasan TEXT NOT NULL DEFAULT '',
  oleh TEXT NOT NULL,
  waktu REAL NOT NULL
);

-- Workers-specific lightweight tables (replacing in-memory Python dicts)
CREATE TABLE IF NOT EXISTS alun_hadir(
  akun_id INTEGER PRIMARY KEY,
  ruang INTEGER NOT NULL DEFAULT 1,
  x INTEGER NOT NULL DEFAULT 640,
  y INTEGER NOT NULL DEFAULT 420,
  waktu REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limit(
  kunci TEXT NOT NULL,
  waktu REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_kunci ON rate_limit(kunci, waktu);
CREATE INDEX IF NOT EXISTS idx_sesi_kedaluwarsa ON sesi(kedaluwarsa);
CREATE INDEX IF NOT EXISTS idx_lapak_status ON lapak(status, penjual_id);
CREATE INDEX IF NOT EXISTS idx_alun_hadir_ruang ON alun_hadir(ruang, waktu);

INSERT OR IGNORE INTO config_version(version, data, created_at)
VALUES(
  1,
  '{"version":1,"starter_gc":1000000,"stress_starter_gc":100000,"pickup_reward_gc":100,"pickup_daily_cap_gc":2000,"rare_boost_daily_cap_gc":5000,"price_multiplier":1.0,"support_url":null,"sponsor_contact_url":null,"soundtrack_url":null}',
  unixepoch()
);

INSERT OR IGNORE INTO admin_audit(id, version, actor, reason, created_at)
VALUES(1, 1, 'system', 'initial feature freeze v1.0 seed', unixepoch());
