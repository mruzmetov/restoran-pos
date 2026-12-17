/**
 * Lokal server → bulut sinxronizatsiyasi uchun jadvallar ro'yxati.
 * Tartib muhim: ota jadvallar (users, products, orders) bolalaridan oldin keladi.
 * notifications, login_attempts, idempotency_keys sinxronlanmaydi (har bir server o'ziniki).
 */
export const SYNC_TABLES: { name: string; pk: string[] }[] = [
  { name: 'users', pk: ['id'] },
  { name: 'settings', pk: ['key'] },
  { name: 'categories', pk: ['id'] },
  { name: 'products', pk: ['id'] },
  { name: 'halls', pk: ['id'] },
  { name: 'tables', pk: ['id'] },
  { name: 'modifier_groups', pk: ['id'] },
  { name: 'modifiers', pk: ['id'] },
  { name: 'product_modifier_groups', pk: ['product_id', 'group_id'] },
  { name: 'ingredients', pk: ['id'] },
  { name: 'recipes', pk: ['product_id', 'ingredient_id'] },
  { name: 'customers', pk: ['id'] },
  { name: 'shifts', pk: ['id'] },
  { name: 'cash_movements', pk: ['id'] },
  { name: 'orders', pk: ['id'] },
  { name: 'order_items', pk: ['id'] },
  { name: 'order_payments', pk: ['id'] },
  { name: 'stock_movements', pk: ['id'] },
  { name: 'ingredient_movements', pk: ['id'] },
  { name: 'bonus_movements', pk: ['id'] },
  { name: 'reservations', pk: ['id'] },
  { name: 'audit_log', pk: ['id'] },
];
export const SYNC_TABLE_MAP = new Map(SYNC_TABLES.map((t, i) => [t.name, { ...t, order: i }]));
/** Har bir server o'ziga tegishli bo'lgan sozlamalar — ko'chirilmaydi. */
export const LOCAL_ONLY_SETTINGS = ['mirror_mode', 'sync_in_progress', 'last_sync_at'];

export type SyncOp = { t: string; k: unknown[]; row?: Record<string, unknown> | null };
