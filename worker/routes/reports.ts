/** Moliyaviy hisobotlar (11-bob). Hammasi to'langan cheklardan, paid_at bo'yicha, restoran vaqti bilan. */
import { Hono } from 'hono';
import type { AppEnv, Env } from '../env';
import { MANAGERS, requireRole } from '../lib/auth';
import { enqueue, esc, money } from '../lib/telegram';
import { addDays, fromCents, getSettings, localDayStartUtc, periodFromQuery, todayLocal, tzOffset } from '../lib/util';

const app = new Hono<AppEnv>();
app.use('*', requireRole(...MANAGERS));

const PAID = "o.status = 'paid' AND o.paid_at >= ? AND o.paid_at < ?";
const tzMod = (env: Env) => `'${tzOffset(env) >= 0 ? '+' : ''}${tzOffset(env)} minutes'`;

export async function summary(db: D1Database, start: string, end: string) {
  const r = await db.prepare(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(subtotal),0) AS gross,
            COALESCE(SUM(discount_amount),0) AS discounts, COALESCE(SUM(service_amount),0) AS service,
            COALESCE(SUM(vat_amount),0) AS vat, COALESCE(SUM(guests),0) AS guests
     FROM orders o WHERE ${PAID}`,
  ).bind(start, end).first<any>();
  const cost = await db.prepare(
    `SELECT COALESCE(SUM(i.unit_cost * i.quantity / 1000),0) AS cost FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE ${PAID} AND i.status <> 'canceled'`,
  ).bind(start, end).first<any>();
  const canceled = await db.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM orders WHERE status = 'canceled' AND updated_at >= ? AND updated_at < ?",
  ).bind(start, end).first<any>();
  const net = r.revenue - r.vat;
  return {
    orders: r.orders, guests: r.guests, revenue: fromCents(r.revenue), gross: fromCents(r.gross), discounts: fromCents(r.discounts),
    service: fromCents(r.service), vat: fromCents(r.vat), average_check: r.orders ? fromCents(Math.round(r.revenue / r.orders)) : 0,
    cost: fromCents(Math.round(cost.cost)), gross_margin: fromCents(Math.round(net - cost.cost)),
    canceled_count: canceled.n, canceled_total: fromCents(canceled.total),
    food_cost_percent: r.revenue ? Math.round((cost.cost / r.revenue) * 1000) / 10 : 0,
  };
}

app.get('/summary', async (c) => {
  const p = periodFromQuery(c);
  return c.json({ from: p.from, to: p.to, ...(await summary(c.env.DB, p.start, p.end)) });
});

app.get('/daily', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT date(o.paid_at, ${tzMod(c.env)}) AS day, COUNT(*) AS orders, SUM(o.total) AS revenue
     FROM orders o WHERE ${PAID} GROUP BY day ORDER BY day`,
  ).bind(p.start, p.end).all<any>();
  // Bo'sh kunlar ham grafikda ko'rinsin.
  const map = new Map(results.map((r) => [r.day, r]));
  const out = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) {
    const r = map.get(d);
    out.push({ day: d, orders: r?.orders ?? 0, revenue: fromCents(r?.revenue ?? 0) });
    if (out.length > 400) break;
  }
  return c.json(out);
});

app.get('/hourly', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT CAST(strftime('%H', o.paid_at, ${tzMod(c.env)}) AS INTEGER) AS hour, COUNT(*) AS orders, SUM(o.total) AS revenue
     FROM orders o WHERE ${PAID} GROUP BY hour ORDER BY hour`,
  ).bind(p.start, p.end).all<any>();
  const map = new Map(results.map((r) => [r.hour, r]));
  return c.json(Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: map.get(h)?.orders ?? 0, revenue: fromCents(map.get(h)?.revenue ?? 0) })));
});

app.get('/top-products', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT i.product_id, i.name, SUM(i.quantity) AS qty, SUM(i.total) AS revenue, SUM(i.unit_cost * i.quantity / 1000) AS cost
     FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE ${PAID} AND i.status <> 'canceled' GROUP BY i.product_id ORDER BY revenue DESC LIMIT ?`,
  ).bind(p.start, p.end, Math.min(Number(c.req.query('limit') ?? 20), 200)).all<any>();
  return c.json(results.map((r) => ({ product_id: r.product_id, name: r.name, quantity: r.qty / 1000, revenue: fromCents(r.revenue), cost: fromCents(Math.round(r.cost)) })));
});

app.get('/categories', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT COALESCE(cat.name, 'Kategoriyasiz') AS name, SUM(i.total) AS revenue, SUM(i.quantity) AS qty
     FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products pr ON pr.id = i.product_id LEFT JOIN categories cat ON cat.id = pr.category_id
     WHERE ${PAID} AND i.status <> 'canceled' GROUP BY cat.id ORDER BY revenue DESC`,
  ).bind(p.start, p.end).all<any>();
  return c.json(results.map((r) => ({ name: r.name, revenue: fromCents(r.revenue), quantity: r.qty / 1000 })));
});

app.get('/payment-methods', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT pm.method, COUNT(DISTINCT o.id) AS orders, SUM(pm.amount) AS revenue FROM order_payments pm JOIN orders o ON o.id = pm.order_id
     WHERE ${PAID} GROUP BY pm.method ORDER BY revenue DESC`,
  ).bind(p.start, p.end).all<any>();
  return c.json(results.map((r) => ({ ...r, revenue: fromCents(r.revenue) })));
});

app.get('/waiters', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, COALESCE(NULLIF(u.full_name,''), u.username) AS name, COUNT(*) AS orders, SUM(o.total) AS revenue,
            SUM(o.service_amount) AS service, SUM(o.guests) AS guests
     FROM orders o JOIN users u ON u.id = o.waiter_id WHERE ${PAID} GROUP BY u.id ORDER BY revenue DESC`,
  ).bind(p.start, p.end).all<any>();
  return c.json(results.map((r) => ({ ...r, revenue: fromCents(r.revenue), service: fromCents(r.service), average_check: fromCents(Math.round(r.revenue / r.orders)) })));
});

app.get('/low-stock', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, stock, low_stock, sold_by_weight, cost FROM products WHERE track_stock = 1 AND is_active = 1 AND stock <= low_stock ORDER BY stock',
  ).all<any>();
  return c.json(results.map((r) => ({ id: r.id, name: r.name, stock: r.stock / 1000, low_stock: r.low_stock / 1000, sold_by_weight: !!r.sold_by_weight })));
});

/** Food cost: taom narxi va texnologik karta bo'yicha tannarx, foiz va marja (iiko/Poster dagi asosiy hisobot). */
app.get('/food-cost', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT pr.id, pr.name, pr.price, pr.cost, cat.name AS category,
            (SELECT COUNT(*) FROM recipes r WHERE r.product_id = pr.id) AS recipe_count,
            (SELECT SUM(i.cost * r.quantity / 1000.0) FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id WHERE r.product_id = pr.id) AS recipe_cost,
            (SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = pr.id AND oi.status <> 'canceled' AND ${PAID}) AS sold,
            (SELECT SUM(oi.total) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = pr.id AND oi.status <> 'canceled' AND ${PAID}) AS revenue,
            (SELECT SUM(oi.unit_cost * oi.quantity / 1000.0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = pr.id AND oi.status <> 'canceled' AND ${PAID}) AS sold_cost
     FROM products pr LEFT JOIN categories cat ON cat.id = pr.category_id WHERE pr.is_active = 1 ORDER BY cat.sort, pr.name`,
  ).bind(p.start, p.end, p.start, p.end, p.start, p.end).all<any>();
  return c.json(results.map((r) => {
    const cost = r.recipe_count ? Math.round(r.recipe_cost ?? 0) : r.cost;
    return {
      id: r.id, name: r.name, category: r.category, price: fromCents(r.price), cost: fromCents(cost), has_recipe: r.recipe_count > 0,
      cost_percent: r.price ? Math.round((cost / r.price) * 1000) / 10 : null, margin: fromCents(r.price - cost),
      sold: (r.sold ?? 0) / 1000, revenue: fromCents(r.revenue ?? 0), sold_cost: fromCents(Math.round(r.sold_cost ?? 0)),
    };
  }));
});

/** Ingredientlar: kam qolgan yoki manfiyga tushgan (inventarizatsiya kerak). */
app.get('/ingredients', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, unit, stock, low_stock, cost FROM ingredients WHERE is_active = 1 AND (stock < 0 OR (low_stock > 0 AND stock <= low_stock)) ORDER BY stock',
  ).all<any>();
  return c.json(results.map((r) => ({ id: r.id, name: r.name, unit: r.unit, stock: r.stock / 1000, low_stock: r.low_stock / 1000, negative: r.stock < 0 })));
});

/** Fiskal chek berilmagan to'langan cheklar (soliq tekshiruvi uchun nazorat). */
app.get('/fiscal-missing', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.paid_at, o.total, o.fiscal_status, COALESCE(NULLIF(u.full_name,''), u.username) AS cashier
     FROM orders o LEFT JOIN users u ON u.id = o.paid_by WHERE ${PAID} AND o.fiscal_status <> 'done' AND o.total > 0 ORDER BY o.id DESC LIMIT 500`,
  ).bind(p.start, p.end).all<any>();
  return c.json(results.map((r) => ({ ...r, total: fromCents(r.total) })));
});

/** Mijozlar: yangi va qaytgan mijozlar, bonus. */
app.get('/customers', async (c) => {
  const p = periodFromQuery(c);
  const r = await c.env.DB.prepare(
    `SELECT COUNT(DISTINCT o.customer_id) AS customers, COUNT(*) FILTER (WHERE o.customer_id IS NOT NULL) AS orders_with_customer, COUNT(*) AS orders,
            COALESCE(SUM(o.bonus_earned), 0) AS bonus_earned,
            (SELECT COALESCE(SUM(pm.amount),0) FROM order_payments pm JOIN orders o2 ON o2.id = pm.order_id
               WHERE pm.method = 'bonus' AND o2.status = 'paid' AND o2.paid_at >= ? AND o2.paid_at < ?) AS bonus_spent,
            (SELECT COUNT(*) FROM customers WHERE created_at >= ? AND created_at < ?) AS new_customers
     FROM orders o WHERE ${PAID}`,
  ).bind(p.start, p.end, p.start, p.end, p.start, p.end).first<any>();
  return c.json({
    customers: r.customers, new_customers: r.new_customers, orders_with_customer: r.orders_with_customer,
    share: r.orders ? Math.round((r.orders_with_customer / r.orders) * 1000) / 10 : 0,
    bonus_earned: fromCents(r.bonus_earned), bonus_spent: fromCents(r.bonus_spent),
  });
});

/** Excel uchun CSV (11.11): to'langan cheklar ro'yxati. BOM — Excel UTF-8 ni to'g'ri o'qishi uchun. */
app.get('/export.csv', async (c) => {
  const p = periodFromQuery(c);
  const { results } = await c.env.DB.prepare(
    `SELECT o.id, o.type, o.paid_at, (SELECT GROUP_CONCAT(method || ':' || (amount / 100), ' + ') FROM order_payments pm WHERE pm.order_id = o.id) AS payment_method, o.guests,
            o.fiscal_status, o.fiscal_sign, o.subtotal, o.discount_amount, o.service_amount, o.vat_amount, o.total,
            t.name AS table_name, COALESCE(NULLIF(u.full_name,''), u.username) AS waiter
     FROM orders o LEFT JOIN tables t ON t.id = o.table_id JOIN users u ON u.id = o.waiter_id WHERE ${PAID} ORDER BY o.id`,
  ).bind(p.start, p.end).all<any>();
  const cell = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // CSV injection himoyasi (15.9)
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Chek', 'Turi', "To'langan", "To'lov", 'Stol', 'Ofitsiant', 'Mehmonlar', 'Jami', 'Chegirma', 'Xizmat', 'QQS', "To'landi", 'Fiskal', 'Fiskal belgi'];
  const lines = results.map((r) => [
    r.id, r.type, r.paid_at, r.payment_method, r.table_name ?? '', r.waiter, r.guests,
    r.subtotal / 100, r.discount_amount / 100, r.service_amount / 100, r.vat_amount / 100, r.total / 100, r.fiscal_status, r.fiscal_sign,
  ].map(cell).join(';'));
  return new Response('﻿' + [head.join(';'), ...lines].join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="cheklar_${p.from}_${p.to}.csv"` },
  });
});

/** Kun yakuni Telegram xabari (13.10). Cron chaqiradi: kecha uchun. */
export async function enqueueDailyReport(env: Env, day = addDays(todayLocal(env), -1)) {
  const start = localDayStartUtc(env, day);
  const end = localDayStartUtc(env, addDays(day, 1));
  const s = await summary(env.DB, start, end);
  const settings = await getSettings(env.DB);
  const c = (v: number | null) => money(Math.round((v ?? 0) * 100));
  const text = [
    `<b>${esc(settings.restaurant_name)} — ${day.split('-').reverse().join('.')}</b>`, '',
    `Tushum: <b>${c(s.revenue)}</b>`, `Cheklar: ${s.orders} · Mehmonlar: ${s.guests}`, `O'rtacha chek: ${c(s.average_check)}`,
    `Chegirmalar: ${c(s.discounts)} · Xizmat haqi: ${c(s.service)}`, `Bekor qilingan: ${s.canceled_count} ta (${c(s.canceled_total)})`,
  ].join('\n');
  await enqueue(env.DB, 'report.daily', text).run();
}

export default app;
