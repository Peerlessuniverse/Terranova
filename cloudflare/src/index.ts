/**
 * TERRA GRANUMA — Cloudflare Workers Entrypoint (1:1 API parity with server.py).
 * Uses D1 for SQLite persistence and Workers Static Assets for CDN media delivery.
 */
import {
  EMAIL_RE,
  USERNAME_RE,
  akunDariRequest,
  buatSesi,
  cekRateLimit,
  cekSandi,
  clearCookieHeader,
  clientIp,
  hashSandi,
  hashToken,
  isAdmin,
  parseCookie,
  randomToken,
  sessionCookieHeader,
} from './auth';
import * as ALUN from './engine/alun';
import { loadSeed, makeQuote, queryCatalog } from './engine/catalog';
import * as EVENT from './engine/event_sponsor';
import {
  DEFAULT_CONFIG,
  type GameState,
  type RuntimeConfig,
  aksi,
  autoKlaim,
  efekMesin,
  fmtId,
  metaStatis,
  migrasiState,
  perlu,
  pushCelebration,
  ringkasanEkstra,
  settleWaktu,
  stateAwal,
} from './engine/gameplay';
import * as SPONSOR from './engine/sponsor';

export interface WorkerEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  TN_DAFTAR_LIMIT?: string;
  TN_FEEDBACK_LIMIT?: string;
  TN_ADMIN_USERS?: string;
  TN_LB_SEMBUNYI?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const RUANG_MAKS = 50;
const DONASI_GC_MAKS = 100_000_000;

const SEC_HEADERS: Record<string, string> = {
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'X-Content-Type-Options': 'nosniff',
};

const LB_BOARDS: Record<string, [string, string]> = {
  poin_hijau: ['Poin Hijau', 'Poin Hijau'],
  pemungut: ['Pemungut Sampah', 'Sampah Dipungut (kali)'],
  sustainability: ['Sustainability', 'Skor Keberlanjutan'],
  waste_masters: ['Waste Masters', 'Massa Terpulihkan (kg)'],
  circular_masters: ['Circular Masters', 'Rasio Pemulihan (%)'],
  wealthiest: ['Wealthiest', 'Saldo (GC)'],
  industrial_titans: ['Industrial Titans', 'Alat Terpasang'],
  energy_masters: ['Energy Masters', 'Listrik dari Sampah (kWh)'],
  renewable_masters: ['Renewable Masters', 'Energi Terbarukan (kWh)'],
  food_guardians: ['Food Guardians', 'Varietas Dipanen'],
  river_guardians: ['River Guardians', 'Sampah Sungai Diangkat'],
  badge_collectors: ['Badge Collectors', 'Lencana & Misi'],
};

function angkaId(teks: string): string {
  return teks.replace(/(?<=\d),(?=\d{3}(?!\d))/g, '.');
}

function jsonResp(obj: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SEC_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

async function serveAsset(env: WorkerEnv, req: Request, assetPath: string, cacheControl?: string): Promise<Response> {
  const url = new URL(req.url);
  url.pathname = assetPath;
  const res = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET', headers: req.headers }));
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SEC_HEADERS)) headers.set(k, v);
  if (cacheControl) headers.set('Cache-Control', cacheControl);
  // Safari/iOS hanya memutar <video>/<audio> bila server menjawab Range dengan 206 Partial Content.
  if (res.status === 200 && /\.(mp4|m4a|mp3|webm)$/i.test(assetPath)) {
    headers.set('Accept-Ranges', 'bytes');
    const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get('Range') ?? '').trim());
    if (m && (m[1] || m[2])) {
      const buf = await res.arrayBuffer();
      const total = buf.byteLength;
      let start: number, end: number;
      if (m[1]) { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1; }
      else { start = Math.max(0, total - Number(m[2])); end = total - 1; }
      headers.delete('Content-Length');
      if (start >= total || start > end) {
        headers.set('Content-Range', `bytes */${total}`);
        return new Response(null, { status: 416, headers });
      }
      headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
      return new Response(req.method === 'HEAD' ? null : buf.slice(start, end + 1), { status: 206, headers });
    }
  }
  return new Response(res.body, { status: res.status, headers });
}

function canonicalJson(obj: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) sorted[k] = obj[k];
  return JSON.stringify(sorted);
}

// ---- DB Config & State Helpers ----
async function getActiveConfig(db: D1Database): Promise<RuntimeConfig> {
  const row = await db
    .prepare('SELECT version, data FROM config_version ORDER BY version DESC LIMIT 1')
    .first<{ version: number; data: string }>();
  if (!row) return { ...DEFAULT_CONFIG };
  return { ...DEFAULT_CONFIG, ...JSON.parse(row.data), version: row.version };
}

async function sudahDiterima(db: D1Database, akunId: number): Promise<boolean> {
  try {
    const row = await db.prepare("SELECT json_extract(data,'$.diterima') AS d FROM pemain_akun WHERE akun_id=?").bind(akunId).first<{ d: number | null }>();
    return Boolean(row?.d);
  } catch {
    return false;
  }
}

async function bacaState(db: D1Database, akunId: number, cfg?: RuntimeConfig): Promise<GameState | null> {
  const c = cfg ?? (await getActiveConfig(db));
  const row = await db.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(akunId).first<{ data: string }>();
  if (!row) return null;
  const s = migrasiState(JSON.parse(row.data), c);
  settleWaktu(s, Date.now() / 1000);
  return s;
}

// ---- Safe state writes (5 Dec 2026) ----
// Every write of a player's state is guarded by a revision number (s._rev). The write only lands if nobody else
// wrote the same player in between; otherwise the whole D1 batch rolls back and the caller recomputes from fresh
// data. Without this, a purchase or an admin gift could be overwritten by that player's own action running at
// the same moment (the GC "disappeared").
const KONFLIK = 'konflik-state';
function revDari(s: GameState): number {
  return Math.trunc(Number(s._rev ?? 0)) || 0;
}
function tulisState(db: D1Database, akunId: number, s: GameState, revLama: number): D1PreparedStatement[] {
  s._rev = revLama + 1;
  return [
    // json('{') raises "malformed JSON" -> the batch fails and rolls back when the stored revision moved on
    db
      .prepare(`SELECT json(CASE WHEN COALESCE((SELECT json_extract(data,'$._rev') FROM pemain_akun WHERE akun_id=?),0)=? THEN '1' ELSE '{${KONFLIK}' END)`)
      .bind(akunId, revLama),
    db.prepare('INSERT OR REPLACE INTO pemain_akun(akun_id, data) VALUES(?,?)').bind(akunId, JSON.stringify(s)),
  ];
}
function guardLapakAktif(db: D1Database, ids: number[]): D1PreparedStatement {
  const ph = ids.map(() => '?').join(',');
  return db
    .prepare(`SELECT json(CASE WHEN (SELECT COUNT(*) FROM lapak WHERE status='aktif' AND id IN (${ph}))=? THEN '1' ELSE '{${KONFLIK}' END)`)
    .bind(...ids, ids.length);
}
const isKonflik = (e: unknown) => /malformed JSON|konflik-state/i.test(String((e as Error)?.message ?? e));
async function cobaUlang<T>(fn: () => Promise<T>, kali = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isKonflik(e) || i >= kali) {
        if (isKonflik(e)) throw new Error('Server sedang sibuk memproses data yang sama. Coba lagi sebentar.');
        throw e;
      }
      await new Promise(r => setTimeout(r, 30 * i + Math.random() * 40));
    }
  }
}

// fields that only move with the clock, in a way that adds up over separate settlements (see settleWaktu)
const VOLATIL = new Set(['waktu', 'sesi_terakhir', 'karma', 'detik', '_rev']);
const sidikState = (s: GameState) => JSON.stringify(s, (k, v) => (VOLATIL.has(k) ? undefined : v));

async function transaksi(db: D1Database, akunId: number, payload?: GameState, key?: string) {
  return cobaUlang(() => transaksiSekali(db, akunId, payload, key));
}
async function transaksiSekali(db: D1Database, akunId: number, payload?: GameState, key?: string) {
  const cfg = await getActiveConfig(db);
  const kini = Date.now() / 1000;
  cfg.event_bonus = EVENT.hitungBonusEvent(await EVENT.daftarEventAktif(db, kini));
  const row = await db.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(akunId).first<{ data: string }>();
  const s = row ? migrasiState(JSON.parse(row.data), cfg) : stateAwal(cfg.starter_gc);
  const rev = row ? revDari(JSON.parse(row.data)) : 0;
  const waktuLama = Number(s.waktu ?? 0);
  const sigLama = row && !payload ? sidikState(s) : '';
  settleWaktu(s, kini);
  let pesan = '';
  const stmts: D1PreparedStatement[] = [];
  if (payload) {
    const kanonik = canonicalJson(payload);
    const rkey = `${akunId}:${key}`;
    const lama = await db
      .prepare('SELECT aksi, kota, pesan FROM receipt WHERE id=?')
      .bind(rkey)
      .first<{ aksi: string; kota: string; pesan: string }>();
    if (lama) {
      perlu(lama.aksi === String(payload.aksi ?? '') && lama.kota === kanonik, 'Kunci aksi berbeda isi.');
      pesan = lama.pesan;
    } else {
      pesan = aksi(s, payload, kini, cfg);
      stmts.push(db.prepare('INSERT INTO receipt(id, aksi, kota, pesan) VALUES(?,?,?,?)').bind(rkey, String(payload.aksi ?? ''), kanonik, pesan));
    }
  }
  const klaim = autoKlaim(s, kini).map(angkaId);
  // A plain refresh (/state, every 12 s per open tab) only saves when something besides the clock moved, or at least
  // once a minute so the play session stays continuous: this cuts D1 writes ~5x with 100 players online.
  const cukupBaca = sigLama !== '' && klaim.length === 0 && kini - waktuLama < 60 && sidikState(s) === sigLama;
  if (cukupBaca) return { state: s, meta: ringkasanEkstra(s, kini, cfg), pesan: '', klaim };
  stmts.push(...tulisState(db, akunId, s, rev));
  await db.batch(stmts);
  if (payload && Math.random() < 0.005) await rapikanTabel(db, kini);
  return { state: s, meta: ringkasanEkstra(s, kini, cfg), pesan: angkaId(pesan), klaim };
}

// Housekeeping, run now and then from a normal action: receipts only guard against double-sent taps, so the oldest
// ones are dropped once there are more than RECEIPT_SIMPAN; stale rate-limit rows and expired sessions go too.
const RECEIPT_SIMPAN = 200_000;
async function rapikanTabel(db: D1Database, kini: number) {
  try {
    await db.batch([
      db.prepare('DELETE FROM receipt WHERE rowid < (SELECT MAX(rowid) FROM receipt) - ?').bind(RECEIPT_SIMPAN),
      db.prepare('DELETE FROM rate_limit WHERE waktu < ?').bind(kini - 86_400),
      db.prepare('DELETE FROM sesi WHERE kedaluwarsa < ?').bind(kini),
      db.prepare('DELETE FROM alun_hadir WHERE waktu < ?').bind(kini - 3600),
    ]);
  } catch {
    /* housekeeping must never break a player's action */
  }
}

async function adminCatat(db: D1Database, actor: string, alasan: string, kini = Date.now() / 1000) {
  const row = await db.prepare('SELECT COALESCE(MAX(version), 1) AS v FROM config_version').first<{ v: number }>();
  await db
    .prepare('INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)')
    .bind(Number(row?.v ?? 1), actor.slice(0, 40), alasan.slice(0, 200), kini)
    .run();
}

// ---- Leaderboard ----
function nilaiLb(s: GameState): Record<string, number> {
  const st = s.stat ?? {};
  const en = s.energy ?? {};
  const masuk = s.total_masuk_g ?? 0;
  return {
    poin_hijau: Math.trunc(s.poin ?? 0),
    pemungut: Math.trunc(st.pungut ?? 0),
    sustainability: Math.min(100, 30 + (st.neraca_valid ?? 0) * 4 + (st.hari_bersih ?? []).length * 5),
    waste_masters: Math.round(((st.pulih_unik_g ?? 0) / 1000) * 10) / 10,
    circular_masters: masuk >= 1000 ? Math.round(Math.min(100, ((st.pulih_unik_g ?? 0) * 100) / masuk) * 10) / 10 : 0,
    wealthiest: Math.trunc(s.koin ?? 0),
    industrial_titans: (s.machines_owned ?? []).length,
    energy_masters: Math.round(((en.waste_origin_used_wh ?? 0) / 1000) * 100) / 100,
    renewable_masters: Math.round(((en.renewable_used_wh ?? 0) / 1000) * 100) / 100,
    food_guardians: (st.varietas_panen ?? []).length,
    river_guardians: (st.sungai ?? 0) + (st.sungai_apung ?? 0),
    badge_collectors: (s.gt_claimed ?? []).length + (s.pr_claimed ?? []).length,
  };
}

// Leaderboard rows: only the fields the boards use are read (in SQL, not by parsing every whole save in the Worker),
// and the result is kept for 15 s per Worker instance, so 100 players opening the board cost one scan.
type BarisLb = { id: number; username: string; nama: string; kota: string; tier: string; self_made: boolean; nilai: Record<string, number> };
let lbCache: { t: number; rows: BarisLb[] } | null = null;
const LB_CACHE_MS = 15_000;
const J = (path: string) => `json_extract(p.data,'$.${path}')`;
const JN = (path: string) => `COALESCE(json_array_length(p.data,'$.${path}'),0)`;
async function barisLb(db: D1Database): Promise<BarisLb[]> {
  if (lbCache && Date.now() - lbCache.t < LB_CACHE_MS) return lbCache.rows;
  const res = await db
    .prepare(
      `SELECT a.id, a.username, ${J('nama')} AS nama, ${J('kota')} AS kota, ${J('tier')} AS tier, ${J('wallet.self_made_provisional')} AS self_made,
        ${J('poin')} AS poin, ${J('koin')} AS koin, ${J('total_masuk_g')} AS masuk, ${J('stat.pungut')} AS pungut, ${J('stat.neraca_valid')} AS neraca,
        ${JN('stat.hari_bersih')} AS hari_bersih, ${J('stat.pulih_unik_g')} AS pulih, ${JN('machines_owned')} AS mesin,
        ${J('energy.waste_origin_used_wh')} AS e_sampah, ${J('energy.renewable_used_wh')} AS e_baru, ${JN('stat.varietas_panen')} AS varietas,
        ${J('stat.sungai')} AS sungai, ${J('stat.sungai_apung')} AS apung, ${JN('gt_claimed')} AS gt, ${JN('pr_claimed')} AS pr
       FROM pemain_akun p JOIN akun a ON a.id = p.akun_id
       WHERE ${J('diterima')} AND a.id NOT IN (SELECT akun_id FROM blokir)`,
    )
    .all<Record<string, number | string | null>>();
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const rows = (res.results ?? []).map(r => {
    const semu: GameState = {
      poin: n(r.poin), koin: n(r.koin), total_masuk_g: n(r.masuk),
      stat: { pungut: n(r.pungut), neraca_valid: n(r.neraca), hari_bersih: { length: n(r.hari_bersih) }, pulih_unik_g: n(r.pulih),
        varietas_panen: { length: n(r.varietas) }, sungai: n(r.sungai), sungai_apung: n(r.apung) },
      machines_owned: { length: n(r.mesin) }, energy: { waste_origin_used_wh: n(r.e_sampah), renewable_used_wh: n(r.e_baru) },
      gt_claimed: { length: n(r.gt) }, pr_claimed: { length: n(r.pr) },
    };
    return {
      id: Number(r.id), username: String(r.username ?? ''),
      nama: String(r.nama || 'Penjaga Bumi').slice(0, 32), kota: String(r.kota || '').slice(0, 32), tier: String(r.tier || ''),
      self_made: r.self_made === null || r.self_made === undefined ? true : Boolean(r.self_made),
      nilai: nilaiLb(semu),
    };
  });
  lbCache = { t: Date.now(), rows };
  return rows;
}

async function buildLeaderboard(
  db: D1Database,
  boardIn: string,
  akunId: number | null,
  myState: GameState | null,
  sembunyiEnv?: string,
) {
  const board = boardIn in LB_BOARDS ? boardIn : 'poin_hijau';
  const [title, metric] = LB_BOARDS[board];
  const hidden = new Set(
    (sembunyiEnv ?? 'Dewa_Penguji')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const data = (await barisLb(db)).filter(r => !hidden.has(r.username.toLowerCase())).map(({ username: _u, ...r }) => ({ ...r }));
  if (akunId !== null && myState !== null) {
    const idx = data.findIndex(r => r.id === akunId);
    if (idx >= 0) data.splice(idx, 1);
    data.push({
      id: akunId,
      nama: String(myState.nama || 'Penjaga Bumi').slice(0, 32),
      kota: String(myState.kota || '').slice(0, 32),
      tier: String(myState.tier || ''),
      self_made: Boolean(myState.wallet?.self_made_provisional ?? true),
      nilai: nilaiLb(myState),
    });
  }
  data.sort((a, b) => b.nilai[board] - a.nilai[board] || a.nama.toLowerCase().localeCompare(b.nama.toLowerCase()) || a.id - b.id);
  const rows = [];
  let saya = null;
  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    const baris = { rank: i + 1, nama: r.nama, kota: r.kota, tier: r.tier, self_made: r.self_made, score: r.nilai[board], anda: r.id === akunId };
    if (baris.anda) saya = baris;
    if (i < 50) rows.push(baris);
  }
  return {
    mode: 'LIVE',
    label: 'Peringkat pemain beta · diperbarui real-time',
    board, title, metric, total: data.length,
    boards: Object.entries(LB_BOARDS).map(([id, [t, m]]) => ({ id, title: t, metric: m })),
    rows,
    saya: saya && saya.rank > 50 ? saya : null,
  };
}

// ---- Alun-alun Helpers ----
function jsonAman(teks: string | null): Record<string, unknown> {
  if (!teks) return {};
  try {
    const v = JSON.parse(teks);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

async function barangToko(db: D1Database, penjualId: number) {
  const res = await db
    .prepare("SELECT id, barang, gram, harga FROM lapak WHERE status='aktif' AND penjual_id=? ORDER BY id")
    .bind(penjualId)
    .all<{ id: number; barang: string; gram: number; harga: number }>();
  return (res.results ?? []).map(r => ({
    id: r.id, barang: r.barang, nama: ALUN.namaBarang(r.barang), gram: r.gram, harga: r.harga, harga_pasar: ALUN.hargaPasar(r.barang, r.gram),
  }));
}

async function daftarToko(db: D1Database) {
  const cntRes = await db
    .prepare("SELECT penjual_id, COUNT(*) AS c FROM lapak WHERE status='aktif' GROUP BY penjual_id")
    .all<{ penjual_id: number; c: number }>();
  const jumlah = new Map<number, number>();
  for (const r of cntRes.results ?? []) jumlah.set(r.penjual_id, Number(r.c));
  // Only the few public fields are pulled out in SQL: parsing every seller's whole save on each 2-second plaza
  // poll was the main CPU cost with many players online (beta load check, 6 Dec 2026).
  const res = await db
    .prepare(
      "SELECT t.penjual_id, t.nama, t.x, t.y, json_extract(p.data,'$.nama') AS pnama, json_extract(p.data,'$.papan_lambang') AS lambang, " +
        "json_extract(p.data,'$.gender') AS gender, json_extract(p.data,'$.avatar') AS avatar FROM toko t JOIN pemain_akun p ON p.akun_id = t.penjual_id " +
        "WHERE t.buka=1 AND json_extract(p.data,'$.diterima') AND t.penjual_id NOT IN (SELECT akun_id FROM blokir) ORDER BY t.diperbarui DESC LIMIT 40",
    )
    .all<{ penjual_id: number; nama: string; x: number; y: number; pnama: string | null; lambang: string | null; gender: string | null; avatar: string | null }>();
  return (res.results ?? []).map(r => ({
    penjual: r.penjual_id, nama_toko: r.nama, x: r.x, y: r.y,
    nama_penjual: r.pnama ?? 'Penjaga Bumi', lambang: r.lambang ?? 'daun', gender: r.gender ?? 'pria', avatar: jsonAman(r.avatar),
    jumlah: jumlah.get(r.penjual_id) ?? 0,
  }));
}

// ---- Main Worker Fetch Handler ----
export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(req.url);
    const jalan = url.pathname;
    const kini = Date.now() / 1000;

    // 1. Static asset pass-through for /assets/* and /intro/*
    if (jalan.startsWith('/assets/') || jalan.startsWith('/intro/')) {
      if (jalan.includes('..')) return new Response('Not Found', { status: 404, headers: SEC_HEADERS });
      const target = jalan === '/intro/' ? '/intro/index.html' : jalan;
      const cache = /\.(mp4|m4a|webp|png|jpg|svg)$/i.test(target) ? 'public, max-age=86400' : 'no-cache';
      return serveAsset(env, req, target, cache);
    }

    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (jalan === '/') {
          const akun = await akunDariRequest(env.DB, req, kini);
          const halaman = akun && (await sudahDiterima(env.DB, akun.id)) ? '/index.html' : '/landing.html';
          return serveAsset(env, req, halaman, 'no-cache');
        }
        if (jalan === '/kebijakan' || jalan === '/syarat' || jalan === '/privasi') {
          return serveAsset(env, req, '/kebijakan.html', 'no-cache');
        }
        if (jalan === '/ending') {
          const akun = await akunDariRequest(env.DB, req, kini);
          const lokal = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
          if (!akun || (!isAdmin(akun, env.TN_ADMIN_USERS) && !lokal)) {
            return new Response('Forbidden', { status: 403, headers: SEC_HEADERS });
          }
          return serveAsset(env, req, '/ending.html', 'no-cache');
        }
        if (jalan === '/intro') {
          return Response.redirect(`${url.origin}/intro/${url.search}`, 301);
        }
        if (jalan === '/akun') {
          const akun = await akunDariRequest(env.DB, req, kini);
          return jsonResp({
            masuk: Boolean(akun),
            username: akun ? akun.username : null,
            diterima: akun ? await sudahDiterima(env.DB, akun.id) : false,
            google_enabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
          });
        }
        if (jalan === '/auth/google') {
          if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
            return Response.redirect(`${url.origin}/?auth_err=${encodeURIComponent('Login Google belum diaktifkan di server.')}`, 302);
          }
          const stTok = randomToken();
          const isHttps = url.protocol === 'https:';
          const redir = `${url.origin}/auth/google/callback`;
          const gUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
          gUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
          gUrl.searchParams.set('redirect_uri', redir);
          gUrl.searchParams.set('response_type', 'code');
          gUrl.searchParams.set('scope', 'openid email profile');
          gUrl.searchParams.set('state', stTok);
          gUrl.searchParams.set('prompt', 'select_account');
          return new Response(null, {
            status: 302,
            headers: {
              Location: gUrl.toString(),
              'Set-Cookie': `tn_oauth_state=${stTok}; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=300${isHttps ? '; Secure' : ''}`,
              ...SEC_HEADERS,
            },
          });
        }
        if (jalan === '/auth/google/callback') {
          const failRedir = (msg: string) =>
            new Response(null, {
              status: 302,
              headers: {
                Location: `${url.origin}/?auth_err=${encodeURIComponent(msg)}`,
                'Set-Cookie': `tn_oauth_state=; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=0${url.protocol === 'https:' ? '; Secure' : ''}`,
                ...SEC_HEADERS,
              },
            });
          if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return failRedir('Login Google belum dikonfigurasi.');
          if (url.searchParams.get('error')) return failRedir('Login dengan Google dibatalkan.');
          const code = url.searchParams.get('code') ?? '';
          const stateParam = url.searchParams.get('state') ?? '';
          const stateCookie = parseCookie(req, 'tn_oauth_state') ?? '';
          if (!code || !stateParam || stateParam !== stateCookie) {
            return failRedir('Sesi login Google kedaluwarsa. Coba lagi.');
          }
          const tokRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              code,
              client_id: env.GOOGLE_CLIENT_ID,
              client_secret: env.GOOGLE_CLIENT_SECRET,
              redirect_uri: `${url.origin}/auth/google/callback`,
              grant_type: 'authorization_code',
            }),
          });
          if (!tokRes.ok) return failRedir('Gagal memverifikasi akun Google. Coba lagi.');
          const tokJson = (await tokRes.json()) as { access_token?: string };
          if (!tokJson.access_token) return failRedir('Token Google tidak valid.');
          const uRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: `Bearer ${tokJson.access_token}` },
          });
          if (!uRes.ok) return failRedir('Gagal membaca profil Google.');
          const profile = (await uRes.json()) as { email?: string; email_verified?: boolean; name?: string };
          const email = String(profile.email ?? '').trim().toLowerCase();
          if (!email || !profile.email_verified) return failRedir('Email Google belum terverifikasi.');
          let row = await env.DB.prepare('SELECT id, username FROM akun WHERE email = ?').bind(email).first<{ id: number; username: string }>();
          if (row) {
            const bl = await env.DB.prepare('SELECT alasan FROM blokir WHERE akun_id=?').bind(row.id).first<{ alasan: string }>();
            if (bl !== null) {
              return failRedir(`Akun ini diblokir admin${bl.alasan ? `: ${bl.alasan}` : ''}.`);
            }
          } else {
            const baseRaw = email.split('@')[0].replace(/[^A-Za-z0-9_.]/g, '').slice(0, 18);
            const base = baseRaw.length >= 3 ? baseRaw : `penjaga_${baseRaw || 'gaia'}`;
            let uname = base;
            for (let attempt = 0; attempt < 10; attempt++) {
              const ex = await env.DB.prepare('SELECT 1 FROM akun WHERE username = ?').bind(uname).first();
              if (!ex) break;
              const suf = String(Math.floor(100 + Math.random() * 900));
              uname = `${base.slice(0, 20)}_${suf}`;
            }
            const { salt, hash } = await hashSandi(randomToken() + randomToken());
            for (let coba = 0; !row && coba < 3; coba++) {
              try {
                const ins = await env.DB
                  .prepare('INSERT INTO akun(username, email, salt, hash, dibuat) VALUES(?,?,?,?,?)')
                  .bind(uname, email, salt, hash, kini)
                  .run();
                row = { id: Number(ins.meta.last_row_id), username: uname };
              } catch {
                // same e-mail created a moment ago (double click) -> use it; otherwise the name was taken -> new suffix
                row = await env.DB.prepare('SELECT id, username FROM akun WHERE email = ?').bind(email).first<{ id: number; username: string }>();
                uname = `${base.slice(0, 15)}_${randomToken().replace(/[^A-Za-z0-9]/g, '').slice(0, 6)}`;
              }
            }
            if (!row) return failRedir('Gagal membuat akun dari Google. Coba lagi.');
          }
          const sessionTok = await buatSesi(env.DB, row.id, kini);
          const headers = new Headers({ Location: `${url.origin}/`, ...SEC_HEADERS });
          headers.append('Set-Cookie', sessionCookieHeader(sessionTok, req));
          headers.append('Set-Cookie', `tn_oauth_state=; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=0${url.protocol === 'https:' ? '; Secure' : ''}`);
          return new Response(null, { status: 302, headers });
        }
        if (jalan === '/state') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!akun) return jsonResp({ pesan: 'Silakan masuk terlebih dahulu.' }, 401);
          const hasil = await transaksi(env.DB, akun.id);
          return jsonResp({ ...hasil, akun: { username: akun.username, admin: isAdmin(akun, env.TN_ADMIN_USERS) } });
        }
        if (jalan === '/meta-statis') {
          return jsonResp(metaStatis());
        }
        if (jalan === '/catalog') {
          const kind = url.searchParams.get('kind') ?? 'all';
          const res = queryCatalog({
            kind,
            category: url.searchParams.get('cat') ?? '',
            search: url.searchParams.get('q') ?? '',
            page: url.searchParams.get('page') ?? '1',
            per_page: url.searchParams.get('per_page') ?? '24',
            only_active: ['1', 'true'].includes(url.searchParams.get('active') ?? ''),
          });
          const seed = loadSeed();
          const sumber = kind === 'machine' ? seed.machines : kind === 'material' ? seed.materials : [];
          const categories = [...new Set(sumber.map(x => x.category).filter(Boolean))].sort();
          for (const it of res.items) {
            if (it.catalog_kind === 'machine') it.efek = efekMesin(String(it.canonical_id || it.id));
          }
          return jsonResp({ ...res, categories });
        }
        if (jalan === '/leaderboard') {
          const akun = await akunDariRequest(env.DB, req, kini);
          let st = akun ? await bacaState(env.DB, akun.id) : null;
          if (st && !st.diterima) st = null;
          const board = url.searchParams.get('board') ?? 'poin_hijau';
          return jsonResp(await buildLeaderboard(env.DB, board, st && akun ? akun.id : null, st, env.TN_LB_SEMBUNYI));
        }
        if (jalan === '/admin/config') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!akun) return jsonResp({ pesan: 'Login diperlukan.' }, 401);
          const adm = isAdmin(akun, env.TN_ADMIN_USERS);
          let audit: Array<Record<string, unknown>> = [];
          if (adm) {
            const res = await env.DB
              .prepare('SELECT version, actor, reason, created_at FROM admin_audit ORDER BY id DESC LIMIT 15')
              .all();
            audit = (res.results ?? []) as Array<Record<string, unknown>>;
          }
          return jsonResp({ config: await getActiveConfig(env.DB), audit, is_admin: adm });
        }
        if (jalan === '/sponsor') {
          return jsonResp({ items: await SPONSOR.daftarSponsorPublik(env.DB, kini) });
        }
        if (jalan.startsWith('/sponsor/logo/')) {
          const sid = Number(jalan.split('/').pop());
          if (!Number.isInteger(sid)) return new Response('Not Found', { status: 404, headers: SEC_HEADERS });
          const row = await SPONSOR.getSponsorLogo(env.DB, sid);
          if (!row) return new Response('Not Found', { status: 404, headers: SEC_HEADERS });
          return new Response(row.logo, {
            status: 200,
            headers: { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=86400', ...SEC_HEADERS },
          });
        }
        if (jalan === '/event') {
          return jsonResp({ items: await EVENT.daftarEventAktif(env.DB, kini) });
        }
        if (jalan === '/admin/event' || jalan === '/admin/beri_gc') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          if (jalan === '/admin/event') {
            const out = await EVENT.daftarEventAdmin(env.DB, kini);
            const sp = await env.DB.prepare('SELECT id, nama FROM sponsor WHERE selesai > ? ORDER BY nama').bind(kini).all();
            return jsonResp({ ...out, sponsor: sp.results ?? [] });
          }
          const res = await env.DB
            .prepare('SELECT a.username, d.gc, d.catatan, d.oleh, d.waktu FROM donasi_gc d LEFT JOIN akun a ON a.id=d.akun_id ORDER BY d.id DESC LIMIT 20')
            .all();
          return jsonResp({ items: res.results ?? [] });
        }
        if (jalan === '/admin/cari_akun') {   // suggestions for the "give GC" form: username, email or in-game name
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const q = String(url.searchParams.get('q') ?? '').trim().replace(/^@/, '').slice(0, 60);
          if (q.length < 2) return jsonResp({ items: [] });
          const pola = '%' + q.replace(/[\\%_]/g, m => '\\' + m) + '%';
          const res = await env.DB
            .prepare(
              "SELECT a.username, a.email, json_extract(p.data,'$.nama') AS nama, json_extract(p.data,'$.koin') AS koin, json_extract(p.data,'$.tier') AS tier " +
                "FROM akun a LEFT JOIN pemain_akun p ON p.akun_id=a.id " +
                "WHERE a.username LIKE ?1 ESCAPE '\\' OR a.email LIKE ?1 ESCAPE '\\' OR json_extract(p.data,'$.nama') LIKE ?1 ESCAPE '\\' " +
                'ORDER BY (a.username = ?2 COLLATE NOCASE) DESC, a.username LIMIT 8',
            )
            .bind(pola, q)
            .all();
          return jsonResp({ items: res.results ?? [] });
        }
        if (jalan === '/admin/pemain') {   // read-only list of registered players for the admin panel (+ CSV in the client)
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const ringkas = await env.DB
            .prepare(
              "SELECT COUNT(*) AS akun, SUM(json_extract(p.data,'$.diterima') IS NOT NULL AND json_extract(p.data,'$.diterima')) AS main, " +
                "SUM(json_extract(p.data,'$.sesi_terakhir') > ?1) AS aktif_15m, SUM(json_extract(p.data,'$.sesi_terakhir') > ?2) AS aktif_24j, " +
                'SUM(a.dibuat > ?2) AS baru_24j FROM akun a LEFT JOIN pemain_akun p ON p.akun_id = a.id',
            )
            .bind(kini - 900, kini - 86_400)
            .first<Record<string, number | null>>();
          const batas = Math.min(1000, Math.max(1, Math.trunc(Number(url.searchParams.get('n') ?? 200)) || 200));
          const res = await env.DB
            .prepare(
              "SELECT a.id, a.username, a.email, a.dibuat, json_extract(p.data,'$.nama') AS nama, json_extract(p.data,'$.kota') AS kota, " +
                "json_extract(p.data,'$.tier') AS tier, json_extract(p.data,'$.koin') AS koin, json_extract(p.data,'$.sesi_terakhir') AS terakhir, " +
                "json_extract(p.data,'$.diterima') AS main, (b.akun_id IS NOT NULL) AS diblokir FROM akun a LEFT JOIN pemain_akun p ON p.akun_id = a.id " +
                'LEFT JOIN blokir b ON b.akun_id = a.id ORDER BY a.dibuat DESC LIMIT ?',
            )
            .bind(batas)
            .all();
          const n = (k: string) => Number(ringkas?.[k] ?? 0);
          return jsonResp({ ringkas: { akun: n('akun'), main: n('main'), aktif_15m: n('aktif_15m'), aktif_24j: n('aktif_24j'), baru_24j: n('baru_24j') }, items: res.results ?? [] });
        }
        if (jalan === '/admin/blokir') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const res = await env.DB
            .prepare('SELECT b.akun_id AS id, a.username, b.alasan, b.oleh, b.waktu FROM blokir b LEFT JOIN akun a ON a.id=b.akun_id ORDER BY b.waktu DESC')
            .all();
          return jsonResp({ items: res.results ?? [] });
        }
        if (jalan === '/admin/sponsor') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          return jsonResp(await SPONSOR.daftarSponsorAdmin(env.DB, kini));
        }
        if (jalan === '/admin/feedback') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const res = await env.DB
            .prepare('SELECT f.id, a.username, f.category, f.rating, f.message, f.created_at FROM feedback f LEFT JOIN akun a ON a.id = f.akun_id ORDER BY f.id DESC LIMIT 200')
            .all();
          const tot = await env.DB.prepare('SELECT COUNT(*) AS c FROM feedback').first<{ c: number }>();
          return jsonResp({ items: res.results ?? [], total: Number(tot?.c ?? 0) });
        }
        if (jalan === '/alun/profil') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!akun) return jsonResp({ pesan: 'Login diperlukan.' }, 401);
          const pid = Math.trunc(Number(url.searchParams.get('id') ?? 0));
          const st = await bacaState(env.DB, pid);
          if (!st || !st.diterima) return jsonResp({ pesan: 'Pemain tidak ditemukan.' }, 404);
          const tk = await env.DB.prepare('SELECT nama, buka FROM toko WHERE penjual_id=?').bind(pid).first<{ nama: string; buka: number }>();
          return jsonResp({
            id: pid,
            profil: ALUN.profilPublik(st),
            toko: tk ? { nama: tk.nama, buka: Boolean(tk.buka) } : null,
            barang: await barangToko(env.DB, pid),
          });
        }
        if (jalan === '/feedback') {
          const akun = await akunDariRequest(env.DB, req, kini);
          if (!akun) return jsonResp({ pesan: 'Login diperlukan.' }, 401);
          const res = await env.DB
            .prepare('SELECT id, category, rating, message, created_at FROM feedback WHERE akun_id=? ORDER BY id DESC LIMIT 20')
            .bind(akun.id)
            .all();
          return jsonResp({ items: res.results ?? [] });
        }
        return new Response('Not Found', { status: 404, headers: SEC_HEADERS });
      }

      if (req.method === 'POST') {
        const ct = req.headers.get('Content-Type') ?? '';
        perlu(ct.includes('application/json'), 'Permintaan tidak valid.');
        const data = (await req.json()) as GameState;
        perlu(data !== null && typeof data === 'object' && !Array.isArray(data), 'Permintaan tidak valid.');

        if (jalan === '/daftar') {
          const ip = clientIp(req);
          const cap = Math.trunc(Number(env.TN_DAFTAR_LIMIT ?? 10));
          await cekRateLimit(env.DB, `daftar:${ip}`, cap, 3600, 'Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.', kini);
          const username = String(data.username ?? '').trim();
          const email = String(data.email ?? '').trim().toLowerCase();
          const sandi = String(data.password ?? '');
          perlu(USERNAME_RE.test(username), 'Nama pengguna 3–24 karakter: huruf, angka, titik atau garis bawah.');
          perlu(email.length <= 254 && EMAIL_RE.test(email), 'Alamat email tidak valid.');
          perlu(sandi.length >= 8 && sandi.length <= 128, 'Kata sandi minimal 8 karakter.');
          const { salt, hash } = await hashSandi(sandi);
          let newId: number;
          try {
            const ins = await env.DB
              .prepare('INSERT INTO akun(username, email, salt, hash, dibuat) VALUES(?,?,?,?,?)')
              .bind(username, email, salt, hash, kini)
              .run();
            newId = Number(ins.meta.last_row_id);
          } catch {
            throw new Error('Nama pengguna atau email sudah terdaftar. Silakan masuk.');
          }
          const token = await buatSesi(env.DB, newId, kini);
          return jsonResp({ ok: true, username, diterima: false }, 200, { 'Set-Cookie': sessionCookieHeader(token, req) });
        }

        if (jalan === '/masuk') {
          const ip = clientIp(req);
          const batas = kini - 600;
          const login = String(data.login ?? '').trim();
          // failed logins are counted per network + account (8 per 10 min) and per network overall (60 per 10 min):
          // a whole class on one school Wi-Fi no longer locks each other out after a few typos.
          const kunciAkun = `login:${ip}:${login.toLowerCase().slice(0, 80)}`, kunciIp = `loginip:${ip}`;
          const cnt = await env.DB
            .prepare('SELECT SUM(kunci = ?) AS a, SUM(kunci = ?) AS b FROM rate_limit WHERE kunci IN (?, ?) AND waktu >= ?')
            .bind(kunciAkun, kunciIp, kunciAkun, kunciIp, batas)
            .first<{ a: number | null; b: number | null }>();
          perlu(Number(cnt?.a ?? 0) < 8 && Number(cnt?.b ?? 0) < 60, 'Terlalu banyak percobaan masuk. Coba lagi dalam 10 menit.');
          const sandi = String(data.password ?? '');
          const row = await env.DB
            .prepare('SELECT id, username, salt, hash FROM akun WHERE username = ? OR email = ?')
            .bind(login, login.toLowerCase())
            .first<{ id: number; username: string; salt: string; hash: string }>();
          const ver = row ? await cekSandi(sandi, row.salt, row.hash) : { ok: false, needsUpgrade: false };
          if (!row || !ver.ok) {
            await env.DB.batch([
              env.DB.prepare('INSERT INTO rate_limit(kunci, waktu) VALUES(?,?)').bind(kunciAkun, kini),
              env.DB.prepare('INSERT INTO rate_limit(kunci, waktu) VALUES(?,?)').bind(kunciIp, kini),
            ]);
            throw new Error('Nama pengguna/email atau kata sandi salah.');
          }
          const bl = await env.DB.prepare('SELECT alasan FROM blokir WHERE akun_id=?').bind(row.id).first<{ alasan: string }>();
          perlu(bl === null, `Akun ini diblokir admin${bl?.alasan ? `: ${bl.alasan}` : ''}. Hubungi tim Terra Granuma bila ini keliru.`);
          if (ver.needsUpgrade) {
            const up = await hashSandi(sandi);
            await env.DB.prepare('UPDATE akun SET salt=?, hash=? WHERE id=?').bind(up.salt, up.hash, row.id).run();
          }
          const token = await buatSesi(env.DB, row.id, kini);
          return jsonResp({ ok: true, username: row.username, diterima: await sudahDiterima(env.DB, row.id) }, 200, { 'Set-Cookie': sessionCookieHeader(token, req) });
        }

        if (jalan === '/keluar') {
          const token = parseCookie(req);
          if (token) {
            await env.DB.prepare('DELETE FROM sesi WHERE token=?').bind(await hashToken(token)).run();
          }
          return jsonResp({ ok: true }, 200, { 'Set-Cookie': clearCookieHeader(req) });
        }

        const akun = await akunDariRequest(env.DB, req, kini);
        if (!akun) return jsonResp({ pesan: 'Silakan masuk terlebih dahulu.' }, 401);

        if (jalan === '/market/quote') {
          const cfg = await getActiveConfig(env.DB);
          const q = makeQuote(String(data.kind ?? ''), data.id as string, String(data.side ?? 'buy'), data.qty ?? 1, kini, cfg.price_multiplier);
          return jsonResp({ quote: q });
        }

        if (jalan === '/admin/config') {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Akses ditolak: hanya akun admin yang dapat mengubah konfigurasi global.' }, 403);
          const actor = String(data.actor ?? akun.username);
          const reason = String(data.reason ?? 'local update');
          if (data.rollback_to !== undefined && data.rollback_to !== null) {
            const targetVer = Math.trunc(Number(data.rollback_to));
            const row = await env.DB.prepare('SELECT data FROM config_version WHERE version=?').bind(targetVer).first<{ data: string }>();
            perlu(row !== null, `Versi config ${targetVer} tidak ditemukan.`);
            const latest = await env.DB.prepare('SELECT COALESCE(MAX(version), 1) AS v FROM config_version').first<{ v: number }>();
            const newVer = Number(latest?.v ?? 1) + 1;
            const oldData = { ...JSON.parse(row.data), version: newVer };
            await env.DB.batch([
              env.DB.prepare('INSERT INTO config_version(version, data, created_at) VALUES(?,?,?)').bind(newVer, JSON.stringify(oldData), kini),
              env.DB.prepare('INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)').bind(newVer, actor.slice(0, 40), `ROLLBACK to v${targetVer}: ${reason.slice(0, 160)}`, kini),
            ]);
            return jsonResp({ config: oldData, pesan: `Config di-rollback ke v${targetVer} (tersimpan sebagai v${newVer}).` });
          }
          const updates = (data.updates ?? {}) as Record<string, unknown>;
          const cfg = await getActiveConfig(env.DB);
          const allowedNum: Record<string, [number, number]> = {
            starter_gc: [100_000, 10_000_000], pickup_reward_gc: [0, 5_000],
            pickup_daily_cap_gc: [0, 50_000], rare_boost_daily_cap_gc: [0, 50_000],
          };
          for (const [k, [lo, hi]] of Object.entries(allowedNum)) {
            if (k in updates) {
              const v = Math.trunc(Number(updates[k]));
              perlu(v >= lo && v <= hi, `Parameter ${k} harus di antara ${lo} dan ${hi}.`);
              (cfg as unknown as Record<string, unknown>)[k] = v;
            }
          }
          if ('price_multiplier' in updates) {
            const pm = Number(updates.price_multiplier);
            perlu(pm >= 0.5 && pm <= 2.0, 'price_multiplier harus antara 0.5 dan 2.0.');
            cfg.price_multiplier = Math.round(pm * 100) / 100;
          }
          for (const uk of ['support_url', 'sponsor_contact_url', 'soundtrack_url'] as const) {
            if (uk in updates) {
              const val = updates[uk];
              if (val === null || String(val).trim() === '') cfg[uk] = null;
              else {
                const sv = String(val).trim();
                perlu(sv.startsWith('https://') && sv.length <= 256, `${uk} wajib HTTPS valid.`);
                cfg[uk] = sv;
              }
            }
          }
          const newVer = Math.trunc(cfg.version) + 1;
          cfg.version = newVer;
          await env.DB.batch([
            env.DB.prepare('INSERT INTO config_version(version, data, created_at) VALUES(?,?,?)').bind(newVer, JSON.stringify(cfg), kini),
            env.DB.prepare('INSERT INTO admin_audit(version, actor, reason, created_at) VALUES(?,?,?,?)').bind(newVer, actor.slice(0, 40), reason.slice(0, 200), kini),
          ]);
          return jsonResp({ config: cfg, pesan: `Config v${newVer} berhasil dipublikasikan.` });
        }

        // ---- Alun-alun POST routes
        if (jalan === '/alun/hadir') {
          const lengkap = data.lengkap !== false;
          // the full save (with time settlement) is only needed for the "my booth" part of a full poll
          const mySt = lengkap ? await bacaState(env.DB, akun.id) : null;
          perlu(lengkap ? mySt !== null && mySt.diterima : await sudahDiterima(env.DB, akun.id), 'Terima panggilan Gaia dahulu.');
          if (Math.random() < 0.1) await env.DB.prepare('DELETE FROM alun_hadir WHERE waktu < ?').bind(kini - ALUN.HADIR_DETIK * 4).run();
          const aktifRes = await env.DB
            .prepare('SELECT akun_id, ruang, x, y, waktu FROM alun_hadir WHERE waktu >= ?')
            .bind(kini - ALUN.HADIR_DETIK)
            .all<{ akun_id: number; ruang: number; x: number; y: number; waktu: number }>();
          const isi = new Map<number, number>();
          let lamaRuang: number | null = null;
          let barisSaya: { x: number; y: number; waktu: number } | null = null;
          for (const r of aktifRes.results ?? []) {
            if (r.akun_id === akun.id) {
              lamaRuang = r.ruang;
              barisSaya = r;
            } else {
              isi.set(r.ruang, (isi.get(r.ruang) ?? 0) + 1);
            }
          }
          let ruang = lamaRuang;
          if (data.ruang !== undefined && data.ruang !== null) {
            const mr = Math.trunc(Number(data.ruang));
            const maxR = Math.max(1, ...isi.keys());
            perlu(mr >= 1 && mr <= maxR + 1, 'Ruang alun-alun tidak dikenal.');
            perlu((isi.get(mr) ?? 0) < RUANG_MAKS, `Alun-alun ${mr} sedang penuh (${RUANG_MAKS} pemain).`);
            ruang = mr;
          }
          if (ruang === null || (lamaRuang === null && (isi.get(ruang) ?? 0) >= RUANG_MAKS)) {
            ruang = 1;
            while ((isi.get(ruang) ?? 0) >= RUANG_MAKS) ruang++;
          }
          const px = Math.max(0, Math.min(1600, Math.trunc(Number(data.x ?? 640))));
          const py = Math.max(0, Math.min(900, Math.trunc(Number(data.y ?? 420))));
          // standing still: refresh the presence row only every 8 s (presence lasts HADIR_DETIK = 15 s)
          const diam = barisSaya !== null && ruang === lamaRuang && barisSaya.x === px && barisSaya.y === py && kini - barisSaya.waktu < 8;
          if (!diam) {
            await env.DB
              .prepare('INSERT OR REPLACE INTO alun_hadir(akun_id, ruang, x, y, waktu) VALUES(?,?,?,?,?)')
              .bind(akun.id, ruang, px, py, kini)
              .run();
          }
          isi.set(ruang, (isi.get(ruang) ?? 0) + 1);
          const toko = await daftarToko(env.DB);
          const jaga = new Set(toko.map(t => t.penjual));
          const sameRoomIds = (aktifRes.results ?? []).filter(r => r.akun_id !== akun.id && r.ruang === ruang && !jaga.has(r.akun_id));
          // one query for everybody in the room (was one full-save read + settlement per player, 2 D1 calls each)
          const pemain: Array<Record<string, unknown>> = [];
          if (sameRoomIds.length) {
            const posisi = new Map(sameRoomIds.map(r => [r.akun_id, r]));
            const ph = sameRoomIds.map(() => '?').join(',');
            const prof = await env.DB
              .prepare(
                "SELECT akun_id, json_extract(data,'$.nama') AS nama, json_extract(data,'$.gender') AS gender, json_extract(data,'$.avatar') AS avatar, " +
                  `json_extract(data,'$.tier') AS tier FROM pemain_akun WHERE akun_id IN (${ph}) AND json_extract(data,'$.diterima')`,
              )
              .bind(...sameRoomIds.map(r => r.akun_id))
              .all<{ akun_id: number; nama: string | null; gender: string | null; avatar: string | null; tier: string | null }>();
            for (const p of prof.results ?? []) {
              const r = posisi.get(p.akun_id)!;
              pemain.push({ id: p.akun_id, x: r.x, y: r.y, nama: p.nama ?? 'Penjaga Bumi', gender: p.gender ?? 'pria', avatar: jsonAman(p.avatar), tier: p.tier ?? 'Awaken' });
            }
          }
          const out: Record<string, unknown> = {
            saya: akun.id, pemain, toko, ruang, maks_ruang: RUANG_MAKS,
            ruang_daftar: [...isi.entries()].sort((a, b) => a[0] - b[0]).map(([no, count]) => ({ no, isi: count })),
          };
          if (lengkap && mySt) {
            const milik = await env.DB.prepare('SELECT nama, x, y, buka FROM toko WHERE penjual_id=?').bind(akun.id).first<{ nama: string; x: number; y: number; buka: number }>();
            out.toko_saya = milik ? { nama: milik.nama, x: milik.x, y: milik.y, buka: Boolean(milik.buka) } : null;
            out.barang_saya = await barangToko(env.DB, akun.id);
            out.stok_saya = ALUN.barangMilik(mySt);
          }
          return jsonResp(out);
        }

        if (jalan === '/alun/keluar') {
          await env.DB.prepare('DELETE FROM alun_hadir WHERE akun_id=?').bind(akun.id).run();
          return jsonResp({ ok: true });
        }

        if (jalan === '/alun/toko') {
          const nama = ALUN.bersihNamaToko(data.nama);
          const buka = Boolean(data.buka);
          const x = Math.trunc(Number(data.x ?? 800));
          const y = Math.trunc(Number(data.y ?? 600));
          perlu(x >= 100 && x <= 1500 && y >= 180 && y <= 860, 'Booth harus berdiri di pelataran alun-alun.');
          if (buka) {
            const dRow = await env.DB
              .prepare('SELECT COUNT(*) AS c FROM toko WHERE buka=1 AND penjual_id<>? AND (x-?)*(x-?)+(y-?)*(y-?) < 12100')
              .bind(akun.id, x, x, y, y)
              .first<{ c: number }>();
            perlu(Number(dRow?.c ?? 0) === 0, 'Terlalu dekat dengan booth lain. Geser sedikit lalu coba lagi.');
          }
          await env.DB
            .prepare(
              'INSERT INTO toko(penjual_id, nama, x, y, buka, diperbarui) VALUES(?,?,?,?,?,?) ' +
                'ON CONFLICT(penjual_id) DO UPDATE SET nama=excluded.nama, x=excluded.x, y=excluded.y, buka=excluded.buka, diperbarui=excluded.diperbarui',
            )
            .bind(akun.id, nama, x, y, buka ? 1 : 0, kini)
            .run();
          return jsonResp({
            ok: true,
            pesan: buka ? `Booth “${nama}” dibuka di alun-alun.` : 'Booth ditutup. Barangmu tetap tersimpan di daftar lapak.',
          });
        }

        if (jalan === '/alun/jual') {
          // Displayed goods are taken out of the seller's warehouse and held by the booth (escrow, 5 Dec 2026),
          // so a listed item can always be bought: before this, the seller could use or sell the stock elsewhere
          // and every checkout failed with "stok penjual habis".
          const barang = String(data.barang ?? '');
          const gram = data.gram;
          const harga = data.harga;
          perlu(Number.isInteger(gram) && Number.isInteger(harga), 'Isi jumlah dan harga dengan angka bulat.');
          const cnt = await env.DB
            .prepare("SELECT COUNT(*) AS c FROM lapak WHERE penjual_id=? AND status='aktif'")
            .bind(akun.id)
            .first<{ c: number }>();
          perlu(Number(cnt?.c ?? 0) < ALUN.LAPAK_MAKS, `Maksimal ${ALUN.LAPAK_MAKS} barang di booth. Tarik salah satu dulu.`);
          const cfg = await getActiveConfig(env.DB);
          const hasil = await cobaUlang(async () => {
            const row = await env.DB.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(akun.id).first<{ data: string }>();
            perlu(row !== null, 'Terima panggilan Gaia dahulu.');
            const s = migrasiState(JSON.parse(row.data), cfg);
            const rev = revDari(JSON.parse(row.data));
            perlu(s.diterima, 'Terima panggilan Gaia dahulu.');
            settleWaktu(s, kini);
            ALUN.cekTawaran(s, barang, gram, harga);
            const ins = await env.DB
              .prepare("INSERT INTO lapak(penjual_id, barang, gram, harga, status, dibuat) VALUES(?,?,?,?, 'aktif', ?) RETURNING id")
              .bind(akun.id, barang, gram, harga, kini)
              .first<{ id: number }>();
            const lid = Number(ins?.id);
            ALUN.titipkan(s, lid, barang, gram);
            try {
              await env.DB.batch(tulisState(env.DB, akun.id, s, rev));
            } catch (e) {
              await env.DB.prepare('DELETE FROM lapak WHERE id=?').bind(lid).run();   // undo the listing, then retry
              throw e;
            }
            return s;
          });
          return jsonResp({
            ok: true,
            state: hasil,
            meta: ringkasanEkstra(hasil, kini, cfg),
            pesan: `${ALUN.namaBarang(barang)} ${fmtId(gram)} g dipajang di boothmu (${harga === 0 ? 'gratis' : `${fmtId(harga)} GC`}). Barangnya dititipkan di booth sampai laku atau kamu tarik.`,
          });
        }

        if (jalan === '/alun/beli') {
          const ids = Array.isArray(data.ids) ? data.ids.map(Number) : data.id ? [Number(data.id)] : [];
          perlu(ids.length >= 1 && ids.length <= ALUN.LAPAK_MAKS && ids.every(Number.isInteger), 'Pilih barang yang mau dibeli.');
          const uniq = [...new Set(ids)];
          const cfg = await getActiveConfig(env.DB);
          const ph = uniq.map(() => '?').join(',');
          const rowsRes = await env.DB
            .prepare(`SELECT id, penjual_id, barang, gram, harga FROM lapak WHERE status='aktif' AND id IN (${ph})`)
            .bind(...uniq)
            .all<{ id: number; penjual_id: number; barang: string; gram: number; harga: number }>();
          const rows = rowsRes.results ?? [];
          perlu(rows.length === uniq.length, 'Sebagian barang sudah terjual atau ditarik. Muat ulang booth.');
          const penjualId = rows[0].penjual_id;
          perlu(rows.every(r => r.penjual_id === penjualId), 'Checkout hanya untuk barang dari satu booth.');
          perlu(penjualId !== akun.id, 'Itu boothmu sendiri.');
          let total = 0;
          let totalG = 0;
          const stPembeli = await cobaUlang(async () => {
            const pRow = await env.DB.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(penjualId).first<{ data: string }>();
            const bRow = await env.DB.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(akun.id).first<{ data: string }>();
            perlu(pRow !== null && bRow !== null, 'Data pemain tidak ditemukan.');
            const stPenjual = migrasiState(JSON.parse(pRow.data), cfg);
            const stBeli = migrasiState(JSON.parse(bRow.data), cfg);
            const revP = revDari(JSON.parse(pRow.data));
            const revB = revDari(JSON.parse(bRow.data));
            settleWaktu(stPenjual, kini);
            settleWaktu(stBeli, kini);
            total = 0;
            totalG = 0;
            for (const r of rows) {
              try {
                ALUN.selesaikanTransaksiAlun(stPenjual, stBeli, r.barang, r.gram, r.harga, kini, r.id);
              } catch (err) {
                if (String((err as Error).message).includes('penjual')) {   // old (pre-escrow) listing whose stock is gone
                  await env.DB.prepare("UPDATE lapak SET status='habis', selesai=? WHERE id=?").bind(kini, r.id).run();
                }
                throw err;
              }
              total += r.harga;
              totalG += r.gram;
            }
            await env.DB.batch([
              guardLapakAktif(env.DB, rows.map(r => r.id)),   // nobody else bought these in the meantime
              ...tulisState(env.DB, penjualId, stPenjual, revP),
              ...tulisState(env.DB, akun.id, stBeli, revB),
              ...rows.map(r => env.DB.prepare("UPDATE lapak SET status='terjual', pembeli_id=?, selesai=? WHERE id=?").bind(akun.id, kini, r.id)),
            ]);
            return stBeli;
          }).catch(async e => {
            // a retry after a conflict may find the goods already sold to someone else
            if (isKonflik(e) || /sibuk/.test(String((e as Error).message))) {
              const ph2 = uniq.map(() => '?').join(',');
              const masih = await env.DB.prepare(`SELECT COUNT(*) AS c FROM lapak WHERE status='aktif' AND id IN (${ph2})`).bind(...uniq).first<{ c: number }>();
              perlu(Number(masih?.c ?? 0) === uniq.length, 'Sebagian barang baru saja dibeli pemain lain. Muat ulang booth.');
            }
            throw e;
          });
          return jsonResp({
            ok: true,
            state: stPembeli,
            meta: ringkasanEkstra(stPembeli, kini, cfg),
            pesan: `Checkout berhasil: ${rows.length} barang (${fmtId(totalG)} g) masuk gudangmu. Total ${total === 0 ? 'GRATIS' : `${fmtId(total)} GC`}.`,
          });
        }

        if (jalan === '/alun/batal') {
          const lid = Math.trunc(Number(data.id ?? 0));
          const cfg = await getActiveConfig(env.DB);
          const hasil = await cobaUlang(async () => {
            const l = await env.DB
              .prepare("SELECT id, barang, gram FROM lapak WHERE id=? AND penjual_id=? AND status='aktif'")
              .bind(lid, akun.id)
              .first<{ id: number; barang: string; gram: number }>();
            perlu(l !== null, 'Barang tidak ditemukan atau sudah tidak dipajang.');
            const row = await env.DB.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(akun.id).first<{ data: string }>();
            perlu(row !== null, 'Data pemain tidak ditemukan.');
            const s = migrasiState(JSON.parse(row.data), cfg);
            const rev = revDari(JSON.parse(row.data));
            settleWaktu(s, kini);
            const kembali = ALUN.ambilTitipan(s, l.id, true);   // escrowed goods go back to the warehouse
            await env.DB.batch([
              guardLapakAktif(env.DB, [l.id]),
              env.DB.prepare("UPDATE lapak SET status='batal', selesai=? WHERE id=?").bind(kini, l.id),
              ...tulisState(env.DB, akun.id, s, rev),
            ]);
            return { s, kembali, l };
          });
          return jsonResp({
            ok: true,
            state: hasil.s,
            meta: ringkasanEkstra(hasil.s, kini, cfg),
            pesan: hasil.kembali ? `Barang ditarik dari booth: ${ALUN.namaBarang(hasil.l.barang)} ${fmtId(hasil.l.gram)} g kembali ke gudangmu.` : 'Barang ditarik dari booth.',
          });
        }

        // ---- Admin POST routes
        if (jalan === '/admin/beri_gc') {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const siapa = String(data.akun ?? '').trim();
          const gc = data.gc;
          perlu(Number.isInteger(gc) && gc >= 1 && gc <= DONASI_GC_MAKS, `Jumlah GC 1–${fmtId(DONASI_GC_MAKS)}.`);
          const catatan = String(data.catatan ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
          perlu(siapa.length >= 2, 'Isi nama pengguna atau email akun game penerima.');
          // username and email are matched without regard to letter case (5 Dec 2026: "Budi" vs "budi" failed before)
          const row = await env.DB
            .prepare('SELECT id, username FROM akun WHERE username = ?1 COLLATE NOCASE OR email = ?2 COLLATE NOCASE LIMIT 1')
            .bind(siapa.replace(/^@/, ''), siapa.toLowerCase())
            .first<{ id: number; username: string }>();
          perlu(row !== null, `Akun “${siapa}” tidak ditemukan. Ketik minimal 2 huruf lalu pilih dari daftar saran.`);
          const cfg = await getActiveConfig(env.DB);
          const saldo = await cobaUlang(async () => {
            const pRow = await env.DB.prepare('SELECT data FROM pemain_akun WHERE akun_id=?').bind(row.id).first<{ data: string }>();
            perlu(pRow !== null, 'Pemain ini belum memulai permainan.');
            const s = migrasiState(JSON.parse(pRow.data), cfg);
            const rev = revDari(JSON.parse(pRow.data));
            settleWaktu(s, kini);
            s.koin += gc;
            s.wallet.donasi_gc = (s.wallet.donasi_gc ?? 0) + gc;
            s.wallet.self_made_provisional = false;
            pushCelebration(s, 'coin', `Terima kasih atas donasimu! +${fmtId(gc)} GC`, 'Dukunganmu membantu Terra Granuma terus berkembang. 💚', 3, kini);
            await env.DB.batch([
              ...tulisState(env.DB, row.id, s, rev),
              env.DB.prepare('INSERT INTO donasi_gc(akun_id, gc, catatan, oleh, waktu) VALUES(?,?,?,?,?)').bind(row.id, gc, catatan, akun.username, kini),
            ]);
            return s.koin;
          });
          const pesan = `${fmtId(gc)} GC diberikan kepada ${row.username}${catatan ? ` (${catatan})` : ''}. Saldonya sekarang ${fmtId(saldo)} GC.`;
          await adminCatat(env.DB, akun.username, pesan, kini);
          return jsonResp({ ok: true, pesan });
        }

        if (jalan.startsWith('/admin/event/')) {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const sub = jalan.slice('/admin/event/'.length);
          let pesan = '';
          let eid: number | undefined;
          if (sub === 'buat') {
            const res = await EVENT.buatEvent(env.DB, data, kini);
            eid = res.id;
            pesan = `Event “${res.judul}” (${res.sponsor}) dibuat.`;
          } else if (sub === 'hentikan') {
            const judul = await EVENT.hentikanEvent(env.DB, Math.trunc(Number(data.id ?? 0)), kini);
            pesan = `Event “${judul}” dihentikan.`;
          } else if (sub === 'hapus') {
            const judul = await EVENT.hapusEvent(env.DB, Math.trunc(Number(data.id ?? 0)));
            pesan = `Event “${judul}” dihapus.`;
          } else {
            throw new Error('Permintaan tidak valid.');
          }
          await adminCatat(env.DB, akun.username, pesan, kini);
          return jsonResp({ ok: true, id: eid, pesan });
        }

        if (jalan.startsWith('/admin/sponsor/')) {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const sub = jalan.slice('/admin/sponsor/'.length);
          let pesan = '';
          let sid: number | undefined;
          if (sub === 'tambah') {
            const res = await SPONSOR.tambahSponsor(env.DB, data, kini);
            sid = res.id;
            pesan = `Sponsor ${res.nama} ditambahkan.`;
          } else if (sub === 'perpanjang') {
            const res = await SPONSOR.perpanjangSponsor(env.DB, Math.trunc(Number(data.id ?? 0)), String(data.paket ?? ''), kini);
            pesan = `Masa tayang ${res.nama} diperpanjang.`;
          } else if (sub === 'hentikan') {
            const nama = await SPONSOR.hentikanSponsor(env.DB, Math.trunc(Number(data.id ?? 0)), kini);
            pesan = `Masa tayang ${nama} dihentikan.`;
          } else if (sub === 'hapus') {
            const nama = await SPONSOR.hapusSponsor(env.DB, Math.trunc(Number(data.id ?? 0)));
            pesan = `Sponsor ${nama} dihapus.`;
          } else {
            throw new Error('Permintaan tidak valid.');
          }
          await adminCatat(env.DB, akun.username, pesan, kini);
          return jsonResp({ ok: true, id: sid, pesan });
        }

        if (jalan === '/admin/feedback/hapus') {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const fid = Math.trunc(Number(data.id ?? 0));
          const res = await env.DB.prepare('DELETE FROM feedback WHERE id=?').bind(fid).run();
          perlu(Number(res.meta.changes) === 1, 'Masukan tidak ditemukan.');
          await adminCatat(env.DB, akun.username, `Hapus masukan #${fid}`, kini);
          return jsonResp({ ok: true, pesan: 'Masukan dihapus.' });
        }

        if (jalan === '/admin/blokir' || jalan === '/admin/buka_blokir' || jalan === '/admin/tutup_lapak') {
          if (!isAdmin(akun, env.TN_ADMIN_USERS)) return jsonResp({ pesan: 'Khusus akun admin.' }, 403);
          const target = Math.trunc(Number(data.id ?? 0));
          const alasan = String(data.alasan ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
          const tRow = await env.DB.prepare('SELECT username FROM akun WHERE id=?').bind(target).first<{ username: string }>();
          perlu(tRow !== null, 'Akun tidak ditemukan.');
          let pesan = '';
          if (jalan === '/admin/tutup_lapak') {
            await env.DB.prepare('UPDATE toko SET buka=0, diperbarui=? WHERE penjual_id=?').bind(kini, target).run();
            pesan = `Lapak milik ${tRow.username} ditutup admin.`;
          } else if (jalan === '/admin/blokir') {
            perlu(target !== akun.id && !isAdmin({ id: target, username: tRow.username }, env.TN_ADMIN_USERS), 'Akun admin tidak bisa diblokir.');
            await env.DB.batch([
              env.DB.prepare('INSERT OR REPLACE INTO blokir(akun_id, alasan, oleh, waktu) VALUES(?,?,?,?)').bind(target, alasan, akun.username, kini),
              env.DB.prepare('DELETE FROM sesi WHERE akun_id=?').bind(target),
              env.DB.prepare('UPDATE toko SET buka=0, diperbarui=? WHERE penjual_id=?').bind(kini, target),
              env.DB.prepare('DELETE FROM alun_hadir WHERE akun_id=?').bind(target),
            ]);
            pesan = `Akun ${tRow.username} diblokir${alasan ? ` (${alasan}).` : '.'}`;
          } else {
            const res = await env.DB.prepare('DELETE FROM blokir WHERE akun_id=?').bind(target).run();
            perlu(Number(res.meta.changes) === 1, 'Akun ini tidak sedang diblokir.');
            pesan = `Blokir akun ${tRow.username} dibuka.`;
          }
          await adminCatat(env.DB, akun.username, pesan, kini);
          return jsonResp({ ok: true, pesan });
        }

        if (jalan === '/feedback') {
          const cap = Math.trunc(Number(env.TN_FEEDBACK_LIMIT ?? 10));
          await cekRateLimit(env.DB, `fb:${akun.id}`, cap, 3600, 'Terlalu banyak kiriman masukan dalam 1 jam. Coba lagi nanti.', kini);
          const cat = String(data.category ?? 'umum').slice(0, 32);
          const rating = Math.max(1, Math.min(5, Math.trunc(Number(data.rating ?? 5) || 5)));
          const isi = String(data.message ?? '').trim().slice(0, 1000);
          perlu(isi.length >= 3, 'Tulis pesan minimal 3 karakter.');
          // sent like an e-mail to the admin: an optional subject line is kept as the first line ("Perihal: …")
          const perihal = String(data.subjek ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
          const msg = perihal ? `Perihal: ${perihal}\n${isi}` : isi;
          const ins = await env.DB
            .prepare('INSERT INTO feedback(akun_id, category, rating, message, consent, created_at) VALUES(?,?,?,?,?,?) RETURNING id')
            .bind(akun.id, cat, rating, msg, data.consent ? 1 : 0, kini)
            .first<{ id: number }>();
          return jsonResp({ ok: true, no: Number(ins?.id ?? 0), pesan: '📨 Pesanmu terkirim ke admin. Terima kasih!' });
        }

        // ---- Main Gameplay Action (/aksi)
        perlu(jalan === '/aksi', 'Permintaan tidak valid.');
        const key = String(data.key ?? '');
        perlu(key.length >= 4 && key.length <= 80, 'Permintaan tidak valid.');
        const payload: GameState = {};
        for (const [k, v] of Object.entries(data)) {
          if (k !== 'key') payload[k] = v;
        }
        if (payload.aksi === 'sandbox_topup' && !isAdmin(akun, env.TN_ADMIN_USERS)) {
          return jsonResp({ pesan: 'Toko GC Sandbox hanya untuk admin.' }, 403);
        }
        if (payload.aksi === 'reset_sim' && !isAdmin(akun, env.TN_ADMIN_USERS)) {
          return jsonResp({ pesan: 'Reset simulasi hanya untuk admin.' }, 403);
        }
        const hasil = await transaksi(env.DB, akun.id, payload, key);
        return jsonResp(hasil);
      }

      return new Response('Method Not Allowed', { status: 405, headers: SEC_HEADERS });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonResp({ pesan: angkaId(msg) }, 400);
    }
  },
};
