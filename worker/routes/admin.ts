/** Foydalanuvchilar, sozlamalar, audit jurnali, Telegram navbati. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { checkPasswordPolicy, hashPassword, MANAGERS, requireRole } from '../lib/auth';
import { flushOutbox } from '../lib/telegram';
import { ApiError, auditStmt, bool, getSettings, int, readJson, str } from '../lib/util';

const app = new Hono<AppEnv>();
const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'cook'];

// ---- Foydalanuvchilar (faqat admin) ----
app.get('/users', requireRole('admin'), async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, username, full_name, role, is_active, last_login, created_at, pin_hash IS NOT NULL AS has_pin FROM users ORDER BY is_active DESC, role, username',
  ).all();
  return c.json(results.map((u: any) => ({ ...u, is_active: !!u.is_active, has_pin: !!u.has_pin })));
});

app.post('/users', requireRole('admin'), async (c) => {
  const b = await readJson(c);
  const username = str(b.username, 'username', { required: true, max: 50 });
  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) throw new ApiError('Login: 3-50 lotin harf, raqam, _ . -', 400, 'username');
  if (!ROLES.includes(b.role)) throw new ApiError("Noma'lum rol.", 400, 'role');
  const hash = await hashPassword(checkPasswordPolicy(b.password));
  try {
    const r = await c.env.DB.prepare('INSERT INTO users (username, full_name, password_hash, role) VALUES (?,?,?,?) RETURNING id')
      .bind(username, str(b.full_name, 'full_name', { max: 100 }), hash, b.role).first<{ id: number }>();
    await auditStmt(c, 'user.create', 'user', r!.id, { username, role: b.role }).run();
    return c.json({ id: r!.id }, 201);
  } catch (e: any) {
    if (String(e?.message).includes('UNIQUE')) throw new ApiError('Bu login band.', 409, 'username');
    throw e;
  }
});

app.patch('/users/:id', requireRole('admin'), async (c) => {
  const id = int(c.req.param('id'), 'id', { min: 1 });
  const b = await readJson(c);
  const me = c.get('user');
  const sets: string[] = [];
  const vals: unknown[] = [];
  let revoke = false;
  if (b.full_name !== undefined) { sets.push('full_name = ?'); vals.push(str(b.full_name, 'full_name', { max: 100 })); }
  if (b.role !== undefined) {
    if (!ROLES.includes(b.role)) throw new ApiError("Noma'lum rol.", 400, 'role');
    if (id === me.id && b.role !== 'admin') throw new ApiError("O'zingizni admin rolidan tushira olmaysiz.", 400, 'role');
    sets.push('role = ?'); vals.push(b.role); revoke = true;
  }
  if (b.is_active !== undefined) {
    if (id === me.id && !bool(b.is_active)) throw new ApiError("O'zingizni bloklay olmaysiz.", 400, 'is_active');
    sets.push('is_active = ?'); vals.push(bool(b.is_active) ? 1 : 0); revoke = true;
  }
  if (b.password) { sets.push('password_hash = ?'); vals.push(await hashPassword(checkPasswordPolicy(b.password))); revoke = true; }
  if (b.pin) {
    if (!/^\d{4,8}$/.test(String(b.pin))) throw new ApiError("PIN 4-8 ta raqam bo'lishi kerak.", 400, 'pin');
    sets.push('pin_hash = ?'); vals.push(await hashPassword(String(b.pin)));
  }
  if (revoke) sets.push('token_version = token_version + 1');
  if (!sets.length) return c.json({ ok: true });
  const res = await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  if (!res.meta.changes) throw new ApiError('Foydalanuvchi topilmadi.', 404);
  const { password, pin, ...safe } = b;
  await auditStmt(c, 'user.update', 'user', id, { ...safe, password_changed: !!password, pin_changed: !!pin }).run();
  return c.json({ ok: true });
});

/** Ro'yxatlar uchun qisqa xodimlar ro'yxati (menejerlar). */
app.get('/staff', requireRole(...MANAGERS), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, username, full_name, role FROM users WHERE is_active = 1 ORDER BY full_name").all();
  return c.json(results);
});

// ---- Sozlamalar ----
const SETTING_KEYS: Record<string, (v: unknown) => string> = {
  restaurant_name: (v) => str(v, 'restaurant_name', { required: true, max: 100 }),
  address: (v) => str(v, 'address', { max: 200 }),
  phone: (v) => str(v, 'phone', { max: 50 }),
  receipt_footer: (v) => str(v, 'receipt_footer', { max: 300 }),
  service_percent: (v) => pct(v, 'service_percent', 50),
  vat_percent: (v) => pct(v, 'vat_percent', 30),
  max_staff_discount: (v) => pct(v, 'max_staff_discount', 100),
  bonus_percent: (v) => pct(v, 'bonus_percent', 30),
  bonus_max_pay_percent: (v) => pct(v, 'bonus_max_pay_percent', 100),
  public_menu: (v) => (v === true || v === '1' || v === 1 ? '1' : '0'),
  fiscal_warn: (v) => (v === true || v === '1' || v === 1 ? '1' : '0'),
  payment_methods: (v) => {
    const all = ['cash', 'card', 'visa', 'uzqr', 'click', 'payme', 'uzum', 'qr', 'transfer'];
    const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter((x) => all.includes(x));
    if (!list.length) throw new ApiError("Kamida bitta to'lov usuli kerak.", 400, 'payment_methods');
    return [...new Set(list)].join(',');
  },
};
function pct(v: unknown, field: string, max: number) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new ApiError(`0..${max} oralig'ida bo'lishi kerak.`, 400, field);
  return String(n);
}

app.get('/settings', async (c) => c.json(await getSettings(c.env.DB)));

app.put('/settings', requireRole('admin'), async (c) => {
  const b = await readJson(c);
  const stmts = Object.entries(b)
    .filter(([k]) => k in SETTING_KEYS)
    .map(([k, v]) => c.env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(k, SETTING_KEYS[k](v)));
  if (stmts.length) await c.env.DB.batch([...stmts, auditStmt(c, 'settings.update', 'settings', null, b)]);
  return c.json(await getSettings(c.env.DB));
});

// ---- Audit jurnali ----
app.get('/audit', requireRole(...MANAGERS), async (c) => {
  const limit = int(c.req.query('limit'), 'limit', { min: 1, max: 500, def: 100 });
  const before = c.req.query('before') ? int(c.req.query('before'), 'before') : 1e15;
  const { results } = await c.env.DB.prepare(
    `SELECT a.*, u.username, u.full_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.id < ? ORDER BY a.id DESC LIMIT ?`,
  ).bind(before, limit).all();
  return c.json(results);
});

// ---- Telegram navbati ----
app.get('/notifications', requireRole(...MANAGERS), async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 100').all();
  return c.json({ configured: !!(c.env.TELEGRAM_BOT_TOKEN && c.env.TELEGRAM_CHAT_ID), items: results });
});

app.post('/notifications/test', requireRole('admin'), async (c) => {
  if (!c.env.TELEGRAM_BOT_TOKEN || !c.env.TELEGRAM_CHAT_ID)
    throw new ApiError("TELEGRAM_BOT_TOKEN va TELEGRAM_CHAT_ID sozlanmagan (wrangler secret).", 400);
  await c.env.DB.prepare("INSERT INTO notifications (kind, text) VALUES ('test', '<b>Sinov xabari</b>\nRestoran POS ulandi ✅')").run();
  await flushOutbox(c.env, 5);
  return c.json({ ok: true });
});

app.post('/notifications/:id/retry', requireRole(...MANAGERS), async (c) => {
  await c.env.DB.prepare("UPDATE notifications SET status = 'pending', attempts = 0 WHERE id = ? AND status = 'failed'").bind(int(c.req.param('id'), 'id')).run();
  return c.json({ ok: true });
});

export default app;
