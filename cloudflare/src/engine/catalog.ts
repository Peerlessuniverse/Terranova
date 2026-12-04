/**
 * Canonical catalog loader, alias resolver, paginated search, and quote engine.
 * 1:1 port of engine/catalog.py for Cloudflare Workers.
 */
import rawSeed from '../data/catalog_seed.json';

export interface MaterialItem {
  id: string;
  nama: string;
  category: string;
  kind: string;
  unit: string;
  bank_gc: number;
  pengepul_gc: number;
  bandar_gc: number;
  output_id: string | null;
  yield_pct: number;
  hazardous: boolean;
  tradable: boolean;
  disposal_fee: number;
}

export interface MachineItem {
  id: string;
  canonical_id: string;
  is_alias: boolean;
  nama: string;
  category: string;
  domain: string;
  f_stage: number;
  harga_gc: number;
  kapasitas: string;
  opex: number;
  area_m2: number;
  fungsi: string;
  status: string;
  validated_recipe: boolean;
}

export interface CropItem {
  id: string;
  nama: string;
  group: string;
  benih_gc: number;
  tumbuh_detik: number;
  hasil_g: number;
  gc_per_kg: number;
  vitality_restore?: number;
  rare?: boolean;
  [k: string]: unknown;
}

export interface FoodItem {
  id: string;
  nama: string;
  group: string;
  unit: string;
  harga_gc: number;
  vitality_restore: number;
  [k: string]: unknown;
}

export interface CatalogSeed {
  version: string;
  stats: Record<string, number>;
  materials: MaterialItem[];
  outputs: MaterialItem[];
  machines: MachineItem[];
  machine_aliases: Record<string, string>;
  crops: CropItem[];
  staple_foods: FoodItem[];
  _matById: Map<string, MaterialItem>;
  _mchById: Map<string, MachineItem>;
  _cropById: Map<string, CropItem>;
  _foodById: Map<string, FoodItem>;
}

let _cache: CatalogSeed | null = null;

export function loadSeed(): CatalogSeed {
  if (!_cache) {
    const raw = rawSeed as unknown as Omit<CatalogSeed, '_matById' | '_mchById' | '_cropById' | '_foodById'>;
    const _matById = new Map<string, MaterialItem>();
    for (const m of [...raw.materials, ...raw.outputs]) _matById.set(m.id, m);
    const _mchById = new Map<string, MachineItem>();
    for (const m of raw.machines) _mchById.set(m.id, m);
    const _cropById = new Map<string, CropItem>();
    for (const c of raw.crops) _cropById.set(c.id, c);
    const _foodById = new Map<string, FoodItem>();
    for (const f of raw.staple_foods) _foodById.set(f.id, f);
    _cache = { ...raw, _matById, _mchById, _cropById, _foodById };
  }
  return _cache;
}

export function resolveMachineId(mid: string): string {
  const seed = loadSeed();
  return seed.machine_aliases[mid] ?? mid;
}

export function getMachine(mid: string): MachineItem | null {
  const seed = loadSeed();
  const cid = resolveMachineId(mid);
  return seed._mchById.get(cid) ?? null;
}

export function getMaterial(mid: string): MaterialItem | null {
  return loadSeed()._matById.get(mid) ?? null;
}

export function getCrop(cid: string): CropItem | null {
  return loadSeed()._cropById.get(cid) ?? null;
}

export function getFood(fid: string): FoodItem | null {
  return loadSeed()._foodById.get(fid) ?? null;
}

export function queryCatalog(opts: {
  kind?: string;
  category?: string;
  search?: string;
  page?: number | string;
  per_page?: number | string;
  only_active?: boolean;
}) {
  const seed = loadSeed();
  const kind = opts.kind || 'all';
  const q = (opts.search || '').trim().toLowerCase();
  const cat = (opts.category || '').trim().toLowerCase();
  const cats = cat.includes('|') ? cat.split('|').filter(Boolean) : null;
  const perPage = Math.max(1, Math.min(48, Math.trunc(Number(opts.per_page) || 24)));
  let page = Math.max(1, Math.trunc(Number(opts.page) || 1));
  const onlyActive = Boolean(opts.only_active);

  const items: Record<string, unknown>[] = [];
  if (kind === 'all' || kind === 'material' || kind === 'materials') {
    for (const m of [...seed.materials, ...seed.outputs]) {
      if (cat && m.category.toLowerCase() !== cat && m.kind.toLowerCase() !== cat) continue;
      if (onlyActive && !m.tradable) continue;
      if (q && !m.id.toLowerCase().includes(q) && !m.nama.toLowerCase().includes(q)) continue;
      items.push({
        catalog_kind: 'material',
        id: m.id,
        nama: m.nama,
        category: m.category,
        subkind: m.kind,
        unit: m.unit,
        bank_gc: m.bank_gc,
        pengepul_gc: m.pengepul_gc,
        bandar_gc: m.bandar_gc,
        output_id: m.output_id,
        yield_pct: m.yield_pct,
        hazardous: m.hazardous,
        tradable: m.tradable,
        disposal_fee: m.disposal_fee,
        status: m.hazardous ? 'hazardous_licensed' : m.tradable ? 'active' : 'reference_only',
      });
    }
  }
  if (kind === 'all' || kind === 'machine' || kind === 'machines') {
    for (const m of seed.machines) {
      if (cats !== null) {
        if (!cats.some(c => m.category.toLowerCase().includes(c))) continue;
      } else if (cat && !m.category.toLowerCase().includes(cat) && cat !== m.domain) {
        continue;
      }
      if (onlyActive && m.harga_gc <= 0) continue;
      if (
        q &&
        !m.id.toLowerCase().includes(q) &&
        !m.canonical_id.toLowerCase().includes(q) &&
        !m.nama.toLowerCase().includes(q) &&
        !m.fungsi.toLowerCase().includes(q)
      ) {
        continue;
      }
      items.push({
        catalog_kind: 'machine',
        id: m.id,
        canonical_id: m.canonical_id,
        is_alias: m.is_alias,
        nama: m.nama,
        category: m.category,
        domain: m.domain,
        f_stage: m.f_stage,
        harga_gc: m.harga_gc,
        kapasitas: m.kapasitas,
        opex: m.opex,
        area_m2: m.area_m2,
        fungsi: m.fungsi,
        status: m.status,
        validated_recipe: m.validated_recipe,
      });
    }
  }
  if (kind === 'all' || kind === 'crop' || kind === 'crops') {
    for (const c of seed.crops) {
      if (cat && !['tani', 'benih', 'kebun', c.group].includes(cat)) continue;
      if (q && !c.id.toLowerCase().includes(q) && !c.nama.toLowerCase().includes(q)) continue;
      items.push({ catalog_kind: 'crop', ...c, status: 'active' });
    }
  }
  if (kind === 'all' || kind === 'food' || kind === 'foods') {
    for (const f of seed.staple_foods) {
      if (cat && !['sehat', 'pangan', f.group].includes(cat)) continue;
      if (q && !f.id.toLowerCase().includes(q) && !f.nama.toLowerCase().includes(q)) continue;
      items.push({ catalog_kind: 'food', ...f, status: 'active' });
    }
  }

  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / perPage));
  page = Math.min(page, pages);
  const start = (page - 1) * perPage;
  return {
    version: seed.version,
    stats: seed.stats,
    page,
    per_page: perPage,
    total,
    pages,
    items: items.slice(start, start + perPage),
  };
}

export function makeQuote(
  itemKind: string,
  itemId: string,
  side: string,
  qtyIn: number | string,
  kiniIn?: number,
  priceMult = 1.0,
) {
  const kini = kiniIn ?? Date.now() / 1000;
  const seed = loadSeed();
  if (typeof itemId !== 'string') throw new Error('ID item tidak valid.');
  const qty = Math.trunc(Number(qtyIn));
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('Jumlah transaksi harus positif.');

  if (itemKind === 'material') {
    const m = getMaterial(itemId);
    if (!m) throw new Error(`Material ${itemId} tidak ditemukan di katalog.`);
    if (m.hazardous) throw new Error(`${m.nama} adalah limbah B3/khusus; tidak diperdagangkan bebas di pasar NPC.`);
    let unitPrice: number;
    let totalGc: number;
    let feeGc: number;
    let netGc: number;
    if (side === 'sell') {
      unitPrice = Math.max(0, Math.round(m.pengepul_gc * priceMult));
      if (unitPrice <= 0) throw new Error(`${m.nama} tidak memiliki harga jual positif (gunakan jalur disposal/olah).`);
      totalGc = m.unit === 'kg' ? Math.floor((unitPrice * qty) / 1000) : unitPrice * qty;
      feeGc = Math.max(0, Math.round(totalGc * 0.02));
      netGc = Math.max(0, totalGc - feeGc);
    } else {
      unitPrice = Math.max(0, Math.round(m.bandar_gc * 1.15 * priceMult));
      if (unitPrice <= 0) throw new Error(`${m.nama} tidak tersedia untuk dibeli.`);
      totalGc = m.unit === 'kg' ? Math.floor((unitPrice * qty) / 1000) : unitPrice * qty;
      feeGc = Math.max(0, Math.round(totalGc * 0.02));
      netGc = totalGc + feeGc;
    }
    return {
      version: seed.version,
      kind: 'material',
      id: m.id,
      nama: m.nama,
      side,
      qty,
      unit: m.unit === 'kg' ? 'g' : m.unit,
      unit_price_gc: unitPrice,
      gross_gc: totalGc,
      fee_gc: feeGc,
      net_gc: netGc,
      expires_at: Math.round((kini + 120) * 10) / 10,
    };
  }

  if (itemKind === 'machine') {
    const cid = resolveMachineId(itemId);
    const m = getMachine(cid);
    if (!m) throw new Error(`Mesin ${itemId} tidak ditemukan di katalog.`);
    if (m.harga_gc <= 0 && (side === 'buy' || side === 'rent')) {
      throw new Error(`${m.nama} adalah aset starter/referensi, bukan item jual-beli.`);
    }
    let netGc: number;
    let feeGc = 0;
    if (side === 'buy') {
      netGc = Math.round(m.harga_gc * priceMult);
    } else if (side === 'rent') {
      netGc = Math.max(15000, Math.round(m.harga_gc * 0.04 * priceMult));
    } else if (side === 'sell_used') {
      const gross = Math.round(m.harga_gc * 0.6 * priceMult);
      feeGc = Math.round(gross * 0.05);
      netGc = Math.max(0, gross - feeGc);
    } else {
      throw new Error('Jenis transaksi mesin tidak valid.');
    }
    return {
      version: seed.version,
      kind: 'machine',
      id: cid,
      requested_id: itemId,
      nama: m.nama,
      side,
      qty: 1,
      unit: 'unit',
      unit_price_gc: m.harga_gc,
      gross_gc: side === 'sell_used' ? netGc + feeGc : netGc,
      fee_gc: feeGc,
      net_gc: netGc,
      expires_at: Math.round((kini + 120) * 10) / 10,
    };
  }

  if (itemKind === 'crop_seed') {
    const c = getCrop(itemId);
    if (!c) throw new Error('Benih tanaman tidak dikenal.');
    const netGc = Math.round(c.benih_gc * qty * priceMult);
    return {
      version: seed.version,
      kind: 'crop_seed',
      id: c.id,
      nama: `Benih ${c.nama}`,
      side: 'buy',
      qty,
      unit: 'benih',
      unit_price_gc: c.benih_gc,
      gross_gc: netGc,
      fee_gc: 0,
      net_gc: netGc,
      expires_at: Math.round((kini + 120) * 10) / 10,
    };
  }

  if (itemKind === 'food') {
    const f = getFood(itemId);
    if (!f) throw new Error('Bahan pangan tidak dikenal.');
    const netGc = Math.round(f.harga_gc * qty * priceMult);
    return {
      version: seed.version,
      kind: 'food',
      id: f.id,
      nama: f.nama,
      side: 'buy',
      qty,
      unit: f.unit,
      unit_price_gc: f.harga_gc,
      gross_gc: netGc,
      fee_gc: 0,
      net_gc: netGc,
      expires_at: Math.round((kini + 120) * 10) / 10,
    };
  }

  throw new Error('Kategori quote tidak dikenal.');
}
