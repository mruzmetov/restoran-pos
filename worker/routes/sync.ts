import { Hono } from 'hono';
import type { Context, Next } from 'hono';
import type { AppEnv, Env } from '../env';
import { ApiError, nowIso } from '../lib/util';
import { LOCAL_ONLY_SETTINGS, SYNC_TABLE_MAP, SYNC_TABLES, type SyncOp } from '../lib/synctables';

/**
 * Bulut tomoni: restorandagi lokal serverdan kelgan o'zgarishlarni qabul qiladi.
 * Kirish JWT bilan emas, SYNC_KEY maxfiy kaliti bilan (x-sync-key sarlavhasi).
 */
const app = new Hono<AppEnv>();

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function requireSyncKey(c: Context<AppEnv>, next: Next) {
  const key = c.env.SYNC_KEY;
  if (!key || key.length < 16) throw new ApiError('Bulutda SYNC_KEY sozlanmagan.', 403);
  if (!timingSafeEqual(c.req.header('x-sync-key') ?? '', key)) throw new ApiError("Sinxronizatsiya kaliti noto'g'ri.", 401);
  await next();
}
app.use('/sync/*', requireSyncKey);

const colCache = new Map<string, Set<string>>();
async function columns(env: Env, table: string) {
  let s = colCache.get(table);
  if (!s) {
    const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    s = new Set(results.map((r) => r.name));
    colCache.set(table, s);
  }
  return s;
}

const setFlag = (env: Env, v: '0' | '1') =>
  env.DB.prepare("INSERT INTO settings (key, value) VALUES ('sync_in_progress', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(v);

/** Bir xil tuzilishdagi ma'lumotni yozuvchi SQL'larni tayyorlaydi (upsert yoki delete). */
export async function buildOps(env: Env, ops: SyncOp[]) {
  const stmts: D1PreparedStatement[] = [];
  for (const op of ops) {
    const t = SYNC_TABLE_MAP.get(op.t);
    if (!t) throw new ApiError(`Noma'lum jadval: ${op.t}`, 400);
    if (!Array.isArray(op.k) || op.k.length !== t.pk.length) throw new ApiError(`Kalit noto'g'ri: ${op.t}`, 400);
    if (t.name === 'settings' && LOCAL_ONLY_SETTINGS.includes(String(op.k[0]))) continue;
    const where = t.pk.map((p) => `${p} = ?`).join(' AND ');
    if (!op.row) {
      stmts.push(env.DB.prepare(`DELETE FROM ${t.name} WHERE ${where}`).bind(...op.k));
      continue;
    }
    const cols = await columns(env, t.name);
    const keys = Object.keys(op.row).filter((k) => cols.has(k));
    for (const p of t.pk) if (!keys.includes(p)) throw new ApiError(`Kalit ustuni yo'q: ${op.t}.${p}`, 400);
    const upd = keys.filter((k) => !t.pk.includes(k));
    const sql =
      `INSERT INTO ${t.name} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')}) ` +
      `ON CONFLICT(${t.pk.join(', ')}) DO ` +
      (upd.length ? `UPDATE SET ${upd.map((k) => `${k} = excluded.${k}`).join(', ')}` : 'NOTHING');
    stmts.push(env.DB.prepare(sql).bind(...keys.map((k) => (op.row as any)[k] ?? null)));
  }
  return stmts;
}

// POST /sync/push { ops: [{t, k, row|null}] } — bitta tranzaksiyada yoziladi.
app.post('/sync/push', async (c) => {
  const body = await c.req.json().catch(() => null) as { ops?: SyncOp[] } | null;
  const ops = body?.ops;
  if (!Array.isArray(ops)) throw new ApiError("ops massivi kerak.", 400);
  if (ops.length > 500) throw new ApiError("Bir martada ko'pi bilan 500 ta yozuv.", 400);
  const stmts = await buildOps(c.env, ops);
  if (stmts.length) {
    await c.env.DB.batch([
      c.env.DB.prepare('PRAGMA defer_foreign_keys = on'),
      setFlag(c.env, '1'),
      ...stmts,
      setFlag(c.env, '0'),
      c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('last_sync_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(nowIso()),
    ]);
  }
  return c.json({ ok: true, applied: stmts.length });
});

// GET /sync/export?table=orders&offset=0 — lokal serverni bulutdagi ma'lumot bilan boshlash uchun.
app.get('/sync/export', async (c) => {
  const t = SYNC_TABLE_MAP.get(c.req.query('table') ?? '');
  if (!t) throw new ApiError("Noma'lum jadval.", 400);
  const offset = Math.max(0, Number(c.req.query('offset') ?? 0) | 0);
  const { results } = await c.env.DB.prepare(`SELECT * FROM ${t.name} ORDER BY ${t.pk.join(', ')} LIMIT 1000 OFFSET ?`).bind(offset).all();
  return c.json({ table: t.name, pk: t.pk, rows: results, next: results.length === 1000 ? offset + 1000 : null });
});

// GET /sync/status — bulutdagi holat (lokal server ulanayotganda tekshiradi).
app.get('/sync/status', async (c) => {
  const counts: Record<string, number> = {};
  for (const t of ['users', 'products', 'orders']) {
    counts[t] = Number(await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first('n'));
  }
  const s = await c.env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('mirror_mode','last_sync_at')").all<{ key: string; value: string }>();
  const m = Object.fromEntries(s.results.map((r) => [r.key, r.value]));
  return c.json({ mirror_mode: m.mirror_mode === '1', last_sync_at: m.last_sync_at ?? null, counts, tables: SYNC_TABLES.map((t) => t.name) });
});

// POST /sync/claim — bulut "ko'zgu" rejimiga o'tadi: o'zgartirishlar faqat lokal serverda.
app.post('/sync/claim', async (c) => {
  await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('mirror_mode', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
  return c.json({ ok: true, mirror_mode: true });
});
// POST /sync/release — lokal serverdan voz kechib, bulutda yana to'liq ishlash.
app.post('/sync/release', async (c) => {
  await c.env.DB.prepare("INSERT INTO settings (key, value) VALUES ('mirror_mode', '0') ON CONFLICT(key) DO UPDATE SET value = '0'").run();
  return c.json({ ok: true, mirror_mode: false });
});

/** Ko'zgu rejimida bulutda faqat ko'rish mumkin (hisobotlar, tarix). */
export async function mirrorGuard(c: Context<AppEnv>, next: Next) {
  if (c.env.RUNTIME !== 'local' && c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
    const p = c.req.path;
    const allowed = p.startsWith('/api/sync/') || p === '/api/token' || p === '/api/token/refresh' || p === '/api/logout';
    if (!allowed) {
      const m = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'mirror_mode'").first<string>('value').catch(() => null);
      if (m === '1') throw new ApiError("Bu bulut nusxasi: o'zgartirishlar restorandagi lokal serverda qilinadi.", 409);
    }
  }
  await next();
}

export default app;
