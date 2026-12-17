/** v4: mijozlar bazasi (bonus, doimiy chegirma) va stol bron qilish. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { MANAGERS, requireRole, STAFF } from '../lib/auth';
import { normPhone } from '../lib/orders';
import { addDays, ApiError, auditStmt, bool, fromCents, int, localDayStartUtc, nowIso, readJson, str, todayLocal, toCents } from '../lib/util';

const app = new Hono<AppEnv>();
const staff = requireRole(...STAFF);
const managers = requireRole(...MANAGERS);

const serializeCustomer = (r: any) => ({
  id: r.id, name: r.name, phone: r.phone, birthday: r.birthday, note: r.note, discount_percent: r.discount_percent / 100,
  bonus_balance: fromCents(r.bonus_balance), visits: r.visits, total_spent: fromCents(r.total_spent),
  average_check: r.visits ? fromCents(Math.round(r.total_spent / r.visits)) : 0, last_visit: r.last_visit,
  is_active: !!r.is_active, created_at: r.created_at,
});

// ---------------- Mijozlar ----------------
app.get('/customers', staff, async (c) => {
  const q = (c.req.query('search') ?? '').trim();
  const digits = q.replace(/\D/g, '');
  const where: string[] = [];
  const vals: unknown[] = [];
  if (q) {
    where.push(`(name LIKE ?${digits.length >= 3 ? ' OR phone LIKE ?' : ''})`);
    vals.push(`%${q}%`);
    if (digits.length >= 3) vals.push(`%${digits}%`);
  }
  const sort = c.req.query('sort') === 'spent' ? 'total_spent DESC' : 'COALESCE(last_visit, created_at) DESC';
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM customers ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort} LIMIT 300`,
  ).bind(...vals).all();
  return c.json(results.map(serializeCustomer));
});

app.get('/customers/:id', staff, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const db = c.env.DB;
  const [cust, orders, bonus] = await db.batch([
    db.prepare('SELECT * FROM customers WHERE id = ?').bind(id),
    db.prepare("SELECT id, type, status, total, paid_at, created_at FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 50").bind(id),
    db.prepare('SELECT * FROM bonus_movements WHERE customer_id = ? ORDER BY id DESC LIMIT 50').bind(id),
  ]);
  const r = cust.results[0];
  if (!r) throw new ApiError('Mijoz topilmadi.', 404);
  return c.json({
    ...serializeCustomer(r),
    orders: (orders.results as any[]).map((o) => ({ ...o, total: fromCents(o.total) })),
    bonus_history: (bonus.results as any[]).map((b) => ({ ...b, amount: fromCents(b.amount) })),
  });
});

function customerFields(b: Record<string, any>, manager: boolean) {
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) f.name = str(b.name, 'name', { max: 100 });
  if (b.phone !== undefined) {
    const p = normPhone(b.phone);
    if (p.length < 9 || p.length > 15) throw new ApiError("Telefon raqami noto'g'ri.", 400, 'phone');
    f.phone = p;
  }
  if (b.birthday !== undefined) {
    const d = str(b.birthday, 'birthday', { max: 10 });
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new ApiError('Sana YYYY-MM-DD shaklida.', 400, 'birthday');
    f.birthday = d;
  }
  if (b.note !== undefined) f.note = str(b.note, 'note', { max: 300 });
  if (b.discount_percent !== undefined) {
    if (!manager) throw new ApiError("Doimiy chegirmani faqat menejer belgilaydi.", 403, 'discount_percent');
    const v = Number(b.discount_percent);
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new ApiError("0..100 oralig'ida.", 400, 'discount_percent');
    f.discount_percent = Math.round(v * 100);
  }
  if (b.is_active !== undefined) {
    if (!manager) throw new ApiError("Huquq yo'q.", 403, 'is_active');
    f.is_active = bool(b.is_active) ? 1 : 0;
  }
  return f;
}

app.post('/customers', staff, async (c) => {
  const b = await readJson(c);
  const f = customerFields(b, MANAGERS.includes(c.get('user').role));
  if (!f.phone) throw new ApiError('Telefon raqami majburiy.', 400, 'phone');
  const keys = Object.keys(f);
  try {
    const r = await c.env.DB.prepare(`INSERT INTO customers (${keys}) VALUES (${keys.map(() => '?')}) RETURNING *`).bind(...Object.values(f)).first();
    await auditStmt(c, 'customer.create', 'customer', r!.id as number, f).run();
    return c.json(serializeCustomer(r), 201);
  } catch (e: any) {
    if (String(e?.message).includes('UNIQUE')) throw new ApiError('Bu raqam bilan mijoz bor.', 409, 'phone');
    throw e;
  }
});

app.patch('/customers/:id', staff, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const f = customerFields(await readJson(c), MANAGERS.includes(c.get('user').role));
  if (Object.keys(f).length) {
    try {
      await c.env.DB.prepare(`UPDATE customers SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id).run();
    } catch (e: any) {
      if (String(e?.message).includes('UNIQUE')) throw new ApiError('Bu raqam bilan mijoz bor.', 409, 'phone');
      throw e;
    }
    await auditStmt(c, 'customer.update', 'customer', id, f).run();
  }
  return c.json({ ok: true });
});

/** Bonusni qo'lda o'zgartirish (sovg'a, tuzatish): { amount: ±so'm, note } */
app.post('/customers/:id/bonus', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  const amount = toCents(b.amount, 'amount');
  if (!amount) throw new ApiError('Summa noldan farq qilishi kerak.', 400, 'amount');
  const note = str(b.note, 'note', { required: true, max: 200 });
  try {
    const res = await c.env.DB.batch([
      c.env.DB.prepare('UPDATE customers SET bonus_balance = bonus_balance + ? WHERE id = ?').bind(amount, id),
      c.env.DB.prepare('INSERT INTO bonus_movements (customer_id, amount, note, created_by) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM customers WHERE id = ?)').bind(id, amount, note, c.get('user').id, id),
      auditStmt(c, 'customer.bonus', 'customer', id, { amount, note }),
    ]);
    if (!res[0].meta.changes) throw new ApiError('Mijoz topilmadi.', 404);
  } catch (e: any) {
    if (String(e?.message).includes('CHECK')) throw new ApiError("Bonus manfiy bo'lib qoladi.", 400, 'amount');
    throw e;
  }
  return c.json({ ok: true });
});

// ---------------- Bron ----------------
const RES_STATUS = ['booked', 'seated', 'canceled', 'no_show'];
const serializeRes = (r: any) => ({
  id: r.id, table_id: r.table_id, table_name: r.table_name ? `${r.hall_name} · ${r.table_name}` : null,
  customer_id: r.customer_id, customer_name: r.customer_name, phone: r.phone, guests: r.guests, starts_at: r.starts_at,
  duration_min: r.duration_min, status: r.status, deposit: fromCents(r.deposit), note: r.note, order_id: r.order_id,
  created_by: r.created_by_name, created_at: r.created_at,
});

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (mahalliy kunlar). Standart: bugundan 7 kun. */
app.get('/reservations', staff, async (c) => {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(c.req.query('from') ?? '') ? c.req.query('from')! : todayLocal(c.env);
  const to = re.test(c.req.query('to') ?? '') ? c.req.query('to')! : addDays(from, 6);
  const { results } = await c.env.DB.prepare(
    `SELECT r.*, t.name AS table_name, h.name AS hall_name, COALESCE(NULLIF(u.full_name,''), u.username) AS created_by_name
     FROM reservations r LEFT JOIN tables t ON t.id = r.table_id LEFT JOIN halls h ON h.id = t.hall_id LEFT JOIN users u ON u.id = r.created_by
     WHERE r.starts_at >= ? AND r.starts_at < ? ORDER BY r.starts_at`,
  ).bind(localDayStartUtc(c.env, from), localDayStartUtc(c.env, addDays(to, 1))).all();
  return c.json(results.map(serializeRes));
});

async function resFields(db: D1Database, b: Record<string, any>, partial: boolean) {
  const f: Record<string, unknown> = {};
  if (!partial || b.starts_at !== undefined) {
    const t = new Date(String(b.starts_at ?? ''));
    if (Number.isNaN(t.getTime())) throw new ApiError("Vaqt noto'g'ri.", 400, 'starts_at');
    f.starts_at = t.toISOString();
  }
  if (b.table_id !== undefined) {
    f.table_id = b.table_id == null || b.table_id === '' ? null : int(b.table_id, 'table_id', { min: 1 });
    if (f.table_id && !(await db.prepare('SELECT 1 FROM tables WHERE id = ? AND is_active = 1').bind(f.table_id).first()))
      throw new ApiError('Stol topilmadi.', 400, 'table_id');
  }
  if (!partial || b.customer_name !== undefined) f.customer_name = str(b.customer_name, 'customer_name', { required: !partial, max: 100 });
  if (!partial || b.phone !== undefined) {
    const p = normPhone(b.phone);
    if (!partial && p.length < 9) throw new ApiError('Telefon raqami kerak.', 400, 'phone');
    f.phone = p;
  }
  if (b.guests !== undefined) f.guests = int(b.guests, 'guests', { min: 1, max: 500 });
  if (b.duration_min !== undefined) f.duration_min = int(b.duration_min, 'duration_min', { min: 15, max: 1440 });
  if (b.deposit !== undefined) f.deposit = Math.max(0, toCents(b.deposit, 'deposit'));
  if (b.note !== undefined) f.note = str(b.note, 'note', { max: 300 });
  if (b.status !== undefined) {
    if (!RES_STATUS.includes(b.status)) throw new ApiError("Noma'lum holat.", 400, 'status');
    f.status = b.status;
  }
  return f;
}

/** Bir stolda vaqti kesishgan boshqa bron bo'lmasin. */
async function assertFree(db: D1Database, tableId: number | null, startsAt: string, duration: number, exceptId = 0) {
  if (!tableId) return;
  const end = new Date(new Date(startsAt).getTime() + duration * 60000).toISOString();
  const clash = await db.prepare(
    `SELECT id, customer_name, starts_at FROM reservations WHERE table_id = ? AND status = 'booked' AND id <> ?
       AND starts_at < ? AND datetime(starts_at, '+' || duration_min || ' minutes') > datetime(?)`,
  ).bind(tableId, exceptId, end, startsAt).first<any>();
  if (clash) throw new ApiError(`Bu stol shu vaqtda band: ${clash.customer_name} (#${clash.id}).`, 409, 'table_id');
}

app.post('/reservations', staff, async (c) => {
  const db = c.env.DB;
  const b = await readJson(c);
  const f = await resFields(db, b, false);
  await assertFree(db, (f.table_id as number) ?? null, f.starts_at as string, (f.duration_min as number) ?? 120);
  // Mijoz bazasiga avtomatik qo'shiladi (keyin bonus va tarix uchun).
  const cust = await db.prepare(
    `INSERT INTO customers (name, phone) VALUES (?, ?) ON CONFLICT(phone) DO UPDATE SET name = CASE WHEN customers.name = '' THEN excluded.name ELSE customers.name END RETURNING id`,
  ).bind(f.customer_name, f.phone).first<{ id: number }>();
  f.customer_id = cust!.id;
  f.created_by = c.get('user').id;
  const keys = Object.keys(f);
  const r = await db.prepare(`INSERT INTO reservations (${keys}) VALUES (${keys.map(() => '?')}) RETURNING id`).bind(...Object.values(f)).first<{ id: number }>();
  await auditStmt(c, 'reservation.create', 'reservation', r!.id, f).run();
  return c.json({ id: r!.id }, 201);
});

app.patch('/reservations/:id', staff, async (c) => {
  const db = c.env.DB;
  const id = int(c.req.param('id'), 'id');
  const cur = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(id).first<any>();
  if (!cur) throw new ApiError('Bron topilmadi.', 404);
  const f = await resFields(db, await readJson(c), true);
  if (!Object.keys(f).length) return c.json({ ok: true });
  const next = { ...cur, ...f };
  if (next.status === 'booked') await assertFree(db, next.table_id, next.starts_at, next.duration_min, id);
  await db.batch([
    db.prepare(`UPDATE reservations SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id),
    auditStmt(c, 'reservation.update', 'reservation', id, f),
  ]);
  return c.json({ ok: true });
});

/** Mehmon keldi: stolda chek ochiladi va bron "o'tirdi" bo'ladi. */
app.post('/reservations/:id/seat', staff, async (c) => {
  const db = c.env.DB;
  const id = int(c.req.param('id'), 'id');
  const r = await db.prepare('SELECT * FROM reservations WHERE id = ?').bind(id).first<any>();
  if (!r) throw new ApiError('Bron topilmadi.', 404);
  if (r.status !== 'booked') throw new ApiError('Bron faol emas.', 409);
  if (!r.table_id) throw new ApiError('Avval bronga stol biriktiring.', 400, 'table_id');
  const s = await db.prepare("SELECT key, value FROM settings WHERE key IN ('service_percent','vat_percent')").all<any>();
  const st = Object.fromEntries(s.results.map((x) => [x.key, x.value]));
  const now = nowIso();
  const order = await db.prepare(
    `INSERT INTO orders (type, table_id, waiter_id, guests, customer_name, phone, note, service_percent, vat_rate, customer_id)
     VALUES ('dine_in', ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  ).bind(r.table_id, c.get('user').id, r.guests, r.customer_name, r.phone, r.note ? `Bron: ${r.note}` : 'Bron',
    Math.round(Number(st.service_percent || 0) * 100), Math.round(Number(st.vat_percent || 0) * 100), r.customer_id).first<{ id: number }>();
  await db.batch([
    db.prepare("UPDATE reservations SET status = 'seated', order_id = ? WHERE id = ?").bind(order!.id, id),
    auditStmt(c, 'reservation.seat', 'reservation', id, { order_id: order!.id, at: now }),
  ]);
  return c.json({ order_id: order!.id }, 201);
});

export default app;
