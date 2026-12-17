import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv, Env } from './env';
import { requireAuth } from './lib/auth';
import { flushOutbox } from './lib/telegram';
import { ApiError } from './lib/util';
import admin from './routes/admin';
import auth from './routes/auth';
import catalog from './routes/catalog';
import guests from './routes/guests';
import publicMenu from './routes/public';
import menu from './routes/menu';
import orders from './routes/orders';
import reports, { enqueueDailyReport } from './routes/reports';
import shifts from './routes/shifts';
import sync, { mirrorGuard } from './routes/sync';

const app = new Hono<AppEnv>().basePath('/api');

app.use('*', secureHeaders());
app.use('*', async (c, next) => {
  await next();
  if (!c.res.headers.get('cache-control')) c.header('cache-control', 'no-store');
});

/** Yagona xato formati (7.7): { detail, fields? } */
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ detail: err.message, ...(err.field ? { fields: { [err.field]: [err.message] } } : {}) }, err.status);
  }
  console.error(err);
  return c.json({ detail: 'Serverda kutilmagan xato. Administratorga xabar bering.' }, 500);
});
app.notFound((c) => c.json({ detail: 'Topilmadi.' }, 404));

app.get('/health', async (c) => {
  const ok = await c.env.DB.prepare('SELECT 1 AS ok').first().then(() => true).catch(() => false);
  return c.json({ status: ok ? 'ok' : 'db_error', time: new Date().toISOString() }, ok ? 200 : 503);
});

app.use('*', mirrorGuard); // bulut "ko'zgu" rejimida o'zgartirishlarni rad etadi
app.route('/', sync); // /sync/* — lokal server bilan sinxronizatsiya (SYNC_KEY)
app.route('/', publicMenu); // /public/menu — QR-menyu, kirishsiz
app.route('/', auth); // /setup, /token, /token/refresh, /me, /logout
app.use('*', requireAuth); // quyidagilarning hammasi tizimga kirishni talab qiladi
app.route('/', menu);
app.route('/', orders);
app.route('/', catalog);
app.route('/', guests);
app.route('/', admin);
app.route('/shifts', shifts);
app.route('/reports', reports);

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (event.cron === '5 19 * * *') {
      // 00:05 Toshkent vaqti: kechagi kun hisoboti va eskirgan yozuvlarni tozalash.
      // Ko'zgu rejimida hisobotni lokal server yuboradi (aks holda ikki marta keladi).
      const mirror = env.RUNTIME !== 'local' &&
        (await env.DB.prepare("SELECT value FROM settings WHERE key = 'mirror_mode'").first<string>('value').catch(() => null)) === '1';
      if (!mirror) await enqueueDailyReport(env);
      const old = new Date(Date.now() - 3 * 86400_000).toISOString();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM idempotency_keys WHERE created_at < ?').bind(old),
        env.DB.prepare('DELETE FROM login_attempts WHERE window_start < ?').bind(Math.floor(Date.now() / 1000) - 86400),
      ]);
    }
    ctx.waitUntil(flushOutbox(env));
  },
} satisfies ExportedHandler<Env>;
