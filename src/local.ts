// Lokal server (Wi-Fi rejimi) holati va real vaqt yangilanishlari.
// Bulutda (Cloudflare) /api/local/status yo'q — u holda mode = 'cloud' va WebSocket ochilmaydi.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { tokens } from './api';

export type LocalStatus = {
  mode: 'local' | 'cloud' | 'unknown';
  online?: boolean;
  cloud_linked?: boolean;
  syncing?: boolean;
  last_sync_at?: string | null;
  pending?: number;
  last_error?: string;
  lan_urls?: string[];
  clients?: number;
  fiscal_pending?: number;
};

let status: LocalStatus = { mode: 'unknown' };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export async function refreshLocalStatus() {
  try {
    const r = await fetch('/api/local/status', { cache: 'no-store' });
    if (r.ok && r.headers.get('content-type')?.includes('json')) {
      status = await r.json();
    } else if (status.mode !== 'local') {
      status = { mode: 'cloud' };
    }
  } catch {
    // Lokal server javob bermadi (masalan Wi-Fi uzildi) — oxirgi ma'lum holatni saqlaymiz.
    if (status.mode === 'local') status = { ...status, online: false };
  }
  emit();
  return status;
}
let started = false;
function start() {
  if (started) return;
  started = true;
  void refreshLocalStatus();
  setInterval(() => { if (status.mode !== 'cloud') void refreshLocalStatus(); }, 10000);
}

export function useLocalStatus(): LocalStatus {
  start();
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => status);
}

/** Internet kerak bo'ladigan to'lov usullari (QR / onlayn). Internetsiz lokal rejimda o'chiriladi. */
export const ONLINE_PAY_METHODS = ['uzqr', 'click', 'payme', 'uzum', 'qr'];
export const isOfflineLocal = (s: LocalStatus) => s.mode === 'local' && !s.online;

// ---------- WebSocket: bitta umumiy ulanish ----------
type Listener = (m: { type: string; path?: string }) => void;
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
let retry = 1000;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

function connect() {
  if (ws || status.mode !== 'local' || !listeners.size) return;
  const t = tokens.get();
  if (!t?.access) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(t.access)}`);
  ws = sock;
  sock.onopen = () => { retry = 1000; };
  sock.onmessage = (e) => {
    try {
      const m = JSON.parse(e.data);
      if (m.type === 'status') void refreshLocalStatus();
      listeners.forEach((l) => l(m));
    } catch { /* e'tiborsiz */ }
  };
  sock.onclose = () => {
    ws = null;
    if (!listeners.size) return;
    // Qayta ulanish (token yangilangan bo'lishi mumkin). Uzilish paytidagi o'zgarishlarni ham olamiz.
    reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); listeners.forEach((l) => l({ type: 'reconnected' })); }, retry);
    retry = Math.min(retry * 2, 15000);
  };
}

/**
 * Lokal serverda boshqa qurilma biror narsani o'zgartirsa `load` darhol chaqiriladi
 * (oshxona ekrani, zal, chek). Bulutda hech narsa qilmaydi — sahifalar o'z taymeri bilan yangilanadi.
 */
export function useLive(load: () => unknown, filter?: (path: string) => boolean) {
  const s = useLocalStatus();
  const ref = useRef({ load, filter });
  ref.current = { load, filter };
  useEffect(() => {
    if (s.mode !== 'local') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const l: Listener = (m) => {
      if (m.type === 'hello' || m.type === 'status') return;
      if (m.path && ref.current.filter && !ref.current.filter(m.path)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => ref.current.load(), 250);
    };
    listeners.add(l);
    connect();
    return () => {
      listeners.delete(l);
      if (timer) clearTimeout(timer);
      if (!listeners.size) {
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        ws?.close();
        ws = null;
      }
    };
  }, [s.mode]);
}
