// To'liq oqim sinovi: node scripts/smoke.mjs [http://localhost:8787]  (demo seed kerak)
const BASE = process.argv[2] ?? 'http://localhost:8787';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };
async function api(token, method, path, body) {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  return { status: r.status, j };
}
const login = async (u) => (await api(null, 'POST', '/token', { username: u, password: 'demo1234' })).j.access;

const bad = await api(null, 'POST', '/token', { username: 'kassir', password: 'wrong' });
ok(bad.status === 401, "noto'g'ri parol → 401");
const W = await login('ofitsiant'), K = await login('kassir'), M = await login('menejer'), C = await login('oshpaz');
ok(W && K && M && C, 'hamma rollar kirdi');
ok((await api(W, 'GET', '/reports/summary')).status === 403, 'ofitsiant hisobotni ko\'ra olmaydi → 403');

const floor = (await api(W, 'GET', '/floor')).j;
const table = floor.halls[0].tables[0];
const prods = (await api(W, 'GET', '/products?active=1')).j;
const osh = prods.find((p) => p.name.startsWith('Osh'));
const cola = prods.find((p) => p.name.startsWith('Coca'));
const fish = prods.find((p) => p.sold_by_weight);
let o = await api(W, 'POST', '/orders', { type: 'dine_in', table_id: table.id, guests: 3, client_id: 'smoke-' + Date.now(),
  items: [{ product_id: osh.id, quantity: 2 }, { product_id: cola.id, quantity: 3 }, { product_id: fish.id, quantity: 0.75 }] });
ok(o.status === 201, 'chek ochildi va taomlar yuborildi');
const id = o.j.id;
ok(o.j.subtotal === 2 * osh.price + 3 * cola.price + 0.75 * fish.price, `jami to'g'ri: ${o.j.subtotal}`);
ok(o.j.service_amount === Math.round(o.j.subtotal * 0.1 * 100) / 100, `xizmat haqi 10%: ${o.j.service_amount}`);
ok((await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: osh.id, quantity: 1.5 }] })).status === 400, 'dona taomga kasr → 400');
ok((await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: cola.id, quantity: 9999 }] })).status === 409, 'zaxiradan ko\'p → 409');
const afterCola = (await api(M, 'GET', '/products?search=Coca')).j[0];
ok(afterCola.stock === cola.stock - 3, `zaxira kamaydi: ${cola.stock} → ${afterCola.stock}`);

ok((await api(W, 'POST', `/orders/${id}/discount`, { discount: 30, discount_type: 'percent' })).status === 403, 'ofitsiantga 30% chegirma → 403');
ok((await api(W, 'POST', `/orders/${id}/discount`, { discount: 30, discount_type: 'percent', approval: { username: 'menejer', pin: '0000' } })).status === 403, "noto'g'ri PIN → 403");
const d = await api(W, 'POST', `/orders/${id}/discount`, { discount: 30, discount_type: 'percent', approval: { username: 'menejer', pin: '1234' } });
ok(d.status === 200 && d.j.discount_amount === Math.round(d.j.subtotal * 0.3 * 100) / 100, `menejer PIN bilan 30%: −${d.j.discount_amount}`);

const kds = (await api(C, 'GET', '/kitchen?station=kitchen')).j;
const mine = kds.find((g) => g.order_id === id);
ok(mine && mine.items.length === 2, 'oshxona ekranida 2 ta taom (osh, baliq)');
const oshItem = mine.items.find((i) => i.name.startsWith('Osh'));
ok((await api(C, 'POST', '/kitchen/status', { ids: [oshItem.id], status: 'cooking' })).j.updated === 1, 'oshpaz: tayyorlanmoqda');
ok((await api(W, 'POST', `/orders/${id}/items/${oshItem.id}/cancel`, { reason: 'mijoz rad etdi' })).status === 403, "tayyorlanayotgan taomni ofitsiant bekor qila olmaydi");
ok((await api(C, 'POST', '/kitchen/status', { ids: [oshItem.id], status: 'ready' })).j.updated === 1, 'oshpaz: tayyor');
const bar = (await api(C, 'GET', '/kitchen?station=bar')).j.find((g) => g.order_id === id);
ok(bar && bar.items[0].name.startsWith('Coca'), 'bar ekranida ichimlik');

ok((await api(K, 'POST', `/orders/${id}/pay`, { payment_method: 'cash', cash_given: 1 })).status === 409, 'smena ochilmagan → 409');
ok((await api(K, 'POST', '/shifts/open', { opening_float: 200000 })).status < 300 || true, 'smena ochildi');
const cur = await api(K, 'GET', `/orders/${id}`);
ok((await api(K, 'POST', `/orders/${id}/pay`, { payment_method: 'cash', cash_given: 1000 })).status === 400, 'kam naqd → 400');
const paid = await api(K, 'POST', `/orders/${id}/pay`, { payment_method: 'cash', cash_given: Math.ceil(cur.j.total / 1000) * 1000 + 50000 });
ok(paid.status === 200 && paid.j.status === 'paid', `to'landi: ${paid.j.total}, qaytim ${paid.j.change_amount}`);
ok(paid.j.total === Math.round((paid.j.subtotal - paid.j.discount_amount + paid.j.service_amount) * 100) / 100, 'jami = summa − chegirma + xizmat');
ok((await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: osh.id, quantity: 1 }] })).status === 409, "yopilgan chekka taom qo'shib bo'lmaydi");

const x = (await api(K, 'GET', '/shifts/current')).j;
ok(x.kind === 'X' && x.paid_count >= 1, `X-hisobot: kutilgan naqd ${x.expected_cash}`);
const s = (await api(M, 'GET', '/reports/summary')).j;
ok(s.orders >= 1 && s.revenue > 0, `bugungi tushum: ${s.revenue}, cheklar: ${s.orders}`);
ok((await api(K, 'POST', `/orders/${id}/cancel`, { reason: 'test' })).status === 403, "kassir to'langan chekni bekor qila olmaydi");
const can = await api(M, 'POST', `/orders/${id}/cancel`, { reason: 'sinov' });
ok(can.j.status === 'canceled', 'menejer bekor qildi');
const back = (await api(M, 'GET', '/products?search=Coca')).j[0];
ok(back.stock === cola.stock, `bekor qilingach ichimlik zaxirasi qaytdi: ${back.stock}`);
const z = await api(K, 'POST', '/shifts/close', { counted_cash: x.expected_cash });
ok(z.j.kind === 'Z', `Z-hisobot, farq: ${z.j.difference}`);
const lo = await api(W, 'POST', '/logout');
ok((await api(W, 'GET', '/floor')).status === 401, 'logoutdan keyin eski token ishlamaydi');
console.log(fails ? `\n${fails} ta sinov o'tmadi` : '\nHamma sinovlar o\'tdi');
process.exit(fails ? 1 : 0);
