// Yagona API mijozi (10.3): token qo'shadi, 401 da bir marta refresh qiladi, xatoni o'qiladigan qiladi.
export class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string[]>) { super(message); }
}

const KEY = 'pos.tokens';
type Tokens = { access: string; refresh: string };
export const tokens = {
  get: (): Tokens | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } },
  set: (t: Tokens | null) => (t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY)),
};

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const t = tokens.get();
  if (!t?.refresh) return false;
  refreshing ??= fetch('/api/token/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh: t.refresh }) })
    .then(async (r) => { if (!r.ok) return false; tokens.set(await r.json()); return true; })
    .catch(() => false)
    .finally(() => { setTimeout(() => (refreshing = null), 0); });
  return refreshing;
}

export let onUnauthorized: () => void = () => {};
export const setOnUnauthorized = (f: () => void) => (onUnauthorized = f);

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: boolean } = {}, retry = true): Promise<T> {
  const t = tokens.get();
  let res: Response;
  try {
    res = await fetch('/api' + path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t.access}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError("Server bilan aloqa yo'q. Internetni tekshiring.", 0);
  }
  if (res.status === 401 && retry && t && !path.startsWith('/token')) {
    if (await refresh()) return api(path, opts, false);
    tokens.set(null);
    onUnauthorized();
  }
  if (opts.raw) return res as any;
  const data: any = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(data?.detail ?? `Xato ${res.status}`, res.status, data?.fields);
  return data as T;
}

/** crypto.randomUUID faqat HTTPS da ishlaydi; lokal Wi-Fi (http://192.168...) uchun zaxira yo'l. */
export const uuid = (): string => {
  if (typeof crypto.randomUUID === 'function' && window.isSecureContext) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** Clipboard API ham faqat HTTPS da; aks holda eski usul. */
export async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('copy');
}
