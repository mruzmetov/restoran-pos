/**
 * Cloudflare D1 API ning Node.js (node:sqlite) dagi o'rinbosari.
 * Worker kodi (worker/) o'zgarishsiz lokal serverda ishlashi uchun faqat ishlatiladigan qismi:
 * prepare().bind().first/all/run va db.batch (bitta tranzaksiya).
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';

const isReader = (sql: string) => /^\s*(SELECT|WITH|PRAGMA|VALUES)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);
const clean = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export class LocalStatement {
  constructor(private db: LocalD1, public sql: string, public params: unknown[] = []) {}
  bind(...params: unknown[]) { return new LocalStatement(this.db, this.sql, params.map(clean)); }
  private stmt(): StatementSync { return this.db.cached(this.sql); }
  /** Bitta so'rovni bajaradi va D1 ko'rinishidagi natija qaytaradi. */
  exec() {
    const st = this.stmt();
    if (isReader(this.sql)) {
      const results = st.all(...(this.params as any[])) as Record<string, unknown>[];
      return { success: true, results, meta: { changes: /^\s*(SELECT|WITH|PRAGMA)\b/i.test(this.sql) ? 0 : results.length, last_row_id: 0 } };
    }
    const r = st.run(...(this.params as any[]));
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
    const row = (this.exec().results[0] as any) ?? null;
    if (row && col) return row[col] ?? null;
    return row;
  }
  async all<T = Record<string, unknown>>() { const r = this.exec(); return { ...r, results: r.results as T[] }; }
  async run() { return this.exec(); }
  async raw() { return this.exec().results.map((r) => Object.values(r)); }
}

export class LocalD1 {
  readonly sqlite: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  /** Har bir yozuvdan keyin chaqiriladi (WebSocket xabari uchun). */
  onWrite: (() => void) | null = null;
  constructor(file: string) {
    this.sqlite = new DatabaseSync(file);
    this.sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  }
  cached(sql: string) {
    let s = this.cache.get(sql);
    if (!s) { s = this.sqlite.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  prepare(sql: string) { return new LocalStatement(this, sql); }
  /** D1 batch = bitta tranzaksiya: biror so'rov xato bersa hammasi bekor qilinadi. */
  async batch(stmts: LocalStatement[]) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const out = stmts.map((s) => s.exec());
      this.sqlite.exec('COMMIT');
      return out;
    } catch (e) {
      try { this.sqlite.exec('ROLLBACK'); } catch { /* allaqachon bekor */ }
      throw e;
    }
  }
  async exec(sql: string) { this.sqlite.exec(sql); return { count: 0, duration: 0 }; }
  async dump(): Promise<ArrayBuffer> { throw new Error('not supported'); }
}
