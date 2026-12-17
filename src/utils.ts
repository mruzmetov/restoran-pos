export const fmt = (n: number | null | undefined) =>
  n == null ? '—' : Math.round(n).toLocaleString('ru-RU').replace(/,/g, ' ');
export const sum = (n: number | null | undefined) => `${fmt(n)} so'm`;
export const qty = (q: number, w?: boolean) => (w ? `${q} kg` : `${q}`);
export const time = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }) : '');
export const dateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const minutesAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));

export const ROLE_LABEL: Record<string, string> = { admin: 'Admin', manager: 'Menejer', cashier: 'Kassir', waiter: 'Ofitsiant', cook: 'Oshpaz' };
export const TYPE_LABEL: Record<string, string> = { dine_in: 'Zalda', takeaway: 'Olib ketish', delivery: 'Yetkazib berish' };
export const PAY_LABEL: Record<string, string> = {
  cash: 'Naqd', card: 'Uzcard/Humo', visa: 'Visa/Mastercard', uzqr: 'UzQR', click: 'Click', payme: 'Payme', uzum: 'Uzum',
  qr: 'QR (boshqa)', bonus: 'Bonus', transfer: "O'tkazma",
};
export const ALL_PAY_METHODS = ['cash', 'card', 'visa', 'uzqr', 'click', 'payme', 'uzum', 'qr', 'transfer'];
/** Chek ro'yxati uchun qisqa yozuv: "Naqd + Click" */
export const payText = (o: any) => {
  const ms: string[] = o.payments?.map((p: any) => p.method) ?? (o.methods ? String(o.methods).split(',') : o.payment_method ? [o.payment_method] : []);
  return [...new Set(ms)].map((m) => PAY_LABEL[m] ?? m).join(' + ');
};
export const UNIT_LABEL: Record<string, string> = { kg: 'kg', l: 'litr', dona: 'dona' };
export const RES_STATUS: Record<string, { label: string; color: string }> = {
  booked: { label: 'Bron', color: 'blue' }, seated: { label: 'Keldi', color: 'green' }, canceled: { label: 'Bekor', color: 'default' }, no_show: { label: 'Kelmadi', color: 'red' },
};
export const STATUS_LABEL: Record<string, string> = { open: 'Ochiq', paid: "To'langan", canceled: 'Bekor qilingan' };
export const ITEM_STATUS: Record<string, { label: string; color: string }> = {
  new: { label: 'Yangi', color: 'blue' }, cooking: { label: 'Tayyorlanmoqda', color: 'orange' },
  ready: { label: 'Tayyor', color: 'green' }, served: { label: 'Berildi', color: 'default' }, canceled: { label: 'Bekor', color: 'red' },
};
export const STATION_LABEL: Record<string, string> = { kitchen: 'Oshxona', bar: 'Bar', none: "To'g'ridan (tayyor)" };

export const isManager = (r?: string) => r === 'admin' || r === 'manager';
export const canPay = (r?: string) => r === 'admin' || r === 'manager' || r === 'cashier';
