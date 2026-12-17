-- Restoran POS v4: bozordagi tizimlar (iiko, r_keeper, Poster, Jowi, Toast) bilan tenglashtirish.
-- 1) Aralash to'lov va O'zbekiston to'lov usullari (UzQR, Click, Payme, Uzum, Uzcard/Humo, Visa)
-- 2) Modifikatorlar (garnir, o'lcham, qo'shimcha)
-- 3) Ingredientlar ombori va texnologik kartalar (food cost)
-- 4) Mijozlar bazasi va bonus (sodiqlik)
-- 5) Stol bron qilish
-- 6) Fiskal tayyorgarlik: MXIK (IKPU) va o'lchov birligi kodi, fiskal belgi
-- 7) Chekni bo'lish

PRAGMA foreign_keys = ON;

-- ---------- Mijozlar va bonus ----------
CREATE TABLE customers (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL DEFAULT '',
  phone            TEXT NOT NULL UNIQUE,          -- faqat raqamlar: 998901234567
  birthday         TEXT NOT NULL DEFAULT '',      -- YYYY-MM-DD
  note             TEXT NOT NULL DEFAULT '',
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 10000), -- foiz*100, doimiy mijoz chegirmasi
  bonus_balance    INTEGER NOT NULL DEFAULT 0 CHECK (bonus_balance >= 0),                  -- tiyin
  visits           INTEGER NOT NULL DEFAULT 0,
  total_spent      INTEGER NOT NULL DEFAULT 0,
  last_visit       TEXT,
  is_active        INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE bonus_movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  order_id    INTEGER REFERENCES orders(id),
  amount      INTEGER NOT NULL,                   -- + yig'ildi, - sarflandi
  note        TEXT NOT NULL DEFAULT '',
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX bonus_movements_customer ON bonus_movements(customer_id, id);

-- ---------- Cheklarga yangi maydonlar ----------
ALTER TABLE orders ADD COLUMN customer_id INTEGER REFERENCES customers(id);
ALTER TABLE orders ADD COLUMN bonus_earned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN split_from INTEGER;
ALTER TABLE orders ADD COLUMN fiscal_status TEXT NOT NULL DEFAULT 'none'; -- none | done | error
ALTER TABLE orders ADD COLUMN fiscal_sign TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN fiscal_url TEXT NOT NULL DEFAULT '';
-- orders.payment_method endi faqat qisqa ko'rinish: cash/card/qr, aralash to'lovda NULL.
-- To'liq ma'lumot order_payments jadvalida.

-- ---------- Aralash to'lov ----------
CREATE TABLE order_payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id),
  method     TEXT NOT NULL CHECK (method IN ('cash','card','visa','uzqr','click','payme','uzum','qr','bonus','transfer')),
  amount     INTEGER NOT NULL CHECK (amount > 0),  -- chekka tushgan summa (naqdda qaytim chiqarilgan)
  reference  TEXT NOT NULL DEFAULT '',             -- terminal/tranzaksiya raqami
  shift_id   INTEGER REFERENCES shifts(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX order_payments_order ON order_payments(order_id);
CREATE INDEX order_payments_shift ON order_payments(shift_id);

-- Eski to'langan cheklarni yangi jadvalga ko'chiramiz.
INSERT INTO order_payments (order_id, method, amount, shift_id, created_by, created_at)
SELECT id, COALESCE(payment_method, 'cash'), total, shift_id, paid_by, COALESCE(paid_at, updated_at)
FROM orders WHERE status = 'paid' AND total > 0;

-- ---------- Modifikatorlar ----------
CREATE TABLE modifier_groups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,                 -- "Garnir", "O'lcham", "Qo'shimcha"
  min_select INTEGER NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select INTEGER NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  sort       INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE modifiers (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id  INTEGER NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  price     INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0), -- qo'shimcha narx, tiyin
  sort      INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (group_id, name)
);
CREATE TABLE product_modifier_groups (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  group_id   INTEGER NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, group_id)
);
ALTER TABLE order_items ADD COLUMN modifiers TEXT NOT NULL DEFAULT '';        -- "Guruch, +Pishloq" (nusxa)
ALTER TABLE order_items ADD COLUMN modifier_ids TEXT NOT NULL DEFAULT '';     -- "3,7" (saralangan)

-- ---------- Ingredientlar va texnologik kartalar ----------
CREATE TABLE ingredients (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  unit       TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg','l','dona')),
  stock      INTEGER NOT NULL DEFAULT 0,      -- mingdan bir birlik; manfiy bo'lishi mumkin (savdo to'xtamaydi, hisobotda ko'rinadi)
  cost       INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0), -- 1 birlik o'rtacha tannarxi, tiyin
  low_stock  INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE recipes (
  product_id    INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  quantity      INTEGER NOT NULL CHECK (quantity > 0), -- 1 porsiya (yoki 1 kg) uchun, mingdan bir birlik
  PRIMARY KEY (product_id, ingredient_id)
);
CREATE TABLE ingredient_movements (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ingredient_id INTEGER NOT NULL REFERENCES ingredients(id),
  kind          TEXT NOT NULL CHECK (kind IN ('purchase','sale','refund','write_off','adjustment','opening','inventory')),
  quantity      INTEGER NOT NULL,             -- + kirim, - chiqim
  unit_cost     INTEGER NOT NULL DEFAULT 0,   -- kirimda: 1 birlik narxi
  order_id      INTEGER REFERENCES orders(id),
  item_id       INTEGER REFERENCES order_items(id), -- sotuv qaysi qatordan (bekor qilinganda aniq qaytarish uchun)
  note          TEXT NOT NULL DEFAULT '',
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ingredient_movements_item ON ingredient_movements(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX ingredient_movements_ing ON ingredient_movements(ingredient_id, id);

-- ---------- Fiskal kodlar ----------
ALTER TABLE products ADD COLUMN mxik_code TEXT NOT NULL DEFAULT '';    -- IKPU / MXIK, 17 raqam (tasnif.soliq.uz)
ALTER TABLE products ADD COLUMN package_code TEXT NOT NULL DEFAULT ''; -- o'lchov birligi / qadoq kodi

-- ---------- Bron ----------
CREATE TABLE reservations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  table_id      INTEGER REFERENCES tables(id),
  customer_id   INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL DEFAULT '',
  phone         TEXT NOT NULL DEFAULT '',
  guests        INTEGER NOT NULL DEFAULT 2 CHECK (guests >= 1),
  starts_at     TEXT NOT NULL,                -- UTC ISO
  duration_min  INTEGER NOT NULL DEFAULT 120 CHECK (duration_min BETWEEN 15 AND 1440),
  status        TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','seated','canceled','no_show')),
  deposit       INTEGER NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  note          TEXT NOT NULL DEFAULT '',
  order_id      INTEGER REFERENCES orders(id),
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX reservations_time ON reservations(starts_at) WHERE status = 'booked';

-- ---------- Yangi sozlamalar ----------
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('bonus_percent', '0'),          -- to'langan summadan necha foiz bonus yig'iladi (0 = o'chiq)
  ('bonus_max_pay_percent', '50'), -- chekning ko'pi bilan necha foizini bonus bilan to'lash mumkin
  ('public_menu', '1'),            -- /m — mijozlar uchun QR-menyu
  ('payment_methods', 'cash,card,visa,uzqr,click,payme,uzum'), -- kassada ko'rinadigan usullar
  ('fiscal_warn', '1');            -- MXIK kodi yo'q taom sotilganda ogohlantirish
