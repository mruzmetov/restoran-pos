// Lokal baza bulut bilan bir xilligini tekshiradi:
//   node scripts/sync-compare.mjs data/pos.db https://SIZNING-POS.workers.dev SYNC_KEY
// Lokal baza va bulutni jadvalma-jadval solishtiradi.
import { DatabaseSync } from 'node:sqlite';
const [dbf, cloud, key] = process.argv.slice(2);
const db = new DatabaseSync(dbf, { readOnly: true });
const tabs = (await (await fetch(cloud + '/api/sync/status', { headers: { 'x-sync-key': key } })).json()).tables;
const skip = new Set(['mirror_mode', 'sync_in_progress', 'last_sync_at']);
let bad = 0;
for (const t of tabs) {
  let rows = [], off = 0;
  while (off != null) { const j = await (await fetch(`${cloud}/api/sync/export?table=${t}&offset=${off}`, { headers: { 'x-sync-key': key } })).json(); rows.push(...j.rows); off = j.next; }
  const pk = t === 'settings' ? 'key' : t === 'product_modifier_groups' ? 'product_id, group_id' : t === 'recipes' ? 'product_id, ingredient_id' : 'id';
  let loc = db.prepare(`SELECT * FROM ${t} ORDER BY ${pk}`).all();
  if (t === 'settings') { loc = loc.filter((r) => !skip.has(r.key)); rows = rows.filter((r) => !skip.has(r.key)); }
  const a = JSON.stringify(loc), b = JSON.stringify(rows);
  if (a !== b) { bad++; console.log('✗', t, 'lokal', loc.length, 'bulut', rows.length); }
  else if (process.env.V) console.log('✓', t, loc.length);
}
console.log(bad ? `✗ ${bad} ta jadval farq qiladi` : `✓ ${tabs.length} ta jadval bir xil`);
process.exit(bad ? 1 : 0);
