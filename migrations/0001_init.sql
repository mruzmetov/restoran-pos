-- Restoran POS: boshlang'ich sxema (Cloudflare D1 / SQLite)
-- Pul: INTEGER, tiyinda (1 so'm = 100). Miqdor: INTEGER, mingdan birda (1 dona = 1000, 0.750 kg = 750).
-- Qo'llanma (5-bob) Decimal(12,2)/Decimal(12,3) ishlatadi; SQLite'da aniq o'nlik tur yo'q,
-- shuning uchun butun sonlarda saqlaymiz - yaxlitlash xatosi bo'lmaydi.

PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name     TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  pin_hash      TEXT,                       -- menejer tasdig'i uchun PIN (14.9)
  role          TEXT NOT NULL CHECK (role IN ('admin','manager','cashier','waiter','cook')),
  is_active     INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0, -- logout / bloklashda oshiriladi, eski tokenlar bekor bo'ladi
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  last_login    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  station    TEXT NOT NULL DEFAULT 'kitchen' CHECK (station IN ('kitchen','bar','none')),
  sort       INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE products (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id     INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name            TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  barcode         TEXT UNIQUE,
  price           INTEGER NOT NULL CHECK (price >= 0),          -- sold_by_weight bo'lsa 1 kg narxi
  cost            INTEGER NOT NULL DEFAULT 0 CHECK (cost >= 0), -- tannarx (marja hisobotlari uchun)
  sold_by_weight  INTEGER NOT NULL DEFAULT 0,
  track_stock     INTEGER NOT NULL DEFAULT 0,                   -- taomlar odatda 0, ichimliklar 1
  stock           INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  low_stock       INTEGER NOT NULL DEFAULT 5000,
  station         TEXT CHECK (station IN ('kitchen','bar','none')), -- NULL = kategoriyadan
  image_url       TEXT NOT NULL DEFAULT '',
  sort            INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX products_category ON products(category_id, is_active);

CREATE TABLE halls (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL UNIQUE,
  sort      INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE tables (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  hall_id   INTEGER NOT NULL REFERENCES halls(id),
  name      TEXT NOT NULL,
  seats     INTEGER NOT NULL DEFAULT 4,
  sort      INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (hall_id, name)
);

CREATE TABLE shifts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cashier_id    INTEGER NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_float INTEGER NOT NULL CHECK (opening_float >= 0),
  opened_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at     TEXT,
  closed_by     INTEGER REFERENCES users(id),
  expected_cash INTEGER,
  counted_cash  INTEGER,
  difference    INTEGER,
  note          TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX one_open_shift_per_cashier ON shifts(cashier_id) WHERE status = 'open';

CREATE TABLE cash_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id   INTEGER NOT NULL REFERENCES shifts(id),
  amount     INTEGER NOT NULL CHECK (amount <> 0), -- + kirim, - chiqim
  reason     TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Restoran cheki: stol (dine_in), olib ketish (takeaway) yoki yetkazib berish (delivery).
-- Qo'llanmadagi Sale (kassa) va Order (onlayn) bitta jadvalga birlashtirildi,
-- chunki restoranda chek ochiladi, to'ldiriladi va keyin to'lanadi.
CREATE TABLE orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  type             TEXT NOT NULL CHECK (type IN ('dine_in','takeaway','delivery')),
  table_id         INTEGER REFERENCES tables(id),
  waiter_id        INTEGER NOT NULL REFERENCES users(id),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','canceled')),
  guests           INTEGER NOT NULL DEFAULT 1,
  customer_name    TEXT NOT NULL DEFAULT '',
  phone            TEXT NOT NULL DEFAULT '',
  address          TEXT NOT NULL DEFAULT '',
  note             TEXT NOT NULL DEFAULT '',
  subtotal         INTEGER NOT NULL DEFAULT 0,  -- faol qatorlar yig'indisi
  discount         INTEGER NOT NULL DEFAULT 0,  -- foiz bo'lsa: foiz*100 (12.5% = 1250); summa bo'lsa: tiyin
  discount_type    TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','fixed')),
  discount_amount  INTEGER NOT NULL DEFAULT 0,
  service_percent  INTEGER NOT NULL DEFAULT 0,  -- foiz*100
  service_amount   INTEGER NOT NULL DEFAULT 0,
  total            INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  vat_rate         INTEGER NOT NULL DEFAULT 0,  -- QQS foiz*100, narx ichida; chek ochilganda nusxa olinadi
  vat_amount       INTEGER NOT NULL DEFAULT 0,
  discount_by      INTEGER REFERENCES users(id), -- chegirmani kim qo'ygan/tasdiqlagan
  payment_method   TEXT CHECK (payment_method IN ('cash','card','qr')),
  cash_given       INTEGER NOT NULL DEFAULT 0,
  change_amount    INTEGER NOT NULL DEFAULT 0,
  paid_at          TEXT,
  paid_by          INTEGER REFERENCES users(id),
  shift_id         INTEGER REFERENCES shifts(id),
  canceled_by      INTEGER REFERENCES users(id),
  cancel_reason    TEXT NOT NULL DEFAULT '',
  client_id        TEXT UNIQUE,                 -- idempotentlik (16.8)
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX orders_status ON orders(status, created_at);
CREATE INDEX orders_paid ON orders(paid_at) WHERE status = 'paid';
CREATE INDEX orders_table ON orders(table_id) WHERE status = 'open';

CREATE TABLE order_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id      INTEGER NOT NULL REFERENCES orders(id),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  name          TEXT NOT NULL,                  -- nom nusxasi (5.6 Snapshots)
  quantity      INTEGER NOT NULL CHECK (quantity >= 1),
  price         INTEGER NOT NULL,               -- narx nusxasi
  unit_cost     INTEGER NOT NULL DEFAULT 0,
  total         INTEGER NOT NULL,               -- price*quantity/1000, yaxlitlangan
  vat_rate      INTEGER NOT NULL DEFAULT 0,     -- foiz*100
  station       TEXT NOT NULL DEFAULT 'kitchen',
  note          TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','cooking','ready','served','canceled')),
  batch         INTEGER NOT NULL DEFAULT 1,     -- oshxonaga nechanchi yuborish
  created_by    INTEGER REFERENCES users(id),
  canceled_by   INTEGER REFERENCES users(id),
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ready_at      TEXT
);
CREATE INDEX order_items_order ON order_items(order_id);
CREATE INDEX order_items_kitchen ON order_items(station, status);

-- Chek yopilgan yoki bekor qilingan bo'lsa unga taom qo'shib/bekor qilib bo'lmaydi.
-- D1'da SELECT FOR UPDATE yo'q; trigger batch ichida ham ishlaydi va butun batch'ni bekor qiladi.
CREATE TRIGGER order_items_insert_guard BEFORE INSERT ON order_items
WHEN (SELECT status FROM orders WHERE id = NEW.order_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'ORDER_NOT_OPEN'); END;

CREATE TRIGGER order_items_cancel_guard BEFORE UPDATE OF status ON order_items
WHEN NEW.status = 'canceled' AND (SELECT status FROM orders WHERE id = NEW.order_id) <> 'open'
BEGIN SELECT RAISE(ABORT, 'ORDER_NOT_OPEN'); END;

-- Takroriy so'rovlarni tanish (16.8): bir xil client_id ikki marta yozilmaydi.
CREATE TABLE idempotency_keys (
  key        TEXT PRIMARY KEY,
  order_id   INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE stock_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  kind       TEXT NOT NULL CHECK (kind IN ('purchase','sale','refund','adjustment','write_off','opening')),
  quantity   INTEGER NOT NULL,  -- + kirim, - chiqim
  order_id   INTEGER REFERENCES orders(id),
  note       TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX stock_movements_product ON stock_movements(product_id, created_at);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL DEFAULT '',
  entity_id  INTEGER,
  details    TEXT NOT NULL DEFAULT '{}',
  ip         TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX audit_created ON audit_log(created_at);

-- Telegram xabarlar navbati (13.8 Notification Outbox)
CREATE TABLE notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  text       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sent_at    TEXT
);
CREATE INDEX notifications_pending ON notifications(status, id);

CREATE TABLE login_attempts (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES
  ('restaurant_name', 'Restoran'),
  ('address', ''),
  ('phone', ''),
  ('service_percent', '10'),
  ('vat_percent', '12'),
  ('max_staff_discount', '20'),
  ('receipt_footer', 'Tashrifingiz uchun rahmat!');
