import { createMiddleware } from 'hono/factory';
import { sign, verify } from 'hono/jwt';
import type { AppEnv, AuthUser, Env, Role } from '../env';
import { ApiError } from './util';

// ---- Parol xeshlash: PBKDF2-SHA256 (Web Crypto; 100 000 — Workers'dagi yuqori chegara) ----
const ITER = 100_000;
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITER))}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [scheme, iter, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const actual = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0; // doimiy vaqtli taqqoslash
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

/** Parol siyosati (15.4): kamida 8 belgi, harf va raqam. */
export function checkPasswordPolicy(pw: unknown, field = 'password'): string {
  if (typeof pw !== 'string' || pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw))
    throw new ApiError("Parol kamida 8 belgi, harf va raqamdan iborat bo'lishi kerak.", 400, field);
  if (pw.length > 128) throw new ApiError('Parol juda uzun.', 400, field);
  return pw;
}

// ---- JWT: access (15 daqiqa) + refresh (12 soat — bitta ish kuni) (8.4) ----
export const ACCESS_TTL = 15 * 60;
export const REFRESH_TTL = 12 * 60 * 60;

export async function issueTokens(env: Env, u: { id: number; role: Role; token_version: number }) {
  const now = Math.floor(Date.now() / 1000);
  const access = await sign({ sub: u.id, role: u.role, tv: u.token_version, typ: 'access', iat: now, exp: now + ACCESS_TTL }, env.JWT_SECRET, 'HS256');
  const refresh = await sign({ sub: u.id, tv: u.token_version, typ: 'refresh', iat: now, exp: now + REFRESH_TTL }, env.JWT_SECRET, 'HS256');
  return { access, refresh };
}

export async function verifyToken(env: Env, token: string, typ: 'access' | 'refresh') {
  try {
    const p = (await verify(token, env.JWT_SECRET, 'HS256')) as any;
    if (p.typ !== typ) throw new Error();
    return p as { sub: number; tv: number; role?: Role };
  } catch {
    throw new ApiError("Token yaroqsiz yoki muddati o'tgan.", 401);
  }
}

/** Har so'rovda foydalanuvchini bazadan tekshiramiz: bloklangan yoki logout qilingan bo'lsa token darhol bekor. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const h = c.req.header('authorization') ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) throw new ApiError('Tizimga kiring.', 401);
  const p = await verifyToken(c.env, token, 'access');
  const u = await c.env.DB.prepare(
    'SELECT id, username, full_name, role, is_active, token_version FROM users WHERE id = ?',
  ).bind(p.sub).first<AuthUser & { is_active: number; token_version: number }>();
  if (!u || !u.is_active || u.token_version !== p.tv) throw new ApiError('Sessiya tugagan. Qaytadan kiring.', 401);
  c.set('user', { id: u.id, username: u.username, full_name: u.full_name, role: u.role });
  await next();
});

/** Rol tekshiruvi serverda (8.9). Klient tomonda yashirish — faqat qulaylik. */
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!roles.includes(c.get('user').role)) throw new ApiError("Bu amal uchun huquqingiz yo'q.", 403);
    await next();
  });

export const STAFF: Role[] = ['admin', 'manager', 'cashier', 'waiter'];
export const MANAGERS: Role[] = ['admin', 'manager'];
export const CASHIERS: Role[] = ['admin', 'manager', 'cashier'];
export const isManager = (r: Role) => r === 'admin' || r === 'manager';

/**
 * Menejer tasdig'i (14.9): kassir/ofitsiant chegaradan katta chegirma yoki
 * oshxonaga ketgan taomni bekor qilishda menejer login + PIN kiritadi.
 */
export async function checkApproval(db: D1Database, approval: any): Promise<number | null> {
  if (!approval || typeof approval !== 'object') return null;
  const username = String(approval.username ?? '');
  const pin = String(approval.pin ?? '');
  if (!username || !pin) return null;
  const m = await db.prepare(
    "SELECT id, pin_hash FROM users WHERE username = ? AND is_active = 1 AND role IN ('admin','manager')",
  ).bind(username).first<{ id: number; pin_hash: string | null }>();
  if (!m || !(await verifyPassword(pin, m.pin_hash))) throw new ApiError("Menejer login yoki PIN noto'g'ri.", 403, 'approval');
  return m.id;
}

// ---- Urinishlarni cheklash (15.6) ----
export async function rateLimit(db: D1Database, key: string, limit: number, windowSec: number) {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?').bind(key).first<{ count: number; window_start: number }>();
  if (!row || now - row.window_start >= windowSec) {
    await db.prepare('INSERT OR REPLACE INTO login_attempts (key, count, window_start) VALUES (?, 1, ?)').bind(key, now).run();
    return;
  }
  if (row.count >= limit) throw new ApiError("Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring.", 429);
  await db.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?').bind(key).run();
}
