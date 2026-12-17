/** v4: modifikatorlar, ingredientlar ombori va texnologik kartalar (iiko/Poster dagi "техкарта"). */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { MANAGERS, requireRole } from '../lib/auth';
import { ApiError, auditStmt, bool, fromCents, fromMilli, int, nowIso, readJson, str, toCents, toMilli } from '../lib/util';

const app = new Hono<AppEnv>();
const managers = requireRole(...MANAGERS);
const uniqueErr = (e: any, msg: string, field: string): never => {
  if (String(e?.message).includes('UNIQUE')) throw new ApiError(msg, 409, field);
  throw e;
};
const sets = (f: Record<string, unknown>) => Object.keys(f).map((k) => `${k} = ?`).join(', ');

// =============================================================================
// Modifikatorlar: guruh (Garnir, min 1 / max 1) → variantlar (Guruch, Kartoshka fri +5 000)
// =============================================================================
app.get('/modifier-groups', async (c) => {
  const db = c.env.DB;
  const [g, m] = await db.batch([
    db.prepare('SELECT * FROM modifier_groups ORDER BY sort, name'),
    db.prepare('SELECT * FROM modifiers ORDER BY sort, name'),
  ]);
  return c.json((g.results as any[]).map((x) => ({
    id: x.id, name: x.name, min_select: x.min_select, max_select: x.max_select, sort: x.sort, is_active: !!x.is_active,
    modifiers: (m.results as any[]).filter((y) => y.group_id === x.id)
      .map((y) => ({ id: y.id, name: y.name, price: fromCents(y.price), sort: y.sort, is_active: !!y.is_active })),
  })));
});

function groupFields(b: Record<string, any>, partial: boolean) {
  const f: Record<string, unknown> = {};
  if (!partial || b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 60 });
  if (b.min_select !== undefined) f.min_select = int(b.min_select, 'min_select', { min: 0, max: 20 });
  if (b.max_select !== undefined) f.max_select = int(b.max_select, 'max_select', { min: 1, max: 20 });
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort', { min: -1000, max: 100000 });
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  if (f.min_select !== undefined && f.max_select !== undefined && (f.min_select as number) > (f.max_select as number))
    throw new ApiError("Minimal tanlov maksimaldan katta bo'lishi mumkin emas.", 400, 'min_select');
  return f;
}

app.post('/modifier-groups', managers, async (c) => {
  const b = await readJson(c);
  const f = groupFields(b, false);
  const keys = Object.keys(f);
  try {
    const r = await c.env.DB.prepare(`INSERT INTO modifier_groups (${keys}) VALUES (${keys.map(() => '?')}) RETURNING id`).bind(...Object.values(f)).first<{ id: number }>();
    // Guruh bilan birga variantlarni ham yaratish mumkin: modifiers: [{name, price}]
    if (Array.isArray(b.modifiers) && b.modifiers.length) {
      await c.env.DB.batch(b.modifiers.slice(0, 50).map((m: any, i: number) => c.env.DB.prepare('INSERT INTO modifiers (group_id, name, price, sort) VALUES (?,?,?,?)')
        .bind(r!.id, str(m?.name, 'modifiers', { required: true, max: 60 }), Math.max(0, toCents(m?.price ?? 0, 'modifiers')), i)));
    }
    await auditStmt(c, 'modifier_group.create', 'modifier_group', r!.id, f).run();
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bunday guruh yoki variant bor.', 'name'); }
});

app.patch('/modifier-groups/:id', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const f = groupFields(await readJson(c), true);
  if (Object.keys(f).length) {
    try { await c.env.DB.prepare(`UPDATE modifier_groups SET ${sets(f)} WHERE id = ?`).bind(...Object.values(f), id).run(); }
    catch (e) { uniqueErr(e, 'Bunday guruh bor.', 'name'); }
  }
  return c.json({ ok: true });
});

app.delete('/modifier-groups/:id', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM product_modifier_groups WHERE group_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM modifiers WHERE group_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM modifier_groups WHERE id = ?').bind(id),
    auditStmt(c, 'modifier_group.delete', 'modifier_group', id),
  ]);
  return c.json({ ok: true });
});

app.post('/modifier-groups/:id/modifiers', managers, async (c) => {
  const gid = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  try {
    const r = await c.env.DB.prepare('INSERT INTO modifiers (group_id, name, price, sort) VALUES (?,?,?,?) RETURNING id').bind(
      gid, str(b.name, 'name', { required: true, max: 60 }), Math.max(0, toCents(b.price ?? 0, 'price')), int(b.sort, 'sort', { def: 0 }),
    ).first<{ id: number }>();
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bu guruhda shunday variant bor.', 'name'); }
});

app.patch('/modifiers/:id', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  const f: Record<string, unknown> = {};
  if (b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 60 });
  if (b.price !== undefined) f.price = Math.max(0, toCents(b.price, 'price'));
  if (b.sort !== undefined) f.sort = int(b.sort, 'sort');
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  if (Object.keys(f).length) {
    try { await c.env.DB.prepare(`UPDATE modifiers SET ${sets(f)} WHERE id = ?`).bind(...Object.values(f), id).run(); }
    catch (e) { uniqueErr(e, 'Bu guruhda shunday variant bor.', 'name'); }
  }
  return c.json({ ok: true });
});

app.delete('/modifiers/:id', managers, async (c) => {
  await c.env.DB.prepare('DELETE FROM modifiers WHERE id = ?').bind(int(c.req.param('id'), 'id')).run();
  return c.json({ ok: true });
});

/** Taomga modifikator guruhlarini biriktirish: { group_ids: [..] } */
app.put('/products/:id/modifier-groups', managers, async (c) => {
  const pid = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  const ids: number[] = Array.isArray(b.group_ids) ? [...new Set<number>(b.group_ids.map((x: unknown) => int(x, 'group_ids', { min: 1 })))] : [];
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM product_modifier_groups WHERE product_id = ?').bind(pid),
    ...ids.map((g) => c.env.DB.prepare('INSERT INTO product_modifier_groups (product_id, group_id) SELECT ?, id FROM modifier_groups WHERE id = ?').bind(pid, g)),
    auditStmt(c, 'product.modifiers', 'product', pid, { group_ids: ids }),
  ]);
  return c.json({ ok: true });
});

// =============================================================================
// Ingredientlar ombori
// =============================================================================
const serializeIng = (i: any) => ({
  id: i.id, name: i.name, unit: i.unit, stock: fromMilli(i.stock), cost: fromCents(i.cost), low_stock: fromMilli(i.low_stock),
  is_active: !!i.is_active, value: fromCents(Math.round((Math.max(0, i.stock) * i.cost) / 1000)), used_in: i.used_in ?? 0,
  low: i.low_stock > 0 && i.stock <= i.low_stock, negative: i.stock < 0, updated_at: i.updated_at,
});

app.get('/ingredients', managers, async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT i.*, (SELECT COUNT(*) FROM recipes r WHERE r.ingredient_id = i.id) AS used_in FROM ingredients i ORDER BY i.name',
  ).all();
  return c.json(results.map(serializeIng));
});

const UNITS = ['kg', 'l', 'dona'];
function ingFields(b: Record<string, any>, partial: boolean) {
  const f: Record<string, unknown> = {};
  if (!partial || b.name !== undefined) f.name = str(b.name, 'name', { required: true, max: 100 });
  if (b.unit !== undefined) {
    if (!UNITS.includes(b.unit)) throw new ApiError("Birlik: kg, l yoki dona.", 400, 'unit');
    f.unit = b.unit;
  }
  if (b.cost !== undefined) f.cost = Math.max(0, toCents(b.cost, 'cost'));
  if (b.low_stock !== undefined) f.low_stock = Math.max(0, toMilli(b.low_stock, 'low_stock'));
  if (b.is_active !== undefined) f.is_active = bool(b.is_active) ? 1 : 0;
  return f;
}

app.post('/ingredients', managers, async (c) => {
  const b = await readJson(c);
  const f = ingFields(b, false);
  const opening = b.stock ? toMilli(b.stock, 'stock') : 0;
  f.stock = opening;
  const keys = Object.keys(f);
  try {
    const r = await c.env.DB.prepare(`INSERT INTO ingredients (${keys}) VALUES (${keys.map(() => '?')}) RETURNING id`).bind(...Object.values(f)).first<{ id: number }>();
    const stmts = [auditStmt(c, 'ingredient.create', 'ingredient', r!.id, f)];
    if (opening) stmts.push(c.env.DB.prepare("INSERT INTO ingredient_movements (ingredient_id, kind, quantity, unit_cost, created_by) VALUES (?, 'opening', ?, ?, ?)").bind(r!.id, opening, f.cost ?? 0, c.get('user').id));
    await c.env.DB.batch(stmts);
    return c.json({ id: r!.id }, 201);
  } catch (e) { uniqueErr(e, 'Bunday ingredient bor.', 'name'); }
});

app.patch('/ingredients/:id', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const f = ingFields(await readJson(c), true);
  if (!Object.keys(f).length) return c.json({ ok: true });
  f.updated_at = nowIso();
  try { await c.env.DB.prepare(`UPDATE ingredients SET ${sets(f)} WHERE id = ?`).bind(...Object.values(f), id).run(); }
  catch (e) { uniqueErr(e, 'Bunday ingredient bor.', 'name'); }
  await auditStmt(c, 'ingredient.update', 'ingredient', id, f).run();
  return c.json({ ok: true });
});

/**
 * Ombor harakati:
 *  - purchase (kirim): miqdor + 1 birlik narxi → o'rtacha tannarx qayta hisoblanadi;
 *  - write_off (hisobdan chiqarish, isrof);
 *  - adjustment (± tuzatish);
 *  - inventory (inventarizatsiya): sanalgan haqiqiy qoldiq kiritiladi, farq yoziladi.
 */
app.post('/ingredients/:id/stock', managers, async (c) => {
  const id = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  const kind = String(b.kind);
  if (!['purchase', 'write_off', 'adjustment', 'inventory'].includes(kind)) throw new ApiError("Noma'lum harakat turi.", 400, 'kind');
  const ing = await c.env.DB.prepare('SELECT * FROM ingredients WHERE id = ?').bind(id).first<any>();
  if (!ing) throw new ApiError('Ingredient topilmadi.', 404);
  const note = str(b.note, 'note', { max: 200 });
  const user = c.get('user');
  const now = nowIso();
  let qty = toMilli(b.quantity);
  let newCost = ing.cost;
  let unitCost = 0;
  if (kind === 'inventory') {
    if (qty < 0) throw new ApiError("Sanalgan qoldiq manfiy bo'lmaydi.", 400, 'quantity');
    qty = qty - ing.stock; // farq
    if (qty === 0) return c.json({ ok: true, difference: 0 });
  } else {
    if (qty === 0) throw new ApiError('Miqdor noldan farq qilishi kerak.', 400, 'quantity');
    if (kind === 'purchase') {
      qty = Math.abs(qty);
      unitCost = Math.max(0, toCents(b.unit_cost ?? fromCents(ing.cost), 'unit_cost'));
      // O'rtacha tortilgan tannarx: (eski qoldiq × eski narx + kirim × yangi narx) / jami.
      const base = Math.max(0, ing.stock);
      newCost = base + qty > 0 ? Math.round((base * ing.cost + qty * unitCost) / (base + qty)) : unitCost;
    }
    if (kind === 'write_off') qty = -Math.abs(qty);
  }
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE ingredients SET stock = stock + ?, cost = ?, updated_at = ? WHERE id = ?').bind(qty, newCost, now, id),
    c.env.DB.prepare('INSERT INTO ingredient_movements (ingredient_id, kind, quantity, unit_cost, note, created_by) VALUES (?,?,?,?,?,?)')
      .bind(id, kind, qty, unitCost || ing.cost, note, user.id),
    auditStmt(c, 'ingredient.' + kind, 'ingredient', id, { quantity: fromMilli(qty), unit_cost: fromCents(unitCost), note }),
  ]);
  return c.json({ ok: true, difference: fromMilli(qty) });
});

app.get('/ingredients/:id/movements', managers, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT m.*, u.username FROM ingredient_movements m LEFT JOIN users u ON u.id = m.created_by
     WHERE m.ingredient_id = ? ORDER BY m.id DESC LIMIT 300`,
  ).bind(int(c.req.param('id'), 'id')).all<any>();
  return c.json(results.map((m) => ({ ...m, quantity: fromMilli(m.quantity), unit_cost: fromCents(m.unit_cost) })));
});

// =============================================================================
// Texnologik karta: 1 porsiya (yoki 1 kg) taom uchun ingredientlar
// =============================================================================
app.get('/products/:id/recipe', managers, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT r.ingredient_id, r.quantity, i.name, i.unit, i.cost FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
     WHERE r.product_id = ? ORDER BY i.name`,
  ).bind(int(c.req.param('id'), 'id')).all<any>();
  return c.json(results.map((r) => ({
    ingredient_id: r.ingredient_id, name: r.name, unit: r.unit, quantity: fromMilli(r.quantity),
    cost: fromCents(Math.round((r.cost * r.quantity) / 1000)),
  })));
});

app.put('/products/:id/recipe', managers, async (c) => {
  const pid = int(c.req.param('id'), 'id');
  const b = await readJson(c);
  if (!Array.isArray(b.items) || b.items.length > 60) throw new ApiError("Ingredientlar ro'yxati kerak (ko'pi bilan 60).", 400, 'items');
  const rows = new Map<number, number>();
  for (const it of b.items) {
    const iid = int(it?.ingredient_id, 'items', { min: 1 });
    const q = toMilli(it?.quantity, 'items');
    if (q <= 0) throw new ApiError("Miqdor musbat bo'lishi kerak.", 400, 'items');
    rows.set(iid, (rows.get(iid) ?? 0) + q);
  }
  if (!(await c.env.DB.prepare('SELECT 1 FROM products WHERE id = ?').bind(pid).first())) throw new ApiError('Taom topilmadi.', 404);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM recipes WHERE product_id = ?').bind(pid),
      ...[...rows].map(([iid, q]) => c.env.DB.prepare('INSERT INTO recipes (product_id, ingredient_id, quantity) VALUES (?,?,?)').bind(pid, iid, q)),
      auditStmt(c, 'product.recipe', 'product', pid, { items: [...rows].map(([i, q]) => [i, q / 1000]) }),
    ]);
  } catch (e: any) {
    if (String(e?.message).includes('FOREIGN KEY')) throw new ApiError('Ingredient topilmadi.', 400, 'items');
    throw e;
  }
  return c.json({ ok: true });
});

export default app;
