"""Server lokal TERRA GRANUMA — Final Feature Freeze v1.0 (Chapter I: The Calling of Gaia).

Pustaka standar Python 3 + SQLite (WAL), transaksi atomik, UUID idempotency, Lazy Tick,
Realistic_v1, 282 material + 307 mesin (288 canonical + 19 alias), 15 tanaman + Vitalitas,
GT01–09 + PR01–10 + TR01–05 + GSG, WtE/DRES rumahan, sungai mengalir, pasar NPC,
sandbox top-up, peringkat pemain, admin config audit, dan feedback lokal.
"""
import gzip
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
import urllib.parse
import uuid
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from engine.catalog import load_seed, make_quote, query_catalog
from engine import alun as ALUN
from engine import sponsor as SPONSOR
from engine import event_sponsor as EVENT
from engine.gameplay import (
    DEFAULT_CONFIG,
    TITIK_DALAM,
    TITIK_LUAR,
    TITIK_POHON,
    aksi,
    auto_klaim,
    efek_mesin,
    meta_statis,
    migrasi_state,
    perlu,
    push_celebration,
    ringkasan_ekstra,
    road_y,
    settle_waktu,
    state_awal,
)

ROOT = Path(__file__).resolve().parent
_RIBUAN = re.compile(r"(?<=\d),(?=\d{3}(?!\d))")


META_STATIS_CACHE = meta_statis()  # teks misi, geometri lahan, paket: tetap selama proses server hidup


def angka_id(teks):
    """Pesan engine memakai f"{x:,}" (450,000); tampilkan pemisah ribuan Indonesia (450.000)."""
    return _RIBUAN.sub(".", teks) if isinstance(teks, str) else teks
# TN_DB_PATH: on Fly.io the database lives on the mounted volume (/data) so it survives restarts and deploys
DB_PATH = Path(os.environ.get("TN_DB_PATH") or (ROOT / "gaia.sqlite3"))

# ---------------------------------------------------------------- akun & sesi
PBKDF2_ITER = 240_000
SESI_DETIK = 30 * 24 * 3600
COOKIE = "tn_sesi"
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.]{3,24}$")
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
GAGAL_LOGIN = {}
GAGAL_LOCK = threading.Lock()
RATE_DAFTAR = {}       # ip -> [timestamps of account registrations]
RATE_FEEDBACK = {}     # akun_id -> [timestamps of feedback posts]
RATE_LOCK = threading.Lock()
DAFTAR_LIMIT_PER_JAM = int(os.environ.get("TN_DAFTAR_LIMIT", "10"))
FEEDBACK_LIMIT_PER_JAM = int(os.environ.get("TN_FEEDBACK_LIMIT", "10"))


def _cek_rate(bucket, kunci, maks, jendela_detik, pesan):
    if maks <= 0:
        return
    kini = time.time()
    with RATE_LOCK:
        daftar = [t for t in bucket.get(kunci, []) if kini - t < jendela_detik]
        perlu(len(daftar) < maks, pesan)
        daftar.append(kini)
        bucket[kunci] = daftar
# Admin Config hanya untuk akun pemilik. Atur lewat env TN_ADMIN_USERS="nama1,nama2" (tanpa beda huruf besar/kecil).
ADMIN_USERS = {u.strip().lower() for u in os.environ.get("TN_ADMIN_USERS", "Dewa_Penguji").split(",") if u.strip()}


def is_admin(akun):
    return bool(akun) and akun["username"].lower() in ADMIN_USERS


def hash_sandi(sandi, salt=None):
    salt = salt or os.urandom(16)
    return salt.hex(), hashlib.pbkdf2_hmac("sha256", sandi.encode("utf-8"), salt, PBKDF2_ITER).hex()


def cek_sandi(sandi, salt_hex, hash_hex):
    return hmac.compare_digest(hash_sandi(sandi, bytes.fromhex(salt_hex))[1], hash_hex)


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def buat_sesi(db, akun_id):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sesi WHERE kedaluwarsa < ?", (time.time(),))
    db.execute("INSERT INTO sesi VALUES(?,?,?)", (hash_token(token), akun_id, time.time() + SESI_DETIK))
    return token


def akun_dari_token(token):
    if not token:
        return None
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute(
            "SELECT a.id, a.username FROM sesi s JOIN akun a ON a.id = s.akun_id "
            "WHERE s.token = ? AND s.kedaluwarsa > ? AND a.id NOT IN (SELECT akun_id FROM blokir)",
            (hash_token(token), time.time()),
        ).fetchone()
    return {"id": row[0], "username": row[1]} if row else None


DITERIMA_CACHE = {}   # akun_id -> time it was last confirmed "accepted" (saves parsing the whole state on every plaza poll)


def sudah_diterima(akun_id):
    t = DITERIMA_CACHE.get(akun_id)
    if t and time.time() - t < 30:
        return True
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (akun_id,)).fetchone()
    ok = bool(row and json.loads(row[0]).get("diterima"))
    if ok:
        DITERIMA_CACHE[akun_id] = time.time()
    else:
        DITERIMA_CACHE.pop(akun_id, None)
    return ok


def get_active_config():
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute("SELECT version, data FROM config_version ORDER BY version DESC LIMIT 1").fetchone()
    if not row:
        return dict(DEFAULT_CONFIG)
    cfg = dict(DEFAULT_CONFIG)
    cfg.update(json.loads(row[1]))
    cfg["version"] = row[0]
    return cfg


def publish_config(updates, actor, reason):
    cfg = get_active_config()
    allowed_num = {
        "starter_gc": (100_000, 10_000_000),
        "pickup_reward_gc": (0, 5_000),
        "pickup_daily_cap_gc": (0, 50_000),
        "rare_boost_daily_cap_gc": (0, 50_000),
    }
    for k, (lo, hi) in allowed_num.items():
        if k in updates:
            v = int(updates[k])
            perlu(lo <= v <= hi, f"Parameter {k} harus di antara {lo} dan {hi}.")
            cfg[k] = v
    if "price_multiplier" in updates:
        pm = float(updates["price_multiplier"])
        perlu(0.5 <= pm <= 2.0, "price_multiplier harus antara 0.5 dan 2.0.")
        cfg["price_multiplier"] = round(pm, 2)
    for url_k in ("support_url", "sponsor_contact_url", "soundtrack_url"):
        if url_k in updates:
            val = updates[url_k]
            if val is None or str(val).strip() == "":
                cfg[url_k] = None
            else:
                sval = str(val).strip()
                perlu(sval.startswith("https://") and len(sval) <= 256, f"{url_k} wajib HTTPS valid.")
                cfg[url_k] = sval
    new_ver = int(cfg["version"]) + 1
    cfg["version"] = new_ver
    now = time.time()
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        db.execute("INSERT INTO config_version(version, data, created_at) VALUES(?,?,?)", (new_ver, json.dumps(cfg), now))
        db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)", (new_ver, actor[:40], reason[:200], now))
    return cfg


def rollback_config(target_ver, actor, reason):
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute("SELECT data FROM config_version WHERE version=?", (int(target_ver),)).fetchone()
        perlu(row is not None, f"Versi config {target_ver} tidak ditemukan.")
        old_data = json.loads(row[0])
        latest = db.execute("SELECT COALESCE(MAX(version), 1) FROM config_version").fetchone()[0]
        new_ver = latest + 1
        old_data["version"] = new_ver
        now = time.time()
        db.execute("INSERT INTO config_version(version, data, created_at) VALUES(?,?,?)", (new_ver, json.dumps(old_data), now))
        db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)", (new_ver, actor[:40], f"ROLLBACK to v{target_ver}: {reason[:160]}", now))
    return old_data


def daftar_akun(data):
    username = str(data.get("username", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    sandi = str(data.get("password", ""))
    perlu(USERNAME_RE.match(username), "Nama pengguna 3–24 karakter: huruf, angka, titik atau garis bawah.")
    perlu(len(email) <= 254 and EMAIL_RE.match(email), "Alamat email tidak valid.")
    perlu(8 <= len(sandi) <= 128, "Kata sandi minimal 8 karakter.")
    salt, h = hash_sandi(sandi)
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        try:
            cur = db.execute(
                "INSERT INTO akun(username,email,salt,hash,dibuat) VALUES(?,?,?,?,?)",
                (username, email, salt, h, time.time()),
            )
        except sqlite3.IntegrityError:
            raise ValueError("Nama pengguna atau email sudah terdaftar. Silakan masuk.")
        return {"id": cur.lastrowid, "username": username}, buat_sesi(db, cur.lastrowid)


def masuk_akun(data, ip):
    kini = time.time()
    with GAGAL_LOCK:
        GAGAL_LOGIN[ip] = [t for t in GAGAL_LOGIN.get(ip, []) if kini - t < 600]
        perlu(len(GAGAL_LOGIN[ip]) < 8, "Terlalu banyak percobaan masuk. Coba lagi dalam 10 menit.")
    login = str(data.get("login", "")).strip()
    sandi = str(data.get("password", ""))
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute(
            "SELECT id, username, salt, hash FROM akun WHERE username = ? OR email = ?",
            (login, login.lower()),
        ).fetchone()
        if not row or not cek_sandi(sandi, row[2], row[3]):
            with GAGAL_LOCK:
                GAGAL_LOGIN.setdefault(ip, []).append(kini)
            raise ValueError("Nama pengguna/email atau kata sandi salah.")
        bl = db.execute("SELECT alasan FROM blokir WHERE akun_id=?", (row[0],)).fetchone()
        perlu(bl is None, "Akun ini diblokir admin" + (f": {bl[0]}" if bl and bl[0] else "") + ". Hubungi tim Terra Granuma bila ini keliru.")
        return {"id": row[0], "username": row[1]}, buat_sesi(db, row[0])


EVENT_CACHE = {"t": 0.0, "aktif": []}   # running sponsored events (re-read every 30 s or after an admin change)


def event_aktif():
    kini = time.time()
    if kini - EVENT_CACHE["t"] > 30:
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            EVENT_CACHE.update(t=kini, aktif=EVENT.daftar_aktif(db, kini))
    return EVENT_CACHE["aktif"]


def transaksi(akun_id, payload=None, key=None):
    cfg = get_active_config()
    cfg["event_bonus"] = EVENT.bonus(event_aktif())   # never stored in the config versions
    db = sqlite3.connect(DB_PATH, timeout=10)
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (akun_id,)).fetchone()
            s = migrasi_state(json.loads(row[0]), cfg) if row else state_awal(cfg["starter_gc"])
            kini = time.time()
            settle_waktu(s, kini)
            pesan = ""
            if payload:
                kanonik = json.dumps(payload, sort_keys=True)
                rkey = f"{akun_id}:{key}"
                lama = db.execute("SELECT aksi,kota,pesan FROM receipt WHERE id=?", (rkey,)).fetchone()
                if lama:
                    perlu(lama[0] == payload.get("aksi") and lama[1] == kanonik, "Kunci aksi berbeda isi.")
                    pesan = lama[2]
                else:
                    pesan = aksi(s, payload, kini, cfg)
                    db.execute("INSERT INTO receipt VALUES(?,?,?,?)", (rkey, payload.get("aksi", ""), kanonik, pesan))
            klaim = [angka_id(k) for k in auto_klaim(s, kini)]   # missions claim themselves (Evaluasi 29 Nov #2)
            db.execute("INSERT OR REPLACE INTO pemain_akun VALUES(?,?)", (akun_id, json.dumps(s)))
            return {"state": s, "meta": ringkasan_ekstra(s, kini, cfg), "pesan": angka_id(pesan), "klaim": klaim}
    finally:
        db.close()


def baca_state(akun_id):
    """Baca state tanpa menulis ke DB (untuk endpoint GET yang hanya menampilkan)."""
    cfg = get_active_config()
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        row = db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (akun_id,)).fetchone()
    if not row:
        return None
    s = migrasi_state(json.loads(row[0]), cfg)
    settle_waktu(s, time.time())
    return s


# ---------------------------------------------------------------- Alun-alun Bersama (shared map + booths)
HADIR = {}            # akun_id -> {"x", "y", "t"}: who is on the shared map right now (memory only)
PROFIL_CACHE = {}     # akun_id -> (time, public profile) to avoid reading the state every 2 s
HADIR_LOCK = threading.Lock()


def profil_cache(akun_id, segar=False):
    kini = time.time()
    c = PROFIL_CACHE.get(akun_id)
    if c and not segar and kini - c[0] < 20:
        return c[1]
    s = baca_state(akun_id)
    if not s or not s.get("diterima"):
        return None
    pr = ALUN.profil_publik(s)
    PROFIL_CACHE[akun_id] = (kini, pr)
    return pr


def barang_toko(db, penjual_id):
    out = []
    for r in db.execute("SELECT id, barang, gram, harga FROM lapak WHERE status='aktif' AND penjual_id=? ORDER BY id", (penjual_id,)).fetchall():
        out.append({"id": r[0], "barang": r[1], "nama": ALUN.nama_barang(r[1]), "gram": r[2], "harga": r[3], "harga_pasar": ALUN.harga_pasar(r[1], r[2])})
    return out


TOKO_CACHE = {"t": 0.0, "data": []}   # open booths are the same for everyone: rebuilt at most every 3 s or after a change
RUANG_MAKS = 50                        # players per plaza room; the 51st player gets "Alun-alun 2" (100-player preparation)


def toko_berubah():
    TOKO_CACHE["t"] = 0.0


def daftar_toko(db):
    """Open booths on the plaza (they stay while the owner is offline). Shared by all rooms."""
    kini = time.time()
    if kini - TOKO_CACHE["t"] < 3:
        return TOKO_CACHE["data"]
    jumlah = dict(db.execute("SELECT penjual_id, COUNT(*) FROM lapak WHERE status='aktif' GROUP BY penjual_id").fetchall())
    out = []
    for pid, nama, x, y in db.execute("SELECT penjual_id, nama, x, y FROM toko WHERE buka=1 AND penjual_id NOT IN (SELECT akun_id FROM blokir) "
                                      "ORDER BY diperbarui DESC LIMIT 40").fetchall():
        pr = profil_cache(pid)
        if not pr:
            continue
        out.append({"penjual": pid, "nama_toko": nama, "x": x, "y": y, "nama_penjual": pr["nama"], "lambang": pr["papan_lambang"],
                    "gender": pr["gender"], "avatar": pr["avatar"], "jumlah": jumlah.get(pid, 0)})
    TOKO_CACHE.update(t=kini, data=out)
    return out


def isi_ruang(kini):
    """Players present per room (call with HADIR_LOCK held)."""
    n = {}
    for v in HADIR.values():
        if kini - v["t"] <= ALUN.HADIR_DETIK:
            n[v["ruang"]] = n.get(v["ruang"], 0) + 1
    return n


def alun_hadir(akun_id, x, y, lengkap=True, minta_ruang=None):
    """Position update + what this player sees. Light by default; `lengkap` adds the player's own booth and stock
    (the client asks for it on entry, while the booth panel is open, and every ~10 s)."""
    pr = profil_cache(akun_id)
    perlu(pr is not None, "Terima panggilan Gaia dahulu.")
    kini = time.time()
    with HADIR_LOCK:
        for k in [k for k, v in HADIR.items() if kini - v["t"] > ALUN.HADIR_DETIK * 4]:
            HADIR.pop(k, None)
        lama = HADIR.get(akun_id)
        isi = isi_ruang(kini)
        if lama and kini - lama["t"] <= ALUN.HADIR_DETIK:
            isi[lama["ruang"]] -= 1   # do not count myself when checking for space
        ruang = lama["ruang"] if lama else None
        if minta_ruang is not None:
            mr = int(minta_ruang)
            perlu(1 <= mr <= max(isi.keys() or [1]) + 1, "Ruang alun-alun tidak dikenal.")
            perlu(isi.get(mr, 0) < RUANG_MAKS, f"Alun-alun {mr} sedang penuh ({RUANG_MAKS} pemain).")
            ruang = mr
        if ruang is None or (not lama and isi.get(ruang, 0) >= RUANG_MAKS):
            ruang = next(r for r in range(1, 10_000) if isi.get(r, 0) < RUANG_MAKS)
        HADIR[akun_id] = {"x": max(0, min(1600, int(x))), "y": max(0, min(900, int(y))), "t": kini, "ruang": ruang}
        aktif = [(k, dict(v)) for k, v in HADIR.items() if k != akun_id and v["ruang"] == ruang and kini - v["t"] <= ALUN.HADIR_DETIK]
        isi = isi_ruang(kini)
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        toko = daftar_toko(db)
        if lengkap:
            milik = db.execute("SELECT nama, x, y, buka FROM toko WHERE penjual_id=?", (akun_id,)).fetchone()
            barang = barang_toko(db, akun_id)
    jaga = {t["penjual"] for t in toko}
    pemain = []
    for k, v in aktif:
        p = profil_cache(k)
        if p and k not in jaga:   # a seller with an open booth is shown as the booth
            pemain.append({"id": k, "x": v["x"], "y": v["y"], "nama": p["nama"], "gender": p["gender"], "avatar": p["avatar"], "tier": p["tier"]})
    out = {"saya": akun_id, "pemain": pemain, "toko": toko, "ruang": ruang, "maks_ruang": RUANG_MAKS,
           "ruang_daftar": [{"no": r, "isi": n} for r, n in sorted(isi.items())]}
    if lengkap:
        s = baca_state(akun_id)
        out.update(toko_saya={"nama": milik[0], "x": milik[1], "y": milik[2], "buka": bool(milik[3])} if milik else None,
                   barang_saya=barang, stok_saya=ALUN.barang_milik(s) if s else [])
    return out


def alun_toko(akun_id, data):
    """Name / open (at a spot on the plaza) / close the player's booth."""
    nama = ALUN.bersih_nama_toko(data.get("nama"))
    buka = bool(data.get("buka"))
    x, y = int(float(data.get("x", 800))), int(float(data.get("y", 600)))
    perlu(100 <= x <= 1500 and 180 <= y <= 860, "Booth harus berdiri di pelataran alun-alun.")
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        if buka:
            dekat = db.execute("SELECT COUNT(*) FROM toko WHERE buka=1 AND penjual_id<>? AND (x-?)*(x-?)+(y-?)*(y-?) < 110*110",
                               (akun_id, x, x, y, y)).fetchone()[0]
            perlu(dekat == 0, "Terlalu dekat dengan booth lain. Geser sedikit lalu coba lagi.")
        db.execute("INSERT INTO toko(penjual_id, nama, x, y, buka, diperbarui) VALUES(?,?,?,?,?,?) "
                   "ON CONFLICT(penjual_id) DO UPDATE SET nama=excluded.nama, x=excluded.x, y=excluded.y, buka=excluded.buka, diperbarui=excluded.diperbarui",
                   (akun_id, nama, x, y, int(buka), time.time()))
    toko_berubah()
    return {"ok": True, "pesan": f"Booth “{nama}” dibuka di alun-alun." if buka else "Booth ditutup. Barangmu tetap tersimpan di daftar lapak."}


def alun_jual(akun_id, data):
    s = baca_state(akun_id)
    perlu(s and s.get("diterima"), "Terima panggilan Gaia dahulu.")
    barang = str(data.get("barang", ""))
    gram, harga = data.get("gram"), data.get("harga")
    perlu(isinstance(gram, int) and isinstance(harga, int), "Isi jumlah dan harga dengan angka bulat.")
    ALUN.cek_tawaran(s, barang, gram, harga)
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        n = db.execute("SELECT COUNT(*) FROM lapak WHERE penjual_id=? AND status='aktif'", (akun_id,)).fetchone()[0]
        perlu(n < ALUN.LAPAK_MAKS, f"Maksimal {ALUN.LAPAK_MAKS} barang di booth. Tarik salah satu dulu.")
        db.execute("INSERT INTO lapak(penjual_id, barang, gram, harga, status, dibuat) VALUES(?,?,?,?, 'aktif', ?)",
                   (akun_id, barang, gram, harga, time.time()))
    toko_berubah()
    return {"ok": True, "pesan": f"{ALUN.nama_barang(barang)} {gram:,} g dipajang di boothmu ({'gratis' if harga == 0 else f'{harga:,} GC'}).".replace(",", ".")}


def alun_beli(akun_id, ids):
    """Checkout: buy one or more items of ONE booth in a single transaction (all or nothing)."""
    cfg = get_active_config()
    perlu(isinstance(ids, list) and 1 <= len(ids) <= ALUN.LAPAK_MAKS, "Pilih barang yang mau dibeli.")
    ids = [int(i) for i in ids]
    db = sqlite3.connect(DB_PATH, timeout=10)
    try:
        db.execute("BEGIN IMMEDIATE")
        rows = db.execute(f"SELECT id, penjual_id, barang, gram, harga FROM lapak WHERE status='aktif' AND id IN ({','.join('?' * len(ids))})", ids).fetchall()
        perlu(len(rows) == len(set(ids)), "Sebagian barang sudah terjual atau ditarik. Muat ulang booth.")
        penjual_id = rows[0][1]
        perlu(all(r[1] == penjual_id for r in rows), "Checkout hanya untuk barang dari satu booth.")
        perlu(penjual_id != akun_id, "Itu boothmu sendiri.")
        kini = time.time()
        st = {}
        for k in (penjual_id, akun_id):
            r = db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (k,)).fetchone()
            perlu(r is not None, "Data pemain tidak ditemukan.")
            st[k] = migrasi_state(json.loads(r[0]), cfg)
            settle_waktu(st[k], kini)
        total, total_g = 0, 0
        for lid, _, barang, gram, harga in rows:
            try:
                ALUN.selesaikan(st[penjual_id], st[akun_id], barang, gram, harga, kini)
            except ValueError as e:
                if "penjual" in str(e):   # seller no longer has those goods: take the item off the booth
                    db.rollback(); db.execute("BEGIN IMMEDIATE")
                    db.execute("UPDATE lapak SET status='habis', selesai=? WHERE id=?", (kini, lid))
                    db.commit()
                raise
            total += harga; total_g += gram
        for k in (penjual_id, akun_id):
            db.execute("INSERT OR REPLACE INTO pemain_akun VALUES(?,?)", (k, json.dumps(st[k])))
        db.executemany("UPDATE lapak SET status='terjual', pembeli_id=?, selesai=? WHERE id=?", [(akun_id, kini, r[0]) for r in rows])
        db.commit()
        PROFIL_CACHE.pop(penjual_id, None)
        toko_berubah()
        s = st[akun_id]
        return {"ok": True, "state": s, "meta": ringkasan_ekstra(s, kini, cfg),
                "pesan": angka_id(f"Checkout berhasil: {len(rows)} barang ({total_g:,} g) masuk gudangmu. Total {('GRATIS' if total == 0 else f'{total:,} GC')}.")}
    finally:
        if db.in_transaction:
            db.rollback()
        db.close()


def alun_batal(akun_id, lapak_id):
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        n = db.execute("UPDATE lapak SET status='batal', selesai=? WHERE id=? AND penjual_id=? AND status='aktif'",
                       (time.time(), lapak_id, akun_id)).rowcount
    perlu(n == 1, "Barang tidak ditemukan atau sudah tidak dipajang.")
    toko_berubah()
    return {"ok": True, "pesan": "Barang ditarik dari booth."}


# ---------------------------------------------------------------- Gaia Coin for donors (admin, manual)
DONASI_GC_MAKS = 100_000_000   # per grant, protects against typos


def admin_beri_gc(admin, data):
    """Give Gaia Coin to a donor after the donation arrived through the official Mayar link (checked by the owner)."""
    siapa = str(data.get("akun", "")).strip()
    gc = data.get("gc")
    perlu(isinstance(gc, int) and 1 <= gc <= DONASI_GC_MAKS, f"Jumlah GC 1–{DONASI_GC_MAKS:,}.".replace(",", "."))
    catatan = " ".join(str(data.get("catatan", "")).split())[:120]
    cfg = get_active_config()
    db = sqlite3.connect(DB_PATH, timeout=10)
    try:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT id, username FROM akun WHERE username = ? OR email = ?", (siapa, siapa.lower())).fetchone()
        perlu(row is not None, "Akun tidak ditemukan. Isi nama pengguna atau email akun game donatur.")
        r = db.execute("SELECT data FROM pemain_akun WHERE akun_id=?", (row[0],)).fetchone()
        perlu(r is not None, "Pemain ini belum memulai permainan.")
        kini = time.time()
        s = migrasi_state(json.loads(r[0]), cfg)
        settle_waktu(s, kini)
        s["koin"] += gc
        s["wallet"]["donasi_gc"] = s["wallet"].get("donasi_gc", 0) + gc
        s["wallet"]["self_made_provisional"] = False   # Pay to Build, Play to Achieve: bought GC never counts as earned
        push_celebration(s, "coin", f"Terima kasih atas donasimu! +{gc:,} GC".replace(",", "."),
                         "Dukunganmu membantu Terra Granuma terus berkembang. 💚", 3, kini)
        db.execute("INSERT OR REPLACE INTO pemain_akun VALUES(?,?)", (row[0], json.dumps(s)))
        db.execute("INSERT INTO donasi_gc(akun_id, gc, catatan, oleh, waktu) VALUES(?,?,?,?,?)", (row[0], gc, catatan, admin["username"], kini))
        pesan = f"{gc:,} GC diberikan kepada {row[1]}".replace(",", ".") + (f" ({catatan})." if catatan else ".")
        admin_catat(db, admin, pesan)
        db.commit()
    finally:
        if db.in_transaction:
            db.rollback()
        db.close()
    PROFIL_CACHE.pop(row[0], None)
    return {"ok": True, "pesan": pesan}


# ---------------------------------------------------------------- moderation (admin)
def admin_catat(db, akun, alasan):
    ver = db.execute("SELECT COALESCE(MAX(version), 1) FROM config_version").fetchone()[0]
    db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)", (ver, akun["username"][:40], alasan[:200], time.time()))


def nama_akun(db, akun_id):
    row = db.execute("SELECT username FROM akun WHERE id=?", (akun_id,)).fetchone()
    perlu(row is not None, "Akun tidak ditemukan.")
    return row[0]


def admin_moderasi(admin, jalan, data):
    target = int(data.get("id", 0))
    alasan = " ".join(str(data.get("alasan", "")).split())[:120]
    with sqlite3.connect(DB_PATH, timeout=10) as db:
        nama = nama_akun(db, target)
        if jalan == "tutup_lapak":
            db.execute("UPDATE toko SET buka=0, diperbarui=? WHERE penjual_id=?", (time.time(), target))
            pesan = f"Lapak milik {nama} ditutup admin."
        elif jalan == "blokir":
            perlu(target != admin["id"] and nama.lower() not in ADMIN_USERS, "Akun admin tidak bisa diblokir.")
            db.execute("INSERT OR REPLACE INTO blokir(akun_id, alasan, oleh, waktu) VALUES(?,?,?,?)", (target, alasan, admin["username"], time.time()))
            db.execute("DELETE FROM sesi WHERE akun_id=?", (target,))
            db.execute("UPDATE toko SET buka=0, diperbarui=? WHERE penjual_id=?", (time.time(), target))
            with HADIR_LOCK:
                HADIR.pop(target, None)
            pesan = f"Akun {nama} diblokir" + (f" ({alasan})." if alasan else ".")
        elif jalan == "buka_blokir":
            perlu(db.execute("DELETE FROM blokir WHERE akun_id=?", (target,)).rowcount == 1, "Akun ini tidak sedang diblokir.")
            pesan = f"Blokir akun {nama} dibuka."
        else:
            raise ValueError("Permintaan tidak valid.")
        admin_catat(db, admin, pesan)
    toko_berubah()
    return {"ok": True, "pesan": pesan}


LB_BOARDS = {
    "poin_hijau": ("Poin Hijau", "Poin Hijau"),
    "pemungut": ("Pemungut Sampah", "Sampah Dipungut (kali)"),
    "sustainability": ("Sustainability", "Skor Keberlanjutan"),
    "waste_masters": ("Waste Masters", "Massa Terpulihkan (kg)"),
    "circular_masters": ("Circular Masters", "Rasio Pemulihan (%)"),
    "wealthiest": ("Wealthiest", "Saldo (GC)"),
    "industrial_titans": ("Industrial Titans", "Alat Terpasang"),
    "energy_masters": ("Energy Masters", "Listrik dari Sampah (kWh)"),
    "renewable_masters": ("Renewable Masters", "Energi Terbarukan (kWh)"),
    "food_guardians": ("Food Guardians", "Varietas Dipanen"),
    "river_guardians": ("River Guardians", "Sampah Sungai Diangkat"),
    "badge_collectors": ("Badge Collectors", "Lencana & Misi"),
}
LB_CACHE = {"t": 0.0, "rows": []}
LB_LOCK = threading.Lock()
LB_TTL = 60
# Akun uji tidak ikut peringkat publik. Atur lewat env TN_LB_SEMBUNYI="nama1,nama2".
LB_SEMBUNYI = {u.strip().lower() for u in os.environ.get("TN_LB_SEMBUNYI", "Dewa_Penguji").split(",") if u.strip()}


def _nilai_lb(s):
    st = s.get("stat", {}); en = s.get("energy", {}); w = s.get("wallet", {})
    masuk = s.get("total_masuk_g", 0)
    return {
        "poin_hijau": int(s.get("poin", 0)),
        "pemungut": int(st.get("pungut", 0)),
        "sustainability": min(100, 30 + st.get("neraca_valid", 0) * 4 + len(st.get("hari_bersih", [])) * 5),
        "waste_masters": round(st.get("pulih_unik_g", 0) / 1000, 1),
        "circular_masters": round(min(100.0, st.get("pulih_unik_g", 0) * 100 / masuk), 1) if masuk >= 1000 else 0,
        "wealthiest": int(s.get("koin", 0)),
        "industrial_titans": len(s.get("machines_owned", [])),
        "energy_masters": round(en.get("waste_origin_used_wh", 0) / 1000, 2),
        "renewable_masters": round(en.get("renewable_used_wh", 0) / 1000, 2),
        "food_guardians": len(st.get("varietas_panen", [])),
        "river_guardians": st.get("sungai", 0) + st.get("sungai_apung", 0),
        "badge_collectors": len(s.get("gt_claimed", [])) + len(s.get("pr_claimed", [])),
    }


def _data_lb():
    """Ringkasan publik semua pemain (nama karakter, kota, tier, skor) — tanpa email/username; di-cache 60 detik."""
    kini = time.time()
    with LB_LOCK:
        if kini - LB_CACHE["t"] < LB_TTL:
            return LB_CACHE["rows"]
        rows = []
        with sqlite3.connect(DB_PATH, timeout=10) as db:
            q = ("SELECT a.id, a.username, p.data FROM pemain_akun p JOIN akun a ON a.id = p.akun_id "
                 "WHERE a.id NOT IN (SELECT akun_id FROM blokir)")
            for aid, uname, data in db.execute(q):
                if (uname or "").lower() in LB_SEMBUNYI:
                    continue
                try:
                    s = json.loads(data)
                except (TypeError, ValueError):
                    continue
                if not s.get("diterima"):
                    continue
                rows.append({"id": aid, "nama": str(s.get("nama") or "Penjaga Bumi")[:32], "kota": str(s.get("kota") or "")[:32],
                             "tier": s.get("tier", ""), "self_made": s.get("wallet", {}).get("self_made_provisional", True),
                             "nilai": _nilai_lb(s)})
        LB_CACHE.update(t=kini, rows=rows)
        return rows


def build_leaderboard(board="poin_hijau", akun_id=None, my_state=None):
    if board not in LB_BOARDS:
        board = "poin_hijau"
    title, metric = LB_BOARDS[board]
    data = [dict(r) for r in _data_lb()]
    if akun_id is not None and my_state is not None:   # skor sendiri selalu segar
        data = [r for r in data if r["id"] != akun_id]
        data.append({"id": akun_id, "nama": str(my_state.get("nama") or "Penjaga Bumi")[:32], "kota": str(my_state.get("kota") or "")[:32],
                     "tier": my_state.get("tier", ""), "self_made": my_state.get("wallet", {}).get("self_made_provisional", True),
                     "nilai": _nilai_lb(my_state)})
    data.sort(key=lambda r: (-r["nilai"][board], r["nama"].lower(), r["id"]))
    rows, saya = [], None
    for i, r in enumerate(data, 1):
        baris = {"rank": i, "nama": r["nama"], "kota": r["kota"], "tier": r["tier"], "self_made": r["self_made"],
                 "score": r["nilai"][board], "anda": r["id"] == akun_id}
        if baris["anda"]:
            saya = baris
        if i <= 50:
            rows.append(baris)
    return {
        "mode": "LIVE",
        "label": "Peringkat pemain beta · diperbarui tiap menit",
        "board": board, "title": title, "metric": metric, "total": len(data),
        "boards": [{"id": k, "title": v[0], "metric": v[1]} for k, v in LB_BOARDS.items()],
        "rows": rows,
        "saya": saya if saya and saya["rank"] > 50 else None,
    }


INTRO_MIME = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json", ".webp": "image/webp",
    ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".mp4": "video/mp4", ".vtt": "text/vtt; charset=utf-8", ".md": "text/markdown; charset=utf-8",
}


class Layanan(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def kirim(self, isi, mime, kode=200, cache="no-store", header=None):
        self.send_response(kode)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Length", str(len(isi)))
        for k, v in (header or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(isi)

    def kirim_media_file(self, path, mime, cache="no-cache"):
        """Stream audio/video langsung dari disk (tanpa memuat seluruh file ke RAM — aman di VM 256 MB)
        dengan dukungan Range (206 Partial Content) untuk seek/stream AAC, Opus & MP4."""
        total = path.stat().st_size
        rng = self.headers.get("Range", "")
        m = re.match(r"bytes=(\d*)-(\d*)$", rng.strip()) if rng else None
        if not m or (not m.group(1) and not m.group(2)):
            awal, akhir, kode = 0, total - 1, 200
        else:
            if m.group(1):
                awal = int(m.group(1))
                akhir = int(m.group(2)) if m.group(2) else total - 1
            else:
                awal = max(0, total - int(m.group(2)))
                akhir = total - 1
            akhir = min(akhir, total - 1)
            if awal > akhir or awal >= total:
                self.kirim(b"", mime, kode=416, cache=cache, header={"Content-Range": f"bytes */{total}"})
                return
            kode = 206
        panjang = akhir - awal + 1
        self.send_response(kode)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(panjang))
        if kode == 206:
            self.send_header("Content-Range", f"bytes {awal}-{akhir}/{total}")
        self.end_headers()
        with open(path, "rb") as fp:
            fp.seek(awal)
            sisa = panjang
            while sisa > 0:
                potongan = fp.read(min(65536, sisa))
                if not potongan:
                    break
                try:
                    self.wfile.write(potongan)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                    break
                sisa -= len(potongan)

    def kirim_json(self, obj, kode=200, header=None):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        hdr = dict(header or {})
        if len(raw) >= 1024 and "gzip" in self.headers.get("Accept-Encoding", "").lower():
            raw = gzip.compress(raw, compresslevel=5)
            hdr["Content-Encoding"] = "gzip"
            hdr["Vary"] = "Accept-Encoding"
        self.kirim(raw, "application/json; charset=utf-8", kode, header=hdr)

    def token(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie", ""))
        except Exception:
            return None
        return c[COOKIE].value if COOKIE in c else None

    def akun(self):
        return akun_dari_token(self.token())

    def cookie(self, token, umur=SESI_DETIK):
        aman = "; Secure" if self.headers.get("X-Forwarded-Proto", "").lower() == "https" else ""
        return {"Set-Cookie": f"{COOKIE}={token}; Max-Age={umur}; Path=/; HttpOnly; SameSite=Lax{aman}"}

    def ip(self):
        # Di Fly.io, Fly-Client-IP berisi IP asli klien (proxy menimpanya di edge); lokal fallback ke client_address
        fly_ip = self.headers.get("Fly-Client-IP", "").strip()
        return fly_ip or self.client_address[0]

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        jalan = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if jalan == "/":
            akun = self.akun()
            halaman = "web/index.html" if akun and sudah_diterima(akun["id"]) else "web/landing.html"
            self.kirim((ROOT / halaman).read_bytes(), "text/html; charset=utf-8")
        elif jalan in ("/kebijakan", "/syarat", "/privasi"):   # Terms of Service & Privacy Policy (public)
            self.kirim((ROOT / "web/kebijakan.html").read_bytes(), "text/html; charset=utf-8", cache="no-cache")
        elif jalan == "/ending":   # preview of the season ending (owner only; grants nothing)
            akun = self.akun()
            lokal = self.client_address[0] in ("127.0.0.1", "::1") and not self.headers.get("Fly-Client-IP")
            if not akun or not (is_admin(akun) or lokal):   # local test server: any signed-in account may preview
                return self.send_error(403)
            self.kirim((ROOT / "web" / "ending.html").read_bytes(), "text/html; charset=utf-8")
        elif jalan == "/akun":
            akun = self.akun()
            self.kirim_json({"masuk": bool(akun), "username": akun["username"] if akun else None, "diterima": sudah_diterima(akun["id"]) if akun else False})
        elif jalan == "/state":
            akun = self.akun()
            if not akun:
                return self.kirim_json({"pesan": "Silakan masuk terlebih dahulu."}, 401)
            hasil = transaksi(akun["id"])
            hasil["akun"] = {"username": akun["username"], "admin": is_admin(akun)}
            self.kirim_json(hasil)
        elif jalan == "/meta-statis":
            self.kirim_json(META_STATIS_CACHE)
        elif jalan == "/catalog":
            res = query_catalog(
                kind=qs.get("kind", ["all"])[0],
                category=qs.get("cat", [""])[0],
                search=qs.get("q", [""])[0],
                page=qs.get("page", ["1"])[0],
                per_page=qs.get("per_page", ["24"])[0],
                only_active=qs.get("active", ["0"])[0] in ("1", "true"),
            )
            seed = load_seed()
            kind = qs.get("kind", ["all"])[0]
            sumber = seed["machines"] if kind == "machine" else seed["materials"] if kind == "material" else []
            res["categories"] = sorted({x.get("category") for x in sumber if x.get("category")})
            for it in res.get("items", []):
                if it.get("catalog_kind") == "machine":
                    it["efek"] = efek_mesin(it.get("canonical_id") or it["id"])
            self.kirim_json(res)
        elif jalan == "/leaderboard":
            akun = self.akun()
            st = baca_state(akun["id"]) if akun else None
            if st and not st.get("diterima"):
                st = None
            board = qs.get("board", ["poin_hijau"])[0]
            self.kirim_json(build_leaderboard(board, akun["id"] if st else None, st))
        elif jalan == "/admin/config":
            akun = self.akun()
            if not akun:
                return self.kirim_json({"pesan": "Login diperlukan."}, 401)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                audits = [
                    {"version": r[0], "actor": r[1], "reason": r[2], "created_at": r[3]}
                    for r in db.execute("SELECT version, actor, reason, created_at FROM admin_audit ORDER BY id DESC LIMIT 15").fetchall()
                ] if is_admin(akun) else []
            self.kirim_json({"config": get_active_config(), "audit": audits, "is_admin": is_admin(akun)})
        elif jalan == "/sponsor":   # Mitra Hijau: active sponsor slots (public: landing page + game)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                self.kirim_json({"items": SPONSOR.daftar_publik(db)})
        elif jalan.startswith("/sponsor/logo/"):
            try:
                sid = int(jalan.rsplit("/", 1)[1])
            except ValueError:
                return self.send_error(404)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                row = SPONSOR.logo(db, sid)
            if not row:
                return self.send_error(404)
            self.kirim(bytes(row[0]), row[1], cache="public, max-age=86400")
        elif jalan == "/event":   # running sponsored events (public: in-game banner)
            self.kirim_json({"items": event_aktif()})
        elif jalan in ("/admin/event", "/admin/beri_gc"):
            akun = self.akun()
            if not is_admin(akun):
                return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                if jalan == "/admin/event":
                    out = EVENT.daftar_admin(db)
                    out["sponsor"] = [{"id": r[0], "nama": r[1]} for r in db.execute("SELECT id, nama FROM sponsor WHERE selesai > ? ORDER BY nama", (time.time(),)).fetchall()]
                else:
                    out = {"items": [{"username": r[0] or "?", "gc": r[1], "catatan": r[2], "oleh": r[3], "waktu": r[4]} for r in db.execute(
                        "SELECT a.username, d.gc, d.catatan, d.oleh, d.waktu FROM donasi_gc d LEFT JOIN akun a ON a.id=d.akun_id ORDER BY d.id DESC LIMIT 20").fetchall()]}
            self.kirim_json(out)
        elif jalan == "/admin/blokir":   # blocked accounts (admin only)
            akun = self.akun()
            if not is_admin(akun):
                return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                rows = db.execute("SELECT b.akun_id, a.username, b.alasan, b.oleh, b.waktu FROM blokir b LEFT JOIN akun a ON a.id=b.akun_id ORDER BY b.waktu DESC").fetchall()
            self.kirim_json({"items": [{"id": r[0], "username": r[1] or "?", "alasan": r[2], "oleh": r[3], "waktu": r[4]} for r in rows]})
        elif jalan == "/admin/sponsor":
            akun = self.akun()
            if not is_admin(akun):
                return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                self.kirim_json(SPONSOR.daftar_admin(db))
        elif jalan == "/admin/feedback":   # all players' feedback, newest first (admin only)
            akun = self.akun()
            if not is_admin(akun):
                return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                rows = [
                    {"id": r[0], "username": r[1] or "?", "category": r[2], "rating": r[3], "message": r[4], "created_at": r[5]}
                    for r in db.execute("SELECT f.id, a.username, f.category, f.rating, f.message, f.created_at FROM feedback f "
                                        "LEFT JOIN akun a ON a.id = f.akun_id ORDER BY f.id DESC LIMIT 200").fetchall()
                ]
                total = db.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]
            self.kirim_json({"items": rows, "total": total})
        elif jalan == "/alun/profil":   # public profile + booth of another player on the shared map
            akun = self.akun()
            if not akun:
                return self.kirim_json({"pesan": "Login diperlukan."}, 401)
            try:
                pid = int(urllib.parse.parse_qs(parsed.query).get("id", ["0"])[0])
            except ValueError:
                pid = 0
            pr = profil_cache(pid, segar=True)
            if not pr:
                return self.kirim_json({"pesan": "Pemain tidak ditemukan."}, 404)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                tk = db.execute("SELECT nama, buka FROM toko WHERE penjual_id=?", (pid,)).fetchone()
                barang = barang_toko(db, pid)
            self.kirim_json({"id": pid, "profil": pr, "toko": {"nama": tk[0], "buka": bool(tk[1])} if tk else None, "barang": barang})
        elif jalan == "/feedback":
            akun = self.akun()
            if not akun:
                return self.kirim_json({"pesan": "Login diperlukan."}, 401)
            with sqlite3.connect(DB_PATH, timeout=10) as db:
                rows = [
                    {"id": r[0], "category": r[1], "rating": r[2], "message": r[3], "created_at": r[4]}
                    for r in db.execute("SELECT id, category, rating, message, created_at FROM feedback WHERE akun_id=? ORDER BY id DESC LIMIT 20", (akun["id"],)).fetchall()
                ]
            self.kirim_json({"items": rows})
        elif jalan.startswith("/assets/") and ".." not in jalan:
            f = (ROOT / "web" / jalan[1:]).resolve()
            tipe = {
                ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
                ".wav": "audio/wav", ".txt": "text/plain", ".json": "application/json",
                ".svg": "image/svg+xml", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                ".m4a": "audio/mp4", ".mp4": "video/mp4",
            }.get(f.suffix.lower())
            if tipe and f.is_file() and (ROOT / "web" / "assets") in f.parents:
                if tipe in ("audio/mp4", "video/mp4"):   # songs & ending clips: Range streaming from disk (low RAM on 256 MB Fly VM)
                    self.kirim_media_file(f, tipe, cache="public, max-age=86400")
                else:
                    self.kirim(f.read_bytes(), tipe, cache="public, max-age=3600")
            else:
                self.send_error(404)
        elif jalan == "/intro":
            self.send_response(301)
            self.send_header("Location", "/intro/" + (("?" + parsed.query) if parsed.query else ""))
            self.end_headers()
        elif jalan.startswith("/intro/") and ".." not in jalan:
            base = (ROOT / "cinematic-web" / "runtime").resolve()
            rel = jalan[len("/intro/"):] or "index.html"
            f = (base / rel).resolve()
            tipe = INTRO_MIME.get(f.suffix.lower())
            if tipe and f.is_file() and base in f.parents:
                if tipe.startswith("video/"):   # OpenArt motion clips (stream from disk, Range for iOS Safari)
                    self.kirim_media_file(f, tipe, cache="public, max-age=604800")
                elif tipe.startswith("audio/"):
                    self.kirim_media_file(f, tipe)
                else:
                    self.kirim(f.read_bytes(), tipe, cache="no-cache")
            else:
                self.send_error(404)
        else:
            self.send_error(404)

    def do_POST(self):
        try:
            perlu("application/json" in self.headers.get("Content-Type", ""), "Permintaan tidak valid.")
            n = int(self.headers.get("Content-Length", "0"))
            if self.path == "/admin/sponsor/tambah":   # carries a logo: larger body, admins only (checked before reading)
                if not is_admin(self.akun()):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                perlu(0 <= n <= 450_000, "Logo terlalu besar (maksimal 300 KB).")
            else:
                perlu(0 <= n <= 8192, "Ukuran permintaan tidak valid.")
            data = json.loads(self.rfile.read(n) or b"{}")
            perlu(isinstance(data, dict), "Permintaan tidak valid.")

            if self.path == "/daftar":
                _cek_rate(RATE_DAFTAR, self.ip(), DAFTAR_LIMIT_PER_JAM, 3600, "Terlalu banyak pendaftaran dari alamat ini. Coba lagi nanti.")
                akun, token = daftar_akun(data)
                return self.kirim_json({"ok": True, "username": akun["username"], "diterima": False}, header=self.cookie(token))
            if self.path == "/masuk":
                akun, token = masuk_akun(data, self.ip())
                return self.kirim_json({"ok": True, "username": akun["username"], "diterima": sudah_diterima(akun["id"])}, header=self.cookie(token))
            if self.path == "/keluar":
                tok = self.token()
                if tok:
                    with sqlite3.connect(DB_PATH, timeout=10) as db:
                        db.execute("DELETE FROM sesi WHERE token = ?", (hash_token(tok),))
                return self.kirim_json({"ok": True}, header=self.cookie("", 0))

            akun = self.akun()
            if not akun:
                return self.kirim_json({"pesan": "Sesi berakhir. Silakan masuk kembali."}, 401)

            if self.path == "/market/quote":
                cfg = get_active_config()
                q = make_quote(str(data.get("kind", "")), str(data.get("id", "")), str(data.get("side", "buy")), data.get("qty", 1), time.time(), cfg["price_multiplier"])
                return self.kirim_json({"quote": q})

            if self.path == "/admin/config":
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Admin Config hanya untuk akun pemilik."}, 403)
                perlu(isinstance(data.get("updates", {}), dict), "Format pembaruan config tidak valid.")
                if "rollback_to" in data:
                    cfg = rollback_config(data["rollback_to"], akun["username"], str(data.get("reason", "rollback lokal")))
                    return self.kirim_json({"ok": True, "config": cfg, "pesan": f"Config di-rollback ke versi baru v{cfg['version']}."})
                cfg = publish_config(data.get("updates", {}), akun["username"], str(data.get("reason", "pembaruan lokal")))
                return self.kirim_json({"ok": True, "config": cfg, "pesan": f"Config v{cfg['version']} diterbitkan."})

            if self.path.startswith("/alun/"):
                perlu(sudah_diterima(akun["id"]), "Terima panggilan Gaia dahulu.")
                if self.path == "/alun/hadir":
                    return self.kirim_json(alun_hadir(akun["id"], float(data.get("x", 800)), float(data.get("y", 700)),
                                                      lengkap=bool(data.get("lengkap", True)), minta_ruang=data.get("ruang")))
                if self.path == "/alun/keluar":
                    with HADIR_LOCK:
                        HADIR.pop(akun["id"], None)
                    return self.kirim_json({"ok": True})
                if self.path == "/alun/jual":
                    return self.kirim_json(alun_jual(akun["id"], data))
                if self.path == "/alun/beli":
                    return self.kirim_json(alun_beli(akun["id"], data.get("ids")))
                if self.path == "/alun/toko":
                    return self.kirim_json(alun_toko(akun["id"], data))
                if self.path == "/alun/batal":
                    return self.kirim_json(alun_batal(akun["id"], int(data.get("id", 0))))
                return self.kirim_json({"pesan": "Permintaan tidak valid."}, 404)

            if self.path == "/admin/beri_gc":
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                return self.kirim_json(admin_beri_gc(akun, data))

            if self.path.startswith("/admin/event/"):   # sponsored bonus events (framework)
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                aksi_ev = self.path.rsplit("/", 1)[1]
                with sqlite3.connect(DB_PATH, timeout=10) as db:
                    db.execute("BEGIN IMMEDIATE")
                    if aksi_ev == "buat":
                        _, judul, selesai, sp = EVENT.buat(db, data)
                        pesan = f"Event “{judul}” bersama {sp} dijadwalkan sampai {time.strftime('%d-%m-%Y', time.localtime(selesai))}."
                    elif aksi_ev == "hentikan":
                        pesan = f"Event “{EVENT.hentikan(db, int(data.get('id', 0)))}” dihentikan."
                    elif aksi_ev == "hapus":
                        pesan = f"Event “{EVENT.hapus(db, int(data.get('id', 0)))}” dihapus."
                    else:
                        return self.kirim_json({"pesan": "Permintaan tidak valid."}, 404)
                    admin_catat(db, akun, pesan)
                EVENT_CACHE["t"] = 0.0
                return self.kirim_json({"ok": True, "pesan": pesan})

            if self.path in ("/admin/tutup_lapak", "/admin/blokir", "/admin/buka_blokir"):
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                return self.kirim_json(admin_moderasi(akun, self.path.rsplit("/", 1)[1], data))

            if self.path.startswith("/admin/sponsor/"):   # Mitra Hijau slots (owner only; payment happens outside the game)
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                aksi_sp = self.path.rsplit("/", 1)[1]
                with sqlite3.connect(DB_PATH, timeout=10) as db:
                    db.execute("BEGIN IMMEDIATE")
                    if aksi_sp == "tambah":
                        sid, nama, selesai = SPONSOR.tambah(db, data)
                        pesan = f"Sponsor {nama} ditambahkan sampai {time.strftime('%d-%m-%Y', time.localtime(selesai))}."
                    elif aksi_sp == "perpanjang":
                        nama, selesai = SPONSOR.perpanjang(db, int(data.get("id", 0)), str(data.get("paket", "")))
                        pesan = f"Sponsor {nama} diperpanjang sampai {time.strftime('%d-%m-%Y', time.localtime(selesai))}."
                    elif aksi_sp == "hentikan":
                        pesan = f"Tayangan sponsor {SPONSOR.hentikan(db, int(data.get('id', 0)))} dihentikan."
                    elif aksi_sp == "hapus":
                        pesan = f"Sponsor {SPONSOR.hapus(db, int(data.get('id', 0)))} dihapus."
                    else:
                        return self.kirim_json({"pesan": "Permintaan tidak valid."}, 404)
                    ver = db.execute("SELECT COALESCE(MAX(version), 1) FROM config_version").fetchone()[0]
                    db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)",
                               (ver, akun["username"][:40], pesan[:200], time.time()))
                return self.kirim_json({"ok": True, "pesan": pesan})

            if self.path == "/admin/feedback/hapus":   # Evaluasi setelah deploy 1 #3: admin can delete feedback
                if not is_admin(akun):
                    return self.kirim_json({"pesan": "Khusus akun admin."}, 403)
                fid = int(data.get("id", 0))
                with sqlite3.connect(DB_PATH, timeout=10) as db:
                    n = db.execute("DELETE FROM feedback WHERE id=?", (fid,)).rowcount
                    perlu(n == 1, "Masukan tidak ditemukan atau sudah dihapus.")
                    ver = db.execute("SELECT COALESCE(MAX(version), 1) FROM config_version").fetchone()[0]
                    db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)",
                               (ver, akun["username"][:40], f"hapus masukan #{fid}", time.time()))
                return self.kirim_json({"ok": True, "pesan": f"Masukan #{fid} dihapus."})

            if self.path == "/feedback":
                _cek_rate(RATE_FEEDBACK, akun["id"], FEEDBACK_LIMIT_PER_JAM, 3600, "Terlalu banyak masukan dalam 1 jam. Coba lagi nanti.")
                cat = str(data.get("category", "saran"))[:32]
                rating = max(1, min(5, int(data.get("rating", 5) or 5)))
                msg = str(data.get("message", "")).strip()[:1000]
                perlu(len(msg) >= 3, "Tulis masukan minimal 3 karakter.")
                with sqlite3.connect(DB_PATH, timeout=10) as db:
                    db.execute(
                        "INSERT INTO feedback(akun_id, category, rating, message, consent, created_at) VALUES(?,?,?,?,?,?)",
                        (akun["id"], cat, rating, msg, int(bool(data.get("consent", True))), time.time()),
                    )
                return self.kirim_json({"ok": True, "pesan": "Terima kasih! Masukanmu sudah kami terima."})

            perlu(self.path == "/aksi", "Permintaan tidak valid.")
            key = str(uuid.UUID(data["key"]))
            payload = {k: v for k, v in data.items() if k != "key"}
            if payload.get("aksi") == "sandbox_topup" and not is_admin(akun):   # Evaluasi 30 Nov #4
                return self.kirim_json({"pesan": "Toko GC Sandbox hanya untuk admin."}, 403)
            hasil = transaksi(akun["id"], payload, key)
            self.kirim_json(hasil)
        except (ValueError, TypeError, KeyError) as e:
            self.kirim_json({"pesan": angka_id(str(e))}, 400)
        except Exception:  # jangan pernah memutus koneksi tanpa jawaban
            import traceback
            traceback.print_exc()
            self.kirim_json({"pesan": "Terjadi kesalahan di server lokal. Coba lagi."}, 500)


def siapkan_db():
    with sqlite3.connect(DB_PATH) as db:
        db.execute("PRAGMA journal_mode=WAL;")
        db.execute("PRAGMA foreign_keys=ON;")
        db.executescript(
            "CREATE TABLE IF NOT EXISTS pemain(id INTEGER PRIMARY KEY,data TEXT);"
            "CREATE TABLE IF NOT EXISTS receipt(id TEXT PRIMARY KEY,aksi TEXT,kota TEXT,pesan TEXT);"
            "CREATE TABLE IF NOT EXISTS akun(id INTEGER PRIMARY KEY AUTOINCREMENT,"
            " username TEXT NOT NULL UNIQUE COLLATE NOCASE, email TEXT NOT NULL UNIQUE COLLATE NOCASE,"
            " salt TEXT NOT NULL, hash TEXT NOT NULL, dibuat REAL NOT NULL);"
            "CREATE TABLE IF NOT EXISTS sesi(token TEXT PRIMARY KEY, akun_id INTEGER NOT NULL"
            " REFERENCES akun(id), kedaluwarsa REAL NOT NULL);"
            "CREATE TABLE IF NOT EXISTS pemain_akun(akun_id INTEGER PRIMARY KEY REFERENCES akun(id), data TEXT);"
            "CREATE TABLE IF NOT EXISTS config_version(version INTEGER PRIMARY KEY, data TEXT NOT NULL, created_at REAL NOT NULL);"
            "CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL, created_at REAL NOT NULL);"
            "CREATE TABLE IF NOT EXISTS lapak(id INTEGER PRIMARY KEY AUTOINCREMENT, penjual_id INTEGER NOT NULL, barang TEXT NOT NULL,"
            " gram INTEGER NOT NULL, harga INTEGER NOT NULL, status TEXT NOT NULL, pembeli_id INTEGER, dibuat REAL NOT NULL, selesai REAL);"
            "CREATE TABLE IF NOT EXISTS toko(penjual_id INTEGER PRIMARY KEY, nama TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,"
            " buka INTEGER NOT NULL DEFAULT 0, diperbarui REAL NOT NULL);"
            "CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY AUTOINCREMENT, akun_id INTEGER NOT NULL, category TEXT NOT NULL, rating INTEGER NOT NULL, message TEXT NOT NULL, consent INTEGER NOT NULL, created_at REAL NOT NULL);"
        )
        db.executescript(SPONSOR.SKEMA)
        db.executescript(EVENT.SKEMA)
        db.execute("CREATE TABLE IF NOT EXISTS donasi_gc(id INTEGER PRIMARY KEY AUTOINCREMENT, akun_id INTEGER NOT NULL, gc INTEGER NOT NULL,"
                   " catatan TEXT NOT NULL DEFAULT '', oleh TEXT NOT NULL, waktu REAL NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS blokir(akun_id INTEGER PRIMARY KEY, alasan TEXT NOT NULL DEFAULT '', oleh TEXT NOT NULL, waktu REAL NOT NULL)")
        if not db.execute("SELECT 1 FROM config_version LIMIT 1").fetchone():
            db.execute("INSERT INTO config_version(version, data, created_at) VALUES(1, ?, ?)", (json.dumps(DEFAULT_CONFIG), time.time()))
            db.execute("INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(1, 'system', 'initial feature freeze v1.0 seed', ?)", (time.time(),))


if __name__ == "__main__":
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    siapkan_db()
    load_seed()  # warm catalog cache
    host = os.environ.get("TN_HOST", "127.0.0.1")   # hosting (Fly.io): TN_HOST=0.0.0.0 and PORT from the platform
    port = int(os.environ.get("PORT", "8765"))
    print(f"Buka http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Layanan).serve_forever()
