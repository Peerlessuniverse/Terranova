"""Mitra Hijau (sponsor) slots: companies pay the owner outside the game (invoice / transfer) to show their logo
and brand in Terra Granuma for a limited period. The game only stores and shows the slots; no payment runs here.

Rules (owner decision 1 Dec 2026):
- at most SPONSOR_MAKS companies hold a slot at the same time (active + scheduled, not yet expired)
- every slot has a start and an end; when it ends the logo disappears automatically and the slot is free again
- logos are raster images only (PNG / JPEG / WebP, max LOGO_MAKS_BYTE) so no script can ride along (no SVG)
"""
import base64
import re
import time

SPONSOR_MAKS = 100
LOGO_MAKS_BYTE = 300_000
NAMA_MAKS, TAGLINE_MAKS = 60, 90
# packages: duration in days and where the logo appears (all packages: landing page wall + Mitra Hijau list)
PAKET = {
    "bulanan":   {"label": "Bulanan · 30 hari",   "hari": 30,  "baliho": False},
    "triwulan":  {"label": "Triwulan · 90 hari",  "hari": 90,  "baliho": True},
    "semester":  {"label": "Semester · 180 hari", "hari": 180, "baliho": True},
    "tahunan":   {"label": "Tahunan · 365 hari",  "hari": 365, "baliho": True},
}
HARI = 86400

SKEMA = (
    "CREATE TABLE IF NOT EXISTS sponsor(id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT NOT NULL, tagline TEXT NOT NULL DEFAULT '',"
    " url TEXT NOT NULL DEFAULT '', paket TEXT NOT NULL, logo BLOB NOT NULL, logo_mime TEXT NOT NULL,"
    " mulai REAL NOT NULL, selesai REAL NOT NULL, dibuat REAL NOT NULL, catatan TEXT NOT NULL DEFAULT '');"
)


def perlu(cond, pesan):
    if not cond:
        raise ValueError(pesan)


def _teks(v, maks):
    v = " ".join(str(v or "").split())[:maks]
    return "".join(ch for ch in v if ch.isprintable() and ch not in "<>\"'`")


def _url(v):
    v = str(v or "").strip()[:200]
    if not v:
        return ""
    perlu(re.fullmatch(r"https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[A-Za-z0-9._~:/?#\[\]@!$&()*+,;=%-]*)?", v) is not None,
          "Tautan sponsor harus diawali https:// dan berupa alamat situs yang sah.")
    return v


def _logo(data_url):
    m = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)", str(data_url or ""))
    perlu(m is not None, "Logo harus berupa gambar PNG, JPG, atau WebP.")
    try:
        isi = base64.b64decode(m.group(2), validate=False)
    except Exception:
        raise ValueError("Berkas logo rusak.")
    perlu(0 < len(isi) <= LOGO_MAKS_BYTE, f"Ukuran logo maksimal {LOGO_MAKS_BYTE // 1000} KB.")
    if isi[:8] == b"\x89PNG\r\n\x1a\n":
        mime = "image/png"
    elif isi[:3] == b"\xff\xd8\xff":
        mime = "image/jpeg"
    elif isi[:4] == b"RIFF" and isi[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ValueError("Isi berkas bukan gambar PNG, JPG, atau WebP.")
    return isi, mime


def slot_terpakai(db, kini=None):
    kini = kini or time.time()
    return db.execute("SELECT COUNT(*) FROM sponsor WHERE selesai > ?", (kini,)).fetchone()[0]


def tambah(db, data, kini=None):
    kini = kini or time.time()
    nama = _teks(data.get("nama"), NAMA_MAKS)
    perlu(len(nama) >= 2, "Nama perusahaan wajib diisi.")
    paket = str(data.get("paket", ""))
    perlu(paket in PAKET, "Pilih paket sponsor.")
    perlu(slot_terpakai(db, kini) < SPONSOR_MAKS, f"Slot sponsor penuh ({SPONSOR_MAKS} perusahaan). Tunggu ada slot yang berakhir.")
    mulai = float(data.get("mulai") or kini)
    perlu(kini - HARI <= mulai <= kini + 365 * HARI, "Tanggal mulai harus antara hari ini dan 1 tahun ke depan.")
    selesai = mulai + PAKET[paket]["hari"] * HARI
    isi, mime = _logo(data.get("logo"))
    cur = db.execute("INSERT INTO sponsor(nama, tagline, url, paket, logo, logo_mime, mulai, selesai, dibuat, catatan) VALUES(?,?,?,?,?,?,?,?,?,?)",
                     (nama, _teks(data.get("tagline"), TAGLINE_MAKS), _url(data.get("url")), paket, isi, mime, mulai, selesai, kini,
                      _teks(data.get("catatan"), 200)))
    return cur.lastrowid, nama, selesai


def perpanjang(db, sid, paket, kini=None):
    kini = kini or time.time()
    perlu(paket in PAKET, "Pilih paket perpanjangan.")
    row = db.execute("SELECT nama, selesai FROM sponsor WHERE id=?", (sid,)).fetchone()
    perlu(row is not None, "Sponsor tidak ditemukan.")
    if row[1] <= kini:   # an expired sponsor coming back needs a free slot again
        perlu(slot_terpakai(db, kini) < SPONSOR_MAKS, f"Slot sponsor penuh ({SPONSOR_MAKS} perusahaan).")
    baru = max(row[1], kini) + PAKET[paket]["hari"] * HARI
    db.execute("UPDATE sponsor SET selesai=?, paket=? WHERE id=?", (baru, paket, sid))
    return row[0], baru


def hentikan(db, sid, kini=None):
    """End a slot now (kept in the list as history; the logo disappears)."""
    kini = kini or time.time()
    row = db.execute("SELECT nama FROM sponsor WHERE id=?", (sid,)).fetchone()
    perlu(row is not None, "Sponsor tidak ditemukan.")
    db.execute("UPDATE sponsor SET selesai=? WHERE id=? AND selesai > ?", (kini, sid, kini))
    return row[0]


def hapus(db, sid):
    row = db.execute("SELECT nama FROM sponsor WHERE id=?", (sid,)).fetchone()
    perlu(row is not None, "Sponsor tidak ditemukan.")
    db.execute("DELETE FROM event_sponsor WHERE sponsor_id=?", (sid,))
    db.execute("DELETE FROM sponsor WHERE id=?", (sid,))
    return row[0]


def daftar_publik(db, kini=None):
    kini = kini or time.time()
    rows = db.execute("SELECT id, nama, tagline, url, paket, dibuat FROM sponsor WHERE mulai <= ? AND selesai > ? ORDER BY "
                      "CASE paket WHEN 'tahunan' THEN 0 WHEN 'semester' THEN 1 WHEN 'triwulan' THEN 2 ELSE 3 END, mulai", (kini, kini)).fetchall()
    return [{"id": r[0], "nama": r[1], "tagline": r[2], "url": r[3], "paket": r[4], "baliho": PAKET.get(r[4], {}).get("baliho", False),
             "logo": f"/sponsor/logo/{r[0]}?v={int(r[5])}"} for r in rows]


def daftar_admin(db, kini=None):
    kini = kini or time.time()
    rows = db.execute("SELECT id, nama, tagline, url, paket, mulai, selesai, dibuat, catatan FROM sponsor ORDER BY selesai <= ?, mulai DESC", (kini,)).fetchall()
    out = []
    for r in rows:
        status = "berakhir" if r[6] <= kini else "terjadwal" if r[5] > kini else "aktif"
        out.append({"id": r[0], "nama": r[1], "tagline": r[2], "url": r[3], "paket": r[4], "mulai": r[5], "selesai": r[6],
                    "status": status, "sisa_hari": max(0, int((r[6] - kini) // HARI)), "catatan": r[8], "logo": f"/sponsor/logo/{r[0]}?v={int(r[7])}"})
    return {"items": out, "terpakai": slot_terpakai(db, kini), "maks": SPONSOR_MAKS,
            "paket": {k: v["label"] for k, v in PAKET.items()}}


def logo(db, sid):
    return db.execute("SELECT logo, logo_mime FROM sponsor WHERE id=?", (sid,)).fetchone()
