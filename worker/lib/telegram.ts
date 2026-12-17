import type { Env } from '../env';

/** HTML rejimi uchun xavfsiz matn (13.7). */
export const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const money = (cents: number) => `${Math.round(cents / 100).toLocaleString('en-US').replace(/,/g, ' ')} so'm`;

export function localTime(env: Env, iso: string) {
  const d = new Date(new Date(iso).getTime() + Number(env.TZ_OFFSET_MINUTES ?? 300) * 60000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Xabarni navbatga qo'yuvchi SQL (13.8 Outbox): biznes yozuvi bilan bitta batch'da yoziladi. */
export const enqueue = (db: D1Database, kind: string, text: string) =>
  db.prepare('INSERT INTO notifications (kind, text) VALUES (?, ?)').bind(kind, text);

async function send(env: Env, text: string): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Navbatdagi xabarlarni yuboradi. Cron har daqiqada chaqiradi; 5 urinishdan keyin 'failed'. */
export async function flushOutbox(env: Env, limit = 20) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const { results } = await env.DB.prepare(
    "SELECT id, text, attempts FROM notifications WHERE status = 'pending' ORDER BY id LIMIT ?",
  ).bind(limit).all<{ id: number; text: string; attempts: number }>();
  for (const n of results) {
    // Boshqa ishchi bilan to'qnashmaslik uchun attempts orqali "egallab olamiz".
    const claim = await env.DB.prepare(
      "UPDATE notifications SET attempts = attempts + 1 WHERE id = ? AND status = 'pending' AND attempts = ?",
    ).bind(n.id, n.attempts).run();
    if (!claim.meta.changes) continue;
    try {
      await send(env, n.text);
      await env.DB.prepare("UPDATE notifications SET status = 'sent', sent_at = ? WHERE id = ?").bind(new Date().toISOString(), n.id).run();
    } catch (e: any) {
      const failed = n.attempts + 1 >= 5;
      await env.DB.prepare('UPDATE notifications SET status = ?, last_error = ? WHERE id = ?')
        .bind(failed ? 'failed' : 'pending', String(e?.message ?? e).slice(0, 500), n.id).run();
    }
  }
}
