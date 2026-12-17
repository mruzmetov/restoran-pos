// Demo ma'lumotlar (faqat lokal sinov uchun!): node scripts/make-demo-seed.mjs > seed/demo.sql
import { webcrypto as crypto } from 'node:crypto';
const b64 = (b) => Buffer.from(b).toString('base64');
async function hash(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const users = [
  ['admin', 'Admin', 'admin', 'demo1234', '1234'],
  ['menejer', 'Bekzod Menejer', 'manager', 'demo1234', '1234'],
  ['kassir', 'Dilnoza Kassir', 'cashier', 'demo1234', null],
  ['ofitsiant', 'Aziz Ofitsiant', 'waiter', 'demo1234', null],
  ['oshpaz', 'Rustam Oshpaz', 'cook', 'demo1234', null],
];
const out = ["UPDATE settings SET value = 'Demo Restoran' WHERE key = 'restaurant_name';",
  "UPDATE settings SET value = 'Toshkent, Amir Temur ko''chasi 1' WHERE key = 'address';",
  "UPDATE settings SET value = '+998 90 000 00 00' WHERE key = 'phone';"];
for (const [u, n, r, p, pin] of users)
  out.push(`INSERT INTO users (username, full_name, role, password_hash, pin_hash) VALUES (${q(u)}, ${q(n)}, ${q(r)}, ${q(await hash(p))}, ${pin ? q(await hash(pin)) : 'NULL'});`);
out.push("INSERT INTO halls (name, sort) VALUES ('Asosiy zal', 1), ('Ayvon', 2), ('VIP', 3);");
for (let i = 1; i <= 10; i++) out.push(`INSERT INTO tables (hall_id, name, seats, sort) VALUES (1, '${i}', ${i % 3 ? 4 : 6}, ${i});`);
for (let i = 1; i <= 6; i++) out.push(`INSERT INTO tables (hall_id, name, seats, sort) VALUES (2, 'A${i}', 4, ${i});`);
for (let i = 1; i <= 3; i++) out.push(`INSERT INTO tables (hall_id, name, seats, sort) VALUES (3, 'VIP-${i}', 10, ${i});`);
const cats = [['Milliy taomlar', 'kitchen'], ['Shashliklar', 'kitchen'], ['Salatlar', 'kitchen'], ["Sho'rvalar", 'kitchen'], ['Non va pishiriqlar', 'none'], ['Ichimliklar', 'bar'], ['Choy va qahva', 'bar'], ['Desertlar', 'kitchen']];
cats.forEach(([n, s], i) => out.push(`INSERT INTO categories (name, station, sort) VALUES (${q(n)}, '${s}', ${i + 1});`));
// [kategoriya, nom, narx so'm, tannarx, vazn bo'yicha, zaxira hisobi, zaxira]
const P = [
  [1, 'Osh (to\'y oshi)', 45000, 18000], [1, 'Lag\'mon', 38000, 14000], [1, 'Manti (5 dona)', 35000, 13000], [1, 'Qozon kabob', 65000, 30000],
  [1, 'Dimlama', 42000, 16000], [1, 'Norin', 40000, 15000], [1, 'Chuchvara', 32000, 11000],
  [2, 'Jigar shashlik', 18000, 7000], [2, 'Qo\'y go\'shti shashlik', 25000, 11000], [2, 'Tovuq shashlik', 16000, 6000], [2, 'Lula kabob', 20000, 8000],
  [2, 'Baliq (1 kg)', 160000, 80000, 1],
  [3, 'Achchiq-chuchuk', 15000, 4000], [3, 'Olivye', 25000, 9000], [3, 'Grek salati', 32000, 12000], [3, 'Toshkent salati', 30000, 11000],
  [4, 'Mastava', 28000, 9000], [4, 'Sho\'rva', 35000, 13000], [4, 'Moshxo\'rda', 26000, 8000],
  [5, 'Patir non', 8000, 3000, 0, 1, 40], [5, 'Tandir non', 5000, 1800, 0, 1, 60], [5, 'Somsa', 12000, 4500, 0, 1, 30],
  [6, 'Coca-Cola 0.5 l', 9000, 5500, 0, 1, 48], [6, 'Fanta 0.5 l', 9000, 5500, 0, 1, 24], [6, 'Mineral suv 0.5 l', 6000, 3000, 0, 1, 60],
  [6, 'Sharbat 1 l', 22000, 12000, 0, 1, 12], [6, 'Kompot (grafin)', 25000, 6000],
  [7, 'Ko\'k choy (choynak)', 8000, 1500], [7, 'Qora choy (choynak)', 8000, 1500], [7, 'Limonli choy', 15000, 4000], [7, 'Amerikano', 18000, 5000], [7, 'Kapuchino', 24000, 7000],
  [8, 'Chak-chak', 20000, 7000], [8, 'Muzqaymoq', 18000, 6000], [8, 'Napoleon', 22000, 8000],
];
P.forEach(([cat, name, price, cost, w = 0, track = 0, stock = 0], i) => {
  out.push(`INSERT INTO products (category_id, name, price, cost, sold_by_weight, track_stock, stock, low_stock, sort) VALUES (${cat}, ${q(name)}, ${price * 100}, ${cost * 100}, ${w}, ${track}, ${stock * 1000}, 5000, ${i});`);
  if (track) out.push(`INSERT INTO stock_movements (product_id, kind, quantity) VALUES (${i + 1}, 'opening', ${stock * 1000});`);
});
// ---- v4 demo: ombor, texnologik kartalar, modifikatorlar, mijozlar ----
const V4 = [
  "INSERT INTO ingredients (name, unit, stock, cost, low_stock) VALUES ('Guruch (devzira)', 'kg', 25000, 2800000, 5000), ('Qo''y go''shti', 'kg', 12000, 12000000, 3000), ('Mol go''shti', 'kg', 10000, 11000000, 3000), ('Sabzi', 'kg', 20000, 600000, 4000), ('Piyoz', 'kg', 15000, 500000, 3000), ('Paxta yog''i', 'l', 10000, 2200000, 2000), ('Un', 'kg', 25000, 650000, 5000), ('Jigar', 'kg', 5000, 6000000, 1000), ('Kartoshka', 'kg', 20000, 500000, 4000), ('Pishloq', 'kg', 3000, 9000000, 500);",
  // Osh: 1 porsiya
  "INSERT INTO recipes (product_id, ingredient_id, quantity) SELECT p.id, i.id, x.q FROM (SELECT 'Guruch (devzira)' AS n, 150 AS q UNION ALL SELECT 'Qo''y go''shti', 100 UNION ALL SELECT 'Sabzi', 120 UNION ALL SELECT 'Piyoz', 30 UNION ALL SELECT 'Paxta yog''i', 40) x JOIN ingredients i ON i.name = x.n JOIN products p ON p.name = 'Osh (to''y oshi)';",
  "INSERT INTO recipes (product_id, ingredient_id, quantity) SELECT p.id, i.id, x.q FROM (SELECT 'Un' AS n, 120 AS q UNION ALL SELECT 'Mol go''shti', 90 UNION ALL SELECT 'Piyoz', 30 UNION ALL SELECT 'Kartoshka', 60 UNION ALL SELECT 'Paxta yog''i', 15) x JOIN ingredients i ON i.name = x.n JOIN products p ON p.name = 'Lag''mon';",
  "INSERT INTO recipes (product_id, ingredient_id, quantity) SELECT p.id, i.id, x.q FROM (SELECT 'Jigar' AS n, 150 AS q UNION ALL SELECT 'Piyoz', 20 UNION ALL SELECT 'Paxta yog''i', 10) x JOIN ingredients i ON i.name = x.n JOIN products p ON p.name = 'Jigar shashlik';",
  "INSERT INTO ingredient_movements (ingredient_id, kind, quantity, unit_cost) SELECT id, 'opening', stock, cost FROM ingredients;",
  "INSERT INTO modifier_groups (name, min_select, max_select, sort) VALUES ('Garnir', 1, 1, 1), ('Qo''shimcha', 0, 3, 2), ('Achchiqligi', 0, 1, 3);",
  "INSERT INTO modifiers (group_id, name, price, sort) VALUES (1, 'Garnirsiz', 0, 0), (1, 'Guruch', 0, 1), (1, 'Kartoshka fri', 500000, 2), (1, 'Grechka', 300000, 3), (2, 'Pishloq', 400000, 1), (2, 'Qo''shimcha go''sht', 1200000, 2), (2, 'Tuxum', 300000, 3), (3, 'Achchiqsiz', 0, 1), (3, 'Achchiq', 0, 2);",
  "INSERT INTO product_modifier_groups (product_id, group_id) SELECT p.id, 1 FROM products p WHERE p.category_id = 2 AND p.sold_by_weight = 0;",
  "INSERT INTO product_modifier_groups (product_id, group_id) SELECT p.id, 3 FROM products p WHERE p.category_id IN (1, 2) AND p.sold_by_weight = 0;",
  "INSERT INTO product_modifier_groups (product_id, group_id) SELECT p.id, 2 FROM products p WHERE p.name IN ('Lag''mon', 'Qozon kabob');",
  "INSERT INTO customers (name, phone, discount_percent, bonus_balance, visits, total_spent, birthday) VALUES ('Sardor Aliyev', '998901112233', 0, 2500000, 7, 210000000, '1990-03-14'), ('Malika (VIP)', '998935556677', 1000, 0, 21, 980000000, '');",
  "UPDATE settings SET value = '3' WHERE key = 'bonus_percent';",
];
out.push(...V4);
console.log(out.join('\n'));
