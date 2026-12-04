/**
 * Auth, PBKDF2-SHA256 hybrid password hashing, and session helpers for Cloudflare Workers.
 * - New accounts: native Web Crypto PBKDF2-SHA256 (100,000 iterations), stored with "v2:" prefix.
 * - Migrated Fly.io accounts: 240,000 iterations verified via @noble/hashes/pbkdf2 and transparently
 *   upgraded to "v2:" on first successful login.
 */
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';

export const SESI_DETIK = 30 * 24 * 3600;
export const COOKIE_NAME = 'tn_sesi';
export const USERNAME_RE = /^[A-Za-z0-9_.]{3,24}$/;
export const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;

const LEGACY_PBKDF2_ITER = 240_000;
const WORKER_PBKDF2_ITER = 100_000;

function toHex(buf: Uint8Array): string {
  let out = '';
  for (let i = 0; i < buf.length; i++) out += buf[i].toString(16).padStart(2, '0');
  return out;
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2WebCrypto(password: string, salt: Uint8Array, iter: number): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return toHex(new Uint8Array(bits));
}

export async function hashSandi(sandi: string): Promise<{ salt: string; hash: string }> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const digest = await pbkdf2WebCrypto(sandi, saltBytes, WORKER_PBKDF2_ITER);
  return { salt: toHex(saltBytes), hash: `v2:${digest}` };
}

export async function cekSandi(
  sandi: string,
  saltHex: string,
  storedHash: string,
): Promise<{ ok: boolean; needsUpgrade: boolean }> {
  const saltBytes = fromHex(saltHex);
  if (storedHash.startsWith('v2:')) {
    const expected = storedHash.slice(3);
    const actual = await pbkdf2WebCrypto(sandi, saltBytes, WORKER_PBKDF2_ITER);
    return { ok: timingSafeEqualStr(actual, expected), needsUpgrade: false };
  }
  // Legacy Fly.io PBKDF2-SHA256 (240,000 iterations)
  const actual = toHex(pbkdf2(sha256, new TextEncoder().encode(sandi), saltBytes, { c: LEGACY_PBKDF2_ITER, dkLen: 32 }));
  return { ok: timingSafeEqualStr(actual, storedHash), needsUpgrade: true };
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function parseCookie(req: Request, name = COOKIE_NAME): string | null {
  const raw = req.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function sessionCookieHeader(token: string, req: Request, maxAge = SESI_DETIK): string {
  const isHttps = new URL(req.url).protocol === 'https:';
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isHttps ? '; Secure' : ''}`;
}

export function clearCookieHeader(req: Request): string {
  const isHttps = new URL(req.url).protocol === 'https:';
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isHttps ? '; Secure' : ''}`;
}

export function clientIp(req: Request): string {
  return (
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('Fly-Client-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  );
}

export function isAdmin(akun: { id: number; username: string } | null, adminUsersEnv?: string): boolean {
  if (!akun) return false;
  const set = new Set(
    (adminUsersEnv ?? 'Dewa_Penguji')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean),
  );
  return set.has(akun.username.toLowerCase());
}

export async function buatSesi(db: D1Database, akunId: number, kini = Date.now() / 1000): Promise<string> {
  const token = randomToken();
  const th = await hashToken(token);
  await db.batch([
    db.prepare('DELETE FROM sesi WHERE kedaluwarsa < ?').bind(kini),
    db.prepare('INSERT INTO sesi(token, akun_id, kedaluwarsa) VALUES(?,?,?)').bind(th, akunId, kini + SESI_DETIK),
  ]);
  return token;
}

export async function akunDariRequest(db: D1Database, req: Request, kini = Date.now() / 1000): Promise<{ id: number; username: string } | null> {
  const token = parseCookie(req);
  if (!token) return null;
  const th = await hashToken(token);
  const row = await db
    .prepare(
      'SELECT a.id, a.username FROM sesi s JOIN akun a ON a.id = s.akun_id ' +
        'WHERE s.token = ? AND s.kedaluwarsa > ? AND a.id NOT IN (SELECT akun_id FROM blokir)',
    )
    .bind(th, kini)
    .first<{ id: number; username: string }>();
  return row ?? null;
}

export async function cekRateLimit(
  db: D1Database,
  kunci: string,
  maks: number,
  jendelaDetik: number,
  pesan: string,
  kini = Date.now() / 1000,
): Promise<void> {
  if (maks <= 0) return;
  const batas = kini - jendelaDetik;
  await db.prepare('DELETE FROM rate_limit WHERE kunci = ? AND waktu < ?').bind(kunci, batas).run();
  const row = await db
    .prepare('SELECT COUNT(*) AS c FROM rate_limit WHERE kunci = ? AND waktu >= ?')
    .bind(kunci, batas)
    .first<{ c: number }>();
  if (Number(row?.c ?? 0) >= maks) throw new Error(pesan);
  await db.prepare('INSERT INTO rate_limit(kunci, waktu) VALUES(?,?)').bind(kunci, kini).run();
}
