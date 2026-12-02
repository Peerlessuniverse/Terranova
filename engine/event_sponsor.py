"""Event bonus bersponsor (framework, 2 Dec 2026).

A Mitra Hijau (sponsor slot, see engine/sponsor.py) can run a time-limited in-game event that carries its name/logo
and gives players a bonus. Admins create events; the server passes the active bonuses to the gameplay engine through
cfg["event_bonus"]; the client shows a banner. Only "harga_jual" has a gameplay effect so far; the other kinds are
listed so the panel and data model are ready, and are refused until their effect is implemented.
"""
import re
import time

HARI = 86400
EVENT_MAKS_HARI = 30
EVENT_AKTIF_MAKS = 3            # events running at the same time
BONUS_TOTAL_MAKS = 25           # % cap when several events of the same kind overlap

JENIS = {
    "harga_jual":   {"label": "Harga jual produk olahan (kompos, pelet, pot, kertas, logam) +N%", "maks": 25, "siap": True},
    "poin_hijau":   {"label": "Poin Hijau dari memungut & mengolah +N% (segera)", "maks": 50, "siap": False},
    "benih_bonus":  {"label": "Bonus benih saat membeli di Kios Tani (segera)", "maks": 3, "siap": False},
    "misi_khusus":  {"label": "Misi khusus bersponsor dengan hadiah GC (segera)", "maks": 0, "siap": False},
}

SKEMA = (
    "CREATE TABLE IF NOT EXISTS event_sponsor(id INTEGER PRIMARY KEY AUTOINCREMENT, sponsor_id INTEGER NOT NULL,"
    " judul TEXT NOT NULL, deskripsi TEXT NOT NULL DEFAULT '', jenis TEXT NOT NULL, nilai INTEGER NOT NULL,"
    " mulai REAL NOT NULL, selesai REAL NOT NULL, dibuat REAL NOT NULL);"
)


def perlu(cond, pesan):
    if not cond:
        raise ValueError(pesan)


def _teks(v, maks):
    v = " ".join(str(v or "").split())[:maks]
    return "".join(ch for ch in v if ch.isprintable() and ch not in "<>\"'`")


def buat(db, data, kini=None):
    kini = kini or time.time()
    sid = int(data.get("sponsor_id", 0))
    sp = db.execute("SELECT nama, mulai, selesai FROM sponsor WHERE id=?", (sid,)).fetchone()
    perlu(sp is not None, "Pilih Mitra Hijau penyelenggara event.")
    perlu(sp[2] > kini, f"Masa tayang {sp[0]} sudah berakhir. Perpanjang dulu slot sponsornya.")
    judul = _teks(data.get("judul"), 60)
    perlu(len(judul) >= 3, "Judul event wajib diisi.")
    jenis = str(data.get("jenis", ""))
    perlu(jenis in JENIS, "Pilih jenis bonus.")
    perlu(JENIS[jenis]["siap"], "Jenis bonus ini belum tersedia (segera hadir).")
    nilai = int(data.get("nilai", 0))
    perlu(1 <= nilai <= JENIS[jenis]["maks"], f"Besar bonus 1–{JENIS[jenis]['maks']}.")
    mulai = float(data.get("mulai") or kini)
    hari = int(data.get("hari", 7))
    perlu(1 <= hari <= EVENT_MAKS_HARI, f"Durasi event 1–{EVENT_MAKS_HARI} hari.")
    perlu(kini - HARI <= mulai <= kini + 180 * HARI, "Tanggal mulai harus antara hari ini dan 6 bulan ke depan.")
    selesai = min(mulai + hari * HARI, sp[2])   # an event never outlives its sponsor slot
    perlu(selesai > mulai, "Event harus berada di dalam masa tayang sponsor.")
    bentrok = db.execute("SELECT COUNT(*) FROM event_sponsor WHERE mulai < ? AND selesai > ?", (selesai, mulai)).fetchone()[0]
    perlu(bentrok < EVENT_AKTIF_MAKS, f"Sudah ada {EVENT_AKTIF_MAKS} event pada periode itu.")
    cur = db.execute("INSERT INTO event_sponsor(sponsor_id, judul, deskripsi, jenis, nilai, mulai, selesai, dibuat) VALUES(?,?,?,?,?,?,?,?)",
                     (sid, judul, _teks(data.get("deskripsi"), 160), jenis, nilai, mulai, selesai, kini))
    return cur.lastrowid, judul, selesai, sp[0]


def hentikan(db, eid, kini=None):
    kini = kini or time.time()
    row = db.execute("SELECT judul FROM event_sponsor WHERE id=?", (eid,)).fetchone()
    perlu(row is not None, "Event tidak ditemukan.")
    db.execute("UPDATE event_sponsor SET selesai=? WHERE id=? AND selesai > ?", (kini, eid, kini))
    return row[0]


def hapus(db, eid):
    row = db.execute("SELECT judul FROM event_sponsor WHERE id=?", (eid,)).fetchone()
    perlu(row is not None, "Event tidak ditemukan.")
    db.execute("DELETE FROM event_sponsor WHERE id=?", (eid,))
    return row[0]


def _baris(r, kini):
    return {"id": r[0], "judul": r[1], "deskripsi": r[2], "jenis": r[3], "nilai": r[4], "mulai": r[5], "selesai": r[6],
            "sponsor_id": r[7], "sponsor": r[8], "logo": f"/sponsor/logo/{r[7]}?v={int(r[9])}",
            "label": JENIS.get(r[3], {}).get("label", r[3]).replace("N%", f"{r[4]}%"),
            "status": "berakhir" if r[6] <= kini else "terjadwal" if r[5] > kini else "aktif"}


_SQL = ("SELECT e.id, e.judul, e.deskripsi, e.jenis, e.nilai, e.mulai, e.selesai, s.id, s.nama, s.dibuat "
        "FROM event_sponsor e JOIN sponsor s ON s.id = e.sponsor_id ")


def daftar_aktif(db, kini=None):
    kini = kini or time.time()
    rows = db.execute(_SQL + "WHERE e.mulai <= ? AND e.selesai > ? AND s.selesai > ? ORDER BY e.selesai", (kini, kini, kini)).fetchall()
    return [_baris(r, kini) for r in rows]


def daftar_admin(db, kini=None):
    kini = kini or time.time()
    rows = db.execute(_SQL + "ORDER BY e.selesai <= ?, e.mulai DESC LIMIT 50", (kini,)).fetchall()
    return {"items": [_baris(r, kini) for r in rows],
            "jenis": {k: {"label": v["label"], "maks": v["maks"], "siap": v["siap"]} for k, v in JENIS.items()},
            "maks_hari": EVENT_MAKS_HARI}


def bonus(aktif):
    """{jenis: total %} for the gameplay engine (cfg['event_bonus']), capped per kind."""
    out = {}
    for e in aktif:
        out[e["jenis"]] = min(BONUS_TOTAL_MAKS, out.get(e["jenis"], 0) + e["nilai"])
    return out
