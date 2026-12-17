/** v4: mijozlar uchun QR-menyu (tizimga kirishsiz, faqat o'qish). Stolga QR-kod yopishtiriladi: https://<sayt>/m */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { ApiError, fromCents, getSettings } from '../lib/util';

const app = new Hono<AppEnv>();

app.get('/public/menu', async (c) => {
  const db = c.env.DB;
  const s = await getSettings(db);
  if (s.public_menu !== '1') throw new ApiError("QR-menyu o'chirilgan.", 404);
  const [cats, prods, groups, mods] = await db.batch([
    db.prepare('SELECT id, name FROM categories WHERE is_active = 1 ORDER BY sort, name'),
    db.prepare('SELECT id, category_id, name, description, price, sold_by_weight, image_url, track_stock, stock FROM products WHERE is_active = 1 ORDER BY sort, name'),
    db.prepare('SELECT pg.product_id, g.id, g.name FROM product_modifier_groups pg JOIN modifier_groups g ON g.id = pg.group_id WHERE g.is_active = 1'),
    db.prepare('SELECT group_id, name, price FROM modifiers WHERE is_active = 1 ORDER BY sort, name'),
  ]);
  const P = prods.results as any[];
  const G = groups.results as any[];
  const M = mods.results as any[];
  c.header('cache-control', 'public, max-age=60');
  return c.json({
    restaurant: { name: s.restaurant_name, address: s.address, phone: s.phone, service_percent: Number(s.service_percent || 0) },
    categories: (cats.results as any[]).map((cat) => ({
      id: cat.id, name: cat.name,
      products: P.filter((p) => p.category_id === cat.id).map((p) => ({
        id: p.id, name: p.name, description: p.description, price: fromCents(p.price), sold_by_weight: !!p.sold_by_weight,
        image_url: p.image_url, available: !p.track_stock || p.stock > 0,
        options: G.filter((g) => g.product_id === p.id).map((g) => ({
          name: g.name, items: M.filter((m) => m.group_id === g.id).map((m) => ({ name: m.name, price: fromCents(m.price) })),
        })),
      })),
    })).filter((cat) => cat.products.length),
  });
});

export default app;
