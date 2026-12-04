/**
 * Mitra Hijau (sponsor) slots — 1:1 async D1 port of engine/sponsor.py.
 */
export const SPONSOR_MAKS = 100;
export const LOGO_MAKS_BYTE = 300_000;
export const NAMA_MAKS = 60;
export const TAGLINE_MAKS = 90;
export const HARI = 86400;

export const PAKET: Record<string, { label: string; hari: number; baliho: boolean }> = {
  bulanan: { label: 'Bulanan · 30 hari', hari: 30, baliho: false },
  triwulan: { label: 'Triwulan · 90 hari', hari: 90, baliho: true },
  semester: { label: 'Semester · 180 hari', hari: 180, baliho: true },
  tahunan: { label: 'Tahunan · 365 hari', hari: 365, baliho: true },
};

function perlu(cond: unknown, pesan: string): asserts cond {
  if (!cond) throw new Error(pesan);
}

function teks(v: unknown, maks: number): string {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, maks);
  return s.replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '').replace(/[<>'"`]/g, '');
}

function validUrl(v: unknown): string {
  const s = String(v ?? '').trim().slice(0, 200);
  if (!s) return '';
  perlu(
    /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[A-Za-z0-9._~:/?#\[\]@!$&()*+,;=%-]*)?$/.test(s),
    'Tautan sponsor harus diawali https:// dan berupa alamat situs yang sah.',
  );
  return s;
}

function decodeLogo(dataUrl: unknown): { isi: Uint8Array; mime: string } {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl ?? ''));
  perlu(m !== null, 'Logo harus berupa gambar PNG, JPG, atau WebP.');
  let bin: string;
  try {
    bin = atob(m[2].replace(/\s+/g, ''));
  } catch {
    throw new Error('Berkas logo rusak.');
  }
  const isi = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) isi[i] = bin.charCodeAt(i);
  perlu(isi.length > 0 && isi.length <= LOGO_MAKS_BYTE, `Ukuran logo maksimal ${LOGO_MAKS_BYTE / 1000} KB.`);
  let mime = '';
  if (
    isi.length >= 8 &&
    isi[0] === 0x89 && isi[1] === 0x50 && isi[2] === 0x4e && isi[3] === 0x47 &&
    isi[4] === 0x0d && isi[5] === 0x0a && isi[6] === 0x1a && isi[7] === 0x0a
  ) {
    mime = 'image/png';
  } else if (isi.length >= 3 && isi[0] === 0xff && isi[1] === 0xd8 && isi[2] === 0xff) {
    mime = 'image/jpeg';
  } else if (
    isi.length >= 12 &&
    isi[0] === 0x52 && isi[1] === 0x49 && isi[2] === 0x46 && isi[3] === 0x46 &&
    isi[8] === 0x57 && isi[9] === 0x45 && isi[10] === 0x42 && isi[11] === 0x50
  ) {
    mime = 'image/webp';
  } else {
    throw new Error('Isi berkas bukan gambar PNG, JPG, atau WebP.');
  }
  return { isi, mime };
}

export async function slotTerpakai(db: D1Database, kini = Date.now() / 1000): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS c FROM sponsor WHERE selesai > ?').bind(kini).first<{ c: number }>();
  return Number(row?.c ?? 0);
}

export async function tambahSponsor(db: D1Database, data: Record<string, unknown>, kini = Date.now() / 1000) {
  const nama = teks(data.nama, NAMA_MAKS);
  perlu(nama.length >= 2, 'Nama perusahaan wajib diisi.');
  const paket = String(data.paket ?? '');
  perlu(paket in PAKET, 'Pilih paket sponsor.');
  perlu((await slotTerpakai(db, kini)) < SPONSOR_MAKS, `Slot sponsor penuh (${SPONSOR_MAKS} perusahaan). Tunggu ada slot yang berakhir.`);
  const mulai = Number(data.mulai) || kini;
  perlu(kini - HARI <= mulai && mulai <= kini + 365 * HARI, 'Tanggal mulai harus antara hari ini dan 1 tahun ke depan.');
  const selesai = mulai + PAKET[paket].hari * HARI;
  const { isi, mime } = decodeLogo(data.logo);
  const res = await db
    .prepare('INSERT INTO sponsor(nama, tagline, url, paket, logo, logo_mime, mulai, selesai, dibuat, catatan) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(nama, teks(data.tagline, TAGLINE_MAKS), validUrl(data.url), paket, isi, mime, mulai, selesai, kini, teks(data.catatan, 200))
    .run();
  return { id: Number(res.meta.last_row_id), nama, selesai };
}

export async function perpanjangSponsor(db: D1Database, sid: number, paket: string, kini = Date.now() / 1000) {
  perlu(paket in PAKET, 'Pilih paket perpanjangan.');
  const row = await db.prepare('SELECT nama, selesai FROM sponsor WHERE id=?').bind(sid).first<{ nama: string; selesai: number }>();
  perlu(row !== null, 'Sponsor tidak ditemukan.');
  if (row.selesai <= kini) {
    perlu((await slotTerpakai(db, kini)) < SPONSOR_MAKS, `Slot sponsor penuh (${SPONSOR_MAKS} perusahaan).`);
  }
  const baru = Math.max(row.selesai, kini) + PAKET[paket].hari * HARI;
  await db.prepare('UPDATE sponsor SET selesai=?, paket=? WHERE id=?').bind(baru, paket, sid).run();
  return { nama: row.nama, selesai: baru };
}

export async function hentikanSponsor(db: D1Database, sid: number, kini = Date.now() / 1000) {
  const row = await db.prepare('SELECT nama FROM sponsor WHERE id=?').bind(sid).first<{ nama: string }>();
  perlu(row !== null, 'Sponsor tidak ditemukan.');
  await db.prepare('UPDATE sponsor SET selesai=? WHERE id=? AND selesai > ?').bind(kini, sid, kini).run();
  return row.nama;
}

export async function hapusSponsor(db: D1Database, sid: number) {
  const row = await db.prepare('SELECT nama FROM sponsor WHERE id=?').bind(sid).first<{ nama: string }>();
  perlu(row !== null, 'Sponsor tidak ditemukan.');
  await db.batch([
    db.prepare('DELETE FROM event_sponsor WHERE sponsor_id=?').bind(sid),
    db.prepare('DELETE FROM sponsor WHERE id=?').bind(sid),
  ]);
  return row.nama;
}

export async function daftarSponsorPublik(db: D1Database, kini = Date.now() / 1000) {
  const res = await db
    .prepare(
      "SELECT id, nama, tagline, url, paket, dibuat FROM sponsor WHERE mulai <= ? AND selesai > ? ORDER BY CASE paket WHEN 'tahunan' THEN 0 WHEN 'semester' THEN 1 WHEN 'triwulan' THEN 2 ELSE 3 END, mulai",
    )
    .bind(kini, kini)
    .all<{ id: number; nama: string; tagline: string; url: string; paket: string; dibuat: number }>();
  return (res.results ?? []).map(r => ({
    id: r.id,
    nama: r.nama,
    tagline: r.tagline,
    url: r.url,
    paket: r.paket,
    baliho: PAKET[r.paket]?.baliho ?? false,
    logo: `/sponsor/logo/${r.id}?v=${Math.trunc(r.dibuat)}`,
  }));
}

export async function daftarSponsorAdmin(db: D1Database, kini = Date.now() / 1000) {
  const res = await db
    .prepare('SELECT id, nama, tagline, url, paket, mulai, selesai, dibuat, catatan FROM sponsor ORDER BY selesai <= ?, mulai DESC')
    .bind(kini)
    .all<{
      id: number; nama: string; tagline: string; url: string; paket: string;
      mulai: number; selesai: number; dibuat: number; catatan: string;
    }>();
  const items = (res.results ?? []).map(r => {
    const status = r.selesai <= kini ? 'berakhir' : r.mulai > kini ? 'terjadwal' : 'aktif';
    return {
      id: r.id, nama: r.nama, tagline: r.tagline, url: r.url, paket: r.paket,
      mulai: r.mulai, selesai: r.selesai, status,
      sisa_hari: Math.max(0, Math.floor((r.selesai - kini) / HARI)),
      catatan: r.catatan,
      logo: `/sponsor/logo/${r.id}?v=${Math.trunc(r.dibuat)}`,
    };
  });
  return {
    items,
    terpakai: await slotTerpakai(db, kini),
    maks: SPONSOR_MAKS,
    paket: Object.fromEntries(Object.entries(PAKET).map(([k, v]) => [k, v.label])),
  };
}

export async function getSponsorLogo(db: D1Database, sid: number): Promise<{ logo: Uint8Array; mime: string } | null> {
  const row = await db.prepare('SELECT logo, logo_mime FROM sponsor WHERE id=?').bind(sid).first<{ logo: ArrayBuffer | number[]; logo_mime: string }>();
  if (!row) return null;
  const bytes = row.logo instanceof ArrayBuffer ? new Uint8Array(row.logo) : new Uint8Array(row.logo);
  return { logo: bytes, mime: row.logo_mime };
}
