/**
 * Alun-alun Bersama (shared map + booths + atomic P2P checkout) — 1:1 port of engine/alun.py.
 */
import { getCrop } from './catalog';
import {
  type GameState,
  HARGA_PRODUK_REALISTIS,
  KREASI,
  gudangTerpakaiG,
  kapGudang,
  perlu,
  updateWealthAndMilestones,
} from './gameplay';

export const PRODUK: Record<string, string> = Object.fromEntries(
  Object.entries(HARGA_PRODUK_REALISTIS).map(([k, v]) => [k, v[0]]),
);
export const REF_GC_PER_KG: Record<string, number> = Object.fromEntries(
  Object.entries(HARGA_PRODUK_REALISTIS).map(([k, v]) => [k, (v[2] * 1000) / v[1]]),
);
export const NAMA_PRODUK: Record<string, string> = {
  kompos: 'Kompos',
  pelet: 'Pelet plastik',
  pot: 'Pot daur ulang',
  kertas: 'Kertas terpilah',
  logam: 'Logam & kaca',
};

export const GRAM_MIN = 100;
export const GRAM_MAKS = 25000;
export const HARGA_MAKS = 10_000_000;
export const LAPAK_MAKS = 6;
export const HADIR_DETIK = 15;
export const NAMA_TOKO_MAKS = 24;

function panenId(barang: string): string | null {
  return barang.startsWith('panen:') ? barang.slice(6) : null;
}

function kreasiId(barang: string): string | null {
  const k = barang.startsWith('kreasi:') ? barang.slice(7) : null;
  return k && k in KREASI ? k : null;
}

export function namaBarang(barang: string): string {
  const kid = kreasiId(barang);
  if (kid) return KREASI[kid].nama;
  const cid = panenId(barang);
  if (cid) {
    const c = getCrop(cid);
    return c ? `Sayur ${c.nama}` : 'Hasil panen';
  }
  return NAMA_PRODUK[barang] ?? barang;
}

export function stok(s: GameState, barang: string): number {
  const kid = kreasiId(barang);
  if (kid) return (s.kreasi?.[kid] ?? 0) * KREASI[kid].berat_g;
  const cid = panenId(barang);
  if (cid) return s.panen_map?.[cid] ?? 0;
  const col = PRODUK[barang];
  return col ? Number((s as Record<string, unknown>)[col] ?? 0) : 0;
}

export function ubahStok(s: GameState, barang: string, delta: number): void {
  const kid = kreasiId(barang);
  if (kid) {
    s.kreasi = s.kreasi ?? {};
    s.kreasi[kid] = (s.kreasi[kid] ?? 0) + Math.trunc(delta / KREASI[kid].berat_g);
    return;
  }
  const cid = panenId(barang);
  if (cid) {
    s.panen_map = s.panen_map ?? {};
    s.panen_map[cid] = (s.panen_map[cid] ?? 0) + delta;
    return;
  }
  const col = PRODUK[barang];
  (s as Record<string, unknown>)[col] = Number((s as Record<string, unknown>)[col] ?? 0) + delta;
}

export function barangSah(barang: string): boolean {
  const cid = panenId(barang);
  return (cid !== null && getCrop(cid) !== null) || barang in PRODUK || kreasiId(barang) !== null;
}

export function hargaPasar(barang: string, gram: number): number {
  const kid = kreasiId(barang);
  if (kid) return KREASI[kid].ref * Math.trunc(gram / KREASI[kid].berat_g);
  const cid = panenId(barang);
  let perKg: number;
  if (cid) {
    const crop = getCrop(cid);
    perKg = crop ? crop.gc_per_kg : 4800;
  } else {
    perKg = REF_GC_PER_KG[barang] ?? 0;
  }
  return Math.round((perKg * gram) / 1000);
}

export function cekTawaran(s: GameState, barang: string, gram: number, harga: number): void {
  perlu(barangSah(barang), 'Barang ini tidak bisa dijual di lapak (yang dijual di Pasar tidak boleh).');
  const kid = kreasiId(barang);
  if (kid) {
    const b = KREASI[kid].berat_g;
    perlu(Number.isInteger(gram) && gram >= b && gram % b === 0 && gram / b <= 10, 'Jumlah barang kreasi 1–10 buah.');
  } else {
    perlu(
      Number.isInteger(gram) && gram >= GRAM_MIN && gram <= GRAM_MAKS && gram % 100 === 0,
      'Jumlah harus 100 g – 25 kg (kelipatan 100 g).',
    );
  }
  perlu(
    Number.isInteger(harga) && harga >= 0 && harga <= HARGA_MAKS,
    `Harga 0 (gratis) sampai ${HARGA_MAKS.toLocaleString('id-ID')} GC.`,
  );
  perlu(stok(s, barang) >= gram, `Stok ${namaBarang(barang).toLowerCase()} di gudangmu kurang.`);
}

export function bersihNamaToko(nama: unknown): string {
  const clean = String(nama ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, NAMA_TOKO_MAKS)
    .replace(/[^\x20-\x7E\u00A0-\uFFFF]/g, '')
    .replace(/[<>'"`]/g, '');
  return clean || 'Lapak Hijau';
}

// ---- Booth escrow (5 Dec 2026) ----
// Goods put on display leave the seller's warehouse and are held by the booth: s.lapak_titip[listingId].
// Listings made before this change have no entry and still take the goods from the seller's warehouse at checkout.
type Titipan = { barang: string; gram: number };
function daftarTitip(s: GameState): Record<string, Titipan> {
  if (!s.lapak_titip || typeof s.lapak_titip !== 'object') s.lapak_titip = {};
  return s.lapak_titip as Record<string, Titipan>;
}
export function titipkan(s: GameState, lapakId: number, barang: string, gram: number): void {
  perlu(Number.isInteger(lapakId) && lapakId > 0, 'Gagal memajang barang. Coba lagi.');
  perlu(stok(s, barang) >= gram, `Stok ${namaBarang(barang).toLowerCase()} di gudangmu kurang.`);
  ubahStok(s, barang, -gram);
  daftarTitip(s)[String(lapakId)] = { barang, gram };
}
/** Removes a listing's escrow entry; with `kembalikan` the goods return to the seller's warehouse. */
export function ambilTitipan(s: GameState, lapakId: number, kembalikan: boolean): boolean {
  const t = daftarTitip(s)[String(lapakId)];
  if (!t) return false;
  delete daftarTitip(s)[String(lapakId)];
  if (kembalikan) ubahStok(s, t.barang, t.gram);
  return true;
}
export function jumlahTitipan(s: GameState): number {
  return Object.keys(daftarTitip(s)).length;
}

export function selesaikanTransaksiAlun(
  penjual: GameState,
  pembeli: GameState,
  barang: string,
  gram: number,
  harga: number,
  kini: number,
  lapakId = 0,
): void {
  const dititipkan = lapakId > 0 && Boolean(daftarTitip(penjual)[String(lapakId)]);
  if (!dititipkan) perlu(stok(penjual, barang) >= gram, 'Stok penjual sudah habis; barang ini ditutup.');
  perlu(pembeli.koin >= harga, `Saldo Gaia Coin-mu belum cukup (perlu ${harga.toLocaleString('id-ID')} GC).`);
  perlu(
    kapGudang(pembeli) - gudangTerpakaiG(pembeli) >= gram,
    `Gudangmu tidak cukup: perlu ruang ${gram.toLocaleString('id-ID')} g. Kosongkan atau perluas gudang dulu.`,
  );
  if (dititipkan) ambilTitipan(penjual, lapakId, false);   // goods already left the seller's warehouse
  else ubahStok(penjual, barang, -gram);
  penjual.terjual_g += gram;
  penjual.koin += harga;
  penjual.wallet.p2p_gc = (penjual.wallet.p2p_gc ?? 0) + harga;
  if (harga > 0 && !(pembeli.wallet.self_made_provisional ?? true)) {
    penjual.wallet.self_made_provisional = false;
  }
  penjual.stat.jual_antar_pemain = (penjual.stat.jual_antar_pemain ?? 0) + 1;
  ubahStok(pembeli, barang, gram);
  pembeli.total_masuk_g += gram;
  pembeli.koin -= harga;
  pembeli.wallet.expenses_gc = (pembeli.wallet.expenses_gc ?? 0) + harga;
  pembeli.stat.beli_antar_pemain = (pembeli.stat.beli_antar_pemain ?? 0) + 1;
  updateWealthAndMilestones(penjual, kini);
  updateWealthAndMilestones(pembeli, kini);
}

export function barangMilik(s: GameState) {
  const out: Array<Record<string, unknown>> = Object.entries(PRODUK).map(([k, v]) => ({
    barang: k,
    nama: NAMA_PRODUK[k],
    gram: Number((s as Record<string, unknown>)[v] ?? 0),
  }));
  for (const [cid, g] of Object.entries((s.panen_map ?? {}) as Record<string, number>).sort(([a], [b]) => a.localeCompare(b))) {
    if (g > 0 && getCrop(cid)) {
      out.push({ barang: `panen:${cid}`, nama: namaBarang(`panen:${cid}`), gram: g });
    }
  }
  for (const [kid, n] of Object.entries((s.kreasi ?? {}) as Record<string, number>).sort(([a], [b]) => a.localeCompare(b))) {
    if (n > 0 && kid in KREASI) {
      out.push({
        barang: `kreasi:${kid}`,
        nama: KREASI[kid].nama,
        gram: n * KREASI[kid].berat_g,
        buah: n,
        berat_g: KREASI[kid].berat_g,
      });
    }
  }
  return out;
}

export function profilPublik(s: GameState) {
  const st = s.stat ?? {};
  const pp = (s.public_profile as Record<string, unknown> | undefined) ?? {};
  return {
    nama: s.nama ?? 'Penjaga Bumi',
    kota: s.kota ?? '',
    gender: s.gender ?? 'pria',
    avatar: s.avatar ?? {},
    tier: s.tier ?? 'Awaken',
    poin: s.poin ?? 0,
    papan_lambang: s.papan_lambang ?? 'daun',
    pungut: st.pungut ?? 0,
    tier_naik: (s.gt_claimed ?? []).length,
    misi: (s.pr_claimed ?? []).length,
    quote: pp.opt_in ? String(pp.quote ?? '') : '',
  };
}
