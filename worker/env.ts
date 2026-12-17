export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  JWT_SECRET: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TZ_OFFSET_MINUTES?: string; // Toshkent: 300 (UTC+5)
  /** 'local' — restorandagi lokal serverda ishlayapti (Wi-Fi rejimi). */
  RUNTIME?: string;
  /** Lokal server bilan bulut o'rtasidagi maxfiy kalit (wrangler secret put SYNC_KEY). */
  SYNC_KEY?: string;
}

export type Role = 'admin' | 'manager' | 'cashier' | 'waiter' | 'cook';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: Role;
}

export type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };
