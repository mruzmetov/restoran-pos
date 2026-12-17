import type { Context } from 'hono';
import type { AppEnv, Env } from '../env';

/** Biznes qoidasi buzilganda (qo'llanma 7.8: SaleError). API uni 400/409 ga aylantiradi. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: 400 | 401 | 403 | 404 | 409 | 429 = 400,
    public field?: string,
  ) {
    super(message);
  }
}

// ---- Pul va miqdor ----------------------------------------------------------
// API so'm (masalan 45000.5) va miqdor (0.75) bilan ishlaydi, baza esa tiyin va mingdan birlarda.
export const toCents = (v: unknown, field = 'amount'): number => {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) throw new ApiError("Son bo'lishi kerak.", 400, field);
  return Math.round(n * 100);
};
export const fromCents = (c: number | null | undefined) => (c == null ? null : c / 100);
export const toMilli = (v: unknown, field = 'quantity'): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ApiError("Miqdor son bo'lishi kerak.", 400, field);
  return Math.round(n * 1000);
};
export const fromMilli = (m: number) => m / 1000;
/** price (tiyin, 1 birlik uchun) × quantity (mingdan bir) → tiyin, bir marta yaxlitlanadi. */
export const lineTotal = (price: number, qtyMilli: number) => Math.round((price * qtyMilli) / 1000);

export const nowIso = () => new Date().toISOString();

// ---- Vaqt mintaqasi va "bugun" (qo'llanma 5.10, 11.3) -------------------------
export const tzOffset = (env: Env) => Number(env.TZ_OFFSET_MINUTES ?? 300);
/** Mahalliy sana (YYYY-MM-DD) → shu kun boshlanishining UTC ISO vaqti. */
export function localDayStartUtc(env: Env, day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - tzOffset(env) * 60000).toISOString();
}
export function todayLocal(env: Env): string {
  return new Date(Date.now() + tzOffset(env) * 60000).toISOString().slice(0, 10);
}
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (to kiritilgan kun) → [start, end) UTC */
export function periodFromQuery(c: Context<AppEnv>) {
  const today = todayLocal(c.env);
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(c.req.query('from') ?? '') ? c.req.query('from')! : today;
  const to = re.test(c.req.query('to') ?? '') ? c.req.query('to')! : from;
  if (to < from) throw new ApiError("'to' sanasi 'from' dan oldin bo'lishi mumkin emas.", 400, 'to');
  return { from, to, start: localDayStartUtc(c.env, from), end: localDayStartUtc(c.env, addDays(to, 1)) };
}

// ---- Sozlamalar --------------------------------------------------------------
export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

// ---- Audit (qo'llanma 15.12) -------------------------------------------------
export function auditStmt(c: Context<AppEnv>, action: string, entity = '', entityId: number | null = null, details: unknown = {}) {
  const user = c.get('user');
  const ip = c.req.header('cf-connecting-ip') ?? '';
  return c.env.DB.prepare(
    'INSERT INTO audit_log (user_id, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?)',
  ).bind(user?.id ?? null, action, entity, entityId, JSON.stringify(details), ip);
}

// ---- Kiritilgan ma'lumotni tekshirish (15.8) ---------------------------------
export function str(v: unknown, field: string, { max = 200, required = false } = {}): string {
  if (v == null) {
    if (required) throw new ApiError('Majburiy maydon.', 400, field);
    return '';
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw new ApiError("Matn bo'lishi kerak.", 400, field);
  const s = String(v).trim();
  if (required && !s) throw new ApiError('Majburiy maydon.', 400, field);
  if (s.length > max) throw new ApiError(`Eng ko'pi ${max} belgi.`, 400, field);
  return s;
}
export function int(v: unknown, field: string, { min = -Infinity, max = Infinity, def }: { min?: number; max?: number; def?: number } = {}): number {
  if (v == null || v === '') {
    if (def !== undefined) return def;
    throw new ApiError('Majburiy maydon.', 400, field);
  }
  const n = Number(v);
  if (!Number.isInteger(n)) throw new ApiError("Butun son bo'lishi kerak.", 400, field);
  if (n < min || n > max) throw new ApiError(`${min}..${max} oralig'ida bo'lishi kerak.`, 400, field);
  return n;
}
export const bool = (v: unknown, def = false) => (v == null ? def : v === true || v === 1 || v === '1' || v === 'true');

export async function readJson(c: Context<AppEnv>): Promise<Record<string, any>> {
  try {
    const body = await c.req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new ApiError("So'rov tanasi JSON obyekt bo'lishi kerak.");
  }
}
