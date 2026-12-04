/**
 * Event bonus bersponsor — 1:1 async D1 port of engine/event_sponsor.py.
 */
export const HARI = 86400;
export const EVENT_MAKS_HARI = 30;
export const EVENT_AKTIF_MAKS = 3;
export const BONUS_TOTAL_MAKS = 25;

export const JENIS: Record<string, { label: string; maks: number; siap: boolean }> = {
  harga_jual: { label: 'Harga jual produk olahan (kompos, pelet, pot, kertas, logam) +N%', maks: 25, siap: true },
  poin_hijau: { label: 'Poin Hijau dari memungut & mengolah +N% (segera)', maks: 50, siap: false },
  benih_bonus: { label: 'Bonus benih saat membeli di Kios Tani (segera)', maks: 3, siap: false },
  misi_khusus: { label: 'Misi khusus bersponsor dengan hadiah GC (segera)', maks: 0, siap: false },
};

function perlu(cond: unknown, pesan: string): asserts cond {
  if (!cond) throw new Error(pesan);
}

function teks(v: unknown, maks: number): string {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, maks);
  return s.replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '').replace(/[<>'"`]/g, '');
}

export async function buatEvent(db: D1Database, data: Record<string, unknown>, kini = Date.now() / 1000) {
  const sid = Math.trunc(Number(data.sponsor_id ?? 0));
  const sp = await db.prepare('SELECT nama, mulai, selesai FROM sponsor WHERE id=?').bind(sid).first<{ nama: string; mulai: number; selesai: number }>();
  perlu(sp !== null, 'Pilih Mitra Hijau penyelenggara event.');
  perlu(sp.selesai > kini, `Masa tayang ${sp.nama} sudah berakhir. Perpanjang dulu slot sponsornya.`);
  const judul = teks(data.judul, 60);
  perlu(judul.length >= 3, 'Judul event wajib diisi.');
  const jenis = String(data.jenis ?? '');
  perlu(jenis in JENIS, 'Pilih jenis bonus.');
  perlu(JENIS[jenis].siap, 'Jenis bonus ini belum tersedia (segera hadir).');
  const nilai = Math.trunc(Number(data.nilai ?? 0));
  perlu(nilai >= 1 && nilai <= JENIS[jenis].maks, `Besar bonus 1–${JENIS[jenis].maks}.`);
  const mulai = Number(data.mulai) || kini;
  const hari = Math.trunc(Number(data.hari ?? 7));
  perlu(hari >= 1 && hari <= EVENT_MAKS_HARI, `Durasi event 1–${EVENT_MAKS_HARI} hari.`);
  perlu(kini - HARI <= mulai && mulai <= kini + 180 * HARI, 'Tanggal mulai harus antara hari ini dan 6 bulan ke depan.');
  const selesai = Math.min(mulai + hari * HARI, sp.selesai);
  perlu(selesai > mulai, 'Event harus berada di dalam masa tayang sponsor.');
  const bRow = await db.prepare('SELECT COUNT(*) AS c FROM event_sponsor WHERE mulai < ? AND selesai > ?').bind(selesai, mulai).first<{ c: number }>();
  perlu(Number(bRow?.c ?? 0) < EVENT_AKTIF_MAKS, `Sudah ada ${EVENT_AKTIF_MAKS} event pada periode itu.`);
  const res = await db
    .prepare('INSERT INTO event_sponsor(sponsor_id, judul, deskripsi, jenis, nilai, mulai, selesai, dibuat) VALUES(?,?,?,?,?,?,?,?)')
    .bind(sid, judul, teks(data.deskripsi, 160), jenis, nilai, mulai, selesai, kini)
    .run();
  return { id: Number(res.meta.last_row_id), judul, selesai, sponsor: sp.nama };
}

export async function hentikanEvent(db: D1Database, eid: number, kini = Date.now() / 1000) {
  const row = await db.prepare('SELECT judul FROM event_sponsor WHERE id=?').bind(eid).first<{ judul: string }>();
  perlu(row !== null, 'Event tidak ditemukan.');
  await db.prepare('UPDATE event_sponsor SET selesai=? WHERE id=? AND selesai > ?').bind(kini, eid, kini).run();
  return row.judul;
}

export async function hapusEvent(db: D1Database, eid: number) {
  const row = await db.prepare('SELECT judul FROM event_sponsor WHERE id=?').bind(eid).first<{ judul: string }>();
  perlu(row !== null, 'Event tidak ditemukan.');
  await db.prepare('DELETE FROM event_sponsor WHERE id=?').bind(eid).run();
  return row.judul;
}

interface EventRow {
  id: number; judul: string; deskripsi: string; jenis: string; nilai: number;
  mulai: number; selesai: number; sid: number; snama: string; sdibuat: number;
}

const BASE_SQL =
  'SELECT e.id, e.judul, e.deskripsi, e.jenis, e.nilai, e.mulai, e.selesai, s.id AS sid, s.nama AS snama, s.dibuat AS sdibuat ' +
  'FROM event_sponsor e JOIN sponsor s ON s.id = e.sponsor_id ';

function formatRow(r: EventRow, kini: number) {
  return {
    id: r.id, judul: r.judul, deskripsi: r.deskripsi, jenis: r.jenis, nilai: r.nilai,
    mulai: r.mulai, selesai: r.selesai, sponsor_id: r.sid, sponsor: r.snama,
    logo: `/sponsor/logo/${r.sid}?v=${Math.trunc(r.sdibuat)}`,
    label: (JENIS[r.jenis]?.label ?? r.jenis).replace('N%', `${r.nilai}%`),
    status: r.selesai <= kini ? 'berakhir' : r.mulai > kini ? 'terjadwal' : 'aktif',
  };
}

export async function daftarEventAktif(db: D1Database, kini = Date.now() / 1000) {
  const res = await db
    .prepare(BASE_SQL + 'WHERE e.mulai <= ? AND e.selesai > ? AND s.selesai > ? ORDER BY e.selesai')
    .bind(kini, kini, kini)
    .all<EventRow>();
  return (res.results ?? []).map(r => formatRow(r, kini));
}

export async function daftarEventAdmin(db: D1Database, kini = Date.now() / 1000) {
  const res = await db
    .prepare(BASE_SQL + 'ORDER BY e.selesai <= ?, e.mulai DESC LIMIT 50')
    .bind(kini)
    .all<EventRow>();
  return {
    items: (res.results ?? []).map(r => formatRow(r, kini)),
    jenis: Object.fromEntries(Object.entries(JENIS).map(([k, v]) => [k, { label: v.label, maks: v.maks, siap: v.siap }])),
    maks_hari: EVENT_MAKS_HARI,
  };
}

export function hitungBonusEvent(aktif: Array<{ jenis: string; nilai: number }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of aktif) {
    out[e.jenis] = Math.min(BONUS_TOTAL_MAKS, (out[e.jenis] ?? 0) + e.nilai);
  }
  return out;
}
