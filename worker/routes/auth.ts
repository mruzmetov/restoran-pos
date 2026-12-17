import { Hono } from 'hono';
import type { AppEnv, Role } from '../env';
import { checkPasswordPolicy, hashPassword, isManager, issueTokens, rateLimit, requireAuth, verifyPassword, verifyToken } from '../lib/auth';
import { ApiError, auditStmt, nowIso, readJson, str } from '../lib/util';

const app = new Hono<AppEnv>();

/** Birinchi ishga tushirish: foydalanuvchi bo'lmasa, birinchi admin yaratiladi (standart parol yo'q). */
app.get('/setup', async (c) => {
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return c.json({ needs_setup: !n?.n });
});

app.post('/setup', async (c) => {
  const b = await readJson(c);
  const username = str(b.username, 'username', { required: true, max: 50 });
  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) throw new ApiError('Login: 3-50 lotin harf, raqam, _ . -', 400, 'username');
  const hash = await hashPassword(checkPasswordPolicy(b.password));
  const res = await c.env.DB.prepare(
    `INSERT INTO users (username, full_name, password_hash, role)
     SELECT ?, ?, ?, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id`,
  ).bind(username, str(b.full_name, 'full_name', { max: 100 }), hash).first<{ id: number }>();
  if (!res) throw new ApiError("Tizim allaqachon sozlangan.", 409);
  const s = str(b.restaurant_name, 'restaurant_name', { max: 100 });
  if (s) await c.env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'restaurant_name'").bind(s).run();
  return c.json({ id: res.id }, 201);
});

app.post('/token', async (c) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  await rateLimit(c.env.DB, `ip:${ip}`, 30, 300);
  const b = await readJson(c);
  const username = str(b.username, 'username', { required: true, max: 50 });
  const password = String(b.password ?? '');
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<any>();
  const bad = () => new ApiError("Login yoki parol noto'g'ri.", 401);
  if (!u || !u.is_active) {
    await hashPassword(password); // vaqt bo'yicha farq qilmasin
    throw bad();
  }
  if (u.locked_until && u.locked_until > nowIso())
    throw new ApiError('Hisob vaqtincha bloklangan (5 marta xato parol). 15 daqiqadan keyin urinib ko\'ring.', 429);
  if (!(await verifyPassword(password, u.password_hash))) {
    const fails = u.failed_logins + 1;
    const lock = fails >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null;
    await c.env.DB.prepare('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?').bind(lock ? 0 : fails, lock, u.id).run();
    throw bad();
  }
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login = ? WHERE id = ?').bind(nowIso(), u.id),
    c.env.DB.prepare("INSERT INTO audit_log (user_id, action, ip) VALUES (?, 'auth.login', ?)").bind(u.id, ip),
  ]);
  const tokens = await issueTokens(c.env, u);
  return c.json({ ...tokens, user: { id: u.id, username: u.username, full_name: u.full_name, role: u.role as Role } });
});

app.post('/token/refresh', async (c) => {
  const b = await readJson(c);
  const p = await verifyToken(c.env, String(b.refresh ?? ''), 'refresh');
  const u = await c.env.DB.prepare('SELECT id, role, token_version, is_active FROM users WHERE id = ?').bind(p.sub).first<any>();
  if (!u || !u.is_active || u.token_version !== p.tv) throw new ApiError('Sessiya tugagan. Qaytadan kiring.', 401);
  return c.json(await issueTokens(c.env, u));
});

app.use('/me', requireAuth);
app.use('/me/*', requireAuth);
app.use('/logout', requireAuth);

app.get('/me', (c) => c.json(c.get('user')));

/** Logout: token_version oshadi — bu foydalanuvchining barcha tokenlari bekor (8.4). */
app.post('/logout', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').bind(c.get('user').id),
    auditStmt(c, 'auth.logout'),
  ]);
  return c.json({ ok: true });
});

app.post('/me/password', async (c) => {
  const b = await readJson(c);
  const u = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(c.get('user').id).first<any>();
  if (!(await verifyPassword(String(b.old_password ?? ''), u.password_hash))) throw new ApiError("Joriy parol noto'g'ri.", 400, 'old_password');
  const hash = await hashPassword(checkPasswordPolicy(b.new_password, 'new_password'));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').bind(hash, c.get('user').id),
    auditStmt(c, 'auth.password_change'),
  ]);
  return c.json({ ok: true });
});

/** Menejer o'zining tasdiq PIN'ini o'rnatadi (4-8 raqam). */
app.post('/me/pin', async (c) => {
  if (!isManager(c.get('user').role)) throw new ApiError("PIN faqat menejer va admin uchun.", 403);
  const b = await readJson(c);
  const u = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(c.get('user').id).first<any>();
  if (!(await verifyPassword(String(b.password ?? ''), u.password_hash))) throw new ApiError("Parol noto'g'ri.", 400, 'password');
  const pin = String(b.pin ?? '');
  if (!/^\d{4,8}$/.test(pin)) throw new ApiError("PIN 4-8 ta raqam bo'lishi kerak.", 400, 'pin');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').bind(await hashPassword(pin), c.get('user').id),
    auditStmt(c, 'auth.pin_set'),
  ]);
  return c.json({ ok: true });
});

export default app;
