/**
 * Lokal server → Cloudflare bulut sinxronizatsiyasi.
 * Lokal baza asosiy (master). Har bir o'zgarish trigger orqali sync_outbox ga yoziladi,
 * internet bo'lganda yozuvning hozirgi holati bulutga yuboriladi (upsert/delete).
 */
import type { LocalD1 } from './d1';
import { LOCAL_ONLY_SETTINGS, SYNC_TABLE_MAP, SYNC_TABLES, type SyncOp } from '../worker/lib/synctables';

export type CloudCfg = { url: string; key: string };

export function ensureSyncSchema(db: LocalD1) {
  const s = db.sqlite;
  s.exec(`CREATE TABLE IF NOT EXISTS sync_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, pk TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  // Triggerlarni har ishga tushishda qayta yaratamiz (yangi migratsiyalardan keyin ham to'g'ri bo'lishi uchun).
  for (const t of SYNC_TABLES) {
    const keyOf = (r: 'NEW' | 'OLD') => `json_array(${t.pk.map((p) => `${r}.${p}`).join(', ')})`;
    const skip = (r: 'NEW' | 'OLD') =>
      t.name === 'settings' ? ` WHEN ${r}.key NOT IN (${LOCAL_ONLY_SETTINGS.map((k) => `'${k}'`).join(', ')})` : '';
    for (const [ev, r] of [['INSERT', 'NEW'], ['UPDATE', 'NEW'], ['DELETE', 'OLD']] as const) {
      const name = `sync_${t.name}_${ev.toLowerCase()}`;
      s.exec(`DROP TRIGGER IF EXISTS ${name};
        CREATE TRIGGER ${name} AFTER ${ev} ON ${t.name}${skip(r)}
        BEGIN INSERT INTO sync_outbox (tbl, pk) VALUES ('${t.name}', ${keyOf(r)}); END;`);
      if (ev === 'UPDATE' && t.pk.length === 1) {
        // Kalit o'zgarsa (amalda bo'lmaydi), eskisini o'chirish uchun ham yozib qo'yamiz.
        s.exec(`DROP TRIGGER IF EXISTS ${name}_old;
          CREATE TRIGGER ${name}_old AFTER UPDATE OF ${t.pk[0]} ON ${t.name} WHEN OLD.${t.pk[0]} IS NOT NEW.${t.pk[0]}
          BEGIN INSERT INTO sync_outbox (tbl, pk) VALUES ('${t.name}', ${keyOf('OLD')}); END;`);
      }
    }
  }
}

export const getState = (db: LocalD1, k: string) =>
  (db.sqlite.prepare('SELECT value FROM sync_state WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
export const setState = (db: LocalD1, k: string, v: string) =>
  db.sqlite.prepare('INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
export const pendingCount = (db: LocalD1) =>
  Number((db.sqlite.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM sync_outbox GROUP BY tbl, pk)').get() as any).n);

async function call(cfg: CloudCfg, path: string, init: RequestInit = {}) {
  const res = await fetch(cfg.url.replace(/\/+$/, '') + path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-sync-key': cfg.key, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let j: any = null;
  try { j = JSON.parse(text); } catch { /* matn */ }
  if (!res.ok) throw new Error(`Bulut ${res.status}: ${j?.detail ?? text.slice(0, 200)}`);
  return j;
}

/** Bulutdagi barcha ma'lumotni bo'sh lokal bazaga ko'chiradi. */
export async function importFromCloud(db: LocalD1, cfg: CloudCfg, log = console.log) {
  await call(cfg, '/api/sync/claim', { method: 'POST' }); // avval bulutni "ko'zgu"ga o'tkazamiz — o'zgarishlar yo'qolmasin
  const data: { name: string; pk: string[]; rows: any[] }[] = [];
  for (const t of SYNC_TABLES) {
    const rows: any[] = [];
    let offset: number | null = 0;
    while (offset != null) {
      const j: any = await call(cfg, `/api/sync/export?table=${t.name}&offset=${offset}`);
      rows.push(...j.rows);
      offset = j.next;
    }
    data.push({ name: t.name, pk: t.pk, rows });
  }
  const s = db.sqlite;
  s.exec('PRAGMA foreign_keys = OFF');
  s.exec('BEGIN IMMEDIATE');
  try {
    s.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('sync_in_progress', '1')");
    for (const t of [...data].reverse()) if (t.name !== 'settings') s.exec(`DELETE FROM ${t.name}`);
    for (const t of data) {
      const cols = new Set((s.prepare(`PRAGMA table_info(${t.name})`).all() as { name: string }[]).map((c) => c.name));
      for (const r of t.rows) {
        if (t.name === 'settings' && LOCAL_ONLY_SETTINGS.includes(r.key)) continue;
        const keys = Object.keys(r).filter((k) => cols.has(k));
        s.prepare(`INSERT OR REPLACE INTO ${t.name} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
          .run(...keys.map((k) => r[k]));
      }
      log(`  ✓ ${t.name}: ${t.rows.length}`);
    }
    s.exec("UPDATE settings SET value = '0' WHERE key = 'sync_in_progress'");
    s.exec('DELETE FROM sync_outbox');
    s.exec('COMMIT');
  } catch (e) {
    s.exec('ROLLBACK');
    throw e;
  } finally {
    s.exec('PRAGMA foreign_keys = ON');
  }
  setState(db, 'initialized', '1');
  setState(db, 'cloud_url', cfg.url);
}

/** Lokal bazadagi hamma yozuvni yuborish navbatiga qo'yadi (bulut bo'sh bo'lganda birinchi ulanish). */
function enqueueAll(db: LocalD1) {
  const s = db.sqlite;
  s.exec('BEGIN');
  for (const t of SYNC_TABLES) {
    const skip = t.name === 'settings' ? ` WHERE key NOT IN (${LOCAL_ONLY_SETTINGS.map((k) => `'${k}'`).join(', ')})` : '';
    s.exec(`INSERT INTO sync_outbox (tbl, pk) SELECT '${t.name}', json_array(${t.pk.join(', ')}) FROM ${t.name}${skip} ORDER BY ${t.pk.join(', ')}`);
  }
  s.exec('COMMIT');
}

/**
 * Bulutga birinchi ulanish: bulut bo'sh bo'lsa hamma narsa yuboriladi,
 * lokal bo'sh bo'lsa bulutdan olinadi, ikkalasida ham ma'lumot bo'lsa — to'xtaydi.
 */
export async function linkCloud(db: LocalD1, cfg: CloudCfg, log = console.log) {
  if (getState(db, 'initialized') === '1' && getState(db, 'cloud_url') === cfg.url) {
    const st: any = await call(cfg, '/api/sync/status');
    if (!st.mirror_mode) await call(cfg, '/api/sync/claim', { method: 'POST' });
    return;
  }
  const st: any = await call(cfg, '/api/sync/status');
  const localUsers = Number((db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n);
  if (st.counts.users > 0 && localUsers === 0) {
    log('Bulutda ma\'lumot bor, lokal baza bo\'sh — bulutdan ko\'chirilmoqda...');
    await importFromCloud(db, cfg, log);
    return;
  }
  if (st.counts.users > 0 && localUsers > 0) {
    throw new Error("Bulutda ham, lokal bazada ham ma'lumot bor. Lokal bazani o'chirib (data/pos.db) qayta ishga tushiring — ma'lumot bulutdan olinadi.");
  }
  await call(cfg, '/api/sync/claim', { method: 'POST' });
  enqueueAll(db);
  setState(db, 'initialized', '1');
  setState(db, 'cloud_url', cfg.url);
}

/** Navbatdagi o'zgarishlarni bulutga yuboradi. Qaytaradi: yuborilgan yozuvlar soni. */
export async function pushOnce(db: LocalD1, cfg: CloudCfg, maxRounds = 50) {
  const s = db.sqlite;
  let sent = 0;
  for (let round = 0; round < maxRounds; round++) {
    const rows = s.prepare('SELECT id, tbl, pk FROM sync_outbox ORDER BY id LIMIT 400').all() as { id: number; tbl: string; pk: string }[];
    if (!rows.length) break;
    const seen = new Set<string>();
    const ops: (SyncOp & { o: number; i: number })[] = [];
    for (const r of rows) {
      const id = r.tbl + r.pk;
      if (seen.has(id)) continue;
      seen.add(id);
      const t = SYNC_TABLE_MAP.get(r.tbl);
      if (!t) continue;
      const k = JSON.parse(r.pk) as unknown[];
      const row = s.prepare(`SELECT * FROM ${t.name} WHERE ${t.pk.map((p) => `${p} = ?`).join(' AND ')}`).get(...(k as any[])) as any;
      ops.push({ t: t.name, k, row: row ?? null, o: t.order, i: ops.length });
    }
    // Ota jadvallar avval: buyurtma o'z taomlaridan oldin, mahsulot retseptdan oldin.
    ops.sort((a, b) => a.o - b.o || a.i - b.i);
    const last = rows[rows.length - 1].id;
    if (ops.length) await call(cfg, '/api/sync/push', { method: 'POST', body: JSON.stringify({ ops: ops.map(({ t, k, row }) => ({ t, k, row })) }) });
    s.prepare('DELETE FROM sync_outbox WHERE id <= ?').run(last);
    sent += ops.length;
  }
  setState(db, 'last_sync_at', new Date().toISOString());
  return sent;
}
