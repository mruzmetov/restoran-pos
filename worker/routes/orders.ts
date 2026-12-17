/** Cheklar, stollar holati va oshxona ekrani (KDS). */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { CASHIERS, isManager, requireRole, STAFF } from '../lib/auth';
import { addItems, attachCustomer, cancelItem, cancelOrder, createOrder, fiscalPayload, loadOrder, payOrder, serializeOrder, setDiscount, setFiscal, splitOrder, updateOrder } from '../lib/orders';
import { ApiError, fromCents, int, nowIso, periodFromQuery, readJson } from '../lib/util';

const app = new Hono<AppEnv>();
const staff = requireRole(...STAFF);
const oid = (c: any) => int(c.req.param('id'), 'id', { min: 1 });
const reply = async (c: any, id: number, status: 200 | 201 = 200) => c.json(serializeOrder(await loadOrder(c.env.DB, id)), status);

/** Zal xaritasi: har stol va undagi ochiq cheklar (qisqacha). */
app.get('/floor', staff, async (c) => {
  const db = c.env.DB;
  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const recent = new Date(Date.now() - 30 * 60_000).toISOString();
  const [halls, tables, open, resv] = await db.batch([
    db.prepare('SELECT id, name FROM halls WHERE is_active = 1 ORDER BY sort, name'),
    db.prepare('SELECT id, hall_id, name, seats FROM tables WHERE is_active = 1 ORDER BY sort, name'),
    db.prepare(
      `SELECT o.id, o.type, o.table_id, o.guests, o.total, o.created_at, o.waiter_id, o.customer_name, o.phone,
              u.full_name AS waiter_name, u.username AS waiter_username,
              (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id AND i.status = 'ready') AS ready_count,
              (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id AND i.status IN ('new','cooking')) AS pending_count
       FROM orders o JOIN users u ON u.id = o.waiter_id WHERE o.status = 'open' ORDER BY o.id`,
    ),
    db.prepare(
      `SELECT id, table_id, customer_name, phone, guests, starts_at FROM reservations
       WHERE status = 'booked' AND table_id IS NOT NULL AND starts_at >= ? AND starts_at < ? ORDER BY starts_at`,
    ).bind(recent, soon),
  ]);
  const reservations = resv.results as any[];
  const orders = (open.results as any[]).map((o) => ({
    id: o.id, type: o.type, table_id: o.table_id, guests: o.guests, total: fromCents(o.total), created_at: o.created_at,
    waiter: { id: o.waiter_id, name: o.waiter_name || o.waiter_username }, customer_name: o.customer_name, phone: o.phone,
    ready_count: o.ready_count, pending_count: o.pending_count,
  }));
  return c.json({
    halls: (halls.results as any[]).map((h) => ({
      ...h,
      tables: (tables.results as any[]).filter((t) => t.hall_id === h.id).map((t) => ({
        ...t, orders: orders.filter((o) => o.table_id === t.id), reservation: reservations.find((r) => r.table_id === t.id) ?? null,
      })),
    })),
    other: orders.filter((o) => o.type !== 'dine_in'),
  });
});

/** Cheklar ro'yxati: ?status=open|paid|canceled&from=&to=&waiter= */
app.get('/orders', staff, async (c) => {
  const user = c.get('user');
  const where: string[] = [];
  const vals: unknown[] = [];
  const status = c.req.query('status');
  if (status) {
    if (!['open', 'paid', 'canceled'].includes(status)) throw new ApiError("Noma'lum holat.", 400, 'status');
    where.push('o.status = ?'); vals.push(status);
  }
  if (status !== 'open') {
    const p = periodFromQuery(c);
    where.push('o.created_at >= ? AND o.created_at < ?'); vals.push(p.start, p.end);
  }
  // Ofitsiant faqat o'z cheklarini ko'radi (8.7: kassir — "own only").
  if (user.role === 'waiter') { where.push('o.waiter_id = ?'); vals.push(user.id); }
  else if (c.req.query('waiter')) { where.push('o.waiter_id = ?'); vals.push(int(c.req.query('waiter'), 'waiter')); }
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.type, o.status, o.total, o.discount_amount, o.service_amount, o.payment_method, o.created_at, o.paid_at, o.guests,
            o.customer_name, o.cancel_reason, o.fiscal_status,
            (SELECT GROUP_CONCAT(method) FROM order_payments p WHERE p.order_id = o.id) AS methods, t.name AS table_name, h.name AS hall_name, u.full_name AS waiter_name, u.username AS waiter_username
     FROM orders o LEFT JOIN tables t ON t.id = o.table_id LEFT JOIN halls h ON h.id = t.hall_id JOIN users u ON u.id = o.waiter_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 500`,
  ).bind(...vals).all<any>();
  return c.json(results.map((o) => ({
    ...o, total: fromCents(o.total), discount_amount: fromCents(o.discount_amount), service_amount: fromCents(o.service_amount),
    waiter_name: o.waiter_name || o.waiter_username,
  })));
});

app.post('/orders', staff, async (c) => {
  const body = await readJson(c);
  const { id, replay } = await createOrder(c, body);
  if (!replay && Array.isArray(body.items) && body.items.length) await addItems(c, id, { items: body.items });
  return reply(c, id, replay ? 200 : 201);
});

app.get('/orders/:id', staff, async (c) => {
  const data = await loadOrder(c.env.DB, oid(c));
  const user = c.get('user');
  if (user.role === 'waiter' && data.order.waiter_id !== user.id && data.order.status !== 'open')
    throw new ApiError("Bu chek boshqa ofitsiantga tegishli.", 403);
  return c.json(serializeOrder(data));
});

app.patch('/orders/:id', staff, async (c) => { await updateOrder(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/items', staff, async (c) => { await addItems(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/items/:item/cancel', staff, async (c) => {
  await cancelItem(c, oid(c), int(c.req.param('item'), 'item'), await readJson(c));
  return reply(c, oid(c));
});
app.post('/orders/:id/discount', staff, async (c) => { await setDiscount(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/pay', requireRole(...CASHIERS), async (c) => { await payOrder(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/customer', staff, async (c) => { await attachCustomer(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/split', staff, async (c) => {
  const newId = await splitOrder(c, oid(c), await readJson(c));
  return c.json({ original: serializeOrder(await loadOrder(c.env.DB, oid(c))), created: serializeOrder(await loadOrder(c.env.DB, newId)) }, 201);
});
app.get('/orders/:id/fiscal', requireRole(...CASHIERS), async (c) => c.json(await fiscalPayload(c.env.DB, oid(c))));
app.post('/orders/:id/fiscal', requireRole(...CASHIERS), async (c) => { await setFiscal(c, oid(c), await readJson(c)); return reply(c, oid(c)); });
app.post('/orders/:id/cancel', staff, async (c) => { await cancelOrder(c, oid(c), await readJson(c)); return reply(c, oid(c)); });

/** Ofitsiant tayyor taomni mijozga olib bordi. */
app.post('/orders/:id/served', staff, async (c) => {
  const id = oid(c);
  await c.env.DB.prepare("UPDATE order_items SET status = 'served' WHERE order_id = ? AND status = 'ready'").bind(id).run();
  return reply(c, id);
});

// ---------------- Oshxona ekrani (KDS) ----------------
const kitchenRoles = requireRole('admin', 'manager', 'cook', 'cashier');

/** ?station=kitchen|bar — so'nggi 12 soatdagi tayyorlanmagan/tayyor qatorlar, chek bo'yicha guruhlangan. */
app.get('/kitchen', kitchenRoles, async (c) => {
  const station = c.req.query('station') || 'kitchen';
  const since = new Date(Date.now() - 12 * 3600_000).toISOString();
  const { results } = await c.env.DB.prepare(
    `SELECT i.id, i.order_id, i.name, i.modifiers, i.quantity, i.note, i.status, i.batch, i.created_at, i.ready_at, i.station, p.sold_by_weight,
            o.type, o.guests, o.customer_name, o.note AS order_note, t.name AS table_name, h.name AS hall_name,
            u.full_name AS waiter_name, u.username AS waiter_username
     FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
     LEFT JOIN tables t ON t.id = o.table_id LEFT JOIN halls h ON h.id = t.hall_id JOIN users u ON u.id = o.waiter_id
     WHERE i.station = ? AND o.status <> 'canceled' AND i.created_at >= ?
       AND (i.status IN ('new','cooking') OR (i.status = 'ready' AND i.ready_at >= ?))
     ORDER BY i.created_at, i.id`,
  ).bind(station, since, new Date(Date.now() - 30 * 60_000).toISOString()).all<any>();
  const groups = new Map<string, any>();
  for (const r of results) {
    const key = `${r.order_id}:${r.batch}`;
    if (!groups.has(key)) groups.set(key, {
      key, order_id: r.order_id, batch: r.batch, type: r.type, table: r.table_name ? `${r.hall_name} · ${r.table_name}` : null,
      guests: r.guests, customer_name: r.customer_name, note: r.order_note, waiter: r.waiter_name || r.waiter_username,
      created_at: r.created_at, items: [],
    });
    groups.get(key).items.push({ id: r.id, name: r.name, modifiers: r.modifiers, quantity: r.quantity / 1000, sold_by_weight: !!r.sold_by_weight, note: r.note, status: r.status, ready_at: r.ready_at });
  }
  return c.json([...groups.values()]);
});

const NEXT: Record<string, string[]> = { new: ['cooking', 'ready'], cooking: ['ready', 'new'], ready: ['served', 'cooking'], served: [] };

/** Qator holatini o'zgartirish: { ids: [..], status } */
app.post('/kitchen/status', kitchenRoles, async (c) => {
  const b = await readJson(c);
  const status = String(b.status);
  if (!['cooking', 'ready', 'served', 'new'].includes(status)) throw new ApiError("Noma'lum holat.", 400, 'status');
  const ids: number[] = Array.isArray(b.ids) ? b.ids.map((x: unknown) => int(x, 'ids', { min: 1 })) : [];
  if (!ids.length || ids.length > 100) throw new ApiError('1..100 ta qator tanlang.', 400, 'ids');
  const allowedFrom = Object.entries(NEXT).filter(([, to]) => to.includes(status)).map(([from]) => from);
  if (status === 'new' && !isManager(c.get('user').role) && c.get('user').role !== 'cook') throw new ApiError("Huquq yo'q.", 403);
  const now = nowIso();
  const res = await c.env.DB.prepare(
    `UPDATE order_items SET status = ?, ready_at = CASE WHEN ? = 'ready' THEN ? ELSE ready_at END
     WHERE id IN (${ids.map(() => '?')}) AND status IN (${allowedFrom.map(() => '?')})`,
  ).bind(status, status, now, ...ids, ...allowedFrom).run();
  return c.json({ updated: res.meta.changes });
});

export default app;
