/**
 * TERRA GRANUMA — Feature Freeze v1.0 Gameplay Engine (TypeScript 1:1 port for Cloudflare Workers).
 * Server-authoritative, integer grams / GC / Wh, Lazy Tick (cap 8h), deterministic slot spawns.
 */
import { getCrop, getFood, getMachine, loadSeed, makeQuote } from './catalog';
import {
  AKSI_BENDA,
  AVATAR_ALLOW,
  B3_DATANG_DETIK,
  B3_JEMPUT_MIN_G,
  B3_PULANG_DETIK,
  BAK_ORGANIK_G,
  BANJIR_AMBANG,
  BATTERY_CAP_MAX_WH,
  BATTERY_CAP_MIN_WH,
  BATTERY_CAP_WH,
  DEFAULT_CONFIG,
  DONASI_MAYAR,
  DRES_MAKS_W,
  DRES_WATT,
  EARNED_MILESTONES,
  FRAKSI,
  type Fraksi,
  GUDANG_AWAL_G,
  GUDANG_TAMBAH_G,
  type GameState,
  HARGA_GUDANG_REALISTIS,
  HARGA_PETAK_REALISTIS,
  HARGA_PRODUK_REALISTIS,
  HILIR_MAKS,
  JALAN_MAKS,
  JALAN_SLOT_DETIK,
  JENIS_SAMPAH,
  JENIS_SUNGAI,
  JENIS_UMUM,
  KARMA_GOD_MAKS,
  KARMA_LAHAN_BATAS,
  KARMA_TINGKAT,
  KAVLING,
  KAWASAN_KW_PER_RUMAH,
  KAWASAN_SYARAT_GC,
  TRUK_KAP_G,
  BAK_KAWASAN_KAP_G,
  SAMPAH_RUMAH_G,
  TRUK_JAM_BONGKAR,
  BAK_KAWASAN_POS,
  TRUK_PARKIR_POS,
  SAMPAH_RUMAH_FRAKSI,
  KAWASAN_KARMA_MAKS,
  KAWASAN_HARI_JAGA,
  KAWASAN_POLI,
  KAWASAN_RUMAH,
  PEMBANGKIT_SAMPAH,
  SYARAT_KELOMPOK,
  LENCANA_TINGKAT,
  PERLUASAN_H,
  PERLUASAN_W,
  KARMA_PER_JAM,
  KARMA_TURUN,
  KENDARAAN,
  KOMPOS_BATCH_G,
  KOMPOSISI_KANTONG,
  KOMPOSISI_KEMASAN,
  KOTA_SAH,
  KREASI,
  PIROLISIS,
  KAWASAN_SYARAT_BBM_G,
  LABEL_SAMPAH,
  LAMBANG_PAPAN,
  MESIN_TIDAK_DIPASANG,
  NODE_TEMPLATE,
  PENCACAH_BATCH_G,
  PENCACAH_HASIL,
  PETAK_DY,
  PETAK_POS_AWAL,
  PETAK_R,
  PILAH_DASAR_G,
  PILAH_MAKS_G,
  PILAH_PER_MEJA_G,
  POHON_MAKS,
  POHON_SLOT_DETIK,
  POS_PUSAT,
  POT_BERAT_G,
  POT_HASIL,
  POT_R,
  POT_TUMBUH,
  RAK_GUDANG_G,
  type RuntimeConfig,
  SAMPAH_MAKS_LUAR,
  SAMPAH_SLOT_DETIK,
  SANDBOX_TOPUP_PACKAGES,
  SESI_FAKTOR_MIN,
  SESI_JEDA_DETIK,
  SESI_RAMAI_MENIT,
  SESI_SEPI_MENIT,
  SUNGAI_LINTAS_DETIK,
  SUNGAI_MAKS,
  SUNGAI_SLOT_DETIK,
  SURYA_PUNCAK,
  SURYA_TERBENAM_JAM,
  SURYA_TERBIT_JAM,
  SeededRng,
  TATA_LAHAN,
  TIMBANGAN_BONUS_PCT,
  TITIK_DALAM,
  TITIK_LUAR,
  TITIK_POHON,
  TITIK_SUNGAI,
  TONG_MAKS,
  TONG_RESIDU_PCT,
  TR_MISSIONS,
  VIT_PULIH_DETIK,
  VIT_PULIH_MAKS,
  YARD_SLOTS,
  fmtId,
  roadY,
  utcDayStr,
  wibDate,
  wibDayStr,
  wibWeekStr,
} from './constants';

export { DEFAULT_CONFIG, HARGA_PRODUK_REALISTIS, KREASI, type GameState, type RuntimeConfig, fmtId, roadY };

export function perlu(syarat: unknown, pesan: string): asserts syarat {
  if (!syarat) throw new Error(pesan);
}

export function bagiG(totalG: number, komp: Record<string, number>): Record<Fraksi, number> {
  const out = {} as Record<Fraksi, number>;
  let sisa = Math.trunc(totalG);
  const aktif = FRAKSI.filter(f => (komp[f] ?? 0) > 0);
  const totW = FRAKSI.reduce((a, f) => a + (komp[f] ?? 0), 0) || 100;
  for (const f of FRAKSI) {
    const v = Math.floor((Math.trunc(totalG) * (komp[f] ?? 0)) / totW);
    out[f] = v;
    sisa -= v;
  }
  if (sisa > 0 && aktif.length > 0) out[aktif[0]] += sisa;
  return out;
}

// ---- Geometry & Placement ----
function isoDekat(ax: number, ay: number, bx: number, by: number, jarak: number): boolean {
  return (ax - bx) ** 2 + (2 * (ay - by)) ** 2 < jarak ** 2;
}

function dalamPoligon(x: number, y: number, poly: [number, number][]): boolean {
  let dalam = false;
  let j = poly.length - 1;
  for (let i = 0; i < poly.length; i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dalam = !dalam;
    j = i;
  }
  return dalam;
}

export function jejakMesin(cid: string): number {
  const info = getMachine(cid);
  const a = info?.area_m2 || 1;
  return a <= 1 ? 24 : a <= 4 ? 30 : a <= 15 ? 38 : a <= 60 ? 46 : 54;
}

export function mesinSurya(cid: string): boolean {
  const info = getMachine(cid);
  return (cid in DRES_WATT && DRES_WATT[cid][1] === 'surya') || (info?.nama ?? '').includes('PLTS') || info?.category === 'Surya';
}

function titikBoleh(x: number, y: number, atapOk: boolean): boolean {
  const [ax0, ay0, ax1, ay1] = TATA_LAHAN.atap;
  if (atapOk && x >= ax0 && x <= ax1 && y >= ay0 && y <= ay1) return true;
  if (!dalamPoligon(x, y, TATA_LAHAN.lahan)) return false;
  if (TATA_LAHAN.larangan.some(r => x > r[0] && x < r[2] && y > r[1] && y < r[3])) return false;
  return !TATA_LAHAN.pohon.some(([px, py, pr]) => (x - px) ** 2 + (y - py) ** 2 < pr ** 2);
}

export function posisiMesin(m: GameState): [number, number] | null {
  if (m.pos) return [m.pos[0], m.pos[1]];
  const sl = YARD_SLOTS.find(x => x.id === m.slot);
  return sl ? [sl.x, sl.y] : null;
}

export function posPetak(s: GameState, i: number): [number, number] {
  const p = i < (s.petak?.length ?? 0) ? s.petak[i].pos : null;
  if (p) return [p[0], p[1]];
  return PETAK_POS_AWAL[Math.min(i, PETAK_POS_AWAL.length - 1)];
}

export function petakMenimpa(s: GameState, x: number, y: number, r: number, kecuali: number | null = null): boolean {
  const petak = s.petak ?? [];
  for (let j = 0; j < petak.length; j++) {
    if (j === kecuali) continue;
    const [px, py] = posPetak(s, j);
    if (isoDekat(x, y, px, py - PETAK_DY, r + PETAK_R)) return true;
  }
  return false;
}

export function kreasiStokG(s: GameState): number {
  let tot = 0;
  for (const [k, n] of Object.entries((s.kreasi ?? {}) as Record<string, number>)) {
    if (k in KREASI) tot += KREASI[k].berat_g * n;
  }
  return tot;
}

function rBenda(b: GameState): number {
  return b.jenis === 'pot' ? POT_R : KREASI[b.jenis]?.r ?? 20;
}

export function bendaMenimpa(s: GameState, x: number, y: number, r: number, kecuali: string | null = null): boolean {
  return (s.benda ?? []).some((b: GameState) => b.uid !== kecuali && !diPerluasan(b) && isoDekat(x, y, b.pos[0], b.pos[1], r + rBenda(b)));
}

// ---- v13: Lahan Perluasan (adegan terpisah; benda & alat bertanda zona 'perluasan' tidak ikut aturan tabrakan lahan utama)
export const diPerluasan = (o: GameState | undefined | null): boolean => o?.zona === 'perluasan';

export function kavlingTerbuka(s: GameState): number {
  return s.kawasan_buka ? 1 : 0;   // one walled estate; opens when the wallet touches KAWASAN_SYARAT_GC
}

/** Is a footprint of radius r at (x, y) inside the estate wall? Isometric distance: y counts double. */
export function dalamKawasan(x: number, y: number, r: number): boolean {
  const P = KAWASAN_POLI.map(([a, b]) => [a, b * 2]);
  const px = x, py = y * 2, cx = P.reduce((t, q) => t + q[0], 0) / P.length, cy = P.reduce((t, q) => t + q[1], 0) / P.length;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], len = Math.hypot(bx - ax, by - ay);
    const d = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / len, dc = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / len;
    if (Math.sign(d) !== Math.sign(dc) || Math.abs(d) < r) return false;
  }
  return true;
}

export function cekPosisiPerluasan(s: GameState, uid: string | null, x: number, y: number, r: number): string | null {
  if (!s.kawasan_buka) return 'Kawasan Pabrik masih terkunci. Penuhi syarat dari Gaia dulu (lihat Menu → Kawasan Pabrik).';
  if (!dalamKawasan(x, y, r + 6)) return 'Taruh di dalam tembok kawasan pabrik (bukan di tembok, jalan, atau rumah warga).';
  if (isoDekat(x, y, BAK_KAWASAN_POS[0], BAK_KAWASAN_POS[1], r + 62) || isoDekat(x, y, TRUK_PARKIR_POS[0], TRUK_PARKIR_POS[1], r + 56)) return 'Area ini untuk Bak Penampungan dan parkir truk sampah. Geser sedikit.';
  for (const b of s.benda ?? []) {
    if (diPerluasan(b) && b.uid !== uid && isoDekat(x, y, b.pos[0], b.pos[1], r + rBenda(b))) return 'Menimpa benda lain. Geser sedikit.';
  }
  for (const m of s.machines_owned ?? []) {
    if (diPerluasan(m) && m.pos && m.uid !== uid && isoDekat(x, y, m.pos[0], m.pos[1], r + jejakMesin(m.canonical_id))) return 'Menimpa alat lain. Geser sedikit.';
  }
  return null;
}

/** Electricity from waste flowing to the estate houses: generators standing in the estate whose feedstock unit is there too. */
export function listrikKawasan(s: GameState) {
  const ada = new Set((s.machines_owned ?? []).filter((m: GameState) => diPerluasan(m) && m.pos && !m.disimpan).map((m: GameState) => m.canonical_id));
  let kw = 0;
  const kurang = new Set<string>();
  for (const id of ada) {
    const spek = PEMBANGKIT_SAMPAH[id as string];
    if (!spek) continue;
    const [daya, syarat] = spek;
    if (!syarat.length || syarat.some(q => ada.has(q))) kw += daya;
    else { const k = SYARAT_KELOMPOK.find(([ids]) => ids[0] === syarat[0]); if (k) kurang.add(k[1]); }
  }
  const rumah = Math.min(KAWASAN_RUMAH, Math.floor(kw / KAWASAN_KW_PER_RUMAH));
  return { kw, rumah, total: KAWASAN_RUMAH, kw_per_rumah: KAWASAN_KW_PER_RUMAH, kurang: [...kurang] };
}

/** Moves things built on the old 8-plot field into the walled estate, keeping their layout (once per account). */
export function pindahKeKawasan(s: GameState): void {
  if (s.kawasan_v) return;
  s.kawasan_v = 1;
  const [T, R, , L] = KAWASAN_POLI;
  const x0 = Math.min(...KAVLING.map(k => k.x0)), x1 = Math.max(...KAVLING.map(k => k.x1));
  const y0 = Math.min(...KAVLING.map(k => k.y0)), y1 = Math.max(...KAVLING.map(k => k.y1));
  const peta = (p: [number, number]): [number, number] => {
    const u = 0.1 + 0.8 * Math.min(1, Math.max(0, (p[0] - x0) / (x1 - x0)));
    const v = 0.1 + 0.8 * Math.min(1, Math.max(0, (p[1] - y0) / (y1 - y0)));
    return [Math.round(T[0] + u * (R[0] - T[0]) + v * (L[0] - T[0])), Math.round(T[1] + u * (R[1] - T[1]) + v * (L[1] - T[1]))];
  };
  for (const b of s.benda ?? []) if (diPerluasan(b) && Array.isArray(b.pos)) b.pos = peta(b.pos);
  for (const m of s.machines_owned ?? []) if (diPerluasan(m) && Array.isArray(m.pos)) m.pos = peta(m.pos);
}

export function cekPosisiPetak(s: GameState, i: number, x: number, y: number): string | null {
  const cy = y - PETAK_DY;
  const sampel: [number, number][] = [[x, cy], [x - 40, cy], [x + 40, cy], [x, cy - 30], [x, cy + 30]];
  if (!sampel.every(([px, py]) => titikBoleh(px, py, false))) {
    return 'Petak harus di lahanmu dan tidak menimpa bangunan, kebun utama, pohon, atau jalan.';
  }
  const petak = s.petak ?? [];
  for (let j = 0; j < petak.length; j++) {
    if (j !== i) {
      const [px, py] = posPetak(s, j);
      if (isoDekat(x, y, px, py, 2 * PETAK_R)) return 'Petak menimpa petak lain. Geser sedikit.';
    }
  }
  for (const m of s.machines_owned ?? []) {
    const mp = diPerluasan(m) ? null : posisiMesin(m);
    if (mp && isoDekat(mp[0], mp[1], x, cy, jejakMesin(m.canonical_id) + PETAK_R)) {
      return 'Petak menimpa alat. Pindahkan alatnya dulu atau pilih tempat lain.';
    }
  }
  if (bendaMenimpa(s, x, cy, PETAK_R)) return 'Petak menimpa benda di lahan. Geser sedikit.';
  return null;
}

export function cariPosisiPetak(s: GameState, i: number): [number, number] | null {
  const awal = PETAK_POS_AWAL[Math.min(i, PETAK_POS_AWAL.length - 1)];
  if (cekPosisiPetak(s, i, awal[0], awal[1]) === null) return [awal[0], awal[1]];
  const titik: [number, number][] = [];
  for (let x = 180; x < 1630; x += 25) {
    for (let y = 260; y < 710; y += 20) titik.push([x, y]);
  }
  titik.sort((a, b) => (a[0] - awal[0]) ** 2 + (2 * (a[1] - awal[1])) ** 2 - ((b[0] - awal[0]) ** 2 + (2 * (b[1] - awal[1])) ** 2));
  for (const p of titik) {
    if (cekPosisiPetak(s, i, p[0], p[1]) === null) return p;
  }
  return null;
}

function dekatTitikSampah(x: number, y: number, r: number): boolean {
  const semua = [...TITIK_DALAM, ...TITIK_LUAR, ...TITIK_POHON];
  return semua.some(([tx, ty]) => (x - tx) ** 2 + (2 * (y - ty)) ** 2 < (r + 45) ** 2);
}

export function cekPosisiBenda(s: GameState, uid: string | null, x: number, y: number, r: number): string | null {
  const sampel: [number, number][] = [[0, 0], [-r, 0], [r, 0], [0, -r / 2], [0, r / 2]];
  for (const [dx, dy] of sampel) {
    if (!titikBoleh(x + dx, y + dy, false)) return 'Posisi di luar lahan atau menimpa bangunan, kebun, pohon, atau jalan.';
  }
  if (petakMenimpa(s, x, y, r)) return 'Posisi menimpa petak tanam.';
  if (bendaMenimpa(s, x, y, r, uid)) return 'Posisi menimpa benda lain. Geser sedikit.';
  for (const m of s.machines_owned ?? []) {
    const mp = diPerluasan(m) ? null : posisiMesin(m);
    if (mp && isoDekat(x, y, mp[0], mp[1], r + jejakMesin(m.canonical_id))) return 'Posisi menimpa alat. Geser sedikit.';
  }
  return null;
}

// Titik jangkar padang rumput yang tersebar: benda baru bergiliran ke jangkar berbeda agar tidak menumpuk di depan gerbang
const JANGKAR_BENDA: [number, number][] = [[470, 520], [1050, 545], [260, 470], [1250, 560], [1520, 430], [560, 610], [1180, 280], [900, 640]];

function cariPosisiBenda(s: GameState, r: number): [number, number] | null {
  const [cx, cy] = JANGKAR_BENDA[(s.benda_seq ?? 0) % JANGKAR_BENDA.length];
  const titik: [number, number][] = [];
  for (let x = 180; x < 1620; x += 20) {
    for (let y = 240; y < 700; y += 15) titik.push([x, y]);
  }
  titik.sort((a, b) => (a[0] - cx) ** 2 + (2 * (a[1] - cy)) ** 2 - ((b[0] - cx) ** 2 + (2 * (b[1] - cy)) ** 2));
  const lain: [[number, number], number][] = (s.benda ?? []).filter((b: GameState) => !diPerluasan(b)).map((b: GameState) => [b.pos, rBenda(b)]);
  for (const [hindari, renggang] of [[true, true], [true, false], [false, false]]) {
    for (const [x, y] of titik) {
      if (hindari && dekatTitikSampah(x, y, r)) continue;
      if (renggang && lain.some(([p, r2]) => isoDekat(x, y, p[0], p[1], r + r2 + 30))) continue;
      if (cekPosisiBenda(s, null, x, y, r) === null) return [x, y];
    }
  }
  return null;
}

export function cekPosisi(s: GameState, uid: string, cid: string, x: number, y: number): string | null {
  const r = jejakMesin(cid);
  const atapOk = mesinSurya(cid);
  const sampel: [number, number][] = [[0, 0], [-r, 0], [r, 0], [0, -r / 2], [0, r / 2]];
  for (const [dx, dy] of sampel) {
    if (!titikBoleh(x + dx, y + dy, atapOk)) return 'Posisi di luar lahan atau menimpa bangunan, kebun, pohon, atau jalan.';
  }
  if (petakMenimpa(s, x, y, r)) return 'Posisi menimpa petak tanam. Geser sedikit.';
  if (bendaMenimpa(s, x, y, r)) return 'Posisi menimpa benda di lahan. Geser sedikit.';
  for (const m of s.machines_owned ?? []) {
    if (m.uid === uid || diPerluasan(m)) continue;
    const p = posisiMesin(m);
    if (!p) continue;
    const r2 = jejakMesin(m.canonical_id);
    if ((x - p[0]) ** 2 + (2 * (y - p[1])) ** 2 < (r + r2) ** 2) {
      return 'Posisi menimpa alat lain. Geser sedikit agar tidak tumpang tindih.';
    }
  }
  return null;
}

function zonaMesin(cid: string): [number, number] {
  const info = getMachine(cid);
  const nama = (info?.nama ?? '').toLowerCase();
  const kat = (info?.category ?? '').toLowerCase();
  if (mesinSurya(cid)) {
    const [ax0, ay0, ax1, ay1] = TATA_LAHAN.atap;
    return [(ax0 + ax1) / 2, (ay0 + ay1) / 2];
  }
  if (/(angin|turbin angin|hawt|vawt|savonius)/.test(nama) || kat.includes('angin')) return [245, 455];
  if ((cid in DRES_WATT && DRES_WATT[cid][1] !== 'surya') || /(hidro|hydro|kincir|pelton|mikrohidro)/.test(nama) || kat.includes('hidro')) return [1295, 585];
  if (cid in BATTERY_CAP_WH || nama.includes('baterai') || nama.includes('lfp')) return [1035, 520];
  if (cid.startsWith('WTE-') || /(biogas|digester|genset)/.test(nama)) {
    if (/(genset|generator|turbin|mesin listrik)/.test(nama) || cid === 'WTE-015') return [1195, 235];
    return [465, 475];
  }
  if (cid in KOMPOS_BATCH_G || nama.includes('kompos')) return [535, 545];
  if (cid === 'MCH-006' || cid === 'MCH-007') return [1085, 255];
  return POS_PUSAT;
}

export function cariPosisiBebas(s: GameState, uid: string, cid: string): [number, number] | null {
  const [cx, cy] = zonaMesin(cid);
  const surya = mesinSurya(cid);
  const titik: [number, number][] = [];
  if (surya) {
    const [ax0, ay0, ax1, ay1] = TATA_LAHAN.atap;
    for (let x = ax0 + 30; x < ax1 - 20; x += 30) {
      for (let y = ay0 + 20; y < ay1 - 10; y += 20) titik.push([x, y]);
    }
  }
  for (let x = 150; x < 1650; x += 20) {
    for (let y = 100; y < 720; y += 15) titik.push([x, y]);
  }
  titik.sort((a, b) => {
    const da = dalamPoligon(a[0], a[1], TATA_LAHAN.lahan) ? 0 : 1;
    const db = dalamPoligon(b[0], b[1], TATA_LAHAN.lahan) ? 0 : 1;
    if (da !== db) return da - db;
    return (a[0] - cx) ** 2 + (2 * (a[1] - cy)) ** 2 - ((b[0] - cx) ** 2 + (2 * (b[1] - cy)) ** 2);
  });
  const r = jejakMesin(cid);
  const lain: Array<[[number, number], number]> = [];
  for (const m of s.machines_owned ?? []) {
    if (m.uid === uid || diPerluasan(m)) continue;
    const p = posisiMesin(m);
    if (p) lain.push([p, jejakMesin(m.canonical_id)]);
  }
  const jedaRenggang = surya ? 35 : 85;
  for (const [hindari, renggang] of [[true, true], [true, false], [false, false]] as const) {
    for (const [x, y] of titik) {
      if (hindari && dekatTitikSampah(x, y, r)) continue;
      if (renggang && lain.some(([[px, py], r2]) => (x - px) ** 2 + (2 * (y - py)) ** 2 < (r + r2 + jedaRenggang) ** 2)) continue;
      if (cekPosisi(s, uid, cid, x, y) === null) return [x, y];
    }
  }
  return null;
}

function titikTertutupAlat(s: GameState): Set<string> {
  const alat: Array<[[number, number], number]> = [];
  for (const m of s.machines_owned ?? []) {
    const p = diPerluasan(m) ? null : posisiMesin(m);
    if (p) alat.push([p, jejakMesin(m.canonical_id)]);
  }
  const out = new Set<string>();
  for (const [tx, ty] of [...TITIK_LUAR, ...TITIK_POHON]) {
    if (alat.some(([[px, py], r]) => (tx - px) ** 2 + (2 * (ty - py)) ** 2 < (r + 20) ** 2) || petakMenimpa(s, tx, ty, 15)) {
      out.add(`${tx},${ty}`);
    }
  }
  return out;
}

// ---- Production Effects ----
export function alatAktif(s: GameState): Record<string, number> {
  const n: Record<string, number> = {};
  for (const m of s.machines_owned ?? []) {
    if (posisiMesin(m)) n[m.canonical_id] = (n[m.canonical_id] ?? 0) + 1;
  }
  for (const m of s.machines_leased ?? []) {
    n[m.canonical_id] = (n[m.canonical_id] ?? 0) + 1;
  }
  return n;
}

export function kapGudang(s: GameState): number {
  return s.gudang_kap_g + RAK_GUDANG_G * (alatAktif(s)['MCH-006'] ?? 0);
}

export function kapPilah(s: GameState): number {
  return Math.min(PILAH_MAKS_G, PILAH_DASAR_G + PILAH_PER_MEJA_G * (alatAktif(s)['MCH-005'] ?? 0));
}

export function kapKompos(s: GameState): number {
  const a = alatAktif(s);
  return Object.entries(KOMPOS_BATCH_G).reduce((sum, [cid, g]) => sum + g * (a[cid] ?? 0), 0);
}

export function tataUlangMesin(raw: GameState): void {
  for (const m of raw.machines_owned ?? []) {
    if (MESIN_TIDAK_DIPASANG.has(m.canonical_id) || m.disimpan || (diPerluasan(m) && m.pos)) continue;
    delete m.zona;
    let p = posisiMesin(m);
    m.slot = null;
    delete m.pos;
    if (p === null && !m.starter) continue;
    const auto = !m.dipindah_pemain;
    if (p === null || cekPosisi(raw, m.uid, m.canonical_id, p[0], p[1]) !== null || (auto && dekatTitikSampah(p[0], p[1], jejakMesin(m.canonical_id)))) {
      p = cariPosisiBebas(raw, m.uid, m.canonical_id);
    }
    if (p) m.pos = [Math.trunc(p[0]), Math.trunc(p[1])];
  }
}

export function efekMesin(cid: string): string[] {
  const out: string[] = [];
  if (cid in DRES_WATT) {
    const [w, jenis] = DRES_WATT[cid];
    if (jenis === 'surya') {
      out.push(`☀️ Mengisi baterai otomatis saat siang: +${fmtId(w)} W terpasang ≈ ${((w * 4.97) / 1000).toFixed(2)} kWh/hari`);
    } else {
      out.push(`💧 Mengisi baterai 24 jam: +${fmtId(w)} W ≈ ${((w * 24) / 1000).toFixed(1)} kWh/hari`);
    }
  }
  if (cid in BATTERY_CAP_WH) out.push(`🔋 Kapasitas baterai +${fmtId(BATTERY_CAP_WH[cid])} Wh`);
  if (cid === 'WTE-002') out.push('🔥 Olah biogas tanpa biaya mitra (hemat 2.500 GC per batch)');
  if (cid === 'WTE-015') out.push('⚡ Jalankan genset biogas tanpa biaya mitra (hemat 2.000 GC per batch)');
  const nyata: Record<string, string> = {
    'MCH-005': `♻️ Kapasitas pilah +${PILAH_PER_MEJA_G / 1000} kg per aksi (tanpa meja ${PILAH_DASAR_G / 1000} kg, maks ${PILAH_MAKS_G / 1000} kg)`,
    'MCH-001': `🗑️ Residu hasil pilah −${TONG_RESIDU_PCT}% per unit (maks ${TONG_MAKS} unit): jadi plastik & kertas yang bisa dijual`,
    'MCH-003': `⚖️ Harga jual produk olahan +${TIMBANGAN_BONUS_PCT}% (berat terukur akurat, cukup 1 unit)`,
    'MCH-006': `📦 Kapasitas gudang +${RAK_GUDANG_G / 1000} kg per unit`,
    'MCH-007': `🛢️ Menyimpan ${BAK_ORGANIK_G / 1000} kg organik di luar gudang per unit`,
    'MCH-044': `✂️ Olah plastik hingga ${PENCACAH_BATCH_G / 1000} kg per aksi, hasil ${PENCACAH_HASIL} g per kg (tanpa pencacah 1 kg → 850 g)`,
  };
  if (cid in KOMPOS_BATCH_G) {
    out.push(`🌿 Kapasitas kompos +${KOMPOS_BATCH_G[cid] / 1000} kg organik per aksi (kapasitas komposter terpasang dijumlahkan)`);
  }
  if (cid in nyata) out.push(nyata[cid]);
  if (MESIN_TIDAK_DIPASANG.has(cid)) {
    out.push('🛒 Alat angkut untuk menu Angkut (tidak dipasang di lahan)');
  } else {
    out.push('🏗️ Bekerja selama terpasang di lahan (disimpan di gudang = tidak bekerja); bisa diseret ke posisi lain');
  }
  if (!(cid in DRES_WATT || cid in BATTERY_CAP_WH || cid === 'WTE-002' || cid === 'WTE-015' || MESIN_TIDAK_DIPASANG.has(cid) || cid in nyata || cid in KOMPOS_BATCH_G)) {
    out.push('📘 Belum menambah produksi otomatis: alat koleksi & edukasi proses daur ulang (efek produksinya menyusul)');
  }
  if ((getMachine(cid)?.f_stage ?? 1) >= 3) {
    out.push("⚠️ Skala industri (F3+): memengaruhi evaluasi Gaia's Chosen");
  }
  return out;
}

// ---- State Initialization & Migration ----
export function statAwal(): GameState {
  return {
    pungut: 0, pungut_dalam: 0, sungai: 0, sungai_apung: 0,
    pilah_g: 0, kompos: 0, daur: 0, kreasi: 0, biogas: 0,
    panen: 0, panen_langka: 0, koin_jual: 0, lot_jual_sah: 0,
    lot_jual_laba: 0, pulih_unik_g: 0, neraca_valid: 0, audit_energi: 0,
    angkut_tepat: 0, audit_neraca: 0, batch_sejak_audit: 0, laba_operasi_puncak_gc: 0,
    resep_dipakai: [], varietas_panen: [], fraksi_terpilah: [],
    hari_bersih: [], energi_sumber_dipakai: [],
  };
}

export function stateAwal(starterGc = 1_000_000): GameState {
  const nodes: Record<string, { stok: Record<Fraksi, number>; kapasitas_g: number }> = {};
  for (const [kode, tpl] of Object.entries(NODE_TEMPLATE)) {
    nodes[kode] = {
      stok: bagiG(kode !== 'sungai' ? 60_000 : 25_000, tpl.komposisi),
      kapasitas_g: tpl.kapasitas_g,
    };
  }
  const avatar: Record<string, string> = {};
  for (const [slot, daftar] of Object.entries(AVATAR_ALLOW)) avatar[slot] = daftar[0];
  return {
    versi: 3, economy_mode: 'realistic_v1', diterima: false,
    nama: 'Penjaga Bumi', gender: 'pria', avatar, papan_lambang: 'daun', kota: 'Bandung',
    koin: Math.trunc(starterGc), starter_gc_initial: Math.trunc(starterGc), peak_wealth_gc: Math.trunc(starterGc),
    poin: 0, karma: 0.0, tier: 'Awaken', tier_idx: 0, gudang_kap_g: GUDANG_AWAL_G,
    campuran_g: 0, campuran_fraksi: { organik: 0, plastik: 0, kertas: 0, logam_kaca: 0, residu: 0, B3: 0 },
    organik_g: 0, plastik_g: 0, kertas_g: 0, logam_kaca_g: 0, residu_g: 0,
    b3_g: 0, b3_jemput: null, kreasi: {}, benda: [], benda_seq: 0,
    kompos_g: 0, pelet_g: 0, pot_g: 0, bbm_ml: 0, uap_terkendali_g: 0, b3_serah_g: 0,
    terjual_g: 0, dipakai_kebun_g: 0, dimakan_g: 0, biomassa_panen_g: 0,
    backlog_tpa_g: 0, total_masuk_g: 0, env_ledger_debit_g: 0,
    wallet: { earned_gc: 0, operating_profit_gc: 0, grant_gc: 0, topup_sandbox_gc: 0, expenses_gc: 0, self_made_provisional: true },
    nodes, job: null,
    dle_events: [], dle_cursor_slot: 0, dle_utc_day: '', dle_daily_count: 0, dle_daily_bonus_g: 0, dle_tutorial_done: false,
    intro_selesai: false, sampah_liar: [], sampah_sungai: [], hilir: [],
    sampah_seq: 0, sampah_slot: 0, pohon_slot: 0, jalan_slot: 0, sungai_slot: 0,
    pickup_day: '', pickup_daily_gc: 0,
    benih: 3, benih_map: { CR01: 2, CR02: 1 }, panen_map: {}, pangan_map: { FD_AIR: 2 },
    rare_seed_week: '', rare_seed_bought: {}, crop_sell_day: '', crop_sold_today_g: {},
    rare_boost: null, rare_boost_day: '', rare_boost_today_gc: 0,
    vitality: 100, food_groups_day: '', food_groups_today: [], stok_langka: 0,
    ditanam: false, tanaman: '', tanaman_id: '', detik: 0.0, dipupuk: false,
    panen: 0, panen_langka: 0, misi: false, varietas: '', pernah_jual: false, waktu: 0.0,
    petak: [], gudang_upgrade: 0,
    machines_owned: [
      { uid: 'starter-gerobak', canonical_id: 'MCH-002', condition: 100, slot: null, starter: true },
      { uid: 'starter-meja', canonical_id: 'MCH-005', condition: 100, slot: null, starter: true },
      { uid: 'starter-kompos', canonical_id: 'MCH-021', condition: 100, slot: 'S1', starter: true },
    ],
    machines_leased: [],
    energy: {
      battery_wh: 0, battery_cap_wh: 1000, battery_waste_wh: 0, battery_renew_wh: 0,
      waste_origin_used_wh: 0, renewable_used_wh: 0, battery_loss_wh: 0,
      biogas_m3_x100: 0, last_audit_ts: 0, gen_sisa_mwh: 0,
    },
    gt_claimed: [], pr_claimed: [], tr_claimed_windows: [], milestones_claimed: [],
    celebrations: [], journal: [],
    public_profile: { opt_in: false, quote: 'Merawat Bumi dari lahan kecil.' },
    stat: statAwal(),
  };
}

const IDENTITAS_KEYS = ['diterima', 'nama', 'gender', 'avatar', 'kota', 'public_profile'] as const;

export function resetDariV09(raw: GameState, starterGc: number, kini = Date.now() / 1000): GameState {
  const baru = stateAwal(starterGc);
  for (const k of IDENTITAS_KEYS) {
    if (k in raw) baru[k] = raw[k];
  }
  baru.waktu = kini;
  if (baru.diterima) {
    baru.dle_cursor_slot = Math.floor(kini / 180);
    sebarSampahAwal(baru, kini);
    buatInsidenTutorial(baru, kini);
    pushCelebration(baru, 'mission', 'Selamat datang di ekonomi baru', `Akun lama direset ke Realistic_v1 dengan modal ${fmtId(starterGc)} GC.`, 1, kini);
  }
  return baru;
}

export function migrasiState(raw: GameState | null, cfg: RuntimeConfig = DEFAULT_CONFIG): GameState {
  const starter = cfg.starter_gc ?? 1_000_000;
  const base = stateAwal(starter);
  if (!raw || typeof raw !== 'object') {
    tataUlangMesin(base);
    return base;
  }
  const v = raw.versi ?? 1;
  if (v === 2 || raw.economy_mode === 'historical_v09_preserved') {
    return resetDariV09(raw, starter);
  }
  if (v >= 3) {
    for (const [k, val] of Object.entries(base)) {
      if (!(k in raw)) raw[k] = val;
    }
    for (const [k, val] of Object.entries(statAwal())) {
      if (!(k in raw.stat)) raw.stat[k] = val;
    }
    pindahKeKawasan(raw);
    // the estate used to be open from the start: players who already built there keep it
    if (raw.kawasan_buka === undefined) {
      raw.kawasan_buka = (raw.benda ?? []).some(diPerluasan) || (raw.machines_owned ?? []).some(diPerluasan);
    }
    const pindah: Record<string, [number, number]> = { '700,480': [520, 470], '780,520': [735, 445], '665,522': [560, 430] };
    for (const t of raw.sampah_liar ?? []) {
      const k = `${t.x},${t.y}`;
      if (k in pindah) [t.x, t.y] = pindah[k];
    }
    const avLama = raw.avatar ?? {};
    raw.avatar = Object.fromEntries(
      Object.entries(AVATAR_ALLOW).map(([slot, daftar]) => [slot, daftar.includes(avLama[slot]) ? avLama[slot] : daftar[0]]),
    );
    for (const [k, val] of Object.entries(base.wallet)) if (!(k in raw.wallet)) raw.wallet[k] = val;
    for (const [k, val] of Object.entries(base.energy)) if (!(k in raw.energy)) raw.energy[k] = val;
    for (const [k, val] of Object.entries(base.nodes)) if (!(k in raw.nodes)) raw.nodes[k] = val;
    for (const m of raw.machines_owned ?? []) {
      if (MESIN_TIDAK_DIPASANG.has(m.canonical_id)) {
        m.slot = null;
        delete m.pos;
      }
    }
    tataUlangMesin(raw);
    return raw;
  }
  tataUlangMesin(base);
  return base;
}

// ---- Warehouse, Vitality, Celebrations, B3, Karma ----
export function gudangTerpakaiG(s: GameState): number {
  const panenG = Object.values((s.panen_map ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0);
  const organikDiBak = Math.min(s.organik_g, BAK_ORGANIK_G * (alatAktif(s)['MCH-007'] ?? 0));
  return (
    s.campuran_g + s.organik_g - organikDiBak + s.plastik_g + s.kertas_g + s.logam_kaca_g +
    s.residu_g + s.b3_g + s.kompos_g + s.pelet_g + s.pot_g + panenG + kreasiStokG(s) +
    Math.round((s.bbm_ml ?? 0) * PIROLISIS.gram_per_ml)
  );
}

export function vitalityMultiplier(s: GameState): number {
  const v = Math.max(0, Math.min(100, Math.trunc(s.vitality ?? 100)));
  return 0.6 + (v / 100) * 0.5;
}

function drainVitality(s: GameState, amount: number, kini: number): void {
  s.vitality = Math.max(0, Math.trunc(s.vitality ?? 100) - Math.trunc(amount));
  s.vit_t = kini;
}

function perluTenaga(s: GameState): void {
  perlu(
    Math.trunc(s.vitality ?? 100) > 0,
    `😵 Kamu kelelahan (Vitalitas 0%). Makan di Warung Sehat, konsumsi hasil panen, atau istirahat sebentar: tenaga pulih +1% tiap ${String(tingkatKarma(s).pulih_detik / 60).replace('.', ',')} menit hingga ${VIT_PULIH_MAKS}% (lebih cepat bila karma rendah).`,
  );
}

function pulihIstirahat(s: GameState, kini: number): void {
  const v = Math.trunc(s.vitality ?? 100);
  const t = s.vit_t || kini;
  if (v >= VIT_PULIH_MAKS) {
    s.vit_t = kini;
    return;
  }
  const d = tingkatKarma(s).pulih_detik;   // v13: karma tinggi = tenaga lebih lambat pulih
  const n = Math.floor((kini - t) / d);
  if (n > 0) {
    s.vitality = Math.min(VIT_PULIH_MAKS, v + n);
    s.vit_t = t + n * d;
  }
}

export function pushCelebration(s: GameState, ctype: string, title: string, subtitle: string, priority: number, kini: number, ikon?: string): void {
  const evId = `cel-${ctype}-${s.journal.length + 1}-${Math.trunc(kini)}`;
  const item: GameState = { id: evId, type: ctype, title, subtitle, priority, ts: Math.round(kini * 10) / 10 };
  if (ikon) item.ikon = ikon;
  s.celebrations.push(item);
  s.celebrations.sort((a: GameState, b: GameState) => b.priority - a.priority || a.ts - b.ts);
  s.celebrations = s.celebrations.slice(0, 12);
  s.journal.push({ id: evId, type: ctype, title, subtitle, ts: Math.round(kini * 10) / 10 });
  s.journal = s.journal.slice(-60);
}

export function b3Aman(s: GameState): boolean {
  return s.b3_g < B3_JEMPUT_MIN_G;
}

function b3BelumDijemputKg(s: GameState): number {
  return b3Aman(s) ? 0 : Math.round((s.b3_g / 1000) * 100) / 100;
}

function ubahKarma(s: GameState, delta: number): void {
  s.karma = Math.round(Math.max(0, Math.min(100, Number(s.karma ?? 0) + delta)) * 100) / 100;
}

// v13: karma terasa — tingkat karma menentukan penyesuaian harga jual dan laju pulih tenaga
export function tingkatKarma(s: GameState): (typeof KARMA_TINGKAT)[number] {
  const k = Number(s.karma ?? 0);
  let out: (typeof KARMA_TINGKAT)[number] = KARMA_TINGKAT[0];
  for (const x of KARMA_TINGKAT) if (k >= x.min) out = x;
  return out;
}

function hargaKarma(s: GameState, gc: number): number {
  return Math.max(1, gc + Math.trunc((gc * tingkatKarma(s).harga_pct) / 100));
}

export const BELI_KEMBALI_PCT = 80;   // Teh Nining pays 80% of the reference price, so pyrolysis (Gaia's requirement) stays worth doing
function hargaKreasi(s: GameState, k: string, cfg: RuntimeConfig): number {   // buy-back price at Teh Nining's shop
  return hargaKarma(s, Math.round((KREASI[k].ref * BELI_KEMBALI_PCT / 100) * cfg.price_multiplier));
}

function catatanKarma(s: GameState): string {
  const t = tingkatKarma(s);
  return t.harga_pct ? ` ${t.ik} Karma ${t.nama}: harga ${t.harga_pct > 0 ? '+' : ''}${t.harga_pct}%.` : '';
}

export function sumberKarma(s: GameState) {
  const hilir = (s.hilir ?? []).length;
  const lahan = Math.max(0, (s.sampah_liar ?? []).filter((t: GameState) => t.zona === 'luar').length - KARMA_LAHAN_BATAS);
  const out: Array<{ k: string; teks: string; per_jam: number }> = [];
  if (hilir >= BANJIR_AMBANG) out.push({ k: 'banjir', teks: 'Jalan banjir karena sampah menumpuk di hilir sungai', per_jam: KARMA_PER_JAM.banjir });
  if (hilir) out.push({ k: 'hilir', teks: `${hilir} tumpukan sampah di hilir sungai`, per_jam: Math.round(hilir * KARMA_PER_JAM.hilir * 100) / 100 });
  if (lahan) out.push({ k: 'lahan', teks: `${lahan} sampah berserakan melebihi batas di lahan`, per_jam: Math.round(lahan * KARMA_PER_JAM.lahan * 100) / 100 });
  return out;
}

function recordCleanDay(s: GameState, kini: number): void {
  const day = wibDayStr(kini);
  if (b3Aman(s) && !s.stat.hari_bersih.includes(day)) s.stat.hari_bersih.push(day);
}

function catatBatch(s: GameState): void {
  s.stat.neraca_valid += 1;
  s.stat.batch_sejak_audit = (s.stat.batch_sejak_audit ?? 0) + 1;
}

function catatJualProduksi(s: GameState): void {
  if (s.wallet.operating_profit_gc > 0) s.stat.lot_jual_laba += 1;
}

function selesaiJemputB3(s: GameState, kini: number): void {
  const j = s.b3_jemput;
  if (!j || j.diambil || kini < j.t_ambil) return;
  const jml = Math.min(j.g, s.b3_g);
  j.diambil = true;
  if (jml <= 0) return;
  s.b3_g -= jml;
  s.b3_serah_g += jml;
  ubahKarma(s, -KARMA_TURUN.serah_b3);
  catatBatch(s);
  s.poin += Math.max(10, Math.floor((jml * 8) / 100));
  recordCleanDay(s, j.t_ambil);
}

export function updateWealthAndMilestones(s: GameState, kini: number): void {
  let mVal = 0;
  for (const m of s.machines_owned ?? []) {
    if (m.starter) continue;
    const info = getMachine(m.canonical_id);
    if (info) mVal += Math.trunc(info.harga_gc * ((m.condition ?? 100) / 100) * 0.6);
  }
  const netWorth = s.koin + mVal;
  s.stat.laba_operasi_puncak_gc = Math.max(s.stat.laba_operasi_puncak_gc ?? 0, s.wallet.operating_profit_gc ?? 0);
  if (netWorth > (s.peak_wealth_gc ?? 0)) s.peak_wealth_gc = netWorth;
  const earned = s.wallet.earned_gc;
  for (const ms of EARNED_MILESTONES) {
    if (earned >= ms && !s.milestones_claimed.includes(ms)) {
      s.milestones_claimed.push(ms);
      pushCelebration(s, 'coin', `Tonggak ${fmtId(ms)} GC Diperoleh!`, 'Pencapaian hasil usaha murni (terpisah dari modal/sandbox).', 2, kini);
    }
  }
}

// ---- Dynamic Events, TR Windows, Spawns ----
export function activeTrWindow(kini: number) {
  const dt = wibDate(kini);
  const h = Math.floor(jamGame(kini));   // window hours follow the game clock; the claim key stays one per real day
  const jsDay = dt.getUTCDay(); // 0=Sun, 6=Sat
  const wd = jsDay === 0 ? 6 : jsDay - 1; // 5=Sat, 6=Sun
  const dayKey = wibDayStr(kini);
  for (const m of TR_MISSIONS) {
    if (m.weekend && wd >= 5 && h >= m.start_h && h < m.end_h) return { ...m, window_key: `${m.id}:${dayKey}`, fallback: false };
    if (!m.weekend && h >= m.start_h && h < m.end_h) return { ...m, window_key: `${m.id}:${dayKey}`, fallback: false };
  }
  const slot3h = Math.floor(kini / (3 * 3600));
  const alt = TR_MISSIONS[slot3h % 4];
  return { ...alt, nama: `${alt.nama} (Jadwal Alternatif 3 Jam)`, window_key: `ALT-${alt.id}:${slot3h}`, fallback: true };
}

export function activeDynamicEvent(kini: number) {
  const day = wibDayStr(kini);
  const rng = new SeededRng(`tn-event:${day}`);
  const events = [
    { id: 'EV_CERAH', nama: 'Hari Cerah Nusantara', efek: 'Output panel surya +15% hari ini.', solar_mult: 1.15, hydro_mult: 1.0 },
    { id: 'EV_HUJAN', nama: 'Hujan Tropis Ringan', efek: 'Debit mikrohidro +20%, kebun segar.', solar_mult: 0.9, hydro_mult: 1.2 },
    { id: 'EV_BAKTI', nama: 'Gerakan Komunitas Hijau', efek: 'Suasana kota kondusif, kesadaran warga meningkat.', solar_mult: 1.0, hydro_mult: 1.0 },
  ];
  return { ...events[Math.floor(rng.random() * events.length)], day };
}

function ambilDariNodeG(nodeStok: Record<string, number>, targetG: number, prioritas: readonly string[]) {
  const diambil: Record<string, number> = { organik: 0, plastik: 0, kertas: 0, logam_kaca: 0, residu: 0, B3: 0 };
  let sisa = Math.trunc(targetG);
  for (const f of prioritas) {
    if (f === 'B3' || sisa <= 0) continue;
    const pot = Math.min(nodeStok[f] ?? 0, sisa);
    nodeStok[f] -= pot;
    diambil[f] += pot;
    sisa -= pot;
  }
  const got = Object.values(diambil).reduce((a, b) => a + b, 0);
  return { fr: diambil, got };
}

function buatSampah(s: GameState, x: number, y: number, rng: SeededRng, zona: string): void {
  let jenis: string = rng.choice(JENIS_UMUM);
  if (zona === 'dalam' && jenis === 'baterai' && rng.random() < 0.5) jenis = 'kantong';
  const [, lo, hi] = JENIS_SAMPAH[jenis];
  const gVal = Math.floor(rng.randint(lo, hi) / 10) * 10;
  s.sampah_seq += 1;
  s.env_ledger_debit_g += gVal;
  s.sampah_liar.push({ id: `s${s.sampah_seq}`, jenis, x, y, g: gVal, zona });
}

export function sebarSampahAwal(s: GameState, kini: number): void {
  const rng = new SeededRng(`awal:${Math.round(kini)}`);
  for (const [x, y] of TITIK_DALAM) buatSampah(s, x, y, rng, 'dalam');
  for (const [x, y] of rng.sample(TITIK_LUAR, 12)) buatSampah(s, x, y, rng, 'luar');
  s.sampah_slot = Math.floor(kini / SAMPAH_SLOT_DETIK);
  s.pohon_slot = Math.floor(kini / POHON_SLOT_DETIK);
  s.jalan_slot = Math.floor(kini / JALAN_SLOT_DETIK);
  s.sungai_slot = Math.floor(kini / SUNGAI_SLOT_DETIK);
}

function tambahItem(s: GameState, jenis: string, x: number, y: number, rng: SeededRng, kini: number, extra: Record<string, unknown> = {}): void {
  const [, lo, hi] = JENIS_SAMPAH[jenis];
  const gVal = Math.floor(rng.randint(lo, hi) / 10) * 10;
  s.sampah_seq += 1;
  s.env_ledger_debit_g += gVal;
  s.sampah_liar.push({ id: `s${s.sampah_seq}`, jenis, x: Math.trunc(x), y: Math.trunc(y), g: gVal, zona: 'luar', t: Math.round(kini * 10) / 10, ...extra });
}

function faktorSpawn(s: GameState, kini: number): number {
  const menit = (kini - (s.sesi_mulai ?? kini)) / 60;
  if (menit <= SESI_RAMAI_MENIT) return 1.0;
  const t = Math.min(1.0, (menit - SESI_RAMAI_MENIT) / (SESI_SEPI_MENIT - SESI_RAMAI_MENIT));
  return 1.0 - (1.0 - SESI_FAKTOR_MIN) * t;
}

// ---- Solar / DRES ----
// Game clock (5 Dec 2026): 1 game minute = 6 real seconds, so one game day (morning-noon-evening-night) lasts
// 2 h 24 min of real time. Every server and client derives the same clock from Unix time, so all players share it.
// Daily things (events, missions, quests) still reset on the real calendar day.
export const WAKTU_SKALA = 10;
export function jamGame(t: number): number {
  return ((((t * WAKTU_SKALA + 7 * 3600) % 86400) + 86400) % 86400) / 3600.0;
}
export const jamWib = jamGame;   // old name, kept for callers

export function faktorSurya(t: number): number {
  const h = jamWib(t);
  if (h <= SURYA_TERBIT_JAM || h >= SURYA_TERBENAM_JAM) return 0.0;
  const lama = SURYA_TERBENAM_JAM - SURYA_TERBIT_JAM;
  return SURYA_PUNCAK * Math.sin((Math.PI * (h - SURYA_TERBIT_JAM)) / lama);
}

// Sun-hours accumulated up to t, in REAL hours: integrated on the game clock, then divided by the speed-up,
// so solar energy per real day stays the same as before (more, shorter days instead of one long one).
function kumulatifSurya(t: number): number {
  return kumulatifSuryaGame(t * WAKTU_SKALA) / WAKTU_SKALA;
}
function kumulatifSuryaGame(tg: number): number {
  const lokal = tg + 7 * 3600;
  const hari = Math.floor(lokal / 86400);
  const sisa = lokal - hari * 86400;
  const h = sisa / 3600.0;
  const lama = SURYA_TERBENAM_JAM - SURYA_TERBIT_JAM;
  const perHari = (2 * lama) / Math.PI;
  let dalam = 0.0;
  if (h >= SURYA_TERBENAM_JAM) dalam = perHari;
  else if (h > SURYA_TERBIT_JAM) dalam = (lama / Math.PI) * (1 - Math.cos((Math.PI * (h - SURYA_TERBIT_JAM)) / lama));
  return hari * perHari + dalam;
}

export function jamSuryaEfektif(t0: number, t1: number): number {
  return t1 <= t0 ? 0.0 : SURYA_PUNCAK * (kumulatifSurya(t1) - kumulatifSurya(t0));
}

export function wattDres(s: GameState, ev?: { solar_mult: number; hydro_mult: number }): [number, number] {
  const e = ev ?? { solar_mult: 1.0, hydro_mult: 1.0 };
  let surya = 0;
  let hidro = 0;
  for (const m of s.machines_owned ?? []) {
    const spek = DRES_WATT[m.canonical_id];
    if (!spek) continue;
    const [w, jenis] = spek;
    if (jenis === 'surya') surya += Math.trunc(w * e.solar_mult);
    else hidro += Math.trunc(w * e.hydro_mult);
  }
  hidro = Math.min(hidro, DRES_MAKS_W);
  surya = Math.min(surya, DRES_MAKS_W - hidro);
  return [surya, hidro];
}

export function infoWaktu(s: GameState, kini: number) {
  const h = jamWib(kini);
  const fase = h >= 5.0 && h < 6.5 ? 'fajar' : h >= 6.5 && h < 16.5 ? 'siang' : h >= 16.5 && h < 18.5 ? 'senja' : 'malam';
  const [suryaW, hidroW] = wattDres(s, activeDynamicEvent(kini));
  const f = faktorSurya(kini);
  return {
    jam: Math.round(h * 1000) / 1000, fase, zona: 'WIB', zona_offset_jam: 7, skala: WAKTU_SKALA,
    terbit_jam: SURYA_TERBIT_JAM, terbenam_jam: SURYA_TERBENAM_JAM,
    faktor_surya: Math.round(f * 1000) / 1000,
    surya_terpasang_w: suryaW, hidro_terpasang_w: hidroW,
    daya_kini_w: Math.round(suryaW * f + hidroW),
  };
}

export function buatInsidenTutorial(s: GameState, kini: number): void {
  if (s.dle_tutorial_done || s.dle_events.length >= 3) return;
  const { fr, got } = ambilDariNodeG(s.nodes.pasar.stok, 2000, ['organik']);
  if (got > 0) {
    s.dle_events.push({
      id: 'dle-tutorial-veg', jenis: 'vegetable_spill', judul: 'Sayuran Tercecer di Depan Gerbang',
      pesan: 'Ada sayuran tercecer di depan gerbangmu. Bersihkan jalan dan manfaatkan bahan organiknya.',
      anchor: 'road_shoulder', source_node: 'pasar', fraksi: fr, mass_g: got, status: 'available', expires_at: kini + 900,
    });
    s.dle_daily_count += 1;
    s.dle_tutorial_done = true;
  }
}

// ---- Estate garbage truck (rules added only once the estate is open) ----
/** Index of the most recent game-day unloading moment (TRUK_JAM_BONGKAR) at or before t. */
const bongkarKe = (t: number): number => Math.floor((t * WAKTU_SKALA + 7 * 3600 - TRUK_JAM_BONGKAR * 3600) / 86400);
const muatanHarian = (): number => Math.min(TRUK_KAP_G, KAWASAN_RUMAH * SAMPAH_RUMAH_G);
export function truKawasan(s: GameState, kini: number): void {
  if (!s.kawasan_buka) return;
  const d = bongkarKe(kini);
  if (typeof s.truk_hari !== 'number') { s.truk_hari = d; s.bak_kawasan_g = s.bak_kawasan_g ?? 0; return; }   // no back-pay for days before opening
  const hari = Math.min(Math.max(0, d - s.truk_hari), 60);
  s.truk_hari = d;
  if (!hari) return;
  const ruang = Math.max(0, BAK_KAWASAN_KAP_G - (s.bak_kawasan_g ?? 0));
  const masuk = Math.min(ruang, hari * muatanHarian());
  s.bak_kawasan_g = (s.bak_kawasan_g ?? 0) + masuk;
  if (s.bak_kawasan_g >= BAK_KAWASAN_KAP_G && !s.bak_penuh_notif) {
    s.bak_penuh_notif = true;
    pushCelebration(s, 'lahan', 'Bak Penampungan penuh', 'Truk sampah tidak bisa membongkar muatan. Pindahkan isi bak ke gudang lalu olah, supaya sampah warga tidak menumpuk.', 3, kini);
  }
  if (s.bak_kawasan_g < BAK_KAWASAN_KAP_G) s.bak_penuh_notif = false;
}

// ---- Lazy Tick ----
export function settleWaktu(s: GameState, kini: number): void {
  if (s.waktu <= 0) s.waktu = kini;
  const selangRaw = Math.max(0, kini - s.waktu);
  const selangCap = Math.min(28800, selangRaw);

  truKawasan(s, kini);

  // 1. Garden plots & micro pots
  for (const pt of [s, ...(s.petak ?? []), ...(s.benda ?? []).filter((b: GameState) => b.jenis === 'pot')]) {
    if (pt.ditanam && pt.detik > 0) pt.detik = Math.max(0, pt.detik - selangCap);
  }

  // 2. Karma & session
  if (s.diterima) {
    const aktif = kini - (s.sesi_terakhir ?? 0) <= SESI_JEDA_DETIK;
    const aktifDetik = aktif ? Math.min(selangRaw, SESI_JEDA_DETIK) : 0;
    if (aktifDetik > 0) {
      const laju = sumberKarma(s).reduce((a, x) => a + x.per_jam, 0);
      if (laju) ubahKarma(s, (laju * aktifDetik) / 3600);
    }
    if (kini - (s.sesi_terakhir ?? 0) > SESI_JEDA_DETIK) s.sesi_mulai = kini;
    s.sesi_terakhir = kini;
  }

  // Wild litter spawn
  const slotSampah = Math.floor(kini / SAMPAH_SLOT_DETIK);
  if (s.diterima && slotSampah > s.sampah_slot) {
    const tertutup = titikTertutupAlat(s);
    for (let sl = Math.max(s.sampah_slot + 1, slotSampah - 2); sl <= slotSampah; sl++) {
      const luar = s.sampah_liar.filter((t: GameState) => t.zona === 'luar');
      const terpakai = new Set(s.sampah_liar.map((t: GameState) => `${t.x},${t.y}`));
      const bebas = TITIK_LUAR.filter(([x, y]) => !terpakai.has(`${x},${y}`) && !tertutup.has(`${x},${y}`));
      if (luar.length >= SAMPAH_MAKS_LUAR || bebas.length === 0) break;
      const rng = new SeededRng(`liar:${sl}:${s.sampah_seq}`);
      if (rng.random() > faktorSpawn(s, kini)) continue;
      const [x, y] = rng.choice(bebas);
      buatSampah(s, x, y, rng, 'luar');
    }
    s.sampah_slot = slotSampah;
  }

  // Tree litter spawn
  const slotPohon = Math.floor(kini / POHON_SLOT_DETIK);
  if (s.diterima && slotPohon > s.pohon_slot) {
    const tertutup = titikTertutupAlat(s);
    for (let sl = Math.max(s.pohon_slot + 1, slotPohon - 2); sl <= slotPohon; sl++) {
      const rng = new SeededRng(`pohon:${sl}:${s.sampah_seq}`);
      if (rng.random() > 0.6 * faktorSpawn(s, kini)) continue;
      const ada = s.sampah_liar.filter((t: GameState) => t.sumber === 'pohon');
      const terpakai = new Set(s.sampah_liar.map((t: GameState) => `${t.x},${t.y}`));
      const bebas = TITIK_POHON.filter(([x, y]) => !terpakai.has(`${x},${y}`) && !tertutup.has(`${x},${y}`));
      if (ada.length >= POHON_MAKS || bebas.length === 0) break;
      const [x, y] = rng.choice(bebas);
      const jenis = rng.weightedChoice(['daun', 'ranting', 'dahan', 'buah'], [5, 3, 1, 2]);
      tambahItem(s, jenis, x, y, rng, sl === slotPohon ? kini : sl * POHON_SLOT_DETIK, { sumber: 'pohon' });
    }
    s.pohon_slot = slotPohon;
  }

  // Vehicle litter spawn
  const slotJalan = Math.floor(kini / JALAN_SLOT_DETIK);
  if (s.diterima && slotJalan > s.jalan_slot) {
    const kendKeys = Object.keys(KENDARAAN);
    for (let sl = Math.max(s.jalan_slot + 1, slotJalan - 2); sl <= slotJalan; sl++) {
      const rng = new SeededRng(`jalan:${sl}:${s.sampah_seq}`);
      if (rng.random() > 0.45 * faktorSpawn(s, kini)) continue;
      if (s.sampah_liar.filter((t: GameState) => t.sumber === 'jalan').length >= JALAN_MAKS) break;
      const jenisKend = rng.choice(kendKeys);
      const [lajur, isi] = KENDARAAN[jenisKend];
      const arah = rng.choice(lajur.split(''));
      let chosen: [number, number] | null = null;
      for (let tries = 0; tries < 8; tries++) {
        const x = 120 + rng.randint(0, 143) * 10;
        const y = arah === 'R' ? roadY(x) - 48 : roadY(x) + 68;
        if (s.sampah_liar.every((t: GameState) => Math.abs(t.x - x) + Math.abs(t.y - y) > 70)) {
          chosen = [x, y];
          break;
        }
      }
      if (!chosen) continue;
      tambahItem(s, rng.choice(isi), chosen[0], chosen[1], rng, sl === slotJalan ? kini : sl * JALAN_SLOT_DETIK, {
        sumber: 'jalan', kendaraan: jenisKend, arah,
      });
    }
    s.jalan_slot = slotJalan;
  }

  // River floating trash
  const masihSungai: GameState[] = [];
  s.hilir = s.hilir ?? [];
  for (const ev of s.sampah_sungai ?? []) {
    if (kini >= ev.end_at) {
      if (s.hilir.length < HILIR_MAKS) {
        s.hilir.push({ id: `h${ev.id}`, jenis: ev.jenis, g: ev.g, t: ev.end_at });
        if (s.hilir.length === BANJIR_AMBANG) s.stat.banjir = (s.stat.banjir ?? 0) + 1;
      } else {
        s.backlog_tpa_g += ev.g;
      }
    } else {
      masihSungai.push(ev);
    }
  }
  s.sampah_sungai = masihSungai;
  const slotSungai = Math.floor(kini / SUNGAI_SLOT_DETIK);
  if (s.diterima && slotSungai > (s.sungai_slot ?? 0)) {
    for (let sl = Math.max((s.sungai_slot ?? 0) + 1, slotSungai - 2); sl <= slotSungai; sl++) {
      if (s.sampah_sungai.length >= SUNGAI_MAKS) break;
      const rng = new SeededRng(`sungai:${sl}:${s.sampah_seq}`);
      if (rng.random() > 0.5 * Math.max(0.5, faktorSpawn(s, kini))) continue;
      const jenis = rng.choice(JENIS_SUNGAI);
      const [, lo, hi] = JENIS_SAMPAH[jenis];
      const gVal = Math.floor(rng.randint(lo, hi) / 10) * 10;
      s.sampah_seq += 1;
      s.env_ledger_debit_g += gVal;
      const startT = sl === slotSungai ? kini : sl * SUNGAI_SLOT_DETIK;
      s.sampah_sungai.push({
        id: `riv${s.sampah_seq}`, jenis, g: gVal,
        start_at: Math.round(startT * 10) / 10, end_at: Math.round((startT + SUNGAI_LINTAS_DETIK) * 10) / 10,
      });
    }
    s.sungai_slot = slotSungai;
  }

  pulihIstirahat(s, kini);
  selesaiJemputB3(s, kini);
  if (s.b3_jemput && kini >= s.b3_jemput.t_selesai + 5) s.b3_jemput = null;
  if (s.rare_boost && kini >= s.rare_boost.expires_at) s.rare_boost = null;
  s.machines_leased = (s.machines_leased ?? []).filter((ls: GameState) => kini < ls.expires_at);

  // 4. Passive DRES renewable generation
  if (s.diterima && selangCap > 0) {
    const ev = activeDynamicEvent(kini);
    const [suryaW, hidroW] = wattDres(s, ev);
    if (suryaW + hidroW > 0) {
      const t0 = kini - selangCap;
      const suryaWh = suryaW * jamSuryaEfektif(t0, kini);
      const hidroWh = (hidroW * selangCap) / 3600.0;
      const en = s.energy;
      const totalMwh = Math.round((suryaWh + hidroWh) * 1000) + Math.trunc(en.gen_sisa_mwh ?? 0);
      const genWh = Math.floor(totalMwh / 1000);
      const sisaMwh = totalMwh - genWh * 1000;
      const space = Math.max(0, en.battery_cap_wh - en.battery_wh);
      const stored = Math.min(space, genWh);
      if (stored > 0) {
        en.battery_wh += stored;
        en.battery_renew_wh += stored;
      }
      en.gen_sisa_mwh = space > genWh ? sisaMwh : 0;
    }
  }

  // 5. WCS job arrival
  if (s.job && s.job.status === 'in_transit' && kini >= s.job.tiba_pada) s.job.status = 'arrived';

  // 6. DWE node accumulation (max 60 min catch-up)
  const menit = Math.floor(Math.min(selangRaw, 3600) / 60);
  if (menit > 0) {
    for (const [kode, tpl] of Object.entries(NODE_TEMPLATE)) {
      const bagian = bagiG(tpl.laju_per_menit_g * menit, tpl.komposisi);
      const ns = s.nodes[kode].stok;
      for (const f of FRAKSI) ns[f] += bagian[f];
      const tot = FRAKSI.reduce((a, f) => a + ns[f], 0);
      const kap = s.nodes[kode].kapasitas_g;
      if (tot > kap) {
        let lebih = tot - kap;
        for (const f of FRAKSI) {
          if (lebih <= 0) break;
          const pot = Math.min(ns[f], lebih);
          ns[f] -= pot;
          s.backlog_tpa_g += pot;
          lebih -= pot;
        }
      }
    }
  }

  // 7. DLE expiry & UTC slots
  const utcDay = utcDayStr(kini);
  if (s.dle_utc_day !== utcDay) {
    s.dle_utc_day = utcDay;
    s.dle_daily_count = 0;
    s.dle_daily_bonus_g = 0;
  }
  const masihDle: GameState[] = [];
  for (const ev of s.dle_events ?? []) {
    if (ev.status === 'available' && kini >= ev.expires_at) {
      s.backlog_tpa_g += ev.mass_g;
      ev.status = 'expired';
    }
    if (ev.status === 'available') masihDle.push(ev);
  }
  s.dle_events = masihDle;

  const slotKini = Math.floor(kini / 180);
  if (s.diterima && slotKini > s.dle_cursor_slot) {
    for (let sl = Math.max(s.dle_cursor_slot + 1, slotKini - 2); sl <= slotKini; sl++) {
      if (s.dle_daily_count >= 6 || s.dle_events.length >= 3) break;
      const sisaCap = 12_000 - s.dle_daily_bonus_g;
      if (sisaCap < 200) break;
      const rng = new SeededRng(`local:${sl}:v0.8`);
      if (rng.random() < 0.2) {
        if (rng.random() < 0.5) {
          const target = Math.min(rng.randint(200, 1000), sisaCap);
          const { fr, got } = ambilDariNodeG(s.nodes.permukiman.stok, target, ['plastik', 'logam_kaca']);
          if (got > 0) {
            s.dle_events.push({
              id: `dle-${sl}-riv`, jenis: 'npc_litter_river', judul: 'Kemasan di Tepi Sungai',
              pesan: 'Seorang pejalan kaki membuang botol di tepi sungai. Bersihkan agar tidak hanyut!',
              anchor: 'river_bank', source_node: 'permukiman', fraksi: fr, mass_g: got, status: 'available', expires_at: kini + 900,
            });
            s.dle_daily_count += 1;
          }
        } else {
          const target = Math.min(rng.randint(1000, 3000), sisaCap);
          const { fr, got } = ambilDariNodeG(s.nodes.pasar.stok, target, ['organik']);
          if (got > 0) {
            s.dle_events.push({
              id: `dle-${sl}-veg`, jenis: 'vegetable_spill', judul: 'Sayuran Tercecer di Bahu Jalan',
              pesan: 'Mobil pengangkut sayur menjatuhkan muatan di depan gerbangmu. Manfaatkan organiknya!',
              anchor: 'road_shoulder', source_node: 'pasar', fraksi: fr, mass_g: got, status: 'available', expires_at: kini + 900,
            });
            s.dle_daily_count += 1;
          }
        }
      }
    }
    s.dle_cursor_slot = slotKini;
  }
  s.waktu = Math.max(s.waktu, kini);
}

// ---- GSG, Chosen, Missions, Badges ----
export function hitungGsg(s: GameState) {
  const st = s.stat;
  const en = s.energy;
  const pulihKg = st.pulih_unik_g / 1000.0;
  const wasteKwh = en.waste_origin_used_wh / 1000.0;
  const days = st.hari_bersih.length;
  const checks = {
    pulih_200kg: pulihKg >= 200.0,
    waste_energy_10kwh: wasteKwh >= 10.0,
    clean_days_10: days >= 10,
    mass_audit: (st.audit_neraca ?? 0) >= 1,
    energy_audit: st.audit_energi >= 1,
    b3_safe: b3Aman(s),
    karma_25: (s.karma ?? 0) <= KARMA_GOD_MAKS,
  };
  return {
    passed: Object.values(checks).every(Boolean),
    checks,
    pulih_kg: Math.round(pulihKg * 100) / 100,
    waste_kwh: Math.round(wasteKwh * 100) / 100,
    clean_days: days,
  };
}

export function evaluasiChosenProvisional(s: GameState) {
  const gsg = hitungGsg(s);
  const hasF3Plus = (s.machines_owned ?? []).some((m: GameState) => (getMachine(m.canonical_id)?.f_stage ?? 1) >= 3);
  const en = s.energy;
  const eligible = gsg.passed && !hasF3Plus && (s.peak_wealth_gc ?? 0) <= 1_000_000_000 && en.waste_origin_used_wh > 0 && en.renewable_used_wh > 0;
  return {
    status: 'PROVISIONAL_EVALUATION_ONLY',
    final_selection_active: false,
    candidate_provisional: eligible,
    note: "Evaluasi internal sementara. Seleksi akhir Gaia's Chosen sengaja belum diaktifkan (menunggu keputusan pemilik).",
  };
}

export function daftarGt(s: GameState) {
  const st = s.stat;
  const en = s.energy;
  const pulihKg = Math.floor(st.pulih_unik_g / 1000);
  const wasteKwh = Math.floor(en.waste_origin_used_wh / 1000);
  const days = st.hari_bersih.length;
  const gsg = hitungGsg(s);
  const claimed = new Set<string>(s.gt_claimed ?? []);
  const defs: Array<[string, string, string, number, string, boolean]> = [
    ['GT01', 'Awaken', 'BT01', 0, 'Terima panggilan Gaia & selesaikan intro lahan.', Boolean(s.diterima && s.intro_selesai)],
    ['GT02', 'Seeker', 'BT02', 5000, 'Pungut 5 sampah, jual 1 hasil olahan, dan pulihkan 2 kg sampah.', st.pungut >= 5 && st.lot_jual_sah >= 1 && pulihKg >= 2],
    ['GT03', 'Sorter', 'BT03', 15000, 'Pilah 10 kg sampah campur menjadi minimal 3 jenis, lalu cek catatan gudang 1 kali.', st.pilah_g >= 10000 && st.fraksi_terpilah.length >= 3 && (st.audit_neraca ?? 0) >= 1],
    ['GT04', 'Recycler', 'BT04', 40000, 'Pulihkan 25 kg sampah, coba 2 cara olah berbeda, dan panen pertama kali.', pulihKg >= 25 && st.resep_dipakai.length >= 2 && st.panen >= 1],
    ['GT05', 'Guardian', 'BT05', 100000, 'Pulihkan 50 kg sampah, bersihkan sungai 5 kali, dan bekerja bersih 3 hari.', pulihKg >= 50 && st.sungai + st.sungai_apung >= 5 && days >= 3],
    ['GT06', 'Ascendant', 'BT06', 250000, 'Pulihkan 100 kg sampah, pakai 1 kWh listrik dari sampah, lalu cek catatan listrik.', pulihKg >= 100 && wasteKwh >= 1 && st.audit_energi >= 1],
    ['GT07', 'Titan', 'BT07', 500000, 'Pulihkan 150 kg sampah, pakai 5 kWh listrik dari sampah, bekerja bersih 7 hari, B3 aman.', pulihKg >= 150 && wasteKwh >= 5 && days >= 7 && b3Aman(s)],
    ['GT08', 'Archon', 'BT08', 1000000, 'Pulihkan 200 kg sampah, pakai 10 kWh listrik dari sampah, bekerja bersih 10 hari, cek catatan gudang.', pulihKg >= 200 && wasteKwh >= 10 && days >= 10 && (st.audit_neraca ?? 0) >= 1],
    ['GT09', 'God', 'BT09', 2500000, 'Rahasia Gaia.', gsg.passed],
  ];
  const pk = Math.round((st.pulih_unik_g / 1000) * 10) / 10;
  const wk = Math.round((en.waste_origin_used_wh / 1000) * 100) / 100;
  const sungai = st.sungai + st.sungai_apung;
  const an = st.audit_neraca ?? 0;
  const prog: Record<string, Array<[string, number, number, string]>> = {
    GT01: [['Intro lahan selesai', s.diterima && s.intro_selesai ? 1 : 0, 1, '']],
    GT02: [['Sampah dipungut', st.pungut, 5, ''], ['Hasil olahan terjual', st.lot_jual_sah, 1, ''], ['Sampah dipulihkan', pk, 2, 'kg']],
    GT03: [['Sampah campur dipilah', Math.round((st.pilah_g / 1000) * 10) / 10, 10, 'kg'], ['Jenis hasil pilah', st.fraksi_terpilah.length, 3, ''], ['Cek catatan gudang', an, 1, '×']],
    GT04: [['Sampah dipulihkan', pk, 25, 'kg'], ['Cara olah berbeda', st.resep_dipakai.length, 2, ''], ['Panen', st.panen, 1, '×']],
    GT05: [['Sampah dipulihkan', pk, 50, 'kg'], ['Bersih sungai', sungai, 5, '×'], ['Hari kerja bersih', days, 3, 'hari']],
    GT06: [['Sampah dipulihkan', pk, 100, 'kg'], ['Listrik dari sampah', wk, 1, 'kWh'], ['Cek catatan listrik', st.audit_energi, 1, '×']],
    GT07: [['Sampah dipulihkan', pk, 150, 'kg'], ['Listrik dari sampah', wk, 5, 'kWh'], ['Hari kerja bersih', days, 7, 'hari'], ['B3 belum dijemput (≥5 kg)', b3BelumDijemputKg(s), 0, 'kg']],
    GT08: [['Sampah dipulihkan', pk, 200, 'kg'], ['Listrik dari sampah', wk, 10, 'kWh'], ['Hari kerja bersih', days, 10, 'hari'], ['Cek catatan gudang', an, 1, '×']],
    GT09: [],
  };
  const saran: Record<string, string> = {
    GT02: 'Pungut sampah di sekitar lahan, pilah, olah, lalu jual satu lot di Pasar.',
    GT03: 'Pilah sampah campur di Pabrik, lalu tekan Cek Catatan Gudang di Menu → Gudang & Catatan.',
    GT04: 'Kirim gerobak lewat Angkut untuk bahan baru; olah kompos dan plastik; tanam lalu panen di Kebun.',
    GT05: 'Ambil sampah terapung atau kirim gerobak ke node Sungai. Hari bersih dihitung dari hari yang ada pengolahan nyata.',
    GT06: 'Olah 5 kg organik menjadi biogas di Pusat Energi, nyalakan genset, lalu Cek Catatan Listrik.',
    GT07: 'Lanjutkan siklus biogas setiap hari dan serahkan B3 ke jalur khusus di Pabrik.',
    GT08: 'Jaga ritme: pulihkan sampah, jalankan biogas, dan cek catatan gudang setelah mengolah.',
    GT09: '',
  };
  const out = [];
  let prevClaimed = true;
  let prevTier = '';
  for (const [gid, tier, badge, gc, desc, met] of defs) {
    const isClaimed = claimed.has(gid);
    const canClaim = !isClaimed && prevClaimed && met;
    const kunci = isClaimed || prevClaimed ? null : `Klaim tier ${prevTier} terlebih dahulu (tier naik berurutan).`;
    out.push({ id: gid, tier, badge, grant_gc: gc, desc, met, claimed: isClaimed, can_claim: canClaim, progress: prog[gid] ?? [], saran: saran[gid] ?? '', kunci });
    prevClaimed = isClaimed;
    prevTier = tier;
  }
  return out;
}

export function daftarPr(s: GameState) {
  const st = s.stat;
  const claimed = new Set<string>(s.pr_claimed ?? []);
  const placed = (s.machines_owned ?? []).filter((m: GameState) => posisiMesin(m) !== null).length;
  const defs: Array<[string, string, string, number, string, boolean, Array<[string, number, number, string]>]> = [
    ['PR01', 'Arus Pertama', 'River Catcher', 500, 'Ambil 1 sampah sungai terapung dengan aman.', st.sungai_apung >= 1, [['Sampah terapung diambil', st.sungai_apung, 1, '']]],
    ['PR02', 'Sungai Lestari', 'Flow Guardian', 2000, 'Tangani 10 lot sampah sungai terapung.', st.sungai_apung >= 10, [['Lot sungai terapung', st.sungai_apung, 10, '']]],
    ['PR03', 'Angkut Tepat Waktu', 'Green Carrier', 2500, 'Selesaikan 5 kontrak angkut sesuai jadwal.', st.angkut_tepat >= 5, [['Kontrak angkut tepat waktu', st.angkut_tepat, 5, '']]],
    ['PR04', 'Pangan Sendiri', 'Food Keeper', 3000, 'Panen 5 varietas tanaman berbeda.', st.varietas_panen.length >= 5, [['Varietas dipanen', st.varietas_panen.length, 5, '']]],
    ['PR05', 'Kebun Keajaiban', 'Rare Gardener', 2000, 'Panen 1 varietas tanaman langka.', st.panen_langka >= 1, [['Panen varietas langka', st.panen_langka, 1, '']]],
    ['PR06', 'Makan Beragam', 'Balanced Life', 1000, 'Konsumsi 3 kelompok pangan berbeda dalam 1 hari.', (s.food_groups_today ?? []).length >= 3, [['Kelompok pangan hari ini', (s.food_groups_today ?? []).length, 3, '']]],
    ['PR07', 'Usaha Mandiri', 'Circular Trader', 3000, '10 penjualan produksi sendiri dengan laba positif.', st.lot_jual_laba >= 10, [['Penjualan produksi sendiri berlaba', st.lot_jual_laba, 10, '']]],
    ['PR08', 'Daya Campuran', 'Hybrid Keeper', 4000, '2 sumber energi berbeda menyuplai beban sah.', st.energi_sumber_dipakai.length >= 2, [['Sumber energi berbeda', st.energi_sumber_dipakai.length, 2, '']]],
    ['PR09', 'Tata Lahan', 'Eco Builder', 1000, 'Tempatkan 3 alat sah tanpa tumpang tindih.', placed >= 3, [['Alat terpasang di lahan', placed, 3, '']]],
    ['PR10', 'Tidak Terbuang', 'Matter Keeper', 2000, 'Olah sampah 10 kali dengan catatan gudang yang cocok.', st.neraca_valid >= 10, [['Olahan dengan catatan cocok', st.neraca_valid, 10, '']]],
  ];
  return defs.map(([id, judul, badge, grant_gc, desc, met, progress]) => ({
    id, judul, badge, grant_gc, desc, met, claimed: claimed.has(id), can_claim: !claimed.has(id) && met, progress,
  }));
}

// v13: lencana bertingkat — setiap lencana punya 4 target (Perunggu, Perak, Emas, Platina); tingkat tidak pernah turun
export function daftarPencapaian(s: GameState) {
  const st = s.stat;
  const dalamSisa = (s.sampah_liar ?? []).filter((t: GameState) => t.zona === 'dalam').length;
  const saudagarVal = s.economy_mode === 'realistic_v1' ? Math.max(s.wallet.operating_profit_gc, st.laba_operasi_puncak_gc ?? 0) : s.koin;
  const hari = (st.hari_bersih ?? []).length;
  const yardBersih = s.diterima ? TITIK_DALAM.length - dalamSisa : 0;
  const nPot = (s.benda ?? []).filter((b: GameState) => b.jenis === 'pot').length;
  // [id, ikon, judul, deskripsi umum, nilai, target per tingkat, satuan]
  const data: Array<[string, number, string, string, number, number[], string]> = [
    ['pungut', 1, 'Tangan Pertama', 'Pungut sampah', st.pungut, [1, 50, 250, 1000], 'kali'],
    ['pilah', 2, 'Pemilah Andal', 'Pilah bahan campuran di Area Pilah', Math.floor(st.pilah_g / 1000), [10, 50, 200, 500], 'kg'],
    ['kompos', 3, 'Penyubur Tanah', 'Buat kompos', st.kompos, [1, 10, 40, 100], 'kali'],
    ['panen', 4, 'Panen Perdana', 'Panen sayur dari kebun', st.panen, [1, 10, 50, 150], 'kali'],
    ['saudagar', 5, 'Saudagar Hijau', s.economy_mode === 'realistic_v1' ? 'Raih laba operasi kumulatif' : 'Kumpulkan Gaia Coin', Math.max(0, saudagarVal), [2000, 25000, 150000, 1000000], 'GC'],
    ['sungai', 6, 'Penjaga Sungai', 'Bersihkan sampah di tepi/aliran sungai', st.sungai + st.sungai_apung, [5, 25, 100, 300], 'kali'],
    ['petani', 7, 'Petani Kota', 'Miliki petak tanam tambahan dan pot tanam', (s.petak ?? []).length + nPot, [1, 3, 6, 12], 'petak/pot'],
    ['bersih', 8, 'Lahan Bersih', 'Bersihkan halaman, lalu jaga hari kerja bersih', hari, [0, 3, 10, 30], 'hari'],
  ];
  const simpan: Record<string, number> = s.lencana_level ?? {};
  return data.map(([id, ik, judul, desk, n, target, satuan]) => {
    let lvl = 0;
    for (let i = 0; i < 4; i++) {
      const ok = id === 'bersih' && i === 0 ? yardBersih >= TITIK_DALAM.length || hari >= 1 : n >= target[i];
      if (ok) lvl = i + 1;
      else break;
    }
    const level = Math.max(lvl, Math.trunc(simpan[id] ?? 0));
    const maks = level >= 4;
    const tIdx = Math.min(level, 3);
    const nilaiNext = id === 'bersih' && tIdx === 0 ? yardBersih : n;
    const targetNext = id === 'bersih' && tIdx === 0 ? TITIK_DALAM.length : target[tIdx];
    const tingkat = LENCANA_TINGKAT.map((L, i) => ({ nama: L.nama, warna: L.warna, target: id === 'bersih' && i === 0 ? 'halaman bersih' : target[i], hadiah_gc: L.hadiah_gc }));
    const descNext = maks ? `${desk}. Semua tingkat tercapai!`
      : id === 'bersih' && tIdx === 0 ? 'Bersihkan semua sampah di halaman lahanmu.'
        : `${desk}: ${fmtId(targetNext)} ${satuan} untuk ${LENCANA_TINGKAT[tIdx].nama}.`;
    return {
      id, ikon: `badges_${ik}.webp`, judul, desk: descNext, nilai: Math.min(nilaiNext, targetNext), target: targetNext, ok: level >= 1,
      level, level_nama: level ? LENCANA_TINGKAT[level - 1].nama : '', level_warna: level ? LENCANA_TINGKAT[level - 1].warna : '', maks, satuan, tingkat, _lvl: lvl,
    };
  });
}

export function autoKlaim(s: GameState, kini: number): string[] {
  if (!s.diterima) return [];
  const pesan: string[] = [];
  for (let i = 0; i < 12; i++) {
    const g = daftarGt(s).find(x => x.can_claim && !x.claimed);
    if (!g) break;
    pesan.push(aksi(s, { aksi: 'klaim_gt', id: g.id }, kini));
  }
  for (const p of daftarPr(s).filter(x => x.can_claim && !x.claimed)) {
    pesan.push(aksi(s, { aksi: 'klaim_pr', id: p.id }, kini));
  }
  const daftar = daftarPencapaian(s);
  if (!('lencana_dapat' in s)) s.lencana_dapat = daftar.filter(p => p.ok).map(p => p.id);
  if (!('lencana_level' in s)) {   // v13 migrasi: lencana lama = Perunggu; tingkat di atasnya naik (dengan hadiah) lewat jalur biasa
    s.lencana_level = Object.fromEntries((s.lencana_dapat as string[]).map(id => [id, 1]));
  }
  for (const p of daftar) {
    let lama = Math.trunc(s.lencana_level[p.id] ?? 0);
    while (p._lvl > lama) {
      lama += 1;
      const L = LENCANA_TINGKAT[lama - 1];
      s.lencana_level[p.id] = lama;
      if (!s.lencana_dapat.includes(p.id)) s.lencana_dapat.push(p.id);
      if (L.hadiah_gc) {
        s.koin += L.hadiah_gc;
        s.wallet.grant_gc += L.hadiah_gc;
      }
      const hadiah = L.hadiah_gc ? ` (+${fmtId(L.hadiah_gc)} GC)` : '';
      pushCelebration(s, 'badge', `Lencana: ${p.judul} · ${L.nama}`, `Tingkat ${L.nama} tercapai${hadiah}.`, 3, kini, p.ikon);
      pesan.push(`Lencana ${p.judul} naik ke ${L.nama}!${hadiah}`);
    }
  }
  cekKawasan(s, kini, daftar, pesan);
  return pesan;
}

const hariGame = (t: number): number => Math.floor((t * WAKTU_SKALA + 7 * 3600) / 86400);
/** The player has not left the old yard: at least one machine still installed and working there. */
function lahanLamaJalan(s: GameState): boolean {
  return (s.machines_owned ?? []).some((m: GameState) => !diPerluasan(m) && !m.disimpan && !MESIN_TIDAK_DIPASANG.has(m.canonical_id));
}
const levelLencana = (s: GameState, p: { id: string; level: number }) => Math.max(p.level, Math.trunc(s.lencana_level?.[p.id] ?? 0));

/** Progress toward the estate, for the client checklist. */
const bbmOk = (s: GameState) => (s.stat?.bbm_plastik_g ?? 0) >= KAWASAN_SYARAT_BBM_G;

export function syaratKawasan(s: GameState) {
  const daftar = daftarPencapaian(s);
  const jaga = s.kawasan_jaga ?? { n: 0 };
  return {
    buka: !!s.kawasan_buka,
    kandidat: !!s.kawasan_kandidat,
    gc_ok: !!s.kawasan_gc_ok || s.koin >= KAWASAN_SYARAT_GC, gc: s.koin, gc_syarat: KAWASAN_SYARAT_GC,
    emas: daftar.filter(p => levelLencana(s, p) >= 3).length, emas_total: daftar.length,
    karma: Number(s.karma ?? 0), karma_maks: KAWASAN_KARMA_MAKS, lahan_ok: lahanLamaJalan(s),
    hari: Math.trunc(jaga.n ?? 0), hari_syarat: KAWASAN_HARI_JAGA,
    bbm_g: Math.trunc(s.stat?.bbm_plastik_g ?? 0), bbm_syarat: KAWASAN_SYARAT_BBM_G, bbm_ok: bbmOk(s),
  };
}

/**
 * Estate path: (1) wallet touches 10 million GC and every badge reaches Gold -> Gaia names the player a candidate;
 * (2) the candidate keeps karma below 20% and keeps the old yard running for 30 game days of play -> chosen, estate opens for good.
 * Breaking the watch (karma too high or old yard abandoned) resets the day count.
 */
function cekKawasan(s: GameState, kini: number, daftar: ReturnType<typeof daftarPencapaian>, pesan: string[]): void {
  if (s.kawasan_buka) return;
  const syarat = fmtId(KAWASAN_SYARAT_GC);
  if (s.koin >= KAWASAN_SYARAT_GC) s.kawasan_gc_ok = true;
  const semuaEmas = daftar.every(p => levelLencana(s, p) >= 3);
  if (semuaEmas && !s.notif_lencana_emas) {
    s.notif_lencana_emas = true;
    if (!s.kawasan_gc_ok) {
      pushCelebration(s, 'lahan', 'Semua lencana mencapai Emas!', `Pengolahanmu sudah matang, cikal bakal WTE. Kumpulkan ${syarat} GC agar Gaia menimbangmu sebagai kandidat Kawasan Pabrik (kurang ${fmtId(Math.max(0, KAWASAN_SYARAT_GC - s.koin))} GC lagi).`, 4, kini);
      pesan.push(`🏅 Semua lencana Emas! Kumpulkan ${syarat} GC untuk menjadi kandidat Kawasan Pabrik.`);
    }
  }
  const bbmSiap = bbmOk(s);
  if (!s.kawasan_kandidat && semuaEmas && s.kawasan_gc_ok && !bbmSiap && !s.notif_bbm_syarat) {
    s.notif_bbm_syarat = true;
    pesan.push(`⛽ Satu syarat lagi untuk menjadi kandidat Gaia: olah ${fmtId(KAWASAN_SYARAT_BBM_G / 1000)} kg plastik menjadi BBM di kios Kang Ujang, Pasar Kota.`);
  }
  if (!s.kawasan_kandidat && semuaEmas && s.kawasan_gc_ok && bbmSiap) {
    s.kawasan_kandidat = true;
    s.kawasan_jaga = { n: 0, hari: -1 };
    pushCelebration(s, 'lahan', 'Kandidat pilihan Gaia', `Gaia menimbangmu untuk Kawasan Pabrik. Jaga karma di bawah ${KAWASAN_KARMA_MAKS}% dan tetap rawat lahan lamamu selama ${KAWASAN_HARI_JAGA} hari bermain.`, 5, kini);
    pesan.push(`🌏 Kamu kandidat pilihan Gaia! Jaga karma < ${KAWASAN_KARMA_MAKS}% dan tetap rawat lahan lama selama ${KAWASAN_HARI_JAGA} hari bermain.`);
  }
  if (!s.kawasan_kandidat) return;
  const j = s.kawasan_jaga ?? { n: 0, hari: -1 };
  const karmaTinggi = Number(s.karma ?? 0) >= KAWASAN_KARMA_MAKS, ditinggal = !lahanLamaJalan(s);
  if (karmaTinggi || ditinggal) {
    if (j.n > 0) pesan.push(`⚠️ ${karmaTinggi ? `Karma mencapai ${KAWASAN_KARMA_MAKS}%` : 'Lahan lama tidak lagi beroperasi'}: hitungan pengamatan Gaia kembali ke 0 dari ${KAWASAN_HARI_JAGA} hari.`);
    j.n = 0; j.hari = -1;
  } else {
    const h = hariGame(kini);
    if (h !== j.hari) { j.n = Math.trunc(j.n ?? 0) + 1; j.hari = h; }
  }
  s.kawasan_jaga = j;
  if (j.n >= KAWASAN_HARI_JAGA && !bbmSiap) {
    // candidates named before the fuel rule existed still have to finish it before the estate opens
    if (!s.notif_bbm_syarat) {
      s.notif_bbm_syarat = true;
      pesan.push(`⛽ Pengamatan Gaia sudah ${KAWASAN_HARI_JAGA} hari. Tinggal satu syarat: olah ${fmtId(KAWASAN_SYARAT_BBM_G / 1000)} kg plastik menjadi BBM di kios Kang Ujang.`);
    }
    return;
  }
  if (j.n >= KAWASAN_HARI_JAGA) {
    s.kawasan_buka = true;
    truKawasan(s, kini);
    pushCelebration(s, 'lahan', 'Terpilih oleh Gaia! Kawasan Pabrik terbuka', `${KAWASAN_HARI_JAGA} hari kamu menjaga Bumi dengan konsisten. Bangun pabrik sampah dan pembangkit WTE, lalu alirkan listrik ke rumah warga.`, 5, kini);
    pesan.push('🏭 Terpilih oleh Gaia! Kawasan Pabrik terbuka. Buka Menu → Kawasan Pabrik.');
  }
}

// ---- Actions: Yard Objects (Kreasi & Pots) ----
function aksiBenda(s: GameState, nama: string, payload: GameState, kini: number): string {
  if (nama === 'buat_kreasi') {
    const k = String(payload.jenis ?? '');
    const r = KREASI[k];
    perlu(r !== undefined, 'Resep tidak dikenal.');
    const kurang = Object.entries(r.bahan)
      .filter(([kol, g]) => (s[kol] ?? 0) < g)
      .map(([kol, g]) => `${kol.slice(0, -2).replace('_', ' & ')} ${((g - (s[kol] ?? 0)) / 1000).toFixed(1).replace('.', ',')} kg`);
    perlu(kurang.length === 0, `Bahan kurang: ${kurang.join(', ')}.`);
    perlu(s.koin >= r.jasa, `Ongkos jasa ${fmtId(r.jasa)} GC. Saldo belum cukup.`);
    for (const [kol, g] of Object.entries(r.bahan)) s[kol] -= g;
    s.koin -= r.jasa;
    s.wallet.expenses_gc += r.jasa;
    s.kreasi = s.kreasi ?? {};
    s.kreasi[k] = (s.kreasi[k] ?? 0) + 1;
    s.stat.pulih_unik_g += r.berat_g;
    s.stat.kreasi_dibuat = (s.stat.kreasi_dibuat ?? 0) + 1;
    catatBatch(s);
    ubahKarma(s, -KARMA_TURUN.olah);
    s.poin += Math.round((r.berat_g / 50) * vitalityMultiplier(s));
    recordCleanDay(s, kini);
    return `${r.ik} ${r.nama} selesai dibuat dan disimpan di gudang (-${fmtId(r.jasa)} GC jasa). Pasang di lahan, jual ke Teh Nining (Toko Sirkular), atau jual di Alun-alun.`;
  }

  if (nama === 'pirolisis') {
    const P = PIROLISIS;
    const bisa = Math.min(P.maks_batch, Math.floor((s.plastik_g ?? 0) / P.batch_plastik_g), Math.floor(s.koin / P.jasa));
    const n = Math.min(bisa, Math.max(1, Math.trunc(Number(payload.batch ?? 1)) || 1));
    perlu((s.plastik_g ?? 0) >= P.batch_plastik_g, `Perlu minimal ${fmtId(P.batch_plastik_g / 1000)} kg plastik terpilah untuk satu kali suling.`);
    perlu(s.koin >= P.jasa, `Ongkos jasa reaktor ${fmtId(P.jasa)} GC. Saldo belum cukup.`);
    const pakai = n * P.batch_plastik_g, ml = n * P.hasil_ml, arang = n * P.arang_g, jasa = n * P.jasa;
    s.plastik_g -= pakai;
    s.bbm_ml = (s.bbm_ml ?? 0) + ml;
    s.residu_g += arang;
    s.koin -= jasa;
    s.wallet.expenses_gc += jasa;
    s.stat.bbm_plastik_g = (s.stat.bbm_plastik_g ?? 0) + pakai;
    s.stat.bbm_ml = (s.stat.bbm_ml ?? 0) + ml;
    s.stat.pulih_unik_g += pakai - arang;
    catatBatch(s);
    ubahKarma(s, -KARMA_TURUN.olah);
    s.poin += Math.round((pakai / 100) * vitalityMultiplier(s));
    recordCleanDay(s, kini);
    const tot = s.stat.bbm_plastik_g;
    const syarat = s.kawasan_buka ? '' : tot >= KAWASAN_SYARAT_BBM_G
      ? ' ✅ Syarat BBM untuk Gaia terpenuhi!'
      : ` Syarat Gaia: ${fmtId(Math.floor(tot / 1000))}/${fmtId(KAWASAN_SYARAT_BBM_G / 1000)} kg.`;
    return `⛽ ${fmtId(pakai / 1000)} kg plastik disuling menjadi ${(ml / 1000).toLocaleString('id-ID')} L BBM (+${fmtId(arang)} g arang ke residu, -${fmtId(jasa)} GC jasa).${syarat}`;
  }

  if (nama === 'ambil_bak') {
    perlu(!!s.kawasan_buka, 'Kawasan Pabrik belum terbuka.');
    const isi = Math.trunc(s.bak_kawasan_g ?? 0);
    perlu(isi > 0, 'Bak Penampungan masih kosong. Truk sampah datang setiap pagi.');
    const bebas = Math.max(0, kapGudang(s) - gudangTerpakaiG(s));
    perlu(bebas >= 1000, 'Gudang penuh. Olah atau jual dulu isi gudangmu.');
    const minta = payload.g != null ? Math.trunc(Number(payload.g)) : isi;
    perlu(Number.isFinite(minta) && minta > 0, 'Jumlah tidak sah.');
    const g = Math.min(isi, bebas, minta);
    let sisa = g;
    FRAKSI.forEach((f, i) => {
      const bag = i === FRAKSI.length - 1 ? sisa : Math.round(g * (SAMPAH_RUMAH_FRAKSI[f] ?? 0));
      s.campuran_fraksi[f] += bag; sisa -= bag;
    });
    s.campuran_g += g;
    s.total_masuk_g += g;
    s.bak_kawasan_g = isi - g;
    return `${fmtId(Math.round(g / 1000))} kg sampah warga dipindahkan dari Bak Penampungan ke gudang (campuran, pilah dulu di Area Pilah).${isi - g > 0 ? ` Sisa di bak: ${fmtId(Math.round((isi - g) / 1000))} kg.` : ''}`;
  }

  if (nama === 'pasang_benda') {
    const k = String(payload.jenis ?? '');
    let r: number;
    if (k === 'pot') {
      perlu(s.pot_g >= POT_BERAT_G, 'Perlu 1 pot daur ulang (850 g) di gudang. Buat pot dari plastik di Pabrik.');
      r = POT_R;
    } else {
      perlu(k in KREASI && (s.kreasi?.[k] ?? 0) > 0, 'Barang ini tidak ada di gudang.');
      r = KREASI[k].r;
    }
    perlu((s.benda ?? []).length < 40, 'Lahan sudah penuh dengan benda (maksimal 40).');
    let pos: [number, number] | null;
    const keLuas = payload.zona === 'perluasan';
    perlu(!keLuas || (payload.x != null && payload.y != null), 'Pilih titik di dalam tembok Kawasan Pabrik.');
    if (payload.x !== undefined && payload.x !== null && payload.y !== undefined && payload.y !== null) {
      const px = Math.round(Number(payload.x));
      const py = Math.round(Number(payload.y));
      perlu(Number.isFinite(px) && Number.isFinite(py), 'Posisi tidak valid.');
      const alasan = keLuas ? cekPosisiPerluasan(s, null, px, py, r) : cekPosisiBenda(s, null, px, py, r);
      perlu(alasan === null, alasan ?? '');
      pos = [px, py];
    } else {
      pos = cariPosisiBenda(s, r);
      perlu(pos !== null, 'Tidak ada tempat kosong di lahan. Geser beberapa alat atau benda.');
    }
    if (k === 'pot') s.pot_g -= POT_BERAT_G;
    else s.kreasi[k] -= 1;
    s.benda_seq = (s.benda_seq ?? 0) + 1;
    const b: GameState = { uid: `b${s.benda_seq}`, jenis: k, pos };
    if (keLuas) b.zona = 'perluasan';
    if (k === 'pot') Object.assign(b, { ditanam: false, tanaman_id: '', detik: 0.0, detik_total: 0.0 });
    s.benda = s.benda ?? [];
    s.benda.push(b);
    return k === 'pot'
      ? '🪴 Pot dipasang di lahan. Ketuk pot untuk menanam atau memindahkannya.'
      : `${KREASI[k].ik} ${KREASI[k].nama} dipasang di lahan. Ketuk untuk memindahkan.`;
  }

  const uid = String(payload.uid ?? '');
  const b = (s.benda ?? []).find((x: GameState) => x.uid === uid);
  perlu(b !== undefined, 'Benda tidak ditemukan di lahan.');
  const label = b.jenis === 'pot' ? 'Pot' : KREASI[b.jenis].nama;

  if (nama === 'pindah_benda') {
    if (payload.zona === 'lahan' && (payload.x == null || payload.y == null)) {
      const auto = cariPosisiBenda(s, rBenda(b));
      perlu(auto !== null, 'Lahan utama penuh. Simpan atau pindahkan benda lain dulu.');
      [payload.x, payload.y] = auto;
    }
    const x = Math.round(Number(payload.x));
    const y = Math.round(Number(payload.y));
    perlu(Number.isFinite(x) && Number.isFinite(y), 'Posisi tidak valid.');
    const zona = payload.zona === 'perluasan' || payload.zona === 'lahan' ? payload.zona : diPerluasan(b) ? 'perluasan' : 'lahan';
    const alasan = zona === 'perluasan' ? cekPosisiPerluasan(s, uid, x, y, rBenda(b)) : cekPosisiBenda(s, uid, x, y, rBenda(b));
    perlu(alasan === null, alasan ?? '');
    const pindahZona = zona !== (diPerluasan(b) ? 'perluasan' : 'lahan');
    b.pos = [x, y];
    if (zona === 'perluasan') b.zona = 'perluasan';
    else delete b.zona;
    return pindahZona ? `${label} dipindahkan ke ${zona === 'perluasan' ? 'Kawasan Pabrik' : 'lahan utama'}.` : `${label} dipindahkan.`;
  }

  if (nama === 'simpan_benda') {
    perlu(!b.ditanam, 'Panen dulu tanaman di pot ini sebelum disimpan.');
    const berat = b.jenis === 'pot' ? POT_BERAT_G : KREASI[b.jenis].berat_g;
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= berat, 'Gudang penuh.');
    if (b.jenis === 'pot') s.pot_g += POT_BERAT_G;
    else {
      s.kreasi = s.kreasi ?? {};
      s.kreasi[b.jenis] = (s.kreasi[b.jenis] ?? 0) + 1;
    }
    s.benda = s.benda.filter((x: GameState) => x !== b);
    return `${label} disimpan kembali ke gudang.`;
  }

  perlu(b.jenis === 'pot', 'Hanya pot yang bisa ditanami.');
  if (nama === 'tanam_pot') {
    perlu(!b.ditanam, 'Pot ini sudah ada tanamannya.');
    const cid = String(payload.crop_id ?? '');
    const crop = getCrop(cid);
    perlu(crop !== null && !crop.rare, 'Pilih benih sayur biasa untuk pot.');
    perlu((s.benih_map[cid] ?? 0) > 0, `Stok benih ${crop.nama} kosong. Beli di Pasar Tani.`);
    s.benih_map[cid] -= 1;
    s.benih = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (!getCrop(k)?.rare ? v : 0), 0);
    const t = Math.round(Number(crop.detik) * POT_TUMBUH * 10) / 10;
    Object.assign(b, { ditanam: true, tanaman_id: cid, detik: t, detik_total: t });
    return `Menanam ${crop.nama} di pot (skala mikro, matang dalam ${t} detik uji).`;
  }

  if (nama === 'panen_pot') {
    perlu(b.ditanam && b.detik <= 0, 'Tanaman di pot belum siap dipanen.');
    const crop = getCrop(b.tanaman_id) ?? getCrop('CR01')!;
    const hasil = Math.trunc(crop.hasil_g * POT_HASIL);
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= hasil, 'Gudang penuh — kosongkan ruang sebelum panen.');
    s.panen_map[b.tanaman_id] = (s.panen_map[b.tanaman_id] ?? 0) + hasil;
    s.biomassa_panen_g += hasil;
    s.panen += 1;
    s.stat.panen += 1;
    s.stat.panen_pot = (s.stat.panen_pot ?? 0) + 1;
    if (!s.stat.varietas_panen.includes(b.tanaman_id)) s.stat.varietas_panen.push(b.tanaman_id);
    Object.assign(b, { ditanam: false, tanaman_id: '', detik: 0.0, detik_total: 0.0 });
    return `Panen ${hasil} g ${crop.nama} dari pot masuk gudang.`;
  }
  throw new Error('Aksi tidak dikenal.');
}

function petakDari(s: GameState, payload: GameState): GameState {
  const i = Math.trunc(Number(payload.petak ?? 0) || 0);
  if (i === 0) return s;
  perlu(i >= 1 && i <= s.petak.length, 'Petak tanam tidak ditemukan.');
  return s.petak[i - 1];
}

// ---- Main Action Dispatcher ----
export function aksi(s: GameState, payload: GameState, kini: number, cfg: RuntimeConfig = DEFAULT_CONFIG): string {
  const nama = String(payload.aksi ?? '');
  if (AKSI_BENDA.has(nama)) return aksiBenda(s, nama, payload, kini);
  const wibDay = wibDayStr(kini);
  const wibWeek = wibWeekStr(kini);

  if (nama === 'reset_sim') {
    let starter = Math.trunc(Number(payload.starter_gc || cfg.starter_gc || 1_000_000));
    if (starter !== 100_000 && starter !== 1_000_000) starter = cfg.starter_gc ?? 1_000_000;
    const baru = stateAwal(starter);
    baru.waktu = kini;
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, baru);
    return `Simulasi lokal direset ke Realistic_v1 (modal ${fmtId(starter)} GC).`;
  }

  if (nama === 'terima') {
    const kota = payload.kota ?? 'Bandung';
    perlu(!s.diterima && typeof kota === 'string' && (KOTA_SAH as readonly string[]).includes(kota), 'Pilih kota awal yang valid.');
    const namaPl = String(payload.nama ?? 'Penjaga Bumi').trim().slice(0, 24) || 'Penjaga Bumi';
    const gender = payload.gender ?? 'pria';
    perlu(gender === 'pria' || gender === 'wanita', 'Pilihan karakter harus pria atau wanita.');
    const avIn = payload.avatar ?? {};
    perlu(avIn !== null && typeof avIn === 'object' && !Array.isArray(avIn), 'Data kosmetik karakter tidak valid.');
    const av: Record<string, string> = {};
    for (const [slot, daftar] of Object.entries(AVATAR_ALLOW)) {
      const val = avIn[slot] ?? daftar[0];
      perlu(daftar.includes(val), `Pilihan kosmetik ${slot} tidak valid.`);
      av[slot] = val;
    }
    Object.assign(s, { diterima: true, kota, nama: namaPl, gender, avatar: av, dle_cursor_slot: Math.floor(kini / 180) });
    sebarSampahAwal(s, kini);
    buatInsidenTutorial(s, kini);
    return `Selamat datang, ${namaPl}. Dari lahan kecil di ${kota} inilah perjalananmu dimulai.`;
  }

  perlu(s.diterima, 'Terima panggilan Gaia dahulu.');
  if (nama === 'ganti_karakter') throw new Error('Karakter dipilih saat awal permainan dan tidak dapat diganti.');
  if (nama === 'ganti_papan') {
    const lambang = String(payload.lambang ?? '');
    perlu((LAMBANG_PAPAN as readonly string[]).includes(lambang), 'Pilih lambang dari daftar yang tersedia.');
    s.papan_lambang = lambang;
    return 'Papan nama lahan diperbarui.';
  }
  if (nama === 'ganti_kota') throw new Error('Kota dipilih saat awal permainan dan tidak dapat diganti.');
  if (nama === 'intro_selesai') {
    s.intro_selesai = true;
    if (s.panduan === undefined) s.panduan = 0;   // first arrival: Gaia's step-by-step walkthrough starts (players from before it have no field and are not shown it)
    return 'Selamat bekerja, Penjaga Bumi. Bersihkan lahanmu!';
  }
  // Gaia walkthrough progress: step index, 99 = finished or skipped. Menu → Panduan Gaia sends 0 to replay it.
  if (nama === 'panduan') {
    const n = Math.trunc(Number(payload.langkah));
    perlu(Number.isFinite(n) && n >= 0 && n <= 99, 'Langkah panduan tidak valid.');
    s.panduan = n;
    return n >= 99 ? 'Panduan Gaia selesai. Petunjuk berikutnya muncul di bar Gaia.' : '';
  }
  if (nama === 'tutup_selebrasi') {
    const cid = String(payload.id ?? '');
    s.celebrations = cid ? s.celebrations.filter((c: GameState) => c.id !== cid) : [];
    return 'Selebrasi ditutup.';
  }
  if (nama === 'update_profil_publik') {
    s.public_profile.opt_in = Boolean(payload.opt_in);
    s.public_profile.quote = String(payload.quote ?? '').slice(0, 120);
    return 'Preferensi profil lokal diperbarui.';
  }

  // ---- Pickup wild / downstream / river trash
  if (nama === 'pungut') {
    perluTenaga(s);
    const sid = String(payload.id ?? '');
    const idx = s.sampah_liar.findIndex((t: GameState) => t.id === sid);
    perlu(idx >= 0, 'Sampah itu sudah dipungut.');
    const item = s.sampah_liar[idx];
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= item.g, 'Gudang penuh — olah atau jual isi gudang terlebih dahulu.');
    const kunci = JENIS_SAMPAH[item.jenis][0];
    s[kunci] += item.g;
    if (kunci === 'campuran_g') {
      const bg = bagiG(item.g, KOMPOSISI_KANTONG);
      for (const f of FRAKSI) s.campuran_fraksi[f] += bg[f];
    }
    s.total_masuk_g += item.g;
    s.sampah_liar.splice(idx, 1);
    if (s.pickup_day !== wibDay) { s.pickup_day = wibDay; s.pickup_daily_gc = 0; }
    const rewardGc = Math.min(cfg.pickup_reward_gc, Math.max(0, cfg.pickup_daily_cap_gc - s.pickup_daily_gc));
    s.pickup_daily_gc += rewardGc;
    s.koin += rewardGc;
    s.wallet.earned_gc += rewardGc;
    s.wallet.operating_profit_gc += rewardGc;
    s.poin += 3;
    s.stat.pungut += 1;
    if (item.zona === 'dalam') s.stat.pungut_dalam += 1;
    if (TITIK_SUNGAI.has(`${item.x},${item.y}`)) s.stat.sungai += 1;
    drainVitality(s, 1, kini);
    updateWealthAndMilestones(s, kini);
    ubahKarma(s, -KARMA_TURUN.pungut);
    const tujuan = kunci === 'campuran_g' ? 'Area Pilah (perlu dipilah)' : 'gudang';
    return `${LABEL_SAMPAH[item.jenis]} ${item.g} g dipungut → ${tujuan} (+${rewardGc} GC kompensasi).`;
  }

  if (nama === 'pungut_hilir') {
    perluTenaga(s);
    const hid = String(payload.id ?? '');
    const idx = (s.hilir ?? []).findIndex((e: GameState) => e.id === hid);
    perlu(idx >= 0, 'Tumpukan itu sudah dibersihkan.');
    const ev = s.hilir[idx];
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= ev.g, 'Gudang penuh — kosongkan ruang gudang terlebih dahulu.');
    const banjirSebelum = s.hilir.length >= BANJIR_AMBANG;
    const kunci = JENIS_SAMPAH[ev.jenis][0];
    s[kunci] += ev.g;
    if (kunci === 'campuran_g') {
      const bg = bagiG(ev.g, KOMPOSISI_KEMASAN);
      for (const f of FRAKSI) s.campuran_fraksi[f] += bg[f];
    }
    s.total_masuk_g += ev.g;
    s.hilir.splice(idx, 1);
    s.stat.sungai_apung += 1;
    s.stat.pungut += 1;
    s.poin += 5;
    drainVitality(s, 1, kini);
    updateWealthAndMilestones(s, kini);
    ubahKarma(s, -KARMA_TURUN.pungut_hilir);
    const surut = banjirSebelum && s.hilir.length < BANJIR_AMBANG;
    return `${LABEL_SAMPAH[ev.jenis]} (${ev.g} g) diangkat dari hilir sungai.${surut ? ' Air mulai surut, jalan tidak banjir lagi!' : ''}`;
  }

  if (nama === 'pungut_sungai') {
    perluTenaga(s);
    const rid = String(payload.id ?? '');
    const idx = (s.sampah_sungai ?? []).findIndex((e: GameState) => e.id === rid);
    perlu(idx >= 0, 'Sampah sungai sudah hanyut ke hilir atau sudah diambil.');
    const ev = s.sampah_sungai[idx];
    perlu(kini < ev.end_at, 'Sampah sudah melewati tepi sungai dan tercatat di backlog hilir.');
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= ev.g, 'Gudang penuh — kosongkan ruang gudang terlebih dahulu.');
    const kunci = JENIS_SAMPAH[ev.jenis][0];
    s[kunci] += ev.g;
    if (kunci === 'campuran_g') {
      const bg = bagiG(ev.g, KOMPOSISI_KEMASAN);
      for (const f of FRAKSI) s.campuran_fraksi[f] += bg[f];
    }
    s.total_masuk_g += ev.g;
    s.sampah_sungai.splice(idx, 1);
    if (s.pickup_day !== wibDay) { s.pickup_day = wibDay; s.pickup_daily_gc = 0; }
    const rewardGc = Math.min(cfg.pickup_reward_gc, Math.max(0, cfg.pickup_daily_cap_gc - s.pickup_daily_gc));
    s.pickup_daily_gc += rewardGc;
    s.koin += rewardGc;
    s.wallet.earned_gc += rewardGc;
    s.wallet.operating_profit_gc += rewardGc;
    s.stat.sungai_apung += 1;
    s.stat.pungut += 1;
    s.poin += 5;
    drainVitality(s, 1, kini);
    updateWealthAndMilestones(s, kini);
    ubahKarma(s, -KARMA_TURUN.pungut_sungai);
    return `${LABEL_SAMPAH[ev.jenis]} (${ev.g} g) diamankan dari tepi sungai (+${rewardGc} GC).`;
  }

  // ---- Expansion
  if (nama === 'beli_petak') {
    const n = s.petak.length;
    perlu(n < HARGA_PETAK_REALISTIS.length, 'Semua petak tanam tambahan sudah dimiliki.');
    const harga = HARGA_PETAK_REALISTIS[n];
    perlu(s.koin >= harga, `Petak tanam baru seharga ${fmtId(harga)} GC. Saldo belum mencukupi.`);
    const pos = cariPosisiPetak(s, n);
    perlu(pos !== null, 'Lahan penuh. Pindahkan beberapa alat agar ada tempat untuk petak baru.');
    s.koin -= harga;
    s.wallet.expenses_gc += harga;
    s.petak.push({ ditanam: false, tanaman: '', tanaman_id: '', detik: 0.0, dipupuk: false, pos });
    return `Petak tanam ke-${n + 2} dibangun (-${fmtId(harga)} GC). Tekan & seret petaknya untuk memindahkan.`;
  }

  if (nama === 'pindah_petak') {
    const i = Math.trunc(Number(payload.i));
    const x = Math.round(Number(payload.x));
    const y = Math.round(Number(payload.y));
    perlu(Number.isFinite(i) && Number.isFinite(x) && Number.isFinite(y), 'Posisi tidak valid.');
    perlu(i >= 0 && i < s.petak.length, 'Petak tidak ditemukan.');
    const alasan = cekPosisiPetak(s, i, x, y);
    perlu(alasan === null, alasan ?? '');
    s.petak[i].pos = [x, y];
    return `Petak tanam ke-${i + 2} dipindahkan.`;
  }

  if (nama === 'tambah_gudang') {
    const n = s.gudang_upgrade;
    perlu(n < HARGA_GUDANG_REALISTIS.length, 'Gudang sudah diperluas maksimal.');
    const harga = HARGA_GUDANG_REALISTIS[n];
    perlu(s.koin >= harga, `Perluasan gudang seharga ${fmtId(harga)} GC.`);
    s.koin -= harga;
    s.wallet.expenses_gc += harga;
    s.gudang_upgrade += 1;
    s.gudang_kap_g += GUDANG_TAMBAH_G;
    return `Gudang diperluas +${GUDANG_TAMBAH_G / 1000} kg (-${fmtId(harga)} GC).`;
  }

  // ---- Transport (WCS)
  if (nama === 'angkut_node' || nama === 'angkut') {
    perluTenaga(s);
    perlu(s.job === null, 'Gerobak sedang beroperasi. Terima kargo terlebih dahulu.');
    const nodeId = String(payload.node ?? 'pasar');
    perlu(nodeId in NODE_TEMPLATE, 'Sumber sampah tidak dikenal.');
    const tpl = NODE_TEMPLATE[nodeId];
    const muatG = Math.trunc(Number(payload.gram ?? 10_000));
    const kg = Math.floor(muatG / 1000);
    perlu(kg >= tpl.min_kg && kg <= tpl.max_kg, `Kapasitas gerobak MCH-002 untuk ${tpl.nama}: ${tpl.min_kg}–${tpl.max_kg} kg.`);
    const biaya = Math.round(tpl.fee_tetap + tpl.jarak_km * tpl.gc_per_km + kg * tpl.handling_per_kg);
    const kompensasi = Math.trunc(kg * tpl.kompensasi_per_kg);
    perlu(s.koin >= biaya, `Biaya angkut ${fmtId(biaya)} GC tidak mencukupi. Pungut sampah sekitar atau jual stok untuk recovery kas.`);
    const ns = s.nodes[nodeId].stok;
    const totNode = FRAKSI.reduce((a, f) => a + (ns[f] ?? 0), 0);
    perlu(totNode >= muatG, `Stok ${tpl.nama} belum mencukupi (${Math.floor(totNode / 1000)} kg tersedia).`);
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= muatG, 'Ruang gudang tidak cukup untuk menerima muatan ini.');
    s.koin -= biaya;
    s.wallet.expenses_gc += biaya;
    s.wallet.operating_profit_gc -= biaya;
    const diambil: Record<string, number> = { organik: 0, plastik: 0, kertas: 0, logam_kaca: 0, residu: 0, B3: 0 };
    let sisa = muatG;
    for (const f of FRAKSI) {
      if (f === 'B3') continue;
      const porsi = Math.floor((ns[f] * muatG) / totNode);
      const pot = Math.min(ns[f], porsi, sisa);
      ns[f] -= pot;
      diambil[f] += pot;
      sisa -= pot;
    }
    for (const f of FRAKSI) {
      if (f === 'B3' || sisa <= 0) continue;
      const pot = Math.min(ns[f], sisa);
      ns[f] -= pot;
      diambil[f] += pot;
      sisa -= pot;
    }
    const trWin = activeTrWindow(kini);
    const trMatch = trWin.node === nodeId && kg >= trWin.min_kg && !s.tr_claimed_windows.includes(trWin.window_key) ? trWin.window_key : null;
    const eta = tpl.eta_detik;
    s.job = {
      node: nodeId, nama_node: tpl.nama, muat_g: muatG, fraksi: diambil,
      biaya_gc: biaya, kompensasi_gc: kompensasi, tr_window: trMatch, tr_bonus_gc: trMatch ? trWin.bonus_gc : 0,
      status: 'in_transit', berangkat_pada: kini, tiba_pada: kini + eta, deadline: kini + eta + 600,
    };
    return `Gerobak MCH-002 ke ${tpl.nama} (${kg} kg, biaya ${fmtId(biaya)} GC, kompensasi jasa ${fmtId(kompensasi)} GC). Tiba dalam ${eta} dtk.`;
  }

  if (nama === 'terima_kargo') {
    perlu(s.job !== null, 'Tidak ada kargo aktif.');
    perlu(s.job.status === 'arrived', 'Gerobak masih dalam perjalanan.');
    const muatG = s.job.muat_g;
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= muatG, 'Gudang penuh — kosongkan ruang terlebih dahulu.');
    s.campuran_g += muatG;
    for (const f of FRAKSI) s.campuran_fraksi[f] += s.job.fraksi[f] ?? 0;
    s.total_masuk_g += muatG;
    const komp = s.job.kompensasi_gc ?? 0;
    const onTime = kini <= (s.job.deadline ?? kini + 1);
    let bonusMsg = '';
    if (onTime) {
      s.koin += komp;
      s.wallet.earned_gc += komp;
      s.wallet.operating_profit_gc += komp;
      s.stat.angkut_tepat += 1;
      const trw = s.job.tr_window;
      const trb = s.job.tr_bonus_gc ?? 0;
      if (trw && trb > 0 && !s.tr_claimed_windows.includes(trw)) {
        s.tr_claimed_windows.push(trw);
        s.koin += trb;
        s.wallet.grant_gc += trb;
        bonusMsg = ` + bonus misi berkala ${fmtId(trb)} GC!`;
      }
    }
    const asal = s.job.nama_node;
    s.job = null;
    updateWealthAndMilestones(s, kini);
    return `Kargo ${Math.floor(muatG / 1000)} kg dari ${asal} diterima (+${fmtId(komp)} GC kompensasi jasa${bonusMsg}).`;
  }

  // ---- DLE Claim
  if (nama === 'ambil_dle') {
    perluTenaga(s);
    const evId = String(payload.event_id ?? '');
    const ev = s.dle_events.find((e: GameState) => e.id === evId && e.status === 'available');
    perlu(ev !== undefined, 'Insiden sudah dibersihkan atau kedaluwarsa.');
    perlu(kini < ev.expires_at, 'Insiden sudah kedaluwarsa dan berpindah ke backlog lingkungan.');
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= ev.mass_g, 'Gudang penuh — kosongkan ruang terlebih dahulu.');
    perlu(s.dle_daily_bonus_g + ev.mass_g <= 12_000, 'Batas bonus material DLE harian (12 kg) tercapai.');
    ev.status = 'collected';
    s.dle_events = s.dle_events.filter((e: GameState) => e.status === 'available');
    for (const [f, gVal] of Object.entries(ev.fraksi as Record<string, number>)) {
      if (f === 'organik') s.organik_g += gVal;
      else if (f === 'plastik') s.plastik_g += gVal;
      else if (f === 'logam_kaca') s.logam_kaca_g += gVal;
      else {
        s.campuran_g += gVal;
        s.campuran_fraksi[f] += gVal;
      }
    }
    s.total_masuk_g += ev.mass_g;
    s.dle_daily_bonus_g += ev.mass_g;
    if (ev.anchor === 'river_bank') s.stat.sungai += 1;
    s.poin += 15;
    drainVitality(s, 2, kini);
    return `+${ev.mass_g} g material dari ${ev.judul} masuk gudang (+15 Poin Misi).`;
  }

  // ---- Sorting
  if (nama === 'pilah') {
    perluTenaga(s);
    perlu(s.campuran_g >= 1000, 'Belum ada bahan campuran di area pilah (minimal 1 kg).');
    const batchG = Math.min(kapPilah(s), s.campuran_g);
    const totCf = FRAKSI.reduce((a, f) => a + (s.campuran_fraksi[f] ?? 0), 0);
    let bagian: Record<Fraksi, number>;
    if (totCf > 0) {
      bagian = bagiG(batchG, s.campuran_fraksi);
      for (const f of FRAKSI) s.campuran_fraksi[f] = Math.max(0, s.campuran_fraksi[f] - bagian[f]);
    } else {
      bagian = bagiG(batchG, KOMPOSISI_KANTONG);
    }
    const nTong = Math.min(TONG_MAKS, alatAktif(s)['MCH-001'] ?? 0);
    if (nTong && bagian.residu > 0) {
      const pindah = Math.floor((bagian.residu * TONG_RESIDU_PCT * nTong) / 100);
      const kePlastik = Math.floor((pindah * 6) / 10);
      bagian.residu -= pindah;
      bagian.plastik += kePlastik;
      bagian.kertas += pindah - kePlastik;
    }
    s.campuran_g -= batchG;
    s.stat.pilah_g += batchG;
    const cols: Array<[Fraksi, string]> = [
      ['organik', 'organik_g'], ['plastik', 'plastik_g'], ['kertas', 'kertas_g'],
      ['logam_kaca', 'logam_kaca_g'], ['residu', 'residu_g'], ['B3', 'b3_g'],
    ];
    for (const [f, col] of cols) {
      s[col] += bagian[f];
      if (bagian[f] > 0 && !s.stat.fraksi_terpilah.includes(f)) s.stat.fraksi_terpilah.push(f);
    }
    catatBatch(s);
    drainVitality(s, 2, kini);
    recordCleanDay(s, kini);
    ubahKarma(s, -KARMA_TURUN.pilah);
    return `Dipilah ${batchG} g sesuai komposisi asal → ${bagian.organik}g organik, ${bagian.plastik}g plastik, ${bagian.kertas}g kertas, ${bagian.logam_kaca}g logam/kaca, ${bagian.residu}g residu, ${bagian.B3}g B3.`;
  }

  // ---- Processing
  if (nama === 'olah' || nama === 'olah_kompos') {
    perluTenaga(s);
    const kap = kapKompos(s);
    perlu(kap > 0, 'Belum ada komposter terpasang. Buka Menu → Lahan & Alat lalu tampilkan Tong Komposter di lahan.');
    perlu(s.organik_g >= 2000, 'Perlu minimal 2 kg bahan organik.');
    const masuk = Math.floor(Math.min(kap, s.organik_g) / 2000) * 2000;
    s.organik_g -= masuk;
    s.kompos_g += Math.floor(masuk / 2);
    s.uap_terkendali_g += Math.floor((masuk * 9) / 20);
    s.residu_g += Math.floor(masuk / 20);
    s.stat.kompos += 1;
    s.stat.pulih_unik_g += Math.floor(masuk / 2);
    catatBatch(s);
    if (!s.stat.resep_dipakai.includes('kompos')) s.stat.resep_dipakai.push('kompos');
    s.poin += Math.round(40 * vitalityMultiplier(s));
    ubahKarma(s, -KARMA_TURUN.olah);
    drainVitality(s, 2, kini);
    recordCleanDay(s, kini);
    return `${fmtId(masuk)} g organik → ${fmtId(masuk / 2)} g kompos, ${fmtId((masuk * 9) / 20)} g uap/air, ${fmtId(masuk / 20)} g residu (catatan gudang cocok).`;
  }

  if (nama === 'daur' || nama === 'kreasi') {
    perluTenaga(s);
    perlu(s.plastik_g >= 1000, 'Perlu minimal 1 kg plastik terpilah.');
    const cacah = (alatAktif(s)['MCH-044'] ?? 0) > 0;
    const kg = Math.floor(Math.min(cacah ? PENCACAH_BATCH_G : 1000, s.plastik_g) / 1000);
    const hasil = (cacah ? PENCACAH_HASIL : 850) * kg;
    const uap = (cacah ? 70 : 100) * kg;
    const sisa = (cacah ? 30 : 50) * kg;
    s.plastik_g -= kg * 1000;
    s[nama === 'kreasi' ? 'pot_g' : 'pelet_g'] += hasil;
    s.uap_terkendali_g += uap;
    s.residu_g += sisa;
    s.stat[nama] = (s.stat[nama] ?? 0) + 1;
    s.stat.pulih_unik_g += hasil;
    catatBatch(s);
    if (!s.stat.resep_dipakai.includes(nama)) s.stat.resep_dipakai.push(nama);
    s.poin += Math.round(60 * vitalityMultiplier(s));
    ubahKarma(s, -KARMA_TURUN.olah);
    drainVitality(s, 2, kini);
    recordCleanDay(s, kini);
    const label = nama === 'kreasi' ? 'pot daur ulang' : 'pelet plastik';
    return `${fmtId(kg * 1000)} g plastik → ${fmtId(hasil)} g ${label}, ${fmtId(uap)} g terkendali, ${fmtId(sisa)} g residu${cacah ? ' (pencacah aktif).' : '.'}`;
  }

  if (nama === 'serah_b3') {
    const j = s.b3_jemput;
    perlu(!j || kini >= j.t_selesai, 'Petugas B3 sedang dalam perjalanan.');
    perlu(
      s.b3_g >= B3_JEMPUT_MIN_G,
      `Petugas B3 menjemput minimal ${B3_JEMPUT_MIN_G / 1000} kg. Stok B3-mu baru ${(s.b3_g / 1000).toFixed(1).replace('.', ',')} kg; simpan dulu dengan aman.`,
    );
    s.b3_jemput = { g: s.b3_g, t0: kini, t_ambil: kini + B3_DATANG_DETIK, t_selesai: kini + B3_DATANG_DETIK + B3_PULANG_DETIK, diambil: false };
    return `Petugas B3 berizin dipanggil untuk menjemput ${(s.b3_g / 1000).toFixed(1).replace('.', ',')} kg limbah B3. Ia akan datang ke gudangmu.`;
  }

  if (nama === 'audit_neraca') {
    const baru = s.stat.batch_sejak_audit ?? 0;
    perlu(baru > 0, 'Belum ada hasil pilah/olah baru untuk dicek. Pilah atau olah sampah dahulu.');
    s.stat.batch_sejak_audit = 0;
    s.stat.audit_neraca = (s.stat.audit_neraca ?? 0) + 1;
    return `Catatan gudang dicek untuk ${baru} kali olah: semua sampah masuk = hasil olahan + air/uap + sisa. Cocok!`;
  }

  // ---- Energy Center
  if (nama === 'olah_biogas') {
    const hasDig = (s.machines_owned ?? []).some((m: GameState) => m.canonical_id === 'WTE-002') || (s.machines_leased ?? []).some((l: GameState) => l.canonical_id === 'WTE-002');
    const fee = hasDig ? 0 : 2500;
    perlu(s.organik_g >= 5000, 'Perlu minimal 5 kg bahan organik untuk digester biogas.');
    perlu(s.koin >= fee, `Biaya akses mitra digester biogas ${fmtId(fee)} GC tidak mencukupi.`);
    if (fee > 0) {
      s.koin -= fee;
      s.wallet.expenses_gc += fee;
      s.wallet.operating_profit_gc -= fee;
    }
    s.organik_g -= 5000;
    s.kompos_g += 1500;
    s.uap_terkendali_g += 3200;
    s.residu_g += 300;
    s.energy.biogas_m3_x100 += 50;
    s.stat.biogas += 1;
    s.stat.pulih_unik_g += 1500;
    catatBatch(s);
    if (!s.stat.resep_dipakai.includes('biogas')) s.stat.resep_dipakai.push('biogas');
    recordCleanDay(s, kini);
    return `5 kg organik → 0,50 m³ biogas + 1,5 kg digestat kompos${fee ? ` (akses mitra -${fmtId(fee)} GC).` : ' (digester milik sendiri).'}`;
  }

  if (nama === 'jalankan_energi') {
    const sumber = String(payload.sumber ?? 'biogas');
    const en = s.energy;
    if (sumber === 'biogas') {
      perlu(en.biogas_m3_x100 >= 50, 'Belum ada stok biogas (minimal 0,50 m³). Olah organik di Digester Biogas dahulu.');
      const hasGen = (s.machines_owned ?? []).some((m: GameState) => m.canonical_id === 'WTE-015') || (s.machines_leased ?? []).some((l: GameState) => l.canonical_id === 'WTE-015');
      const fee = hasGen ? 0 : 2000;
      perlu(s.koin >= fee, `Biaya sewa pakai genset biogas mitra ${fmtId(fee)} GC tidak cukup.`);
      if (fee) {
        s.koin -= fee;
        s.wallet.expenses_gc += fee;
        s.wallet.operating_profit_gc -= fee;
      }
      en.biogas_m3_x100 -= 50;
      en.waste_origin_used_wh += 1200;
      if (!s.stat.energi_sumber_dipakai.includes('waste_biogas')) s.stat.energi_sumber_dipakai.push('waste_biogas');
      return `1,20 kWh listrik dari sampah (biogas) menyalakan lahanmu${fee ? ` (mitra -${fmtId(fee)} GC).` : '.'}`;
    }
    if (sumber === 'renewable') {
      perlu(en.battery_renew_wh >= 200, 'Muatan baterai energi terbarukan minimal 200 Wh. Pasang Solar Kit/PLTS atau tunggu pengisian.');
      const gross = en.battery_renew_wh;
      const loss = Math.floor(gross / 10);
      const net = gross - loss;
      en.battery_wh = Math.max(0, en.battery_wh - gross);
      en.battery_renew_wh = 0;
      en.battery_loss_wh += loss;
      en.renewable_used_wh += net;
      if (!s.stat.energi_sumber_dipakai.includes('renewable_dres')) s.stat.energi_sumber_dipakai.push('renewable_dres');
      return `${(net / 1000).toFixed(2)} kWh listrik terbarukan disalurkan ke beban lahan (rugi baterai ${loss} Wh tercatat).`;
    }
    throw new Error("Sumber energi harus 'biogas' atau 'renewable'.");
  }

  if (nama === 'audit_energi') {
    const en = s.energy;
    perlu(en.waste_origin_used_wh > 0 || en.renewable_used_wh > 0, 'Pakai listrik minimal sekali dulu sebelum cek catatan listrik.');
    en.last_audit_ts = Math.round(kini * 10) / 10;
    s.stat.audit_energi += 1;
    return `Catatan listrik dicek: ${(en.waste_origin_used_wh / 1000).toFixed(2)} kWh dari sampah, ${(en.renewable_used_wh / 1000).toFixed(2)} kWh dari matahari/air, susut baterai ${en.battery_loss_wh} Wh.`;
  }

  // ---- Garden & Food
  if (nama === 'beli' || nama === 'beli_langka' || nama === 'beli_benih') {
    const cid = String(payload.crop_id || (nama === 'beli_langka' ? 'CR11' : 'CR01'));
    const crop = getCrop(cid);
    perlu(crop !== null, 'Varietas benih tidak dikenal.');
    const qty = Math.max(1, Math.min(10, Math.trunc(Number(payload.qty ?? 1) || 1)));
    if (crop.rare) {
      perlu(s.misi || s.stat.panen >= 1, 'Selesaikan panen berpupuk pertama (Misi Siklus Gaia) untuk membuka benih langka.');
      if (s.rare_seed_week !== wibWeek) { s.rare_seed_week = wibWeek; s.rare_seed_bought = {}; }
      const bought = s.rare_seed_bought[cid] ?? 0;
      perlu(bought + qty <= 1, `Stok benih langka ${crop.nama} dibatasi maks 1 benih/minggu (anti-arbitrase).`);
      s.rare_seed_bought[cid] = bought + qty;
    }
    const harga = crop.benih_gc * qty;
    perlu(s.koin >= harga, `Harga ${qty} benih ${crop.nama} adalah ${fmtId(harga)} GC.`);
    s.koin -= harga;
    s.wallet.expenses_gc += harga;
    s.benih_map[cid] = (s.benih_map[cid] ?? 0) + qty;
    s.benih = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (!getCrop(k)?.rare ? v : 0), 0);
    s.stok_langka = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (getCrop(k)?.rare ? v : 0), 0);
    return `Membeli ${qty} benih ${crop.nama} (-${fmtId(harga)} GC).`;
  }

  if (nama === 'tanam' || nama === 'tanam_langka' || nama === 'tanam_crop') {
    const pt = petakDari(s, payload);
    perlu(!pt.ditanam, 'Petak sudah terisi tanaman.');
    let cid = payload.crop_id ? String(payload.crop_id) : '';
    if (!cid) {
      const entries = Object.entries(s.benih_map as Record<string, number>);
      if (nama === 'tanam_langka') cid = entries.find(([k, v]) => v > 0 && getCrop(k)?.rare)?.[0] ?? 'CR11';
      else cid = entries.find(([k, v]) => v > 0 && !getCrop(k)?.rare)?.[0] ?? 'CR01';
    }
    const crop = getCrop(cid);
    perlu(crop !== null && (s.benih_map[cid] ?? 0) > 0, `Stok benih ${crop ? crop.nama : cid} kosong.`);
    s.benih_map[cid] -= 1;
    s.benih = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (!getCrop(k)?.rare ? v : 0), 0);
    s.stok_langka = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (getCrop(k)?.rare ? v : 0), 0);
    Object.assign(pt, { ditanam: true, tanaman: crop.nama, tanaman_id: cid, detik: Number(crop.detik), detik_total: Number(crop.detik), dipupuk: false });
    drainVitality(s, 1, kini);
    return `Menanam ${crop.nama} (matang dalam ${crop.detik} detik uji).`;
  }

  if (nama === 'pupuk') {
    const pt = petakDari(s, payload);
    perlu(pt.ditanam && pt.detik > 0 && !pt.dipupuk && s.kompos_g >= 1000, 'Perlu tanaman tumbuh dan 1 kg kompos (satu dosis per siklus).');
    s.kompos_g -= 1000;
    s.dipakai_kebun_g += 1000;
    pt.detik = Math.round(pt.detik * 0.75 * 100) / 100;
    pt.dipupuk = true;
    return '1 kg kompos dipakai di kebun (sisa waktu tumbuh -25%).';
  }

  if (nama === 'panen') {
    const pt = petakDari(s, payload);
    perlu(pt.ditanam && pt.detik <= 0, 'Tanaman belum siap dipanen.');
    const cid = pt.tanaman_id || 'CR01';
    const crop = getCrop(cid) ?? getCrop('CR01')!;
    perlu(kapGudang(s) - gudangTerpakaiG(s) >= crop.hasil_g, 'Gudang penuh — kosongkan ruang sebelum panen.');
    s.panen_map[cid] = (s.panen_map[cid] ?? 0) + crop.hasil_g;
    s.biomassa_panen_g += crop.hasil_g;
    s[crop.rare ? 'panen_langka' : 'panen'] += 1;
    s.stat.panen += 1;
    if (crop.rare) s.stat.panen_langka += 1;
    if (!s.stat.varietas_panen.includes(cid)) s.stat.varietas_panen.push(cid);
    let extra = '';
    if (pt.dipupuk && !s.misi) {
      s.misi = true;
      s.varietas = 'Romanesco';
      s.benih_map.CR11 = (s.benih_map.CR11 ?? 0) + 1;
      s.stok_langka = Object.entries(s.benih_map as Record<string, number>).reduce((sum, [k, v]) => sum + (getCrop(k)?.rare ? v : 0), 0);
      extra = ' Misi Siklus Pertama Gaia selesai! Benih langka Romanesco terbuka.';
    }
    Object.assign(pt, { ditanam: false, tanaman: '', tanaman_id: '', detik: 0.0, dipupuk: false });
    drainVitality(s, 1, kini);
    return `Panen ${crop.hasil_g} g ${crop.nama} masuk gudang.${extra}`;
  }

  if (nama === 'beli_pangan') {
    const fid = String(payload.food_id ?? 'FD_AIR');
    const qty = Math.max(1, Math.min(10, Math.trunc(Number(payload.qty ?? 1) || 1)));
    const food = getFood(fid);
    perlu(food !== null, 'Bahan pangan NPC tidak dikenal.');
    const harga = food.harga_gc * qty;
    perlu(s.koin >= harga, `Biaya ${qty} ${food.unit} ${food.nama} (${fmtId(harga)} GC) melebihi saldo.`);
    s.koin -= harga;
    s.wallet.expenses_gc += harga;
    s.pangan_map[fid] = (s.pangan_map[fid] ?? 0) + qty;
    return `Membeli ${qty} ${food.unit} ${food.nama} (-${fmtId(harga)} GC).`;
  }

  if (nama === 'makan') {
    const itemId = String(payload.item_id ?? '');
    if (s.food_groups_day !== wibDay) { s.food_groups_day = wibDay; s.food_groups_today = []; }
    const food = getFood(itemId);
    if (food) {
      perlu((s.pangan_map[itemId] ?? 0) >= 1, `Stok ${food.nama} kosong. Beli di Pasar Sehat dahulu.`);
      s.pangan_map[itemId] -= 1;
      const vit = Number((food as Record<string, unknown>).vitality ?? food.vitality_restore ?? 10);
      s.vitality = Math.min(100, s.vitality + vit);
      if (!s.food_groups_today.includes(food.group)) s.food_groups_today.push(food.group);
      return `Konsumsi ${food.nama} (+${vit} Vitalitas → ${s.vitality}%).`;
    }
    const crop = getCrop(itemId);
    perlu(crop !== null, 'Item pangan tidak dikenal.');
    const porsi = crop.hasil_g;
    perlu((s.panen_map[itemId] ?? 0) >= porsi, `Stok panen ${crop.nama} tidak cukup (butuh ${porsi} g).`);
    s.panen_map[itemId] -= porsi;
    s.dimakan_g = (s.dimakan_g ?? 0) + porsi;
    const vit = Number((crop as Record<string, unknown>).vitality ?? crop.vitality_restore ?? 10);
    s.vitality = Math.min(100, s.vitality + vit);
    if (!s.food_groups_today.includes(crop.group)) s.food_groups_today.push(crop.group);
    let boostTxt = '';
    const bonusPct = Number((crop as Record<string, unknown>).bonus_sales_pct ?? 0);
    if (crop.rare && bonusPct > 0) {
      const dur = Number((crop as Record<string, unknown>).boost_sec ?? 600);
      s.rare_boost = { crop_id: itemId, nama: crop.nama, pct: bonusPct, expires_at: Math.round((kini + dur) * 10) / 10 };
      boostTxt = ` Bonus jual +${bonusPct}% aktif ${Math.floor(dur / 60)} menit (cap 5.000 GC/hari).`;
    }
    return `Konsumsi ${porsi} g ${crop.nama} (+${vit} Vitalitas → ${s.vitality}%).${boostTxt}`;
  }

  // ---- Machinery
  if (nama === 'beli_mesin' || nama === 'sewa_mesin') {
    const reqId = String(payload.machine_id ?? '');
    const side = nama === 'beli_mesin' ? 'buy' : 'rent';
    const q = makeQuote('machine', reqId, side, 1, kini, cfg.price_multiplier);
    perlu(s.koin >= q.net_gc, `Saldo tidak cukup untuk ${q.nama} (${fmtId(q.net_gc)} GC). Tambah koin lewat kerja angkut di menu Angkut, lalu olah dan jual hasilnya di Pasar.`);
    s.koin -= q.net_gc;
    s.wallet.expenses_gc += q.net_gc;
    const cid = q.id;
    const uid = `m-${cid}-${Math.trunc(kini)}-${s.machines_owned.length + s.machines_leased.length}`;
    if (side === 'buy') {
      const inst: GameState = { uid, canonical_id: cid, condition: 100, slot: null, starter: false, paid_gc: q.net_gc };
      if (cid in BATTERY_CAP_WH) {
        const en = s.energy;
        const sebelum = en.battery_cap_wh;
        en.battery_cap_wh = Math.min(BATTERY_CAP_MAX_WH, sebelum + BATTERY_CAP_WH[cid]);
        inst.cap_added_wh = en.battery_cap_wh - sebelum;
      }
      s.machines_owned.push(inst);
      if (!MESIN_TIDAK_DIPASANG.has(cid)) {
        const pos = cariPosisiBebas(s, uid, cid);
        if (pos) {
          inst.pos = pos;
          return `Membeli ${q.nama} seharga ${fmtId(q.net_gc)} GC. Alat sudah tampil di lahan; seret untuk memindahkannya.`;
        }
        inst.disimpan = true;
        return `Membeli ${q.nama} seharga ${fmtId(q.net_gc)} GC. Lahan penuh, alat disimpan di gudang.`;
      }
      return `Membeli ${q.nama} (${cid}) seharga ${fmtId(q.net_gc)} GC.`;
    }
    s.machines_leased.push({ uid, canonical_id: cid, expires_at: Math.round((kini + 24 * 3600) * 10) / 10, partner: 'Mitra UMKM Lokal' });
    return `Menyewa ${q.nama} (${cid}) 24 jam seharga ${fmtId(q.net_gc)} GC.`;
  }

  if (nama === 'jual_mesin_bekas') {
    const uid = String(payload.uid ?? '');
    const idx = s.machines_owned.findIndex((m: GameState) => m.uid === uid);
    perlu(idx >= 0, 'Mesin tidak ditemukan di inventaris.');
    const inst = s.machines_owned[idx];
    perlu(!inst.starter, 'Aset starter tidak dapat dijual (anti-deadlock).');
    const q = makeQuote('machine', inst.canonical_id, 'sell_used', 1, kini, cfg.price_multiplier);
    const capBayar = Math.round((inst.paid_gc ?? q.net_gc / 0.57) * 0.57);
    const net = Math.max(0, Math.min(q.net_gc, capBayar));
    s.machines_owned.splice(idx, 1);
    s.koin += net;
    s.wallet.used_sale_gc = (s.wallet.used_sale_gc ?? 0) + net;
    const capLepas = inst.cap_added_wh ?? BATTERY_CAP_WH[inst.canonical_id] ?? 0;
    if (capLepas) {
      const en = s.energy;
      en.battery_cap_wh = Math.max(BATTERY_CAP_MIN_WH, en.battery_cap_wh - capLepas);
      if (en.battery_wh > en.battery_cap_wh) {
        const lebih = en.battery_wh - en.battery_cap_wh;
        en.battery_wh = en.battery_cap_wh;
        const kr = Math.min(en.battery_renew_wh, lebih);
        en.battery_renew_wh -= kr;
        en.battery_waste_wh = Math.max(0, en.battery_waste_wh - (lebih - kr));
      }
    }
    return `Menjual bekas ${q.nama} (+${fmtId(net)} GC setelah depresiasi & biaya inspeksi).`;
  }

  if (nama === 'pasang_mesin') {
    const uid = String(payload.uid ?? '');
    const slotId = String(payload.slot ?? '');
    const sl = YARD_SLOTS.find(x => x.id === slotId);
    perlu(sl !== undefined, 'Slot penempatan tidak valid.');
    const inst = s.machines_owned.find((m: GameState) => m.uid === uid);
    perlu(inst !== undefined, 'Mesin tidak ditemukan.');
    perlu(!MESIN_TIDAK_DIPASANG.has(inst.canonical_id), 'Gerobak adalah alat angkut bergerak, tidak dipasang di slot lahan.');
    const pos = cekPosisi(s, uid, inst.canonical_id, sl.x, sl.y) === null ? [sl.x, sl.y] : cariPosisiBebas(s, uid, inst.canonical_id);
    perlu(pos !== null, 'Lahan penuh. Simpan atau jual alat lain dahulu.');
    inst.slot = null;
    inst.pos = pos;
    delete inst.disimpan;
    delete inst.zona;
    return 'Alat ditempatkan di lahan. Seret untuk mengatur posisinya.';
  }

  if (nama === 'putar_mesin') {
    const uid = String(payload.uid ?? '');
    const inst = s.machines_owned.find((m: GameState) => m.uid === uid);
    perlu(inst !== undefined && inst.pos, 'Alat tidak ditemukan di lahan.');
    const langkah = payload.arah === 'kiri' ? -1 : payload.arah === 'kanan' ? 1 : null;
    perlu(langkah !== null, 'Arah putar harus kiri atau kanan.');
    inst.arah = (((Math.trunc(inst.arah ?? 0) + langkah) % 4) + 4) % 4;
    return `${getMachine(inst.canonical_id)?.nama ?? 'Alat'} diputar ke ${payload.arah}.`;
  }

  if (nama === 'pindah_mesin') {
    const uid = String(payload.uid ?? '');
    const inst = s.machines_owned.find((m: GameState) => m.uid === uid);
    perlu(inst !== undefined, 'Alat tidak ditemukan.');
    perlu(!MESIN_TIDAK_DIPASANG.has(inst.canonical_id), 'Gerobak adalah alat angkut bergerak, tidak dipasang di lahan.');
    if (payload.zona === 'lahan' && (payload.x == null || payload.y == null)) {
      const auto = cariPosisiBebas(s, uid, inst.canonical_id);
      perlu(auto !== null, 'Lahan utama penuh. Simpan atau jual alat lain dahulu.');
      [payload.x, payload.y] = auto;
    }
    const x = Math.round(Number(payload.x));
    const y = Math.round(Number(payload.y));
    perlu(Number.isFinite(x) && Number.isFinite(y), 'Posisi tidak valid.');
    const zona = payload.zona === 'perluasan' || payload.zona === 'lahan' ? payload.zona : diPerluasan(inst) && inst.pos ? 'perluasan' : 'lahan';
    const alasan = zona === 'perluasan' ? cekPosisiPerluasan(s, uid, x, y, jejakMesin(inst.canonical_id)) : cekPosisi(s, uid, inst.canonical_id, x, y);
    perlu(alasan === null, alasan ?? '');
    const pindahZona = zona !== (diPerluasan(inst) && inst.pos ? 'perluasan' : 'lahan');
    inst.slot = null;
    inst.pos = [x, y];
    inst.dipindah_pemain = true;
    delete inst.disimpan;
    if (zona === 'perluasan') inst.zona = 'perluasan';
    else delete inst.zona;
    const nmAlat = getMachine(inst.canonical_id)?.nama ?? 'Alat';
    return pindahZona ? `${nmAlat} dipindahkan ke ${zona === 'perluasan' ? 'Kawasan Pabrik' : 'lahan utama'} (tetap bekerja).` : `${nmAlat} dipindahkan.`;
  }

  if (nama === 'lepas_mesin') {
    const uid = String(payload.uid ?? '');
    const inst = s.machines_owned.find((m: GameState) => m.uid === uid);
    perlu(inst !== undefined, 'Mesin tidak ditemukan.');
    perlu(posisiMesin(inst) !== null, 'Alat ini sudah tersimpan di gudang.');
    inst.slot = null;
    delete inst.pos;
    delete inst.zona;
    inst.disimpan = true;
    return 'Alat diangkat dari lahan dan disimpan di gudang.';
  }

  // ---- Market Selling
  if (nama === 'jual_panen_crop') {
    const cid = String(payload.crop_id ?? 'CR01');
    const crop = getCrop(cid);
    perlu(crop !== null, 'Varietas panen tidak dikenal.');
    const haveG = s.panen_map[cid] ?? 0;
    const qtyG = Math.trunc(Number(payload.gram || haveG));
    perlu(qtyG > 0 && haveG >= qtyG, `Stok panen ${crop.nama} belum mencukupi.`);
    if (s.crop_sell_day !== wibDay) { s.crop_sell_day = wibDay; s.crop_sold_today_g = {}; }
    const soldToday = s.crop_sold_today_g[cid] ?? 0;
    const dailyDemand = Number((crop as Record<string, unknown>).daily_demand_g ?? 5000);
    const remDemand = Math.max(0, dailyDemand - soldToday);
    perlu(remDemand >= qtyG, `Permintaan harian NPC untuk ${crop.nama} tersisa ${remDemand} g hari ini (anti-inflasi).`);
    const baseGc = hargaKarma(s, Math.max(1, Math.floor((crop.gc_per_kg * qtyG) / 1000)));
    let bonusGc = 0;
    if (s.rare_boost && kini < s.rare_boost.expires_at) {
      if (s.rare_boost_day !== wibDay) { s.rare_boost_day = wibDay; s.rare_boost_today_gc = 0; }
      const rawBonus = Math.floor((baseGc * s.rare_boost.pct) / 100);
      bonusGc = Math.min(rawBonus, Math.max(0, cfg.rare_boost_daily_cap_gc - s.rare_boost_today_gc));
      s.rare_boost_today_gc += bonusGc;
    }
    s.panen_map[cid] -= qtyG;
    s.terjual_g += qtyG;
    s.crop_sold_today_g[cid] = soldToday + qtyG;
    const tot = baseGc + bonusGc;
    s.koin += tot;
    s.wallet.earned_gc += baseGc;
    s.wallet.operating_profit_gc += baseGc;
    s.wallet.grant_gc += bonusGc;
    s.stat.koin_jual += tot;
    s.stat.lot_jual_sah += 1;
    catatJualProduksi(s);
    s.pernah_jual = true;
    updateWealthAndMilestones(s, kini);
    return `Menjual ${qtyG} g ${crop.nama} (+${fmtId(baseGc)} GC${bonusGc ? ` + ${fmtId(bonusGc)} GC bonus langka` : ''}).${catatanKarma(s)}`;
  }

  if (nama.startsWith('jual_')) {
    const barang = nama.slice(5);
    if (barang === 'panen' || barang === 'panen_langka') {
      const wantRare = barang === 'panen_langka';
      const cid = Object.entries(s.panen_map as Record<string, number>).find(([k, v]) => v > 0 && Boolean(getCrop(k)?.rare) === wantRare)?.[0];
      if (cid) {
        return aksi(s, { aksi: 'jual_panen_crop', crop_id: cid, gram: Math.min(s.panen_map[cid], getCrop(cid)!.hasil_g) }, kini, cfg);
      }
      perlu((s[barang] ?? 0) >= 1, 'Stok sayur belum tersedia.');
      s[barang] -= 1;
      s.koin += 1200;
      s.wallet.earned_gc += 1200;
      s.wallet.operating_profit_gc += 1200;
      s.stat.koin_jual += 1200;
      s.stat.lot_jual_sah += 1;
      catatJualProduksi(s);
      s.pernah_jual = true;
      return 'Penjualan 1 ikat sayur berhasil (+1.200 GC).';
    }
    // Teh Nining's circular shop buys back the products made at Kang Ujang's kiosk, one piece at a time, at 80% of the
    // reference market price (karma and Mitra Hijau events apply as for other produce)
    if (barang === 'kreasi') {
      const k = String(payload.jenis ?? '');
      const r = KREASI[k];
      perlu(r !== undefined, 'Produk kreasi tidak dikenal.');
      perlu((s.kreasi?.[k] ?? 0) > 0, `${r.nama} tidak ada di gudang. Barang yang terpasang di lahan simpan dulu ke gudang.`);
      const harga = hargaKreasi(s, k, cfg);
      const evPct = Math.trunc(cfg.event_bonus?.harga_jual ?? 0);
      const eventGc = Math.floor((harga * evPct) / 100);
      s.kreasi[k] -= 1;
      s.terjual_g += r.berat_g;
      s.koin += harga + eventGc;
      s.wallet.earned_gc += harga;
      s.wallet.operating_profit_gc += harga;
      s.wallet.grant_gc += eventGc;
      s.stat.koin_jual += harga + eventGc;
      s.stat.lot_jual_sah += 1;
      s.stat.kreasi_terjual = (s.stat.kreasi_terjual ?? 0) + 1;
      catatJualProduksi(s);
      s.pernah_jual = true;
      updateWealthAndMilestones(s, kini);
      return `${r.ik} ${r.nama} dibeli Teh Nining (+${fmtId(harga)} GC${eventGc ? ` + ${fmtId(eventGc)} GC bonus` : ''}). Barang dari sampah kembali dipakai warga: itulah ekonomi sirkular.${eventGc ? ` 🎉 Bonus event Mitra Hijau +${evPct}%.` : ''}${catatanKarma(s)}`;
    }
    perlu(barang in HARGA_PRODUK_REALISTIS, 'Produk pasar tidak dikenal.');
    const [kunci, minG, hargaDasar] = HARGA_PRODUK_REALISTIS[barang];
    let harga = Math.round(hargaDasar * cfg.price_multiplier);
    if (alatAktif(s)['MCH-003']) harga += Math.floor((harga * TIMBANGAN_BONUS_PCT) / 100);
    harga = hargaKarma(s, harga);
    perlu(s[kunci] >= minG, `Perlu minimal ${minG} g untuk menjual ${barang}.`);
    let bonusGc = 0;
    if (s.rare_boost && kini < s.rare_boost.expires_at) {
      if (s.rare_boost_day !== wibDay) { s.rare_boost_day = wibDay; s.rare_boost_today_gc = 0; }
      const rawBonus = Math.floor((harga * s.rare_boost.pct) / 100);
      bonusGc = Math.min(rawBonus, Math.max(0, cfg.rare_boost_daily_cap_gc - s.rare_boost_today_gc));
      s.rare_boost_today_gc += bonusGc;
    }
    const evPct = Math.trunc(cfg.event_bonus?.harga_jual ?? 0);
    const eventGc = Math.floor((harga * evPct) / 100);
    bonusGc += eventGc;
    s[kunci] -= minG;
    s.terjual_g += minG;
    const tot = harga + bonusGc;
    s.koin += tot;
    s.wallet.earned_gc += harga;
    s.wallet.operating_profit_gc += harga;
    s.wallet.grant_gc += bonusGc;
    s.stat.koin_jual += tot;
    s.stat.lot_jual_sah += 1;
    catatJualProduksi(s);
    s.pernah_jual = true;
    updateWealthAndMilestones(s, kini);
    return `Penjualan ${barang === 'bbm' ? '1 L BBM plastik' : `${minG} g ${barang}`} berhasil (+${fmtId(harga)} GC${bonusGc ? ` + ${fmtId(bonusGc)} GC bonus` : ''}).${eventGc ? ` 🎉 Bonus event Mitra Hijau +${evPct}%.` : ''}${catatanKarma(s)}`;
  }

  // ---- Claim GT / PR / Sandbox Top-Up
  if (nama === 'klaim_gt') {
    const gid = String(payload.id ?? '');
    const item = daftarGt(s).find(x => x.id === gid);
    perlu(item !== undefined, 'Misi tier tidak dikenal.');
    perlu(!item.claimed, `Tier ${item.tier} sudah pernah diklaim.`);
    perlu(item.can_claim, `Syarat tier ${item.tier} belum terpenuhi atau tier sebelumnya belum diklaim.`);
    const kavLama = kavlingTerbuka(s);
    s.gt_claimed.push(gid);
    const kavBaru = kavlingTerbuka(s) > kavLama;
    if (kavBaru) pushCelebration(s, 'lahan', `Kavling ${KAVLING[kavlingTerbuka(s) - 1].id} terbuka!`, 'Lahan Perluasan bertambah: padang rumput kosong siap kamu bangun, tata, dan isi alat atau benda.', 3, kini);
    s.tier = item.tier;
    s.tier_idx = Math.trunc(Number(gid.slice(2))) - 1;
    if (item.grant_gc > 0) {
      s.koin += item.grant_gc;
      s.wallet.grant_gc += item.grant_gc;
    }
    const prio = gid === 'GT09' ? 5 : 4;
    pushCelebration(s, gid === 'GT09' ? 'god' : 'tier', `Naik Tier: ${item.tier}`, gid === 'GT09' ? 'Gaia mengakuimu sebagai penjaga tertinggi Bumi.' : item.desc, prio, kini);
    updateWealthAndMilestones(s, kini);
    const hibah = item.grant_gc > 0 ? ` (+${fmtId(item.grant_gc)} GC hibah sekali)` : '';
    return `Selamat! Tier ${item.tier} tercapai${hibah}.${kavBaru ? ' 🏞️ Kavling baru terbuka di Lahan Perluasan!' : ''}`;
  }

  if (nama === 'klaim_pr') {
    const pid = String(payload.id ?? '');
    const item = daftarPr(s).find(x => x.id === pid);
    perlu(item !== undefined, 'Misi tambahan tidak dikenal.');
    perlu(!item.claimed, `Misi ${item.judul} sudah pernah diklaim.`);
    perlu(item.can_claim, `Syarat misi ${item.judul} belum terpenuhi.`);
    s.pr_claimed.push(pid);
    s.koin += item.grant_gc;
    s.wallet.grant_gc += item.grant_gc;
    pushCelebration(s, 'badge', `Lencana: ${item.badge}`, `${item.judul} (+${fmtId(item.grant_gc)} GC)`, 3, kini);
    updateWealthAndMilestones(s, kini);
    return `Misi ${item.judul} selesai! Lencana ${item.badge} terbuka (+${fmtId(item.grant_gc)} GC).`;
  }

  if (nama === 'sandbox_topup') {
    const sku = String(payload.sku ?? '');
    const pkg = SANDBOX_TOPUP_PACKAGES.find(p => p.sku === sku);
    perlu(pkg !== undefined, 'Paket sandbox tidak dikenal.');
    s.koin += pkg.gc;
    s.wallet.topup_sandbox_gc += pkg.gc;
    s.wallet.self_made_provisional = false;
    updateWealthAndMilestones(s, kini);
    return `[SANDBOX LOKAL] +${fmtId(pkg.gc)} GC uji ditambahkan (bukan uang nyata; tidak memberi XP/God/lencana).`;
  }

  throw new Error('Aksi tidak dikenal.');
}

// ---- Meta & Summary ----
function namaItem(s: GameState): Record<string, string> {
  const seed = loadSeed();
  const out: Record<string, string> = {};
  for (const c of seed.crops) out[c.id] = c.nama;
  for (const f of seed.staple_foods) out[f.id] = f.nama;
  for (const m of [...(s.machines_owned ?? []), ...(s.machines_leased ?? [])]) {
    const info = getMachine(m.canonical_id);
    if (info) out[m.canonical_id] = info.nama;
  }
  return out;
}

function infoMesinMilik(s: GameState) {
  const out: Record<string, unknown> = {};
  for (const m of [...(s.machines_owned ?? []), ...(s.machines_leased ?? [])]) {
    const cid = m.canonical_id;
    const info = getMachine(cid);
    if (info && !(cid in out)) {
      out[cid] = {
        nama: info.nama, category: info.category, fungsi: info.fungsi, kapasitas: info.kapasitas,
        area_m2: info.area_m2, f_stage: info.f_stage ?? 1, r: jejakMesin(cid), surya: mesinSurya(cid), efek: efekMesin(cid),
      };
    }
  }
  return out;
}

const MISI_STATIS = new Set(['desc', 'saran', 'progress', 'judul']);
function misiRingkas(daftar: Array<Record<string, unknown>>) {
  return daftar.map(m => {
    const r: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(m)) {
      if (!MISI_STATIS.has(k) && v !== null && v !== undefined) r[k] = v;
    }
    r.nilai = ((m.progress as Array<[string, number, number, string]>) ?? []).map(p => p[1]);
    return r;
  });
}

let _metaStatisCache: Record<string, unknown> | null = null;
export function metaStatis(): Record<string, unknown> {
  if (_metaStatisCache) return _metaStatisCache;
  const contoh = stateAwal();
  const misi: Record<string, unknown> = {};
  for (const m of [...daftarGt(contoh), ...daftarPr(contoh)] as Array<Record<string, unknown>>) {
    misi[String(m.id)] = {
      desc: m.desc, saran: m.saran ?? '', judul: m.judul ?? '',
      labels: ((m.progress as Array<[string, number, number, string]>) ?? []).map(p => [p[0], p[2], p[3]]),
    };
  }
  const infoSampah: Record<string, unknown> = {};
  for (const [j, v] of Object.entries(JENIS_SAMPAH)) {
    infoSampah[j] = {
      label: LABEL_SAMPAH[j],
      simpan: v[0].slice(0, -2),
      komposisi: v[0] === 'campuran_g' ? (j === 'kantong' ? KOMPOSISI_KANTONG : KOMPOSISI_KEMASAN) : null,
    };
  }
  _metaStatisCache = {
    misi_def: misi,
    tata_lahan: TATA_LAHAN,
    yard_slots: YARD_SLOTS,
    mesin_tidak_dipasang: [...MESIN_TIDAK_DIPASANG].sort(),
    label_sampah: LABEL_SAMPAH,
    lambang_papan: [...LAMBANG_PAPAN],
    info_sampah: infoSampah,
    sandbox_packages: SANDBOX_TOPUP_PACKAGES,
    catalog_stats: loadSeed().stats,
    karma_tingkat_semua: KARMA_TINGKAT,
    lencana_tingkat: LENCANA_TINGKAT,
    kavling: KAVLING,
    kawasan_poli: KAWASAN_POLI,
    kawasan_syarat_gc: KAWASAN_SYARAT_GC,
    perluasan_ukuran: [PERLUASAN_W, PERLUASAN_H],
  };
  return _metaStatisCache;
}

export function ringkasanEkstra(s: GameState, kini: number, cfg: RuntimeConfig = DEFAULT_CONFIG) {
  const terpakai = gudangTerpakaiG(s);
  const totalBasis = Math.max(100_000, s.total_masuk_g + s.backlog_tpa_g);
  const rasioLimbah = Math.min(1.0, (s.residu_g + s.backlog_tpa_g) / totalBasis);
  const bhi = Math.max(10, Math.min(100, Math.round(100 - 55 * rasioLimbah)));
  const nodesInfo: Record<string, unknown> = {};
  for (const [kode, tpl] of Object.entries(NODE_TEMPLATE)) {
    const ns = s.nodes[kode].stok;
    const biaya10 = Math.round(tpl.fee_tetap + tpl.jarak_km * tpl.gc_per_km + 10 * tpl.handling_per_kg);
    nodesInfo[kode] = {
      nama: tpl.nama, tersedia_g: FRAKSI.reduce((a, f) => a + (ns[f] ?? 0), 0), kapasitas_g: tpl.kapasitas_g,
      jarak_km: tpl.jarak_km, tarif_10kg: biaya10, kompensasi_per_kg: tpl.kompensasi_per_kg,
      eta_detik: tpl.eta_detik, min_kg: tpl.min_kg, max_kg: tpl.max_kg, stok: ns,
      fee_tetap: tpl.fee_tetap, gc_per_km: tpl.gc_per_km, handling_per_kg: tpl.handling_per_kg,
    };
  }
  const aktif = alatAktif(s);
  const organikBak = Math.min(s.organik_g, BAK_ORGANIK_G * (aktif['MCH-007'] ?? 0));
  const adaTimb = Boolean(aktif['MCH-003']);
  const evPct = Math.trunc(cfg.event_bonus?.harga_jual ?? 0);
  const hargaProd: Record<string, { min_g: number; gc: number }> = {};
  for (const [k, v] of Object.entries(HARGA_PRODUK_REALISTIS)) {
    let h = Math.round(v[2] * cfg.price_multiplier);
    if (adaTimb) h += Math.floor((h * TIMBANGAN_BONUS_PCT) / 100);
    h = hargaKarma(s, h);
    h += Math.floor((h * evPct) / 100);
    hargaProd[k] = { min_g: v[1], gc: h };
  }
  const wibDay = wibDayStr(kini);
  const soldDay: Record<string, number> = s.crop_sell_day === wibDay ? (s.crop_sold_today_g ?? {}) : {};
  const hargaPanen: Record<string, [number, number]> = {};
  for (const [cid, gr] of Object.entries((s.panen_map ?? {}) as Record<string, number>)) {
    if (gr > 0) {
      const crop = getCrop(cid);
      if (crop) {
        const dailyDemand = Number((crop as Record<string, unknown>).daily_demand_g ?? 5000);
        hargaPanen[cid] = [hargaKarma(s, Math.max(1, Math.floor((crop.gc_per_kg * gr) / 1000))), Math.max(0, dailyDemand - (soldDay[cid] ?? 0))];
      }
    }
  }
  return {
    karma_sumber: sumberKarma(s),
    karma_tingkat: tingkatKarma(s),
    kavling_terbuka: kavlingTerbuka(s),
    kawasan_listrik: listrikKawasan(s),
    kawasan_syarat: syaratKawasan(s),
    kawasan_bak: { isi_g: Math.trunc(s.bak_kawasan_g ?? 0), kap_g: BAK_KAWASAN_KAP_G, harian_g: muatanHarian(), truk_kap_g: TRUK_KAP_G, jam_bongkar: TRUK_JAM_BONGKAR, pos: BAK_KAWASAN_POS, parkir: TRUK_PARKIR_POS },
    banjir: (s.hilir ?? []).length >= BANJIR_AMBANG,
    banjir_ambang: BANJIR_AMBANG,
    gudang_terpakai_g: terpakai,
    gudang_bebas_g: Math.max(0, kapGudang(s) - terpakai),
    gudang_kap_g: kapGudang(s),
    organik_bak_g: organikBak,
    kap_pilah_g: kapPilah(s),
    kap_kompos_g: kapKompos(s),
    pencacah: (aktif['MCH-044'] ?? 0) > 0,
    bhi,
    bhi_label: 'Snapshot lokal (simulasi)',
    server_time: kini,
    nodes_info: nodesInfo,
    tr_aktif: activeTrWindow(kini),
    event_aktif: activeDynamicEvent(kini),
    waktu_info: infoWaktu(s, kini),
    gt_missions: misiRingkas(daftarGt(s)),
    pr_missions: misiRingkas(daftarPr(s)),
    gsg: hitungGsg(s),
    chosen_eval: evaluasiChosenProvisional(s),
    pencapaian: daftarPencapaian(s),
    harga_petak: s.petak.length < HARGA_PETAK_REALISTIS.length ? HARGA_PETAK_REALISTIS[s.petak.length] : null,
    petak_berikut_pos: s.petak.length < HARGA_PETAK_REALISTIS.length ? cariPosisiPetak(s, s.petak.length) : null,
    petak_geo: { r: PETAK_R, dy: PETAK_DY },
    crop_langka: loadSeed().crops.filter(c => c.rare).map(c => c.id),
    kreasi: KREASI,
    pirolisis: PIROLISIS,
    pot: { berat_g: POT_BERAT_G, r: POT_R, tumbuh: POT_TUMBUH, hasil: POT_HASIL },
    harga_gudang: s.gudang_upgrade < HARGA_GUDANG_REALISTIS.length ? HARGA_GUDANG_REALISTIS[s.gudang_upgrade] : null,
    harga_produk: hargaProd,
    harga_kreasi: Object.fromEntries(Object.keys(KREASI).map(k => { const h = hargaKreasi(s, k, cfg); return [k, h + Math.floor((h * evPct) / 100)]; })),
    harga_panen: hargaPanen,
    info_mesin: infoMesinMilik(s),
    nama_item: namaItem(s),
    support_urls: {
      support_url: cfg.support_url ?? null,
      donasi: DONASI_MAYAR,
      sponsor_contact_url: cfg.sponsor_contact_url ?? null,
      soundtrack_url: cfg.soundtrack_url ?? null,
    },
    config_version: cfg.version ?? 1,
  };
}
