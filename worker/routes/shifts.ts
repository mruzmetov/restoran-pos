/** Smena va kassa (14.14): ochish, kirim/chiqim, X-hisobot, yopish (Z-hisobot). */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { CASHIERS, isManager, requireRole } from '../lib/auth';
import { enqueue, esc, localTime, money } from '../lib/telegram';
import { ApiError, auditStmt, fromCents, int, nowIso, readJson, str, toCents } from '../lib/util';

const app = new Hono<AppEnv>();
const METHOD_LABEL: Record<string, string> = {
  cash: 'Naqd', card: 'Uzcard/Humo', visa: 'Visa/Mastercard', uzqr: 'UzQR', click: 'Click', payme: 'Payme', uzum: 'Uzum', qr: 'QR', bonus: 'Bonus', transfer: "O'tkazma",
};
app.use('*', requireRole(...CASHIERS));

export async function shiftReport(db: D1Database, shiftId: number) {
  const shift = await db.prepare(
    'SELECT s.*, u.full_name, u.username FROM shifts s JOIN users u ON u.id = s.cashier_id WHERE s.id = ?',
  ).bind(shiftId).first<any>();
  if (!shift) throw new ApiError('Smena topilmadi.', 404);
  const [byMethod, counts, moves] = await db.batch([
    db.prepare(
      `SELECT p.method, SUM(p.amount) AS total, COUNT(*) AS n FROM order_payments p JOIN orders o ON o.id = p.order_id
       WHERE o.shift_id = ? AND o.status = 'paid' GROUP BY p.method`,
    ).bind(shiftId),
    db.prepare(
      `SELECT COUNT(*) FILTER (WHERE status = 'paid') AS paid_count, COUNT(*) FILTER (WHERE status = 'canceled') AS canceled_count,
              COALESCE(SUM(total) FILTER (WHERE status = 'paid'), 0) AS revenue,
              COALESCE(SUM(discount_amount) FILTER (WHERE status = 'paid'), 0) AS discounts,
              COALESCE(SUM(service_amount) FILTER (WHERE status = 'paid'), 0) AS service,
              COALESCE(SUM(vat_amount) FILTER (WHERE status = 'paid'), 0) AS vat
       FROM orders WHERE shift_id = ?`,
    ).bind(shiftId),
    db.prepare('SELECT COALESCE(SUM(amount) FILTER (WHERE amount > 0),0) AS cash_in, COALESCE(-SUM(amount) FILTER (WHERE amount < 0),0) AS cash_out FROM cash_movements WHERE shift_id = ?').bind(shiftId),
  ]);
  // Qisqa guruhlar (eski ko'rinish uchun) + har bir usul alohida (Click, Payme, UzQR ...).
  const paid: Record<string, number> = { cash: 0, card: 0, qr: 0, other: 0 };
  const methods: Record<string, number> = {};
  const GROUP: Record<string, string> = { cash: 'cash', card: 'card', visa: 'card', uzqr: 'qr', click: 'qr', payme: 'qr', uzum: 'qr', qr: 'qr' };
  for (const r of byMethod.results as any[]) {
    methods[r.method] = (methods[r.method] ?? 0) + r.total;
    const g = GROUP[r.method] ?? 'other';
    paid[g] += r.total;
  }
  const k = (counts.results as any[])[0];
  const m = (moves.results as any[])[0];
  const expected = shift.opening_float + paid.cash + m.cash_in - m.cash_out;
  return {
    id: shift.id, kind: shift.status === 'open' ? 'X' : 'Z', status: shift.status,
    cashier: shift.full_name || shift.username, opened_at: shift.opened_at, closed_at: shift.closed_at,
    opening_float: fromCents(shift.opening_float),
    paid: { cash: fromCents(paid.cash), card: fromCents(paid.card), qr: fromCents(paid.qr), other: fromCents(paid.other) },
    methods: Object.fromEntries(Object.entries(methods).map(([k, v]) => [k, fromCents(v)])),
    paid_count: k.paid_count, canceled_count: k.canceled_count, revenue: fromCents(k.revenue),
    discounts: fromCents(k.discounts), service: fromCents(k.service), vat: fromCents(k.vat),
    cash_in: fromCents(m.cash_in), cash_out: fromCents(m.cash_out),
    expected_cash: fromCents(shift.status === 'open' ? expected : shift.expected_cash),
    counted_cash: fromCents(shift.counted_cash), difference: fromCents(shift.difference), note: shift.note,
    _expected_cents: expected,
  };
}
const publicReport = ({ _expected_cents, ...r }: Awaited<ReturnType<typeof shiftReport>>) => r;

app.get('/current', async (c) => {
  const s = await c.env.DB.prepare("SELECT id FROM shifts WHERE cashier_id = ? AND status = 'open'").bind(c.get('user').id).first<{ id: number }>();
  return c.json(s ? publicReport(await shiftReport(c.env.DB, s.id)) : null);
});

app.post('/open', async (c) => {
  const b = await readJson(c);
  const float = toCents(b.opening_float ?? 0, 'opening_float');
  if (float < 0) throw new ApiError("Manfiy bo'lishi mumkin emas.", 400, 'opening_float');
  try {
    const r = await c.env.DB.prepare('INSERT INTO shifts (cashier_id, opening_float) VALUES (?, ?) RETURNING id').bind(c.get('user').id, float).first<{ id: number }>();
    await auditStmt(c, 'shift.open', 'shift', r!.id, { opening_float: float }).run();
    return c.json(publicReport(await shiftReport(c.env.DB, r!.id)), 201);
  } catch (e: any) {
    if (String(e?.message).includes('UNIQUE')) throw new ApiError('Sizda ochiq smena bor.', 409);
    throw e;
  }
});

async function myOpenShift(c: any) {
  const s = await c.env.DB.prepare("SELECT * FROM shifts WHERE cashier_id = ? AND status = 'open'").bind(c.get('user').id).first();
  if (!s) throw new ApiError("Ochiq smena yo'q.", 409);
  return s as any;
}

app.post('/cash', async (c) => {
  const s = await myOpenShift(c);
  const b = await readJson(c);
  const amount = toCents(b.amount, 'amount');
  if (!amount) throw new ApiError("Summa noldan farq qilishi kerak.", 400, 'amount');
  const reason = str(b.reason, 'reason', { required: true, max: 200 });
  if (amount < 0) {
    const r = await shiftReport(c.env.DB, s.id);
    if (-amount > r._expected_cents) throw new ApiError('Kassada buncha naqd pul yo\'q.', 400, 'amount');
  }
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO cash_movements (shift_id, amount, reason, created_by) VALUES (?,?,?,?)').bind(s.id, amount, reason, c.get('user').id),
    auditStmt(c, 'shift.cash', 'shift', s.id, { amount, reason }),
  ]);
  return c.json(publicReport(await shiftReport(c.env.DB, s.id)));
});

app.post('/close', async (c) => {
  const s = await myOpenShift(c);
  const b = await readJson(c);
  const counted = toCents(b.counted_cash, 'counted_cash');
  if (counted < 0) throw new ApiError("Manfiy bo'lishi mumkin emas.", 400, 'counted_cash');
  const r = await shiftReport(c.env.DB, s.id);
  const diff = counted - r._expected_cents;
  const now = nowIso();
  const user = c.get('user');
  const text = [
    `<b>Smena #${s.id} yopildi (Z-hisobot)</b>`,
    `Kassir: ${esc(r.cashier)}`,
    `Tushum: <b>${money(Math.round((r.revenue ?? 0) * 100))}</b> (${r.paid_count} ta chek)`,
    ...Object.entries(r.methods).map(([k, v]) => `${METHOD_LABEL[k] ?? k}: ${money(Math.round((v ?? 0) * 100))}`),
    `Kutilgan naqd: ${money(r._expected_cents)} · Sanalgan: ${money(counted)}`,
    `Farq: <b>${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))}</b>`,
    localTime(c.env, now),
  ].join('\n');
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE shifts SET status = 'closed', closed_at = ?, closed_by = ?, expected_cash = ?, counted_cash = ?, difference = ?, note = ? WHERE id = ? AND status = 'open'",
    ).bind(now, user.id, r._expected_cents, counted, diff, str(b.note, 'note', { max: 255 }), s.id),
    auditStmt(c, 'shift.close', 'shift', s.id, { expected: r._expected_cents, counted, diff }),
    enqueue(c.env.DB, 'shift.close', text),
  ]);
  if (!res[0].meta.changes) throw new ApiError('Smena allaqachon yopilgan.', 409);
  return c.json(publicReport(await shiftReport(c.env.DB, s.id)));
});

/** Smenalar tarixi: menejer hammasini, kassir o'zinikini. */
app.get('/', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT s.*, u.full_name, u.username FROM shifts s JOIN users u ON u.id = s.cashier_id
     ${isManager(user.role) ? '' : 'WHERE s.cashier_id = ?'} ORDER BY s.id DESC LIMIT 100`,
  ).bind(...(isManager(user.role) ? [] : [user.id])).all<any>();
  return c.json(results.map((s) => ({
    id: s.id, cashier: s.full_name || s.username, status: s.status, opened_at: s.opened_at, closed_at: s.closed_at,
    opening_float: fromCents(s.opening_float), expected_cash: fromCents(s.expected_cash), counted_cash: fromCents(s.counted_cash), difference: fromCents(s.difference),
  })));
});

app.get('/:id', async (c) => {
  const id = int(c.req.param('id'), 'id');
  const r = await shiftReport(c.env.DB, id);
  const owner = await c.env.DB.prepare('SELECT cashier_id FROM shifts WHERE id = ?').bind(id).first<any>();
  if (!isManager(c.get('user').role) && owner?.cashier_id !== c.get('user').id) throw new ApiError("Huquq yo'q.", 403);
  return c.json(publicReport(r));
});

export default app;
