/** Menyu (kategoriyalar, taomlar, zaxira) va zal/stollar. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { MANAGERS, requireRole } from '../lib/auth';
import { ApiError, auditStmt, bool, fromCents, fromMilli, int, nowIso, readJson, str, toCents, toMilli } from '../lib/util';

const app = new Hono<AppEnv>();
const STATIONS = ['kitchen', 'bar', 'none'];
const uniqueErr = (e: any, msg: string, field: string) => {
  if (String(e?.message).includes('UNIQUE')) throw new ApiError(msg, 409, field);
  throw e;
};

// ---------------- Kategoriyalar ----------------
app.get('/categories', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM categories ORDER BY sort, name').all<any>();
  return c.json(results.map((r) => ({ ...r, is_active: !!r.is_active })));
});

function categoryFields(b: Record<string, any>, partial: boolean) {
  const f: Record<string, unknown> = {};
  if (!partial || b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 100 });
  if (b.station !== undefined) {
    if (!STATIONS.includes(b.station)) throw new ApiError("Noma'lum bo'lim.", 400, 'station');
    f.station = b.station;
  }
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort', { min: -1000, max: 100000 });
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  return f;
}

app.post('/categories', requireRole(...MANAGERS), async (c) => {
  const f = categoryFields(await readJson(c), false);
  const keys = Object.keys(f);
  try {
    const r = await c.env.DB.prepare(`INSERT INTO categories (${keys}) VALUES (${keys.map(() => '?')}) RETURNING id`).bind(...Object.values(f)).first<{ id: number }>();
    await auditStmt(c, 'category.create', 'category', r!.id, f).run();
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bunday kategoriya bor.', 'name'); }
});

app.patch('/categories/:id', requireRole(...MANAGERS), async (c) => {
  const id = int(c.req.param('id'), 'id');
  const f = categoryFields(await readJson(c), true);
  if (!Object.keys(f).length) return c.json({ ok: true });
  try {
    await c.env.DB.prepare(`UPDATE categories SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id).run();
  } catch (e) { uniqueErr(e, 'Bunday kategoriya bor.', 'name'); }
  await auditStmt(c, 'category.update', 'category', id, f).run();
  return c.json({ ok: true });
});

app.delete('/categories/:id', requireRole(...MANAGERS), async (c) => {
  const id = int(c.req.param('id'), 'id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id), // taomlar SET NULL bo'ladi
    auditStmt(c, 'category.delete', 'category', id),
  ]);
  return c.json({ ok: true });
});

// ---------------- Taomlar ----------------
export const serializeProduct = (p: any) => ({
  id: p.id, category_id: p.category_id, category_name: p.category_name ?? null, name: p.name, description: p.description,
  barcode: p.barcode, price: fromCents(p.price), cost: fromCents(p.cost), sold_by_weight: !!p.sold_by_weight,
  track_stock: !!p.track_stock, stock: fromMilli(p.stock), low_stock: fromMilli(p.low_stock),
  station: p.station, effective_station: p.eff_station ?? p.station ?? 'kitchen', image_url: p.image_url,
  sort: p.sort, is_active: !!p.is_active, updated_at: p.updated_at,
  available: !!p.is_active && (!p.track_stock || p.stock > 0),
  mxik_code: p.mxik_code ?? '', package_code: p.package_code ?? '',
  modifier_group_ids: p.group_ids ? String(p.group_ids).split(',').map(Number) : [],
  recipe_count: p.recipe_count ?? 0, recipe_cost: p.recipe_count ? fromCents(Math.round(p.recipe_cost ?? 0)) : null,
});

app.get('/products', async (c) => {
  const where: string[] = [];
  const vals: unknown[] = [];
  const q = c.req.query('search')?.trim();
  if (q) { where.push('(p.name LIKE ? OR p.barcode = ?)'); vals.push(`%${q}%`, q); }
  if (c.req.query('category')) { where.push('p.category_id = ?'); vals.push(int(c.req.query('category'), 'category')); }
  if (c.req.query('active') === '1') where.push('p.is_active = 1');
  if (c.req.query('barcode')) { where.push('p.barcode = ?'); vals.push(c.req.query('barcode')); }
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, c.name AS category_name, COALESCE(p.station, c.station, 'kitchen') AS eff_station,
            (SELECT GROUP_CONCAT(group_id) FROM product_modifier_groups g WHERE g.product_id = p.id) AS group_ids,
            (SELECT COUNT(*) FROM recipes r WHERE r.product_id = p.id) AS recipe_count,
            (SELECT SUM(i.cost * r.quantity / 1000.0) FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id WHERE r.product_id = p.id) AS recipe_cost
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.sort, c.name, p.sort, p.name`,
  ).bind(...vals).all();
  return c.json(results.map(serializeProduct));
});

function productFields(b: Record<string, any>, partial: boolean) {
  const f: Record<string, unknown> = {};
  const has = (k: string) => !partial || b[k] !== undefined;
  if (has('name')) f.name = str(b.name, 'name', { required: true, max: 150 });
  if (has('price')) {
    const p = toCents(b.price, 'price');
    if (p < 0) throw new ApiError("Narx manfiy bo'lishi mumkin emas.", 400, 'price');
    f.price = p;
  }
  if (b.category_id !== undefined) f.category_id = b.category_id == null || b.category_id === '' ? null : int(b.category_id, 'category_id', { min: 1 });
  if (b.description !== undefined) f.description = str(b.description, 'description', { max: 500 });
  if (b.barcode !== undefined) f.barcode = str(b.barcode, 'barcode', { max: 50 }) || null;
  if (b.cost !== undefined) {
    const v = toCents(b.cost, 'cost');
    if (v < 0) throw new ApiError("Manfiy bo'lishi mumkin emas.", 400, 'cost');
    f.cost = v;
  }
  if (b.sold_by_weight !== undefined) f.sold_by_weight = bool(b.sold_by_weight) ? 1 : 0;
  if (b.track_stock !== undefined) f.track_stock = bool(b.track_stock) ? 1 : 0;
  if (b.low_stock !== undefined) f.low_stock = Math.max(0, toMilli(b.low_stock, 'low_stock'));
  if (b.station !== undefined) {
    if (b.station != null && b.station !== '' && !STATIONS.includes(b.station)) throw new ApiError("Noma'lum bo'lim.", 400, 'station');
    f.station = b.station || null;
  }
  if (b.image_url !== undefined) {
    const u = str(b.image_url, 'image_url', { max: 500 });
    if (u && !/^https:\/\//.test(u)) throw new ApiError("Rasm manzili https:// bilan boshlanishi kerak.", 400, 'image_url');
    f.image_url = u;
  }
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort', { min: -1000, max: 100000 });
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  if (b.mxik_code !== undefined) {
    const v = str(b.mxik_code, 'mxik_code', { max: 30 }).replace(/\s/g, '');
    if (v && !/^\d{17}$/.test(v)) throw new ApiError("MXIK (IKPU) kodi 17 ta raqamdan iborat bo'ladi (tasnif.soliq.uz).", 400, 'mxik_code');
    f.mxik_code = v;
  }
  if (b.package_code !== undefined) f.package_code = str(b.package_code, 'package_code', { max: 30 });
  return f;
}

app.post('/products', requireRole(...MANAGERS), async (c) => {
  const b = await readJson(c);
  const f = productFields(b, false);
  const opening = b.stock ? toMilli(b.stock, 'stock') : 0;
  if (opening < 0) throw new ApiError("Manfiy bo'lishi mumkin emas.", 400, 'stock');
  f.stock = opening;
  const keys = Object.keys(f);
  try {
    const r = await c.env.DB.prepare(`INSERT INTO products (${keys}) VALUES (${keys.map(() => '?')}) RETURNING id`).bind(...Object.values(f)).first<{ id: number }>();
    const stmts = [auditStmt(c, 'product.create', 'product', r!.id, f)];
    if (opening) stmts.push(c.env.DB.prepare("INSERT INTO stock_movements (product_id, kind, quantity, created_by) VALUES (?, 'opening', ?, ?)").bind(r!.id, opening, c.get('user').id));
    await c.env.DB.batch(stmts);
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bu shtrix-kod boshqa mahsulotda bor.', 'barcode'); }
});

app.patch('/products/:id', requireRole(...MANAGERS), async (c) => {
  const id = int(c.req.param('id'), 'id');
  const f = productFields(await readJson(c), true);
  if (!Object.keys(f).length) return c.json({ ok: true });
  f.updated_at = nowIso();
  try {
    const r = await c.env.DB.prepare(`UPDATE products SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id).run();
    if (!r.meta.changes) throw new ApiError('Taom topilmadi.', 404);
  } catch (e) { uniqueErr(e, 'Bu shtrix-kod boshqa mahsulotda bor.', 'barcode'); }
  await auditStmt(c, 'product.update', 'product', id, f).run();
  return c.json({ ok: true });
});

/** Sotilgan taomni o'chirib bo'lmaydi — faolsizlantiring (2.14). */
app.delete('/products/:id', requireRole(...MANAGERS), async (c) => {
  const id = int(c.req.param('id'), 'id');
  const used = await c.env.DB.prepare('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1').bind(id).first();
  if (used) throw new ApiError("Bu taom sotilgan, uni o'chirib bo'lmaydi. Faolsizlantiring.", 409);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM stock_movements WHERE product_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id),
    auditStmt(c, 'product.delete', 'product', id),
  ]);
  return c.json({ ok: true });
});

/** Zaxira harakati: kirim (purchase), hisobdan chiqarish (write_off), inventarizatsiya tuzatishi (adjustment). */
app.post('/products/:id/stock', requireRole(...MANAGERS), async (c) => {
  const id = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  const kind = String(b.kind);
  if (!['purchase', 'write_off', 'adjustment'].includes(kind)) throw new ApiError("Noma'lum harakat turi.", 400, 'kind');
  let qty = toMilli(b.quantity);
  if (qty === 0) throw new ApiError("Miqdor noldan farq qilishi kerak.", 400, 'quantity');
  if (kind === 'purchase') qty = Math.abs(qty);
  if (kind === 'write_off') qty = -Math.abs(qty);
  const note = str(b.note, 'note', { max: 200 });
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').bind(qty, nowIso(), id),
      c.env.DB.prepare('INSERT INTO stock_movements (product_id, kind, quantity, note, created_by) VALUES (?,?,?,?,?)').bind(id, kind, qty, note, c.get('user').id),
      auditStmt(c, 'stock.' + kind, 'product', id, { quantity: qty / 1000, note }),
    ]);
  } catch (e: any) {
    if (String(e?.message).includes('CHECK')) throw new ApiError("Qoldiq manfiy bo'lib qoladi.", 400, 'quantity');
    throw e;
  }
  return c.json({ ok: true });
});

app.get('/products/:id/movements', requireRole(...MANAGERS), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT m.*, u.username FROM stock_movements m LEFT JOIN users u ON u.id = m.created_by
     WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 200`,
  ).bind(int(c.req.param('id'), 'id')).all<any>();
  return c.json(results.map((m) => ({ ...m, quantity: fromMilli(m.quantity) })));
});

// ---------------- Zallar va stollar ----------------
app.get('/halls', async (c) => {
  const db = c.env.DB;
  const [halls, tables] = await db.batch([
    db.prepare('SELECT * FROM halls ORDER BY sort, name'),
    db.prepare('SELECT * FROM tables ORDER BY sort, name'),
  ]);
  return c.json((halls.results as any[]).map((h) => ({
    ...h, is_active: !!h.is_active,
    tables: (tables.results as any[]).filter((t) => t.hall_id === h.id).map((t) => ({ ...t, is_active: !!t.is_active })),
  })));
});

app.post('/halls', requireRole(...MANAGERS), async (c) => {
  const b = await readJson(c);
  try {
    const r = await c.env.DB.prepare('INSERT INTO halls (name, sort) VALUES (?, ?) RETURNING id')
      .bind(str(b.name, 'name', { required: true, max: 60 }), int(b.sort, 'sort', { def: 0 })).first<{ id: number }>();
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bunday zal bor.', 'name'); }
});

app.patch('/halls/:id', requireRole(...MANAGERS), async (c) => {
  const b = await readJson(c);
  const id = int(c.req.param('id'), 'id');
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 60 });
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort');
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  if (Object.keys(f).length) {
    try {
      await c.env.DB.prepare(`UPDATE halls SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id).run();
    } catch (e) { uniqueErr(e, 'Bunday zal bor.', 'name'); }
  }
  return c.json({ ok: true });
});

app.post('/tables', requireRole(...MANAGERS), async (c) => {
  const b = await readJson(c);
  try {
    const r = await c.env.DB.prepare('INSERT INTO tables (hall_id, name, seats, sort) VALUES (?,?,?,?) RETURNING id').bind(
      int(b.hall_id, 'hall_id', { min: 1 }), str(b.name, 'name', { required: true, max: 30 }),
      int(b.seats, 'seats', { min: 1, max: 100, def: 4 }), int(b.sort, 'sort', { def: 0 }),
    ).first<{ id: number }>();
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bu zalda shunday nomli stol bor.', 'name'); }
});

app.patch('/tables/:id', requireRole(...MANAGERS), async (c) => {
  const b = await readJson(c);
  const id = int(c.req.param('id'), 'id');
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 30 });
  if (b.seats !== undefined) f.seats = int(b.seats, 'seats', { min: 1, max: 100 });
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort');
  if (b.hall_id !== undefined) f.hall_id = int(b.hall_id, 'hall_id', { min: 1 });
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  if (Object.keys(f).length) {
    try {
      await c.env.DB.prepare(`UPDATE tables SET ${Object.keys(f).map((k) => `${k} = ?`)} WHERE id = ?`).bind(...Object.values(f), id).run();
    } catch (e) { uniqueErr(e, 'Bu zalda shunday nomli stol bor.', 'name'); }
  }
  return c.json({ ok: true });
});

export default app;
