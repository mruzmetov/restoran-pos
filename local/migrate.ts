/** migrations/*.sql fayllarini lokal SQLite bazaga qo'llaydi (wrangler bilan bir xil d1_migrations jadvali). */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalD1 } from './d1';

export function migrate(db: LocalD1, dir: string, log = console.log) {
  const s = db.sqlite;
  s.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const done = new Set((s.prepare('SELECT name FROM d1_migrations').all() as { name: string }[]).map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let n = 0;
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(dir, f), 'utf8');
    s.exec('BEGIN');
    try {
      s.exec(sql);
      s.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(f);
      s.exec('COMMIT');
      log(`  ✓ migratsiya: ${f}`);
      n++;
    } catch (e) {
      s.exec('ROLLBACK');
      throw new Error(`Migratsiya ${f} xato: ${(e as Error).message}`);
    }
  }
  return n;
}
