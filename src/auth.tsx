import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setOnUnauthorized, tokens } from './api';

export type User = { id: number; username: string; full_name: string; role: 'admin' | 'manager' | 'cashier' | 'waiter' | 'cook' };
type Ctx = { user: User | null; loading: boolean; login: (u: string, p: string) => Promise<User>; logout: () => Promise<void>; settings: Record<string, string>; reloadSettings: () => void };
const AuthCtx = createContext<Ctx>(null as any);

// Faollik bo'lmasa avtomatik chiqish (15.5): umumiy terminalda boshqa odam ishlab ketmasin.
const IDLE_MS = 30 * 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const reloadSettings = useCallback(() => { api('/settings').then(setSettings).catch(() => {}); }, []);

  useEffect(() => {
    setOnUnauthorized(() => setUser(null));
    if (!tokens.get()) { setLoading(false); return; }
    api<User>('/me').then((u) => { setUser(u); reloadSettings(); }).catch(() => tokens.set(null)).finally(() => setLoading(false));
  }, [reloadSettings]);

  const logout = useCallback(async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* tarmoq yo'q bo'lsa ham chiqamiz */ }
    tokens.set(null);
    setUser(null);
  }, []);

  useEffect(() => {
    if (!user) return;
    let timer = setTimeout(logout, IDLE_MS);
    const bump = () => { clearTimeout(timer); timer = setTimeout(logout, IDLE_MS); };
    const evs = ['pointerdown', 'keydown'];
    evs.forEach((e) => window.addEventListener(e, bump));
    return () => { clearTimeout(timer); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, [user, logout]);

  const login = async (username: string, password: string) => {
    const r = await api<{ access: string; refresh: string; user: User }>('/token', { body: { username, password } });
    tokens.set({ access: r.access, refresh: r.refresh });
    setUser(r.user);
    reloadSettings();
    return r.user;
  };

  return <AuthCtx.Provider value={{ user, loading, login, logout, settings, reloadSettings }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
