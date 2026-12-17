-- v5: Lokal server (Wi-Fi rejimi) va bulut sinxronizatsiyasi.
-- Sinxronizatsiya paytida (settings.sync_in_progress = '1') yopilgan chekka tegishli
-- tayyor yozuvlar ham ko'chirilishi kerak, shuning uchun himoya triggerlari shu holatda o'tkazib yuboriladi.
-- Bu bayroq faqat bitta batch (tranzaksiya) ichida '1' bo'ladi, boshqa so'rovlar uni ko'rmaydi.
DROP TRIGGER IF EXISTS order_items_insert_guard;
DROP TRIGGER IF EXISTS order_items_cancel_guard;

CREATE TRIGGER order_items_insert_guard BEFORE INSERT ON order_items
WHEN (SELECT status FROM orders WHERE id = NEW.order_id) <> 'open'
 AND COALESCE((SELECT value FROM settings WHERE key = 'sync_in_progress'), '0') <> '1'
BEGIN SELECT RAISE(ABORT, 'ORDER_NOT_OPEN'); END;

CREATE TRIGGER order_items_cancel_guard BEFORE UPDATE OF status ON order_items
WHEN NEW.status = 'canceled' AND (SELECT status FROM orders WHERE id = NEW.order_id) <> 'open'
 AND COALESCE((SELECT value FROM settings WHERE key = 'sync_in_progress'), '0') <> '1'
BEGIN SELECT RAISE(ABORT, 'ORDER_NOT_OPEN'); END;

INSERT OR IGNORE INTO settings (key, value) VALUES ('sync_in_progress', '0'), ('mirror_mode', '0');
