/**
 * Restoran POS — lokal server (Wi-Fi rejimi).
 * Kassadagi kompyuter yoki mini-PC da ishlaydi. Ofitsiantlar telefonda brauzer orqali
 * shu kompyuterning lokal IP manziliga kiradi — internet shart emas.
 * Internet bo'lganda barcha o'zgarishlar Cloudflare bulutiga avtomatik yuboriladi.
 *
 *   node local/dist/server.mjs          — serverni ishga tushirish
 *   node local/dist/server.mjs seed     — demo ma'lumot (faqat bo'sh bazaga)
 */
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import QRCode from 'qrcode';
import { WebSocketServer, type WebSocket } from 'ws';
import worker from '../worker/index';
import { verifyToken } from '../worker/lib/auth';
import type { Env } from '../worker/env';
import { LocalD1 } from './d1';
import { migrate } from './migrate';
import { ensureSyncSchema, getState, linkCloud, pendingCount, pushOnce, setState, type CloudCfg } from './sync';

// ---------- Sozlamalar ----------
const ROOT = process.cwd();
const CONFIG_FILE = resolve(ROOT, process.env.POS_CONFIG ?? 'local.config.json');
type Config = {
  port: number; db: string; jwt_secret: string; tz_offset_minutes: number;
  cloud_url: string; sync_key: string; telegram_bot_token: string; telegram_chat_id: string;
};
function loadConfig(): Config {
  const def: Config = {
    port: 8080, db: 'data/pos.db', jwt_secret: randomBytes(32).toString('hex'), tz_offset_minutes: 300,
    cloud_url: '', sync_key: '', telegram_bot_token: '', telegram_chat_id: '',
  };
  let cfg = def;
  if (existsSync(CONFIG_FILE)) {
    const saved = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
    cfg = { ...def, ...saved };
    // Yetishmagan maydonlar (masalan jwt_secret) faylga yozib qo'yiladi — qayta ishga tushganda sessiyalar saqlanadi.
    if (Object.keys(def).some((k) => !(k in saved))) writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  } else {
    writeFileSync(CONFIG_FILE, JSON.stringify(def, null, 2));
    console.log(`Sozlamalar fayli yaratildi: ${CONFIG_FILE}`);
  }
  if (process.env.POS_PORT) cfg.port = Number(process.env.POS_PORT);
  return cfg;
}
const cfg = loadConfig();
const dbFile = resolve(ROOT, cfg.db);
mkdirSync(dirname(dbFile), { recursive: true });
const db = new LocalD1(dbFile);
const log = (...a: unknown[]) => console.log(new Date().toLocaleTimeString('uz-UZ', { hour12: false }), ...a);

migrate(db, join(ROOT, 'migrations'), log);
ensureSyncSchema(db);

const cmd = process.argv[2];
if (cmd === 'seed') {
  const users = Number((db.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n);
  if (users > 0) { console.log("Bazada allaqachon foydalanuvchilar bor — demo qo'shilmadi."); process.exit(0); }
  db.sqlite.exec(readFileSync(join(ROOT, 'seed/demo.sql'), 'utf8'));
  console.log("✓ Demo ma'lumot qo'shildi (parol: demo1234, menejer PIN: 1234)");
  process.exit(0);
}

const cloud: CloudCfg | null = cfg.cloud_url && cfg.sync_key ? { url: cfg.cloud_url, key: cfg.sync_key } : null;
const env: Env = {
  DB: db as unknown as D1Database,
  ASSETS: undefined as unknown as Fetcher,
  JWT_SECRET: cfg.jwt_secret,
  TELEGRAM_BOT_TOKEN: cfg.telegram_bot_token || undefined,
  TELEGRAM_CHAT_ID: cfg.telegram_chat_id || undefined,
  TZ_OFFSET_MINUTES: String(cfg.tz_offset_minutes ?? 300),
  RUNTIME: 'local',
};
const ctx = {
  waitUntil: (p: Promise<unknown>) => { p.catch((e) => log('fon vazifasi xato:', e?.message ?? e)); },
  passThroughOnException() {},
  props: {},
} as unknown as ExecutionContext;

// ---------- Holat ----------
const state = {
  online: false,
  checked_at: null as string | null,
  last_error: '' as string,
  syncing: false,
};

function lanUrls() {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(`http://${a.address}:${cfg.port}`);
    }
  }
  return out;
}

async function checkOnline() {
  const url = cloud ? cloud.url.replace(/\/+$/, '') + '/api/health' : 'https://api.telegram.org';
  const was = state.online;
  try {
    const r = await fetch(url, { method: cloud ? 'GET' : 'HEAD', signal: AbortSignal.timeout(6000) });
    state.online = cloud ? r.ok : true;
  } catch {
    state.online = false;
  }
  state.checked_at = new Date().toISOString();
  if (was !== state.online) {
    log(state.online ? '🌐 Internet bor — sinxronizatsiya boshlanadi' : '📴 Internet yo\'q — lokal rejimda davom etamiz');
    broadcast({ type: 'status' });
    if (state.online) void syncNow();
  }
}

async function syncNow() {
  if (!cloud || !state.online || state.syncing) return;
  state.syncing = true;
  try {
    await linkCloud(db, cloud, log);
    const n = await pushOnce(db, cloud);
    if (n) log(`☁️  Bulutga yuborildi: ${n} ta yozuv`);
    state.last_error = '';
  } catch (e: any) {
    state.last_error = String(e?.message ?? e).slice(0, 300);
    log('Sinxronizatsiya xato:', state.last_error);
    if (/fetch failed|timeout|ECONN|ENOTFOUND/i.test(state.last_error)) state.online = false;
  } finally {
    state.syncing = false;
  }
}

let syncTimer: NodeJS.Timeout | null = null;
function scheduleSync() {
  if (syncTimer) return;
  syncTimer = setTimeout(() => { syncTimer = null; void syncNow(); }, 2000);
}

/** Telegram navbati va kunlik hisobot (bulutdagi cron o'rniga). Internet yo'q paytda xabarlar kutib turadi. */
async function runCron(cron: string) {
  const e: Env = state.online ? env : { ...env, TELEGRAM_BOT_TOKEN: undefined };
  try {
    await worker.scheduled({ cron, scheduledTime: Date.now(), noRetry() {} } as unknown as ScheduledController, e, ctx);
  } catch (err: any) {
    log('cron xato:', err?.message ?? err);
  }
}
function dailyCronDue() {
  // Har kuni 19:05 UTC (Toshkent 00:05), server o'chib qolgan bo'lsa — yoqilganda.
  const now = new Date();
  const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 19, 5));
  if (now < due) due.setUTCDate(due.getUTCDate() - 1);
  const key = due.toISOString().slice(0, 10);
  if (getState(db, 'daily_cron') === key) return false;
  if (getState(db, 'daily_cron') == null) { setState(db, 'daily_cron', key); return false; } // birinchi ishga tushish
  setState(db, 'daily_cron', key);
  return true;
}

// ---------- WebSocket: real vaqt yangilanishlari ----------
const clients = new Set<WebSocket>();
function broadcast(msg: Record<string, unknown>) {
  const data = JSON.stringify(msg);
  for (const ws of clients) if (ws.readyState === ws.OPEN) ws.send(data);
}

// ---------- HTTP ----------
const app = new Hono<{ Bindings: { incoming: any } }>();

app.get('/api/local/status', (c) => {
  const fiscal = Number((db.sqlite.prepare(
    "SELECT COUNT(*) AS n FROM orders WHERE status = 'paid' AND fiscal_status <> 'done' AND total > 0",
  ).get() as any).n);
  return c.json({
    mode: 'local',
    online: state.online,
    cloud_linked: !!cloud,
    syncing: state.syncing,
    last_sync_at: getState(db, 'last_sync_at'),
    pending: getState(db, 'initialized') === '1' ? pendingCount(db) : 0,
    last_error: state.last_error,
    lan_urls: lanUrls(),
    clients: clients.size,
    fiscal_pending: fiscal,
    checked_at: state.checked_at,
  }, 200, { 'cache-control': 'no-store' });
});

app.get('/api/local/qr.svg', async (c) => {
  const u = (c.req.query('u') ?? '').slice(0, 300);
  if (!/^https?:\/\//.test(u)) return c.json({ detail: "Manzil noto'g'ri." }, 400);
  const svg = await QRCode.toString(u, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return c.body(svg, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
});

app.post('/api/local/sync-now', async (c) => {
  try {
    const token = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const p = await verifyToken(env, token, 'access');
    const u = db.sqlite.prepare('SELECT role, is_active, token_version FROM users WHERE id = ?').get(p.sub) as any;
    if (!u || !u.is_active || u.token_version !== p.tv || !['admin', 'manager'].includes(u.role)) {
      return c.json({ detail: "Bu amal uchun huquqingiz yo'q." }, 403);
    }
  } catch {
    return c.json({ detail: 'Qaytadan kiring.' }, 401);
  }
  if (!cloud) return c.json({ detail: "Bulut ulanmagan (local.config.json: cloud_url, sync_key)." }, 400);
  await checkOnline();
  if (!state.online) return c.json({ detail: "Internet yo'q. Ulanish tiklanganda avtomatik yuboriladi." }, 409);
  await syncNow();
  if (state.last_error) return c.json({ detail: state.last_error }, 502);
  return c.json({ ok: true, pending: pendingCount(db), last_sync_at: getState(db, 'last_sync_at') });
});

// Qolgan /api/* — o'sha worker kodi (bulutdagi bilan bir xil biznes qoidalari).
app.all('/api/*', async (c) => {
  const req = c.req.raw;
  const headers = new Headers(req.headers);
  headers.delete('cf-connecting-ip');
  const ip = (c.env.incoming?.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
  if (ip) headers.set('cf-connecting-ip', ip);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const fwd = new Request(req.url, {
    method: req.method, headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
  });
  const res = await worker.fetch(fwd as any, env, ctx);
  if (hasBody && res.status < 400) {
    const path = new URL(req.url).pathname;
    if (!/^\/api\/(token|logout|token\/refresh)$/.test(path)) broadcast({ type: 'changed', path });
    if (cloud) scheduleSync();
  }
  return res;
});

// Frontend (npm run build natijasi) va SPA yo'llari.
app.use('/*', serveStatic({ root: './dist' }));
app.get('*', (c) => {
  const f = join(ROOT, 'dist/index.html');
  if (!existsSync(f)) return c.text("dist/ topilmadi. Avval: npm run build", 500);
  return c.html(readFileSync(f, 'utf8'));
});

const server = serve({ fetch: app.fetch, port: cfg.port, hostname: '0.0.0.0' }, async () => {
  const urls = lanUrls();
  console.log('\n==============================================');
  console.log('  Restoran POS — lokal server ishga tushdi');
  console.log(`  Shu kompyuterda:  http://localhost:${cfg.port}`);
  for (const u of urls) console.log(`  Telefonlardan:    ${u}`);
  console.log(cloud ? `  Bulut: ${cloud.url}` : "  Bulut ulanmagan (faqat lokal ishlaydi)");
  console.log('==============================================');
  if (urls[0] && !process.env.POS_NO_QR) {
    console.log("Telefon kamerasi bilan skanerlang:");
    console.log(await QRCode.toString(urls[0], { type: 'terminal', small: true }));
  }
});

const wss = new WebSocketServer({ server: server as any, path: '/ws' });
wss.on('connection', async (ws, req) => {
  try {
    const token = new URL(req.url ?? '', 'http://x').searchParams.get('token') ?? '';
    const p = await verifyToken(env, token, 'access');
    const u = db.sqlite.prepare('SELECT is_active, token_version FROM users WHERE id = ?').get(p.sub) as any;
    if (!u || !u.is_active || u.token_version !== p.tv) throw new Error();
  } catch {
    ws.close(4401, 'auth');
    return;
  }
  (ws as any).alive = true;
  clients.add(ws);
  ws.on('pong', () => { (ws as any).alive = true; });
  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
  ws.send(JSON.stringify({ type: 'hello' }));
});
setInterval(() => {
  for (const ws of clients) {
    if (!(ws as any).alive) { ws.terminate(); clients.delete(ws); continue; }
    (ws as any).alive = false;
    ws.ping();
  }
}, 30000).unref();

// ---------- Fon vazifalari ----------
void checkOnline();
setInterval(() => void checkOnline(), Number(process.env.POS_CHECK_MS ?? 15000));
setInterval(() => { if (state.online) void syncNow(); }, 60000);
setInterval(async () => {
  // Bulut ulanmagan bo'lsa navbat kerak emas: ulanganda hamma yozuv baribir qayta navbatga qo'yiladi.
  if (getState(db, 'initialized') !== '1') db.sqlite.exec('DELETE FROM sync_outbox');
  if (dailyCronDue()) await runCron('5 19 * * *');
  await runCron('* * * * *');
}, 60000);
dailyCronDue();

const stop = () => { log("Server to'xtatilmoqda..."); wss.close(); server.close(); try { db.sqlite.close(); } catch { /* */ } process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
