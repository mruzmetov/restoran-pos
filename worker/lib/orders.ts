/**
 * Chek (buyurtma) biznes qoidalari — qo'llanmadagi sales/services.py (7.8) ning restoran varianti.
 * HTTP haqida hech narsa bilmaydi; route'lar faqat shaklni tekshiradi va shu funksiyalarni chaqiradi.
 *
 * Qoidalar (7.8.1 dan):
 *  - narx faqat bazadan olinadi;
 *  - miqdor 0.001 gacha yaxlitlanadi va musbat bo'ladi; kasr faqat sold_by_weight uchun;
 *  - zaxira hisobi yuritiladigan mahsulotda zaxira yetishi kerak (CHECK stock >= 0 — xavfsizlik to'ri);
 *  - foizli chegirma ≤ 100, summali chegirma ≤ jami; xodimlar uchun chegara (20%) — menejer tasdig'i bilan oshadi;
 *  - naqd to'lovda berilgan pul ≥ to'lanadigan summa.
 */
import type { Context } from 'hono';
import type { AppEnv, AuthUser } from '../env';
import { checkApproval, isManager } from './auth';
import { enqueue, esc, localTime, money } from './telegram';
import { ApiError, auditStmt, fromCents, fromMilli, getSettings, int, lineTotal, nowIso, str, toCents, toMilli } from './util';

type Db = D1Database;

export interface OrderRow {
  id: number; type: string; table_id: number | null; waiter_id: number; status: string; guests: number;
  customer_name: string; phone: string; address: string; note: string;
  subtotal: number; discount: number; discount_type: string; discount_amount: number;
  service_percent: number; service_amount: number; total: number; vat_rate: number; vat_amount: number;
  discount_by: number | null; payment_method: string | null; cash_given: number; change_amount: number;
  paid_at: string | null; paid_by: number | null; shift_id: number | null; canceled_by: number | null;
  cancel_reason: string; client_id: string | null; created_at: string; updated_at: string;
  customer_id: number | null; bonus_earned: number; split_from: number | null;
  fiscal_status: string; fiscal_sign: string; fiscal_url: string;
}

/** Jami summalarni SQL ichida qayta hisoblaydi — shu sababli parallel so'rovlarda ham to'g'ri qoladi. */
export function recomputeStmts(db: Db, orderId: number) {
  const now = nowIso();
  return [
    db.prepare(
      `UPDATE orders SET subtotal = (SELECT COALESCE(SUM(total),0) FROM order_items WHERE order_id = orders.id AND status <> 'canceled'),
       updated_at = ? WHERE id = ?`,
    ).bind(now, orderId),
    db.prepare(
      `UPDATE orders SET discount_amount = MIN(subtotal, CASE discount_type
          WHEN 'percent' THEN CAST(ROUND(subtotal * discount / 10000.0) AS INTEGER) ELSE discount END) WHERE id = ?`,
    ).bind(orderId),
    db.prepare(
      `UPDATE orders SET service_amount = CASE WHEN type = 'dine_in'
          THEN CAST(ROUND((subtotal - discount_amount) * service_percent / 10000.0) AS INTEGER) ELSE 0 END WHERE id = ?`,
    ).bind(orderId),
    db.prepare(
      `UPDATE orders SET total = subtotal - discount_amount + service_amount,
         vat_amount = CAST(ROUND((subtotal - discount_amount + service_amount) * vat_rate / (10000.0 + vat_rate)) AS INTEGER)
       WHERE id = ?`,
    ).bind(orderId),
  ];
}

/** D1 xatosini xodim tushunadigan jumlaga aylantiradi. */
export function translateDbError(e: any): never {
  const msg = String(e?.message ?? e);
  if (msg.includes('ORDER_NOT_OPEN')) throw new ApiError('Chek allaqachon yopilgan yoki bekor qilingan.', 409);
  if (msg.includes('CHECK constraint failed') && msg.includes('stock'))
    throw new ApiError('Zaxira yetarli emas (boshqa kassada hozirgina sotildi). Ekranni yangilang.', 409, 'items');
  throw e;
}

export async function loadOrder(db: Db, id: number) {
  const order = await db.prepare(
    `SELECT o.*, t.name AS table_name, h.name AS hall_name, w.full_name AS waiter_name, w.username AS waiter_username
     FROM orders o LEFT JOIN tables t ON t.id = o.table_id LEFT JOIN halls h ON h.id = t.hall_id
     LEFT JOIN users w ON w.id = o.waiter_id WHERE o.id = ?`,
  ).bind(id).first<OrderRow & Record<string, any>>();
  if (!order) throw new ApiError('Chek topilmadi.', 404);
  const [itemsRes, paysRes, custRes] = await db.batch([
    db.prepare(`SELECT i.*, p.sold_by_weight, p.mxik_code FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.id`).bind(id),
    db.prepare('SELECT method, amount, reference FROM order_payments WHERE order_id = ? ORDER BY id').bind(id),
    db.prepare('SELECT id, name, phone, bonus_balance, discount_percent, visits FROM customers WHERE id = ?').bind(order.customer_id ?? 0),
  ]);
  return {
    order, items: itemsRes.results as Record<string, any>[], payments: paysRes.results as Record<string, any>[],
    customer: (custRes.results[0] as Record<string, any>) ?? null,
  };
}

/** Bazadagi ko'rinish → API ko'rinishi (so'm va kg). */
export function serializeOrder({ order: o, items, payments, customer }: Awaited<ReturnType<typeof loadOrder>>) {
  return {
    id: o.id, type: o.type, status: o.status, guests: o.guests,
    table: o.table_id ? { id: o.table_id, name: o.table_name, hall: o.hall_name } : null,
    waiter: { id: o.waiter_id, name: o.waiter_name || o.waiter_username },
    customer_name: o.customer_name, phone: o.phone, address: o.address, note: o.note,
    subtotal: fromCents(o.subtotal),
    discount: o.discount_type === 'percent' ? o.discount / 100 : fromCents(o.discount),
    discount_type: o.discount_type, discount_amount: fromCents(o.discount_amount),
    service_percent: o.service_percent / 100, service_amount: fromCents(o.service_amount),
    total: fromCents(o.total), vat_rate: o.vat_rate / 100, vat_amount: fromCents(o.vat_amount),
    payment_method: o.payment_method, cash_given: fromCents(o.cash_given), change_amount: fromCents(o.change_amount),
    paid_at: o.paid_at, shift_id: o.shift_id, cancel_reason: o.cancel_reason,
    payments: payments.map((p) => ({ method: p.method, amount: fromCents(p.amount), reference: p.reference })),
    customer: customer ? {
      id: customer.id, name: customer.name, phone: customer.phone, bonus_balance: fromCents(customer.bonus_balance),
      discount_percent: customer.discount_percent / 100, visits: customer.visits,
    } : null,
    bonus_earned: fromCents(o.bonus_earned), split_from: o.split_from,
    fiscal: { status: o.fiscal_status, sign: o.fiscal_sign, url: o.fiscal_url },
    created_at: o.created_at, updated_at: o.updated_at,
    items: items.map((i) => ({
      id: i.id, product_id: i.product_id, name: i.name, quantity: fromMilli(i.quantity), sold_by_weight: !!i.sold_by_weight,
      price: fromCents(i.price), total: fromCents(i.total), station: i.station, note: i.note, status: i.status,
      modifiers: i.modifiers, mxik_code: i.mxik_code,
      batch: i.batch, cancel_reason: i.cancel_reason, created_at: i.created_at, ready_at: i.ready_at,
    })),
  };
}

const fmtQty = (milli: number, byWeight: boolean) => `${fromMilli(milli)}${byWeight ? ' kg' : ''}`;

/** Ofitsiant o'z chekini, kassir/menejer istalgan chekni o'zgartira oladi. */
function assertCanEdit(user: AuthUser, order: OrderRow) {
  if (user.role === 'cook') throw new ApiError("Bu amal uchun huquqingiz yo'q.", 403);
  if (user.role === 'waiter' && order.waiter_id !== user.id)
    throw new ApiError("Bu chek boshqa ofitsiantga tegishli.", 403);
}

async function getOpenOrder(db: Db, id: number) {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>();
  if (!o) throw new ApiError('Chek topilmadi.', 404);
  if (o.status !== 'open') throw new ApiError('Chek allaqachon yopilgan yoki bekor qilingan.', 409);
  return o;
}

// -----------------------------------------------------------------------------
// Chek ochish
// -----------------------------------------------------------------------------
export async function createOrder(c: Context<AppEnv>, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const type = str(body.type ?? 'dine_in', 'type');
  if (!['dine_in', 'takeaway', 'delivery'].includes(type)) throw new ApiError("Noma'lum chek turi.", 400, 'type');
  const clientId = body.client_id ? str(body.client_id, 'client_id', { max: 64 }) : null;
  if (clientId) {
    const ex = await db.prepare('SELECT id FROM orders WHERE client_id = ?').bind(clientId).first<{ id: number }>();
    if (ex) return { id: ex.id, replay: true };
  }
  let tableId: number | null = null;
  if (type === 'dine_in') {
    tableId = int(body.table_id, 'table_id', { min: 1 });
    const t = await db.prepare('SELECT id FROM tables WHERE id = ? AND is_active = 1').bind(tableId).first();
    if (!t) throw new ApiError('Stol topilmadi.', 400, 'table_id');
  }
  const phone = str(body.phone, 'phone', { max: 30 });
  const address = str(body.address, 'address', { max: 300 });
  if (type === 'delivery' && (!phone || !address))
    throw new ApiError('Yetkazib berish uchun telefon va manzil kerak.', 400, !phone ? 'phone' : 'address');
  const s = await getSettings(db);
  const service = type === 'dine_in' ? Math.round(Number(s.service_percent || 0) * 100) : 0;
  const vat = Math.round(Number(s.vat_percent || 0) * 100);
  try {
    const res = await db.prepare(
      `INSERT INTO orders (type, table_id, waiter_id, guests, customer_name, phone, address, note, service_percent, vat_rate, client_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    ).bind(
      type, tableId, user.id, int(body.guests, 'guests', { min: 1, max: 100, def: 1 }),
      str(body.customer_name, 'customer_name', { max: 100 }), phone, address, str(body.note, 'note', { max: 300 }),
      service, vat, clientId,
    ).first<{ id: number }>();
    const id = res!.id;
    await auditStmt(c, 'order.open', 'order', id, { type, table_id: tableId }).run();
    if (type === 'delivery') {
      await enqueue(db, 'order.delivery', `<b>Yangi yetkazib berish #${id}</b>\nMijoz: ${esc(body.customer_name)}\nTel: ${esc(phone)}\nManzil: ${esc(address)}`).run();
    }
    return { id, replay: false };
  } catch (e: any) {
    if (clientId && String(e?.message).includes('UNIQUE')) {
      const ex = await db.prepare('SELECT id FROM orders WHERE client_id = ?').bind(clientId).first<{ id: number }>();
      if (ex) return { id: ex.id, replay: true };
    }
    throw e;
  }
}

// -----------------------------------------------------------------------------
// Taom qo'shish = oshxonaga yuborish
// -----------------------------------------------------------------------------
export async function addItems(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(user, order);

  const clientId = body.client_id ? str(body.client_id, 'client_id', { max: 64 }) : null;
  if (clientId && (await db.prepare('SELECT 1 FROM idempotency_keys WHERE key = ?').bind(clientId).first())) return;

  const rows = body.items;
  if (!Array.isArray(rows) || rows.length === 0) throw new ApiError("Kamida bitta taom bo'lishi kerak.", 400, 'items');
  if (rows.length > 100) throw new ApiError("Bir martada 100 tadan ko'p qator yuborib bo'lmaydi.", 400, 'items');

  // Bir xil taom + bir xil modifikatorlar + bir xil izoh → bitta qator.
  type Line = { product_id: number; quantity: number; note: string; modIds: number[] };
  const lines = new Map<string, Line>();
  for (const r of rows) {
    const pid = int(r?.product_id, 'items', { min: 1 });
    const qty = toMilli(r?.quantity ?? 1);
    if (qty <= 0) throw new ApiError("Miqdor noldan katta bo'lishi kerak.", 400, 'items');
    const note = str(r?.note, 'items', { max: 200 });
    const raw = r?.modifiers ?? [];
    if (!Array.isArray(raw) || raw.length > 20) throw new ApiError("Modifikatorlar ro'yxati noto'g'ri.", 400, 'items');
    const modIds = [...new Set(raw.map((x: unknown) => int(x, 'items', { min: 1 })))].sort((x, y) => x - y);
    const key = `${pid}|${modIds.join(',')}|${note}`;
    const prev = lines.get(key);
    lines.set(key, { product_id: pid, quantity: (prev?.quantity ?? 0) + qty, note, modIds });
  }
  const ids = [...new Set([...lines.values()].map((l) => l.product_id))];
  const ph = ids.map(() => '?').join(',');
  const allMods = [...new Set([...lines.values()].flatMap((l) => l.modIds))];
  const [prodRes, groupRes, modRes, recipeRes] = await db.batch([
    db.prepare(
      `SELECT p.*, COALESCE(p.station, c.station, 'kitchen') AS eff_station FROM products p
       LEFT JOIN categories c ON c.id = p.category_id WHERE p.id IN (${ph}) AND p.is_active = 1`,
    ).bind(...ids),
    db.prepare(
      `SELECT pg.product_id, g.id, g.name, g.min_select, g.max_select FROM product_modifier_groups pg
       JOIN modifier_groups g ON g.id = pg.group_id WHERE pg.product_id IN (${ph}) AND g.is_active = 1`,
    ).bind(...ids),
    db.prepare(
      `SELECT id, group_id, name, price FROM modifiers WHERE is_active = 1 AND id IN (${allMods.length ? allMods.map(() => '?').join(',') : 'NULL'})`,
    ).bind(...allMods),
    db.prepare(
      `SELECT r.product_id, r.ingredient_id, r.quantity, i.cost, i.name, i.stock, i.low_stock, i.unit FROM recipes r
       JOIN ingredients i ON i.id = r.ingredient_id WHERE r.product_id IN (${ph})`,
    ).bind(...ids),
  ]);
  const byId = new Map((prodRes.results as Record<string, any>[]).map((p) => [p.id as number, p]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new ApiError(`Noma'lum yoki o'chirilgan taom: ${missing.join(', ')}.`, 400, 'items');
  const groups = groupRes.results as any[];
  const mods = new Map((modRes.results as any[]).map((m) => [m.id as number, m]));
  const recipes = recipeRes.results as any[];

  const need = new Map<number, number>();
  const priced: { line: Line; p: Record<string, any>; price: number; label: string; unitCost: number }[] = [];
  for (const l of lines.values()) {
    const p = byId.get(l.product_id)!;
    if (!p.sold_by_weight && l.quantity % 1000 !== 0)
      throw new ApiError(`'${p.name}' dona bilan sotiladi; miqdor butun son bo'lishi kerak.`, 400, 'items');
    // Modifikatorlar: faqat shu taomga biriktirilgan guruhlardan, min/max qoidasi bilan.
    const pg = groups.filter((g) => g.product_id === p.id);
    const chosen = l.modIds.map((mid) => {
      const m = mods.get(mid);
      if (!m || !pg.some((g) => g.id === m.group_id)) throw new ApiError(`'${p.name}' uchun bunday modifikator yo'q.`, 400, 'items');
      return m;
    });
    for (const g of pg) {
      const n = chosen.filter((m) => m.group_id === g.id).length;
      if (n < g.min_select) throw new ApiError(`'${p.name}': "${g.name}" dan kamida ${g.min_select} ta tanlang.`, 400, 'items');
      if (n > g.max_select) throw new ApiError(`'${p.name}': "${g.name}" dan ko'pi bilan ${g.max_select} ta.`, 400, 'items');
    }
    if (chosen.length && p.sold_by_weight) throw new ApiError("Vazn bo'yicha sotiladigan taomga modifikator qo'shilmaydi.", 400, 'items');
    const price = p.price + chosen.reduce((s, m) => s + m.price, 0);
    const label = chosen.map((m) => (m.price ? `+${m.name}` : m.name)).join(', ');
    // Tannarx: texnologik karta bo'lsa — ingredientlardan, bo'lmasa qo'lda kiritilgan.
    const rec = recipes.filter((r) => r.product_id === p.id);
    const unitCost = rec.length ? Math.round(rec.reduce((s, r) => s + (r.cost * r.quantity) / 1000, 0)) : p.cost;
    priced.push({ line: l, p, price, label, unitCost });
    need.set(p.id, (need.get(p.id) ?? 0) + l.quantity);
  }
  for (const [pid, q] of need) {
    const p = byId.get(pid)!;
    if (p.track_stock && p.stock < q) {
      if (p.stock <= 0) throw new ApiError(`'${p.name}' tugagan (stop-list).`, 409, 'items');
      throw new ApiError(`'${p.name}' dan faqat ${fmtQty(p.stock, !!p.sold_by_weight)} qoldi.`, 409, 'items');
    }
  }

  const batchNo = ((await db.prepare('SELECT COALESCE(MAX(batch),0) AS b FROM order_items WHERE order_id = ?').bind(orderId).first<{ b: number }>())?.b ?? 0) + 1;
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [];
  if (clientId) stmts.push(db.prepare('INSERT INTO idempotency_keys (key, order_id) VALUES (?, ?)').bind(clientId, orderId));
  const ingUsed = new Map<number, number>();
  for (const { line: l, p, price, label, unitCost } of priced) {
    stmts.push(db.prepare(
      `INSERT INTO order_items (order_id, product_id, name, quantity, price, unit_cost, total, vat_rate, station, note, batch, created_by, created_at, modifiers, modifier_ids)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(orderId, p.id, p.name, l.quantity, price, unitCost, lineTotal(price, l.quantity), order.vat_rate, p.eff_station, l.note, batchNo, user.id, now, label, l.modIds.join(',')));
    // Texnologik karta bo'yicha ingredientlarni hisobdan chiqarish (qator id si bilan — bekor qilinsa aniq qaytadi).
    for (const r of recipes.filter((x) => x.product_id === p.id)) {
      const q = Math.round((r.quantity * l.quantity) / 1000);
      if (!q) continue;
      ingUsed.set(r.ingredient_id, (ingUsed.get(r.ingredient_id) ?? 0) + q);
      stmts.push(db.prepare(
        `INSERT INTO ingredient_movements (ingredient_id, kind, quantity, unit_cost, order_id, item_id, created_by)
         VALUES (?, 'sale', ?, ?, ?, (SELECT MAX(id) FROM order_items WHERE order_id = ?), ?)`,
      ).bind(r.ingredient_id, -q, r.cost, orderId, orderId, user.id));
    }
  }
  for (const [iid, q] of ingUsed) stmts.push(db.prepare('UPDATE ingredients SET stock = stock - ?, updated_at = ? WHERE id = ?').bind(q, now, iid));
  for (const [pid, q] of need) {
    const p = byId.get(pid)!;
    if (!p.track_stock) continue;
    stmts.push(db.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?').bind(q, now, pid));
    stmts.push(db.prepare("INSERT INTO stock_movements (product_id, kind, quantity, order_id, created_by) VALUES (?, 'sale', ?, ?, ?)").bind(pid, -q, orderId, user.id));
  }
  stmts.push(...recomputeStmts(db, orderId));
  try {
    await db.batch(stmts);
  } catch (e: any) {
    if (clientId && String(e?.message).includes('idempotency_keys')) return; // takroriy so'rov
    translateDbError(e);
  }

  // Kam qolgan mahsulot va ingredientlar haqida ogohlantirish (chegarani endi kesib o'tganlar).
  const alerts: D1PreparedStatement[] = [];
  for (const [pid, q] of need) {
    const p = byId.get(pid)!;
    if (p.track_stock && p.stock > p.low_stock && p.stock - q <= p.low_stock)
      alerts.push(enqueue(db, 'stock.low', `<b>Zaxira kam qoldi</b>\n${esc(p.name)}\nQoldiq: ${fmtQty(p.stock - q, !!p.sold_by_weight)}`));
  }
  const seenIng = new Set<number>();
  for (const r of recipes) {
    if (seenIng.has(r.ingredient_id) || !ingUsed.has(r.ingredient_id)) continue;
    seenIng.add(r.ingredient_id);
    const after = r.stock - ingUsed.get(r.ingredient_id)!;
    if (r.low_stock > 0 && r.stock > r.low_stock && after <= r.low_stock)
      alerts.push(enqueue(db, 'stock.low', `<b>Ombor: kam qoldi</b>\n${esc(r.name)}\nQoldiq: ${fromMilli(after)} ${r.unit}`));
  }
  if (alerts.length) await db.batch(alerts);
}

/** Qator uchun sarflangan ingredientlarni omborga qaytaradi (bir marta). */
export function refundIngredientsStmts(db: Db, itemId: number, userId: number) {
  const noRefund = "NOT EXISTS (SELECT 1 FROM ingredient_movements WHERE item_id = ? AND kind = 'refund')";
  return [
    db.prepare(
      `UPDATE ingredients SET stock = stock - (SELECT SUM(m.quantity) FROM ingredient_movements m WHERE m.item_id = ? AND m.kind = 'sale' AND m.ingredient_id = ingredients.id),
         updated_at = ?
       WHERE id IN (SELECT ingredient_id FROM ingredient_movements WHERE item_id = ? AND kind = 'sale') AND ${noRefund}`,
    ).bind(itemId, nowIso(), itemId, itemId),
    db.prepare(
      `INSERT INTO ingredient_movements (ingredient_id, kind, quantity, unit_cost, order_id, item_id, created_by, note)
       SELECT ingredient_id, 'refund', -SUM(quantity), MAX(unit_cost), MAX(order_id), item_id, ?, 'qator bekor'
       FROM ingredient_movements WHERE item_id = ? AND kind = 'sale' AND ${noRefund} GROUP BY ingredient_id`,
    ).bind(userId, itemId, itemId),
  ];
}

// -----------------------------------------------------------------------------
// Qatorni bekor qilish
// -----------------------------------------------------------------------------
export async function cancelItem(c: Context<AppEnv>, orderId: number, itemId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(user, order);
  const item = await db.prepare(
    'SELECT i.*, p.track_stock FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.id = ? AND i.order_id = ?',
  ).bind(itemId, orderId).first<Record<string, any>>();
  if (!item) throw new ApiError('Qator topilmadi.', 404);
  if (item.status === 'canceled') throw new ApiError('Qator allaqachon bekor qilingan.', 409);
  const reason = str(body.reason, 'reason', { max: 200 });
  // Oshxona hali boshlamagan bo'lsa — erkin. Tayyorlanayotgan/tayyor taom — faqat menejer (yoki uning PIN tasdig'i).
  let approver: number | null = null;
  if (item.status !== 'new' && !isManager(user.role)) {
    approver = await checkApproval(db, body.approval);
    if (!approver) throw new ApiError("Tayyorlangan taomni bekor qilish uchun menejer tasdig'i kerak.", 403, 'approval');
  }
  if (item.status !== 'new' && !reason) throw new ApiError('Sababini yozing.', 400, 'reason');
  const now = nowIso();
  const stmts = [
    db.prepare("UPDATE order_items SET status = 'canceled', canceled_by = ?, cancel_reason = ? WHERE id = ? AND status <> 'canceled'")
      .bind(approver ?? user.id, reason, itemId),
  ];
  // Hali tayyorlanmagan bo'lsa zaxiraga qaytadi; tayyorlangan bo'lsa — isrof (write_off sifatida qoladi).
  if (item.track_stock && item.status === 'new') {
    stmts.push(db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').bind(item.quantity, now, item.product_id));
    stmts.push(db.prepare("INSERT INTO stock_movements (product_id, kind, quantity, order_id, created_by, note) VALUES (?, 'refund', ?, ?, ?, 'qator bekor')").bind(item.product_id, item.quantity, orderId, user.id));
  }
  if (item.status === 'new') stmts.push(...refundIngredientsStmts(db, itemId, user.id));
  stmts.push(...recomputeStmts(db, orderId));
  stmts.push(auditStmt(c, 'order.item_cancel', 'order', orderId, { item_id: itemId, name: item.name, status_was: item.status, reason, approved_by: approver }));
  if (item.status !== 'new')
    stmts.push(enqueue(db, 'item.cancel', `<b>Taom bekor qilindi — chek #${orderId}</b>\n${esc(item.name)} × ${fromMilli(item.quantity)}\nHolati: ${item.status}\nSabab: ${esc(reason)}\nKim: ${esc(user.full_name || user.username)}`));
  try { await db.batch(stmts); } catch (e) { translateDbError(e); }
}

// -----------------------------------------------------------------------------
// Chegirma
// -----------------------------------------------------------------------------
export async function setDiscount(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(user, order);
  const type = body.discount_type === 'fixed' ? 'fixed' : 'percent';
  const value = Number(body.discount ?? 0);
  if (!Number.isFinite(value) || value < 0) throw new ApiError("Chegirma manfiy bo'lishi mumkin emas.", 400, 'discount');
  if (type === 'percent' && value > 100) throw new ApiError("Foizli chegirma 100 dan katta bo'lishi mumkin emas.", 400, 'discount');
  const stored = type === 'percent' ? Math.round(value * 100) : toCents(value, 'discount');
  if (type === 'fixed' && stored > order.subtotal) throw new ApiError('Chegirma chek summasidan katta.', 400, 'discount');
  const s = await getSettings(db);
  const max = Number(s.max_staff_discount || 20);
  const pct = type === 'percent' ? value : order.subtotal ? (stored / order.subtotal) * 100 : 0;
  let by: number | null = stored ? user.id : null;
  if (pct > max + 1e-9 && !isManager(user.role)) {
    const approver = await checkApproval(db, body.approval);
    if (!approver) throw new ApiError(`Xodimlar ${max}% gacha chegirma bera oladi. Kattarog'i uchun menejer tasdig'i kerak.`, 403, 'approval');
    by = approver;
  }
  await db.batch([
    db.prepare('UPDATE orders SET discount = ?, discount_type = ?, discount_by = ? WHERE id = ?').bind(stored, type, by, orderId),
    ...recomputeStmts(db, orderId),
    auditStmt(c, 'order.discount', 'order', orderId, { discount: value, type, approved_by: by }),
  ]);
}

/** Stolni almashtirish, mehmonlar soni, izoh, mijoz ma'lumotlari. */
export async function updateOrder(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(c.get('user'), order);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (body.table_id !== undefined && order.type === 'dine_in') {
    const tid = int(body.table_id, 'table_id', { min: 1 });
    if (!(await db.prepare('SELECT 1 FROM tables WHERE id = ? AND is_active = 1').bind(tid).first())) throw new ApiError('Stol topilmadi.', 400, 'table_id');
    sets.push('table_id = ?'); vals.push(tid);
  }
  if (body.guests !== undefined) { sets.push('guests = ?'); vals.push(int(body.guests, 'guests', { min: 1, max: 100 })); }
  for (const f of ['customer_name', 'phone', 'address', 'note'] as const)
    if (body[f] !== undefined) { sets.push(`${f} = ?`); vals.push(str(body[f], f, { max: 300 })); }
  if (body.service_percent !== undefined) {
    if (!isManager(c.get('user').role)) throw new ApiError("Xizmat haqini faqat menejer o'zgartiradi.", 403, 'service_percent');
    const sp = Number(body.service_percent);
    if (!Number.isFinite(sp) || sp < 0 || sp > 50) throw new ApiError("0..50 oralig'ida bo'lishi kerak.", 400, 'service_percent');
    sets.push('service_percent = ?'); vals.push(Math.round(sp * 100));
  }
  if (!sets.length) return;
  await db.batch([
    db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ? AND status = 'open'`).bind(...vals, orderId),
    ...recomputeStmts(db, orderId),
    auditStmt(c, 'order.update', 'order', orderId, body),
  ]);
}

// -----------------------------------------------------------------------------
// To'lov
// -----------------------------------------------------------------------------
/** To'lov usullari. Guruh — eski `payment_method` maydoni va qisqa hisobotlar uchun. */
export const PAY_METHODS = ['cash', 'card', 'visa', 'uzqr', 'click', 'payme', 'uzum', 'qr', 'bonus', 'transfer'] as const;
const PAY_GROUP: Record<string, string> = { cash: 'cash', card: 'card', visa: 'card', uzqr: 'qr', click: 'qr', payme: 'qr', uzum: 'qr', qr: 'qr', bonus: '', transfer: '' };

export async function payOrder(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const shift = await db.prepare("SELECT id FROM shifts WHERE cashier_id = ? AND status = 'open'").bind(user.id).first<{ id: number }>();
  if (!shift) throw new ApiError("To'lov qabul qilish uchun avval smenani oching.", 409, 'shift');

  // Eng yangi summalar bilan ishlash uchun avval qayta hisoblaymiz.
  await db.batch(recomputeStmts(db, orderId));
  const order = await getOpenOrder(db, orderId);
  const active = await db.prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = ? AND status <> 'canceled'").bind(orderId).first<{ n: number }>();
  if (!active?.n) throw new ApiError("Chekda taom yo'q. Bo'sh chekni bekor qiling.", 400, 'items');
  if (order.discount_type === 'fixed' && order.discount > order.subtotal)
    throw new ApiError("Chegirma chek summasidan katta bo'lib qoldi. Chegirmani o'zgartiring.", 400, 'discount');
  const customer = order.customer_id
    ? await db.prepare('SELECT * FROM customers WHERE id = ?').bind(order.customer_id).first<Record<string, any>>()
    : null;

  // 9.8: chek kichraygach summali chegirma foizi oshib ketishi mumkin — qayta tekshiramiz.
  const s = await getSettings(db);
  const max = Number(s.max_staff_discount || 20);
  const customerDiscount = !!customer && order.discount_type === 'percent' && customer.discount_percent > 0 && order.discount === customer.discount_percent;
  if (order.discount_amount && order.subtotal && !customerDiscount) {
    const pct = (order.discount_amount / order.subtotal) * 100;
    const by = order.discount_by
      ? await db.prepare('SELECT role FROM users WHERE id = ?').bind(order.discount_by).first<{ role: string }>()
      : null;
    if (pct > max + 1e-9 && !(by && (by.role === 'admin' || by.role === 'manager')) && !isManager(user.role))
      throw new ApiError(`Chegirma ${pct.toFixed(1)}% bo'lib qoldi (chegara ${max}%). Chegirmani qayta qo'ying.`, 403, 'discount');
  }

  // To'lovlar: yangi format { payments: [{method, amount, reference}] } yoki eski { payment_method }.
  let pays: { method: string; amount: number; reference: string }[];
  if (Array.isArray(body.payments)) {
    if (body.payments.length > 10) throw new ApiError("Ko'pi bilan 10 ta to'lov.", 400, 'payments');
    pays = body.payments.map((p: any) => {
      const method = String(p?.method ?? '');
      if (!(PAY_METHODS as readonly string[]).includes(method)) throw new ApiError("Noma'lum to'lov usuli.", 400, 'payments');
      const amount = toCents(p?.amount, 'payments');
      if (amount <= 0) throw new ApiError("To'lov summasi musbat bo'lishi kerak.", 400, 'payments');
      return { method, amount, reference: str(p?.reference, 'payments', { max: 64 }) };
    });
  } else {
    const method = String(body.payment_method ?? '');
    if (!(PAY_METHODS as readonly string[]).includes(method) || method === 'bonus') throw new ApiError("Noma'lum to'lov usuli.", 400, 'payment_method');
    pays = order.total > 0 ? [{ method, amount: order.total, reference: '' }] : [];
  }
  if (order.total === 0) pays = [];
  const paid = pays.reduce((a, p) => a + p.amount, 0);
  if (paid !== order.total)
    throw new ApiError(`To'lovlar yig'indisi (${money(paid)}) chek summasiga (${money(order.total)}) teng emas.`, 400, 'payments');

  const cashPart = pays.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amount, 0);
  const cashGiven = cashPart ? toCents(body.cash_given ?? fromCents(cashPart), 'cash_given') : 0;
  if (cashPart && cashGiven < cashPart)
    throw new ApiError(`Berilgan pul (${money(cashGiven)}) naqd to'lov summasidan (${money(cashPart)}) kam.`, 400, 'cash_given');

  const bonusPart = pays.filter((p) => p.method === 'bonus').reduce((a, p) => a + p.amount, 0);
  if (bonusPart) {
    if (!customer) throw new ApiError("Bonus bilan to'lash uchun chekka mijozni biriktiring.", 400, 'payments');
    if (customer.bonus_balance < bonusPart) throw new ApiError(`Mijozda faqat ${money(customer.bonus_balance)} bonus bor.`, 400, 'payments');
    const maxPct = Number(s.bonus_max_pay_percent ?? 50);
    if (bonusPart > Math.floor((order.total * maxPct) / 100))
      throw new ApiError(`Bonus bilan chekning ko'pi bilan ${maxPct}% ini to'lash mumkin.`, 400, 'payments');
  }
  const earned = customer ? Math.round(((order.total - bonusPart) * Number(s.bonus_percent || 0)) / 100) : 0;

  const groups = new Set(pays.map((p) => PAY_GROUP[p.method]));
  const summaryMethod = pays.length === 0 ? 'cash' : groups.size === 1 && !groups.has('') ? [...groups][0] : null;

  const now = nowIso();
  const mine = "EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'paid' AND paid_at = ? AND paid_by = ?)";
  const mineArgs = [orderId, now, user.id];
  const stmts: D1PreparedStatement[] = [
    db.prepare(
      `UPDATE orders SET status = 'paid', payment_method = ?, cash_given = ?, change_amount = ?, bonus_earned = ?,
         paid_at = ?, paid_by = ?, shift_id = ?, updated_at = ?
       WHERE id = ? AND status = 'open' AND total = ?`,
    ).bind(summaryMethod, cashGiven, cashGiven - cashPart, earned, now, user.id, shift.id, now, orderId, order.total),
    ...pays.map((p) => db.prepare(
      `INSERT INTO order_payments (order_id, method, amount, reference, shift_id, created_by, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${mine}`,
    ).bind(orderId, p.method, p.amount, p.reference, shift.id, user.id, now, ...mineArgs)),
  ];
  if (customer) {
    stmts.push(db.prepare(
      `UPDATE customers SET bonus_balance = bonus_balance - ? + ?, visits = visits + 1, total_spent = total_spent + ?, last_visit = ?
       WHERE id = ? AND ${mine}`,
    ).bind(bonusPart, earned, order.total, now, customer.id, ...mineArgs));
    if (bonusPart) stmts.push(db.prepare(`INSERT INTO bonus_movements (customer_id, order_id, amount, note, created_by) SELECT ?, ?, ?, 'to''lov', ? WHERE ${mine}`).bind(customer.id, orderId, -bonusPart, user.id, ...mineArgs));
    if (earned) stmts.push(db.prepare(`INSERT INTO bonus_movements (customer_id, order_id, amount, note, created_by) SELECT ?, ?, ?, 'yig''ildi', ? WHERE ${mine}`).bind(customer.id, orderId, earned, user.id, ...mineArgs));
  }
  let res;
  try { res = await db.batch(stmts); } catch (e: any) {
    if (String(e?.message).includes('bonus_balance')) throw new ApiError('Bonus yetarli emas (shu paytda sarflangan).', 409, 'payments');
    throw e;
  }
  if (!res[0].meta.changes) throw new ApiError("Chek shu paytda o'zgardi yoki yopildi. Ekranni yangilab, qayta urinib ko'ring.", 409);
  await auditStmt(c, 'order.pay', 'order', orderId, { payments: pays, total: order.total, cash_given: cashGiven, bonus_earned: earned }).run();
}

// -----------------------------------------------------------------------------
// Mijozni biriktirish (sodiqlik)
// -----------------------------------------------------------------------------
export const normPhone = (v: unknown) => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;
  return d;
};

export async function attachCustomer(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(c.get('user'), order);
  if (body.customer_id === null) {
    // Mijozni olib tashlash: uning avtomatik chegirmasi ham olinadi.
    const old = order.customer_id ? await db.prepare('SELECT discount_percent FROM customers WHERE id = ?').bind(order.customer_id).first<any>() : null;
    const resetDiscount = old && old.discount_percent > 0 && order.discount_type === 'percent' && order.discount === old.discount_percent;
    await db.batch([
      db.prepare(`UPDATE orders SET customer_id = NULL${resetDiscount ? ', discount = 0, discount_by = NULL' : ''} WHERE id = ?`).bind(orderId),
      ...recomputeStmts(db, orderId),
    ]);
    return;
  }
  let cust: Record<string, any> | null = null;
  if (body.customer_id != null) {
    cust = await db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').bind(int(body.customer_id, 'customer_id', { min: 1 })).first();
    if (!cust) throw new ApiError('Mijoz topilmadi.', 404, 'customer_id');
  } else {
    const phone = normPhone(body.phone);
    if (phone.length < 9 || phone.length > 15) throw new ApiError("Telefon raqami noto'g'ri.", 400, 'phone');
    cust = await db.prepare('SELECT * FROM customers WHERE phone = ?').bind(phone).first();
    if (!cust) {
      cust = await db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?) RETURNING *')
        .bind(str(body.name, 'name', { max: 100 }), phone).first();
      await auditStmt(c, 'customer.create', 'customer', cust!.id as number, { phone }).run();
    } else if (!cust.is_active) throw new ApiError('Bu mijoz bloklangan.', 409, 'phone');
  }
  const stmts: D1PreparedStatement[] = [
    db.prepare(`UPDATE orders SET customer_id = ?, customer_name = CASE WHEN customer_name = '' THEN ? ELSE customer_name END,
       phone = CASE WHEN phone = '' THEN ? ELSE phone END WHERE id = ? AND status = 'open'`).bind(cust!.id, cust!.name, cust!.phone, orderId),
  ];
  // Doimiy mijoz chegirmasi (menejer belgilagan) — chekda boshqa chegirma bo'lmasa avtomatik qo'llanadi.
  if (cust!.discount_percent > 0 && order.discount === 0)
    stmts.push(db.prepare("UPDATE orders SET discount = ?, discount_type = 'percent', discount_by = NULL WHERE id = ?").bind(cust!.discount_percent, orderId));
  stmts.push(...recomputeStmts(db, orderId), auditStmt(c, 'order.customer', 'order', orderId, { customer_id: cust!.id }));
  await db.batch(stmts);
}

// -----------------------------------------------------------------------------
// Chekni bo'lish: tanlangan qatorlar yangi chekka o'tadi (har kim o'zi to'laydi)
// -----------------------------------------------------------------------------
export async function splitOrder(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const order = await getOpenOrder(db, orderId);
  assertCanEdit(c.get('user'), order);
  const ids: number[] = Array.isArray(body.item_ids) ? [...new Set<number>(body.item_ids.map((x: unknown) => int(x, 'item_ids', { min: 1 })))] : [];
  if (!ids.length || ids.length > 100) throw new ApiError('Yangi chekka o\'tadigan taomlarni tanlang.', 400, 'item_ids');
  const { results } = await db.prepare("SELECT id FROM order_items WHERE order_id = ? AND status <> 'canceled'").bind(orderId).all<{ id: number }>();
  const activeIds = new Set(results.map((r) => r.id));
  if (ids.some((i) => !activeIds.has(i))) throw new ApiError('Tanlangan qator bu chekda yo\'q yoki bekor qilingan.', 400, 'item_ids');
  if (ids.length === activeIds.size) throw new ApiError("Hamma taomni ko'chirib bo'lmaydi — buning uchun stolni almashtiring.", 400, 'item_ids');
  const created = await db.prepare(
    `INSERT INTO orders (type, table_id, waiter_id, guests, customer_name, phone, address, note, service_percent, vat_rate, split_from)
     SELECT type, table_id, waiter_id, 1, '', '', address, note, service_percent, vat_rate, id FROM orders WHERE id = ? AND status = 'open' RETURNING id`,
  ).bind(orderId).first<{ id: number }>();
  if (!created) throw new ApiError('Chek allaqachon yopilgan.', 409);
  const newId = created.id;
  const ph = ids.map(() => '?').join(',');
  try {
    await db.batch([
      db.prepare(`UPDATE order_items SET order_id = ? WHERE order_id = ? AND status <> 'canceled' AND id IN (${ph})`).bind(newId, orderId, ...ids),
      db.prepare(`UPDATE ingredient_movements SET order_id = ? WHERE item_id IN (${ph})`).bind(newId, ...ids),
      ...recomputeStmts(db, orderId),
      ...recomputeStmts(db, newId),
      auditStmt(c, 'order.split', 'order', orderId, { new_order: newId, items: ids }),
    ]);
  } catch (e) { translateDbError(e); }
  return newId;
}

// -----------------------------------------------------------------------------
// Fiskal: onlayn NKM / fiskal modul uchun ma'lumot va natijani saqlash
// -----------------------------------------------------------------------------
/** Fiskal modul (OFD) ga uzatiladigan chek tarkibi: MXIK, o'lchov kodi, QQS, to'lov turlari. */
export async function fiscalPayload(db: Db, orderId: number) {
  const data = await loadOrder(db, orderId);
  const o = data.order;
  if (o.status !== 'paid') throw new ApiError("Faqat to'langan chek fiskallanadi.", 409);
  const items = data.items.filter((i) => i.status !== 'canceled');
  const prods = await db.prepare(`SELECT id, mxik_code, package_code FROM products WHERE id IN (${items.map(() => '?').join(',') || 'NULL'})`)
    .bind(...items.map((i) => i.product_id)).all<any>();
  const codes = new Map(prods.results.map((p) => [p.id, p]));
  // Chegirma va xizmat haqi qatorlar bo'yicha proporsional taqsimlanadi (fiskal chekda summa qatorlarga mos bo'lishi kerak).
  const factor = o.subtotal ? (o.total) / o.subtotal : 0;
  let rest = o.total;
  const lines = items.map((i, idx) => {
    const amount = idx === items.length - 1 ? rest : Math.round(i.total * factor);
    rest -= amount;
    const vat = Math.round((amount * i.vat_rate) / (10000 + i.vat_rate));
    const pc = codes.get(i.product_id) ?? {};
    return {
      name: i.modifiers ? `${i.name} (${i.modifiers})` : i.name, mxik: pc.mxik_code || '', package_code: pc.package_code || '',
      quantity: fromMilli(i.quantity), price: fromCents(i.price), amount: fromCents(amount),
      vat_percent: i.vat_rate / 100, vat: fromCents(vat),
    };
  });
  const by = (m: string[]) => data.payments.filter((p) => m.includes(p.method)).reduce((a, p) => a + p.amount, 0);
  return {
    order_id: o.id, time: o.paid_at, total: fromCents(o.total), vat: fromCents(o.vat_amount),
    received_cash: fromCents(by(['cash'])), received_card: fromCents(by(['card', 'visa', 'uzqr', 'click', 'payme', 'uzum', 'qr', 'transfer'])),
    received_bonus: fromCents(by(['bonus'])),
    payments: data.payments.map((p) => ({ method: p.method, amount: fromCents(p.amount) })),
    items: lines, missing_mxik: lines.filter((l) => !l.mxik).map((l) => l.name),
  };
}

export async function setFiscal(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const status = body.status === 'error' ? 'error' : 'done';
  const sign = str(body.fiscal_sign, 'fiscal_sign', { max: 64 });
  const url = str(body.url, 'url', { max: 500 });
  if (url && !/^https?:\/\//.test(url)) throw new ApiError("Havola http(s):// bilan boshlanishi kerak.", 400, 'url');
  if (status === 'done' && !sign) throw new ApiError('Fiskal belgini kiriting.', 400, 'fiscal_sign');
  const r = await db.prepare("UPDATE orders SET fiscal_status = ?, fiscal_sign = ?, fiscal_url = ? WHERE id = ? AND status = 'paid'")
    .bind(status, sign, url, orderId).run();
  if (!r.meta.changes) throw new ApiError("Faqat to'langan chekka fiskal belgi qo'yiladi.", 409);
  await auditStmt(c, 'order.fiscal', 'order', orderId, { status, sign }).run();
}

// -----------------------------------------------------------------------------
// Chekni bekor qilish (ochiq yoki to'langan)
// -----------------------------------------------------------------------------
export async function cancelOrder(c: Context<AppEnv>, orderId: number, body: Record<string, any>) {
  const db = c.env.DB;
  const user = c.get('user');
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>();
  if (!o) throw new ApiError('Chek topilmadi.', 404);
  if (o.status === 'canceled') throw new ApiError('Chek allaqachon bekor qilingan.', 409);
  const reason = str(body.reason, 'reason', { max: 200 });
  const { results: items } = await db.prepare(
    "SELECT i.*, p.track_stock FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = ? AND i.status <> 'canceled'",
  ).bind(orderId).all<Record<string, any>>();
  // Bo'sh ochiq chekni egasi o'zi yopa oladi; boshqa hollarda — menejer (7.8.4: bekor qilish menejer huquqi).
  let approver: number | null = null;
  const trivial = o.status === 'open' && items.every((i) => i.status === 'new');
  if (!trivial && !isManager(user.role)) {
    approver = await checkApproval(db, body.approval);
    if (!approver) throw new ApiError("Chekni bekor qilish uchun menejer tasdig'i kerak.", 403, 'approval');
  }
  if (!trivial && !reason) throw new ApiError('Sababini yozing.', 400, 'reason');
  if (trivial) assertCanEdit(user, o);
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [
    db.prepare("UPDATE orders SET status = 'canceled', canceled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND status = ?")
      .bind(approver ?? user.id, reason, now, orderId, o.status),
  ];
  for (const i of items) {
    // Faqat oshxonaga tegmagan zaxirali mahsulotlar (ichimliklar va h.k.) qaytadi.
    if (i.track_stock && (i.status === 'new' || o.status === 'paid' && i.station === 'none')) {
      // Faqat shu batch chekni bekor qilgan bo'lsa (parallel ikkinchi bekor qilish zaxirani ikki marta qaytarmasin).
      const mine = "EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'canceled' AND updated_at = ?)";
      stmts.push(db.prepare(`UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ? AND ${mine}`).bind(i.quantity, now, i.product_id, orderId, now));
      stmts.push(db.prepare(`INSERT INTO stock_movements (product_id, kind, quantity, order_id, created_by, note) SELECT ?, 'refund', ?, ?, ?, 'chek bekor' WHERE ${mine}`).bind(i.product_id, i.quantity, orderId, user.id, orderId, now));
    }
  }
  for (const i of items) if (i.status === 'new') stmts.push(...refundIngredientsStmts(db, i.id, user.id));
  // To'langan chek bekor qilinsa: mijoz bonusini qaytaramiz (sarflagani qaytadi, yig'gani olinadi).
  if (o.status === 'paid' && o.customer_id) {
    const used = await db.prepare("SELECT COALESCE(SUM(amount),0) AS a FROM order_payments WHERE order_id = ? AND method = 'bonus'").bind(orderId).first<{ a: number }>();
    const mine = "EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'canceled' AND updated_at = ?)";
    stmts.push(db.prepare(
      `UPDATE customers SET bonus_balance = MAX(0, bonus_balance - ?) + ?, visits = MAX(0, visits - 1), total_spent = MAX(0, total_spent - ?) WHERE id = ? AND ${mine}`,
    ).bind(o.bonus_earned, used?.a ?? 0, o.total, o.customer_id, orderId, now));
    const delta = (used?.a ?? 0) - o.bonus_earned;
    if (delta) stmts.push(db.prepare(`INSERT INTO bonus_movements (customer_id, order_id, amount, note, created_by) SELECT ?, ?, ?, 'chek bekor', ? WHERE ${mine}`).bind(o.customer_id, orderId, delta, user.id, orderId, now));
  }
  stmts.push(auditStmt(c, 'order.cancel', 'order', orderId, { status_was: o.status, total: o.total, reason, approved_by: approver }));
  if (!trivial)
    stmts.push(enqueue(db, 'order.cancel', `<b>Chek #${orderId} bekor qilindi</b>\nHolati: ${o.status === 'paid' ? "to'langan" + (o.fiscal_status === 'done' ? ' (fiskallangan — qaytarish fiskal chekini bering!)' : '') : 'ochiq'}\nSumma: ${money(o.total)}\nSabab: ${esc(reason)}\nKim: ${esc(user.full_name || user.username)}\n${localTime(c.env, now)}`));
  await db.batch(stmts);
  const check = await db.prepare('SELECT status FROM orders WHERE id = ?').bind(orderId).first<{ status: string }>();
  if (check?.status !== 'canceled') throw new ApiError("Chek shu paytda o'zgardi. Qayta urinib ko'ring.", 409);
}
