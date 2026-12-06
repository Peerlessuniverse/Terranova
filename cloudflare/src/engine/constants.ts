/**
 * Constants, templates, types, and deterministic helpers for TERRA GRANUMA.
 * 1:1 parity with engine/gameplay.py.
 */

export const BATTERY_CAP_WH: Record<string, number> = {
  'DRE-075': 500,
  'DRE-076': 1000,
  'DRE-077': 5000,
};
export const BATTERY_CAP_MIN_WH = 1000;
export const BATTERY_CAP_MAX_WH = 200_000;
export const MESIN_TIDAK_DIPASANG = new Set(['MCH-002']);

export const FRAKSI = ['organik', 'plastik', 'kertas', 'logam_kaca', 'residu', 'B3'] as const;
export type Fraksi = (typeof FRAKSI)[number];

export const KOTA_SAH = [
  'Bandung', 'Jakarta', 'Surabaya', 'Yogyakarta', 'Semarang', 'Medan', 'Makassar', 'Kota lainnya',
] as const;

export const AVATAR_ALLOW: Record<string, readonly string[]> = {
  baju: ['hijau', 'biru', 'merah', 'kuning', 'ungu', 'coklat', 'oranye', 'toska', 'merah_muda', 'navy', 'abu', 'hitam'],
  kaos: ['krem', 'putih', 'hitam', 'abu', 'merah', 'biru', 'kuning', 'hijau', 'ungu', 'oranye', 'merah_muda', 'toska'],
  sepatu: ['coklat', 'hitam', 'putih', 'abu', 'merah', 'biru', 'navy', 'hijau', 'kuning', 'oranye', 'ungu', 'merah_muda'],
  rambut: ['coklat', 'hitam', 'pirang', 'merah', 'coklat_muda', 'abu', 'putih', 'biru', 'ungu', 'hijau', 'merah_muda', 'oranye'],
  kulit: ['kuning_langsat', 'terang', 'sawo_matang', 'coklat', 'gelap'],
  celana: ['abu_tua', 'hitam', 'navy', 'jeans', 'biru', 'coklat', 'khaki', 'krem', 'hijau_army', 'abu', 'marun', 'putih'],
};

export const LAMBANG_PAPAN = [
  'daun', 'daur_ulang', 'matahari', 'bumi', 'pohon', 'bunga', 'tetes_air', 'angin', 'petir', 'burung', 'ikan', 'hati',
] as const;

export interface NodeTemplate {
  nama: string;
  kapasitas_g: number;
  laju_per_menit_g: number;
  jarak_km: number;
  fee_tetap: number;
  gc_per_km: number;
  handling_per_kg: number;
  kompensasi_per_kg: number;
  eta_detik: number;
  min_kg: number;
  max_kg: number;
  komposisi: Record<Fraksi, number>;
}

export const NODE_TEMPLATE: Record<string, NodeTemplate> = {
  permukiman: {
    nama: 'Permukiman Warga', kapasitas_g: 150_000, laju_per_menit_g: 600, jarak_km: 1.0,
    fee_tetap: 500, gc_per_km: 300, handling_per_kg: 20, kompensasi_per_kg: 150, eta_detik: 30, min_kg: 5, max_kg: 25,
    komposisi: { organik: 50, plastik: 20, kertas: 15, logam_kaca: 5, residu: 5, B3: 5 },
  },
  pasar: {
    nama: 'Pasar Tradisional', kapasitas_g: 150_000, laju_per_menit_g: 700, jarak_km: 2.0,
    fee_tetap: 500, gc_per_km: 300, handling_per_kg: 20, kompensasi_per_kg: 200, eta_detik: 45, min_kg: 5, max_kg: 25,
    komposisi: { organik: 78, plastik: 12, kertas: 5, logam_kaca: 1, residu: 4, B3: 0 },
  },
  sungai: {
    nama: 'Tepi Sungai', kapasitas_g: 100_000, laju_per_menit_g: 250, jarak_km: 0.5,
    fee_tetap: 500, gc_per_km: 300, handling_per_kg: 20, kompensasi_per_kg: 250, eta_detik: 25, min_kg: 2, max_kg: 25,
    komposisi: { organik: 0, plastik: 55, kertas: 0, logam_kaca: 15, residu: 30, B3: 0 },
  },
  sekolah: {
    nama: 'Sekolah & Kantor', kapasitas_g: 120_000, laju_per_menit_g: 400, jarak_km: 3.0,
    fee_tetap: 500, gc_per_km: 300, handling_per_kg: 20, kompensasi_per_kg: 100, eta_detik: 60, min_kg: 5, max_kg: 25,
    komposisi: { organik: 20, plastik: 25, kertas: 45, logam_kaca: 5, residu: 5, B3: 0 },
  },
  restoran: {
    nama: 'Restoran & Kafe', kapasitas_g: 120_000, laju_per_menit_g: 500, jarak_km: 2.0,
    fee_tetap: 500, gc_per_km: 300, handling_per_kg: 20, kompensasi_per_kg: 200, eta_detik: 45, min_kg: 5, max_kg: 25,
    komposisi: { organik: 70, plastik: 15, kertas: 10, logam_kaca: 2, residu: 3, B3: 0 },
  },
};

export const TR_MISSIONS = [
  { id: 'TR01', nama: 'Sisa Pasar Pagi', start_h: 6, end_h: 9, weekend: false, node: 'pasar', min_kg: 10, bonus_gc: 500 },
  { id: 'TR02', nama: 'Restoran Siang', start_h: 11, end_h: 14, weekend: false, node: 'restoran', min_kg: 5, bonus_gc: 500 },
  { id: 'TR03', nama: 'Kardus Toko', start_h: 15, end_h: 18, weekend: false, node: 'sekolah', min_kg: 5, bonus_gc: 500 },
  { id: 'TR04', nama: 'Bersih Tepi Sungai', start_h: 18, end_h: 21, weekend: false, node: 'sungai', min_kg: 2, bonus_gc: 500 },
  { id: 'TR05', nama: 'Kerja Bakti Akhir Pekan', start_h: 8, end_h: 20, weekend: true, node: 'permukiman', min_kg: 10, bonus_gc: 1000 },
];

export const JENIS_SAMPAH: Record<string, [string, number, number]> = {
  botol: ['plastik_g', 300, 700], kaleng: ['logam_kaca_g', 200, 500], kardus: ['kertas_g', 400, 1000],
  organik: ['organik_g', 600, 1500], kaca: ['logam_kaca_g', 400, 900], kantong: ['campuran_g', 1500, 3000],
  baterai: ['b3_g', 80, 200], sterofoam: ['residu_g', 150, 400],
  daun: ['organik_g', 150, 400], ranting: ['organik_g', 250, 700], dahan: ['organik_g', 600, 1200],
  buah: ['organik_g', 300, 700], kemasan: ['campuran_g', 150, 400],
};

export const KOMPOSISI_KANTONG: Record<Fraksi, number> = { organik: 50, plastik: 18, kertas: 10, logam_kaca: 7, residu: 10, B3: 5 };
export const KOMPOSISI_KEMASAN: Record<Fraksi, number> = { organik: 20, plastik: 50, kertas: 10, logam_kaca: 10, residu: 10, B3: 0 };
export const JENIS_UMUM = ['botol', 'kaleng', 'kardus', 'organik', 'kaca', 'kantong', 'baterai', 'sterofoam'] as const;
export const JENIS_SUNGAI = ['botol', 'kaleng', 'kemasan', 'organik'] as const;

export const LABEL_SAMPAH: Record<string, string> = {
  botol: 'Botol PET', kaleng: 'Kaleng', kardus: 'Kardus & kertas', organik: 'Sisa organik',
  kaca: 'Botol kaca', kantong: 'Kantong sampah campur', baterai: 'Baterai bekas (B3)',
  sterofoam: 'Sterofoam', daun: 'Daun kering', ranting: 'Ranting patah', dahan: 'Dahan patah',
  buah: 'Buah busuk', kemasan: 'Kemasan campur terapung',
};

export const TITIK_DALAM: [number, number][] = [
  [520, 470], [735, 445], [880, 475], [925, 425], [895, 372], [560, 430], [1000, 505], [860, 548], [940, 482],
];
export const TITIK_LUAR: [number, number][] = [
  [300, 250], [480, 170], [620, 120], [1150, 110], [1300, 230], [200, 150], [1440, 330],
  [150, 470], [260, 420], [120, 560], [300, 540], [1620, 330], [1380, 620],
  [480, 582], [620, 592], [1050, 612], [1200, 622], [1330, 642],
  [150, 735], [450, 765], [700, 800], [1000, 835], [1250, 860], [1500, 880],
];
export const TITIK_SUNGAI = new Set(['150,735', '450,765', '700,800', '1000,835', '1250,860', '1500,880']);
export const TITIK_POHON: [number, number][] = [
  [190, 150], [440, 195], [465, 255], [280, 345], [140, 482],
  [700, 140], [1195, 152], [1560, 125], [1440, 270], [1630, 600],
];

export const SAMPAH_SLOT_DETIK = 90;
export const SAMPAH_MAKS_LUAR = 16;
export const POHON_SLOT_DETIK = 60;
export const POHON_MAKS = 6;
export const JALAN_SLOT_DETIK = 40;
export const JALAN_MAKS = 5;
export const SUNGAI_SLOT_DETIK = 75;
export const SUNGAI_MAKS = 4;
export const SUNGAI_LINTAS_DETIK = 90;
export const HILIR_MAKS = 8;
export const BANJIR_AMBANG = 4;

export const KENDARAAN: Record<string, [string, readonly string[]]> = {
  pikap: ['RL', ['organik', 'organik', 'kardus']],
  truk: ['RL', ['kardus', 'kantong', 'sterofoam']],
  motor: ['RL', ['botol', 'kaleng', 'kantong']],
  sepeda: ['RL', ['botol', 'kardus']],
  becak: ['RL', ['kardus', 'organik', 'sterofoam']],
  delman: ['RL', ['organik', 'daun']],
};

export const YARD_SLOTS = [
  { id: 'S1', label: 'Slot Komposter Kiri', x: 690, y: 400 },
  { id: 'S2', label: 'Slot Alat Tengah', x: 885, y: 455 },
  { id: 'S3', label: 'Slot Energi Kanan', x: 1275, y: 575 },
  { id: 'S4', label: 'Slot Biogas Belakang', x: 1185, y: 190 },
  { id: 'S5', label: 'Slot Surya Atap', x: 895, y: 150 },
  { id: 'S6', label: 'Slot Ekspansi Timur', x: 1470, y: 300 },
];

export const TATA_LAHAN = {
  lahan: [
    [140, 300], [420, 200], [700, 110], [1080, 110], [1420, 250], [1650, 320],
    [1650, Math.round(611 + 0.0962 * 1650 - 75)], [140, Math.round(611 + 0.0962 * 140 - 75)],
  ] as [number, number][],
  larangan: [
    [755, 120, 1045, 350], [500, 210, 760, 410], [580, 430, 722, 526], [665, 520, 745, 594],
    [765, 380, 925, 600], [950, 300, 1390, 470], [335, 280, 390, 600], [1395, 455, 1440, 690],
  ] as [number, number, number, number][],
  pohon: [
    [190, 150, 40], [440, 195, 40], [465, 255, 40], [280, 345, 40], [140, 482, 40],
    [700, 140, 40], [1195, 152, 40], [1560, 125, 40], [1440, 270, 40], [1630, 600, 40],
  ] as [number, number, number][],
  pagar: [] as [number, number][],
  atap: [800, 95, 1010, 180] as [number, number, number, number],
};

export const POS_PUSAT: [number, number] = [900, 430];
export const PETAK_POS_AWAL: [number, number][] = [[1490, 440], [1600, 520], [1490, 612]];
export const PETAK_R = 70;
export const PETAK_DY = 45;

export interface KreasiDef {
  nama: string;
  ik: string;
  bahan: Record<string, number>;
  jasa: number;
  ref: number;
  r: number;
  info: string;
  berat_g: number;
}

export const KREASI: Record<string, KreasiDef> = {
  kursi_plastik: { nama: 'Kursi Plastik Daur Ulang', ik: '🪑', bahan: { plastik_g: 5000 }, jasa: 15000, ref: 95000, r: 22, info: 'Plastik terpilah dicacah, dilelehkan, lalu dicetak menjadi kursi kokoh.', berat_g: 5000 },
  meja_ban: { nama: 'Meja Taman Ban Bekas', ik: '🛞', bahan: { residu_g: 4000, logam_kaca_g: 1000 }, jasa: 20000, ref: 120000, r: 30, info: 'Ban bekas (karet dari fraksi residu) disusun, diberi rangka logam dan alas, jadi meja taman.', berat_g: 5000 },
  bangku_kardus: { nama: 'Bangku Kardus Padat', ik: '📦', bahan: { kertas_g: 4000 }, jasa: 8000, ref: 45000, r: 22, info: 'Kardus dilipat berlapis dan dipres sampai padat, kuat untuk diduduki.', berat_g: 4000 },
  rak_logam: { nama: 'Rak Tanaman Logam', ik: '🗄️', bahan: { logam_kaca_g: 3000 }, jasa: 10000, ref: 70000, r: 24, info: 'Kaleng dan besi bekas dipotong, dilas, dan dicat menjadi rak tanaman bertingkat.', berat_g: 3000 },
  lampu_botol: { nama: 'Lampu Taman Botol Kaca', ik: '💡', bahan: { logam_kaca_g: 1000, plastik_g: 500 }, jasa: 6000, ref: 30000, r: 14, info: 'Botol kaca bekas jadi kap lampu taman, tutupnya dari plastik daur ulang.', berat_g: 1500 },
  paving: { nama: 'Paving Block Plastik-Residu', ik: '🧱', bahan: { residu_g: 2000, plastik_g: 1000 }, jasa: 8000, ref: 40000, r: 26, info: 'Residu non-B3 dikunci dalam lelehan plastik lalu dicetak menjadi paving: bahan bangunan yang aman.', berat_g: 3000 },
  batako: { nama: 'Batako Residu Aman', ik: '🧱', bahan: { residu_g: 3000 }, jasa: 6000, ref: 30000, r: 22, info: 'Residu halus non-B3 dicampur semen dan dipadatkan menjadi batako. Residu tidak lagi ke TPA.', berat_g: 3000 },
};

// Plastic-to-fuel (pyrolysis) at Kang Ujang's kiosk: 5 kg clean PP/PE/PS -> ~3.5 L oil (≈70%), ~0.5 kg char (to residue);
// the rest is gas that is burned to heat the reactor. Sold per litre; the plastic processed counts toward Gaia's estate path.
export const PIROLISIS = { batch_plastik_g: 5_000, hasil_ml: 3_500, arang_g: 500, jasa: 7_000, maks_batch: 10, gram_per_ml: 0.78 };
export const KAWASAN_SYARAT_BBM_G = 100_000;

export const POT_BERAT_G = 850;
export const POT_R = 14;
export const POT_TUMBUH = 0.6;
export const POT_HASIL = 0.5;
export const AKSI_BENDA = new Set(['buat_kreasi', 'pasang_benda', 'pindah_benda', 'simpan_benda', 'tanam_pot', 'panen_pot', 'ambil_bak', 'pirolisis']);

export const PILAH_DASAR_G = 5_000;
export const PILAH_PER_MEJA_G = 5_000;
export const PILAH_MAKS_G = 25_000;
export const KOMPOS_BATCH_G: Record<string, number> = { 'MCH-021': 2_000, 'MCH-022': 4_000, 'MCH-023': 3_000, 'MCH-024': 10_000 };
export const RAK_GUDANG_G = 100_000;
export const BAK_ORGANIK_G = 100_000;
export const TONG_RESIDU_PCT = 25;
export const TONG_MAKS = 2;
export const TIMBANGAN_BONUS_PCT = 5;
export const PENCACAH_BATCH_G = 3_000;
export const PENCACAH_HASIL = 900;

export const HARGA_PRODUK_REALISTIS: Record<string, [string, number, number]> = {
  kompos: ['kompos_g', 1000, 3500],
  pelet: ['pelet_g', 850, 9500],
  pot: ['pot_g', 850, 14000],
  kertas: ['kertas_g', 1000, 2400],
  logam: ['logam_kaca_g', 1000, 6500],
  bbm: ['bbm_ml', 1000, 9000],
};

export const HARGA_PETAK_REALISTIS = [150_000, 300_000, 500_000];
export const HARGA_GUDANG_REALISTIS = [350_000, 750_000];
export const GUDANG_AWAL_G = 100_000;
export const GUDANG_TAMBAH_G = 100_000; // tiap tahap perluasan gudang +100 kg (sebelumnya +250 kg)

export const SANDBOX_TOPUP_PACKAGES = [
  { sku: 'TOPUP_STARTER', nama: 'Starter (Sandbox)', gc: 1_000_000, idr: 10_000 },
  { sku: 'TOPUP_EXPLORER', nama: 'Explorer (Sandbox)', gc: 2_500_000, idr: 25_000 },
  { sku: 'TOPUP_RECYCLER', nama: 'Recycler (Sandbox)', gc: 5_000_000, idr: 50_000 },
  { sku: 'TOPUP_GUARDIAN', nama: 'Guardian (Sandbox)', gc: 10_000_000, idr: 100_000 },
  { sku: 'TOPUP_INDUSTRIALIST', nama: 'Industrialist (Sandbox)', gc: 25_000_000, idr: 250_000 },
  { sku: 'TOPUP_CIVILIZATION', nama: 'Civilization (Sandbox)', gc: 50_000_000, idr: 500_000 },
];

export const EARNED_MILESTONES = [1_000_000, 10_000_000, 100_000_000, 1_000_000_000, 10_000_000_000];

export const DONASI_MAYAR = [
  { idr: 10_000, url: 'https://sampahku.myr.id/plink/Donasi-Terra-Nova-Granuma-Rp10k' },
  { idr: 25_000, url: 'https://sampahku.myr.id/plink/Donasi-Terra-Nova-Granuma-Rp25k' },
  { idr: 50_000, url: 'https://sampahku.myr.id/plink/Donasi-Terra-Nova-Granuma-Rp50000' },
  { idr: 100_000, url: 'https://sampahku.myr.id/plink/Donasi-Terra-Nova-Granuma-100k' },
];

export interface RuntimeConfig {
  version: number;
  starter_gc: number;
  stress_starter_gc: number;
  pickup_reward_gc: number;
  pickup_daily_cap_gc: number;
  rare_boost_daily_cap_gc: number;
  price_multiplier: number;
  support_url: string | null;
  sponsor_contact_url: string | null;
  soundtrack_url: string | null;
  event_bonus?: Record<string, number>;
}

export const DEFAULT_CONFIG: RuntimeConfig = {
  version: 1,
  starter_gc: 1_000_000,
  stress_starter_gc: 100_000,
  pickup_reward_gc: 100,
  pickup_daily_cap_gc: 2000,
  rare_boost_daily_cap_gc: 5000,
  price_multiplier: 1.0,
  support_url: null,
  sponsor_contact_url: null,
  soundtrack_url: null,
};

export const SURYA_TERBIT_JAM = 6.0;
export const SURYA_TERBENAM_JAM = 18.0;
export const SURYA_PUNCAK = 0.65;
export const DRES_WATT: Record<string, [number, string]> = {
  'DRE-001': [50, 'surya'],
  'DRE-002': [150, 'surya'],
  'DRE-003': [500, 'surya'],
  'DRE-004': [1000, 'surya'],
  'DRE-005': [3000, 'surya'],
  'DRE-030': [100, 'hidro'],
};
export const DRES_MAKS_W = 100_000;

export const VIT_LELAH = 20;
export const VIT_PULIH_DETIK = 180;
export const VIT_PULIH_MAKS = 50;
export const B3_JEMPUT_MIN_G = 5_000;
export const B3_DATANG_DETIK = 25;
export const B3_PULANG_DETIK = 25;
export const SESI_JEDA_DETIK = 600;
export const SESI_RAMAI_MENIT = 30;
export const SESI_SEPI_MENIT = 60;
export const SESI_FAKTOR_MIN = 0.35;
export const KARMA_PER_JAM = { banjir: 6.0, hilir: 0.8, lahan: 0.3 };
export const KARMA_LAHAN_BATAS = 10;
export const KARMA_TURUN = { pungut: 0.05, pungut_hilir: 0.3, pungut_sungai: 0.1, pilah: 0.05, olah: 0.1, serah_b3: 1.0 };
export const KARMA_GOD_MAKS = 25;

// v13: karma terasa — tiap tingkat mengubah harga jual hasil kerja & laju pulih tenaga (dan tampilan dunia di klien)
export const KARMA_TINGKAT = [
  { id: 'lestari', nama: 'Lestari', min: 0, harga_pct: 5, pulih_detik: 150, warna: '#4fbf6a', ik: '🌿', desk: 'Bumi berterima kasih: udara jernih, warga ramah.' },
  { id: 'seimbang', nama: 'Seimbang', min: 10, harga_pct: 0, pulih_detik: 180, warna: '#9bc53d', ik: '🍃', desk: 'Keadaan normal. Jaga terus agar tetap bersih.' },
  { id: 'waspada', nama: 'Waspada', min: 25, harga_pct: -5, pulih_detik: 210, warna: '#e0b030', ik: '🌫️', desk: 'Kabut tipis mulai terlihat; pembeli menawar lebih rendah.' },
  { id: 'tercemar', nama: 'Tercemar', min: 50, harga_pct: -15, pulih_detik: 270, warna: '#e07a30', ik: '😷', desk: 'Udara kotor, tanaman layu, warga mengeluh. Harga jual turun.' },
  { id: 'kritis', nama: 'Kritis', min: 75, harga_pct: -30, pulih_detik: 360, warna: '#d9443a', ik: '☠️', desk: 'Bumi sakit. Harga jual anjlok dan tenaga sangat lambat pulih.' },
] as const;

// v13: lencana bertingkat Perunggu → Perak → Emas → Platina (hadiah GC hibah sekali per tingkat)
export const LENCANA_TINGKAT = [
  { id: 1, nama: 'Perunggu', warna: '#c4834a', hadiah_gc: 0 },
  { id: 2, nama: 'Perak', warna: '#b9c3cc', hadiah_gc: 2_000 },
  { id: 3, nama: 'Emas', warna: '#f2c230', hadiah_gc: 7_500 },
  { id: 4, nama: 'Platina', warna: '#8fe3e8', hadiah_gc: 25_000 },
] as const;

// v13: Lahan Perluasan — padang rumput kosong (adegan terpisah 1600×900); satu kavling terbuka per kenaikan tier
export const PERLUASAN_W = 1600;
export const PERLUASAN_H = 900;
export const KAVLING: Array<{ id: string; x0: number; y0: number; x1: number; y1: number; tier: string }> = [
  { id: 'K1', x0: 95, y0: 250, x1: 425, y1: 460, tier: 'Seeker' },
  { id: 'K2', x0: 465, y0: 250, x1: 795, y1: 460, tier: 'Sorter' },
  { id: 'K3', x0: 835, y0: 250, x1: 1165, y1: 460, tier: 'Recycler' },
  { id: 'K4', x0: 1205, y0: 250, x1: 1535, y1: 460, tier: 'Guardian' },
  { id: 'K5', x0: 95, y0: 560, x1: 425, y1: 770, tier: 'Ascendant' },
  { id: 'K6', x0: 465, y0: 560, x1: 795, y1: 770, tier: 'Titan' },
  { id: 'K7', x0: 835, y0: 560, x1: 1165, y1: 770, tier: 'Archon' },
  { id: 'K8', x0: 1205, y0: 560, x1: 1535, y1: 770, tier: 'God' },
];

// 6 Dec 2026: Lahan Perluasan is ONE walled build plot inside an industrial-estate neighbourhood (art kawasan_iso.webp drawn
// over the 1600×900 scene). KAVLING above only describes the old layout, to move things players had already built.
export const KAWASAN_POLI: Array<[number, number]> = [[810, 160], [1322, 430], [808, 700], [306, 431]];   // inside the wall: top, right, bottom, left
export const KAWASAN_RUMAH = 11;          // houses around the estate
export const KAWASAN_SYARAT_GC = 10_000_000;   // the estate opens once the wallet touches 10 million GC (stays open)
export const KAWASAN_KARMA_MAKS = 20;     // candidates must keep karma below this...
export const KAWASAN_HARI_JAGA = 30;      // ...for this many game days of play, while the main yard keeps running
export const KAWASAN_KW_PER_RUMAH = 1;    // one village house ≈ 900–1300 VA
// Estate garbage truck (only after the estate opens): collects household bags each game morning, unloads at 07:30 into the bay
export const TRUK_KAP_G = 1_000_000;           // truck capacity: 1 ton
export const BAK_KAWASAN_KAP_G = 1_000_000;    // holding bay inside the estate: 1 ton
export const SAMPAH_RUMAH_G = 10_000;          // ~10 kg per house per day
export const TRUK_JAM_BONGKAR = 7.5;           // game hour the load lands in the bay
export const BAK_KAWASAN_POS: [number, number] = [700, 445];   // world coords inside the wall, near the gate
export const TRUK_PARKIR_POS: [number, number] = [590, 400];   // where the truck waits until the next morning
export const SAMPAH_RUMAH_FRAKSI: Record<string, number> = { organik: 0.55, plastik: 0.17, kertas: 0.12, logam_kaca: 0.05, residu: 0.1, B3: 0.01 };
// Electricity from waste: generator canonical_id -> [kW, units that must also stand in the estate to feed it (any one)].
const DIGESTER = ['WTE-002', 'WTE-003', 'WTE-009', 'WTE-010'];
const TUNGKU = ['WTE-029', 'WTE-031', 'WTE-032', 'WTE-033', 'WTE-034', 'WTE-035'];
const GASIFIER = ['WTE-044', 'WTE-045'];
export const PEMBANGKIT_SAMPAH: Record<string, [number, string[]]> = {
  'WTE-015': [1, DIGESTER], 'WTE-016': [5, DIGESTER], 'MCH-123': [50, DIGESTER], 'WTE-018': [250, DIGESTER],
  'WTE-019': [1000, DIGESTER], 'WTE-052': [100, DIGESTER],
  'WTE-037': [100, TUNGKU], 'WTE-040': [100, TUNGKU], 'WTE-038': [1000, TUNGKU], 'WTE-039': [10000, TUNGKU],
  'WTE-047': [100, GASIFIER], 'WTE-051': [500, ['WTE-050']], 'MCH-126': [100, []],
};
export const SYARAT_KELOMPOK: Array<[string[], string]> = [[DIGESTER, 'digester biogas'], [TUNGKU, 'tungku/insinerator WtE'], [GASIFIER, 'gasifier'], [['WTE-050'], 'landfill gas collection']];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type GameState = Record<string, any>;

export function roadY(x: number): number {
  return 611 + 0.0962 * x;
}

export function fmtId(n: number): string {
  return Math.trunc(n).toLocaleString('en-US').replace(/,/g, '.');
}

export function wibDate(tsSec: number): Date {
  return new Date((tsSec + 7 * 3600) * 1000);
}

export function wibDayStr(tsSec: number): string {
  const d = wibDate(tsSec);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function utcDayStr(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function wibWeekStr(tsSec: number): string {
  const d = wibDate(tsSec);
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((d.getTime() - jan1) / 86400000);
  const w = Math.floor((dayOfYear + 7 - ((d.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}

export class SeededRng {
  private s: number;
  constructor(seedStr: string) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    this.s = h || 1;
  }
  random(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  randint(lo: number, hi: number): number {
    return lo + Math.floor(this.random() * (hi - lo + 1));
  }
  choice<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.random() * arr.length)];
  }
  sample<T>(arr: readonly T[], k: number): T[] {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, k);
  }
  weightedChoice<T>(arr: readonly T[], weights: readonly number[]): T {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.random() * total;
    for (let i = 0; i < arr.length; i++) {
      r -= weights[i];
      if (r <= 0) return arr[i];
    }
    return arr[arr.length - 1];
  }
}
