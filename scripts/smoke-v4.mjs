// v4 funksiyalari sinovi: node scripts/smoke-v4.mjs [http://localhost:8787]  (demo seed kerak)
// Ombor va texnologik karta, modifikatorlar, aralash to'lov (UzQR/Click/naqd), mijoz bonusi, chekni bo'lish,
// fiskal ma'lumot, bron, QR-menyu va yangi hisobotlar.
const BASE = process.argv[2] ?? 'http://localhost:8787';
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) fails++; };
async function api(token, method, path, body) {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  return { status: r.status, j };
}
const login = async (u) => (await api(null, 'POST', '/token', { username: u, password: 'demo1234' })).j.access;
const W = await login('ofitsiant'), K = await login('kassir'), M = await login('menejer'), A = await login('admin');
const tag = Date.now().toString(36);

// ---------- Ombor va texnologik karta ----------
const rice = await api(M, 'POST', '/ingredients', { name: `Guruch ${tag}`, unit: 'kg', cost: 20000, stock: 10, low_stock: 2 });
const meat = await api(M, 'POST', '/ingredients', { name: `Mol go'shti ${tag}`, unit: 'kg', cost: 100000, stock: 5 });
ok(rice.status === 201 && meat.status === 201, 'ingredientlar yaratildi');
await api(M, 'POST', `/ingredients/${meat.j.id}/stock`, { kind: 'purchase', quantity: 5, unit_cost: 120000, note: 'bozor' });
let ings = (await api(M, 'GET', '/ingredients')).j;
const meatRow = ings.find((i) => i.id === meat.j.id);
ok(meatRow.stock === 10 && meatRow.cost === 110000, `kirim: qoldiq 10 kg, o'rtacha tannarx 110 000 (${meatRow.cost})`);

const prods = (await api(M, 'GET', '/products?active=1')).j;
const osh = prods.find((p) => p.name.startsWith('Osh'));
const shash = prods.find((p) => p.name.startsWith('Jigar'));
const cola = prods.find((p) => p.name.startsWith('Coca'));
const rec = await api(M, 'PUT', `/products/${osh.id}/recipe`, { items: [{ ingredient_id: rice.j.id, quantity: 0.15 }, { ingredient_id: meat.j.id, quantity: 0.1 }] });
ok(rec.status === 200, 'Osh uchun texnologik karta saqlandi (0.15 kg guruch + 0.1 kg go\'sht)');
const osh2 = (await api(M, 'GET', `/products?search=${encodeURIComponent('Osh')}`)).j.find((p) => p.id === osh.id);
ok(osh2.recipe_cost === 14000, `kartadan tannarx: 0.15×20 000 + 0.1×110 000 = 14 000 (${osh2.recipe_cost})`);

// ---------- Modifikatorlar ----------
const grp = await api(M, 'POST', '/modifier-groups', { name: `Garnir ${tag}`, min_select: 1, max_select: 1, modifiers: [{ name: 'Guruch', price: 0 }, { name: 'Kartoshka fri', price: 5000 }] });
const extra = await api(M, 'POST', '/modifier-groups', { name: `Qo'shimcha ${tag}`, min_select: 0, max_select: 3, modifiers: [{ name: 'Pishloq', price: 4000 }] });
ok(grp.status === 201 && extra.status === 201, 'modifikator guruhlari yaratildi');
await api(M, 'PUT', `/products/${shash.id}/modifier-groups`, { group_ids: [grp.j.id, extra.j.id] });
const groups = (await api(W, 'GET', '/modifier-groups')).j;
const g1 = groups.find((g) => g.id === grp.j.id);
const fri = g1.modifiers.find((m) => m.name === 'Kartoshka fri');
const guruch = g1.modifiers.find((m) => m.name === 'Guruch');
const cheese = groups.find((g) => g.id === extra.j.id).modifiers[0];

// ---------- Chek: modifikator, ingredient sarfi ----------
const floor = (await api(W, 'GET', '/floor')).j;
const table = floor.halls[0].tables.at(-1);
let o = await api(W, 'POST', '/orders', { type: 'dine_in', table_id: table.id, guests: 4, client_id: 'v4-' + tag });
const id = o.j.id;
ok((await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: shash.id, quantity: 1 }] })).status === 400, 'majburiy garnir tanlanmasa → 400');
ok((await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: shash.id, quantity: 1, modifiers: [fri.id, guruch.id] }] })).status === 400, "garnirdan 2 ta → 400 (max 1)");
o = await api(W, 'POST', `/orders/${id}/items`, { items: [
  { product_id: shash.id, quantity: 2, modifiers: [fri.id, cheese.id] },
  { product_id: shash.id, quantity: 1, modifiers: [guruch.id] },
  { product_id: osh.id, quantity: 4 },
  { product_id: cola.id, quantity: 2 },
] });
ok(o.status === 200, 'taomlar yuborildi');
const friLine = o.j.items.find((i) => i.modifiers.includes('Kartoshka'));
ok(friLine && friLine.price === shash.price + 9000 && friLine.quantity === 2, `modifikator narxi qo'shildi: ${friLine?.price} (${friLine?.modifiers})`);
ok(o.j.items.filter((i) => i.product_id === shash.id).length === 2, 'har xil modifikator → alohida qator');
const kds = (await api(M, 'GET', '/kitchen?station=kitchen')).j.find((g) => g.order_id === id);
ok(kds?.items.some((i) => i.modifiers?.includes('Pishloq')), 'oshxona ekranida modifikatorlar ko\'rinadi');
ings = (await api(M, 'GET', '/ingredients')).j;
ok(ings.find((i) => i.id === rice.j.id).stock === 9.4, `4 osh → guruch 10 − 0.6 = ${ings.find((i) => i.id === rice.j.id).stock} kg`);
const oshLine = o.j.items.find((i) => i.product_id === osh.id);
ok((await api(W, 'POST', `/orders/${id}/items/${oshLine.id}/cancel`, {})).status === 200, 'yangi osh qatorini bekor qilish');
ings = (await api(M, 'GET', '/ingredients')).j;
ok(ings.find((i) => i.id === rice.j.id).stock === 10, 'bekor qilingach guruch omborga qaytdi (10 kg)');
o = await api(W, 'POST', `/orders/${id}/items`, { items: [{ product_id: osh.id, quantity: 2 }] });

// ---------- Chekni bo'lish ----------
const colaLine = o.j.items.find((i) => i.product_id === cola.id);
const sp = await api(W, 'POST', `/orders/${id}/split`, { item_ids: [colaLine.id] });
ok(sp.status === 201 && sp.j.created.items.length === 1 && sp.j.created.table.id === table.id, `chek bo'lindi: yangi chek #${sp.j.created?.id} shu stolda`);
ok(Math.abs(sp.j.original.subtotal + sp.j.created.subtotal - o.j.subtotal) < 0.01, 'ikki chek yig\'indisi avvalgisiga teng');
const id2 = sp.j.created.id;

// ---------- Mijoz va bonus ----------
await api(A, 'PUT', '/settings', { bonus_percent: 5, bonus_max_pay_percent: 50 });
const phone = '90' + String(Date.now()).slice(-7);
let cu = await api(W, 'POST', `/orders/${id}/customer`, { phone, name: 'Sinov Mijoz' });
ok(cu.status === 200 && cu.j.customer?.phone === '998' + phone, `mijoz biriktirildi: ${cu.j.customer?.phone}`);

// ---------- Aralash to'lov ----------
await api(K, 'POST', '/shifts/open', { opening_float: 100000 });
const ord = (await api(K, 'GET', `/orders/${id}`)).j;
ok((await api(K, 'POST', `/orders/${id}/pay`, { payments: [{ method: 'cash', amount: 1000 }] })).status === 400, "to'lovlar yig'indisi chekka teng emas → 400");
ok((await api(K, 'POST', `/orders/${id}/pay`, { payments: [{ method: 'bonus', amount: 1000 }, { method: 'cash', amount: ord.total - 1000 }] })).status === 400, 'bonus yo\'q → 400');
const half = Math.round(ord.total / 2);
const pay = await api(K, 'POST', `/orders/${id}/pay`, {
  payments: [{ method: 'uzqr', amount: 50000, reference: 'QR-777' }, { method: 'click', amount: half - 50000 }, { method: 'cash', amount: ord.total - half }],
  cash_given: ord.total - half + 20000,
});
ok(pay.status === 200 && pay.j.payments.length === 3 && pay.j.change_amount === 20000, `aralash to'lov (UzQR + Click + naqd), qaytim ${pay.j.change_amount}`);
ok(pay.j.payment_method === null, "aralash to'lovda qisqa usul = null (tafsilot payments da)");
const earned = Math.round(ord.total * 0.05);
ok(Math.abs(pay.j.bonus_earned - earned) <= 0.01, `bonus yig'ildi 5%: ${pay.j.bonus_earned}`);
const cust = (await api(M, 'GET', `/customers/${pay.j.customer.id}`)).j;
ok(cust.visits === 1 && Math.abs(cust.bonus_balance - earned) <= 0.01, `mijoz kartasi: ${cust.visits} tashrif, bonus ${cust.bonus_balance}`);

// Ikkinchi chek bonus bilan
await api(W, 'POST', `/orders/${id2}/customer`, { customer_id: cust.id });
const o2 = (await api(K, 'GET', `/orders/${id2}`)).j;
const bonusUse = Math.min(cust.bonus_balance, Math.floor(o2.total / 2));
const p2 = await api(K, 'POST', `/orders/${id2}/pay`, { payments: [{ method: 'bonus', amount: bonusUse }, { method: 'payme', amount: Math.round((o2.total - bonusUse) * 100) / 100 }] });
ok(p2.status === 200, `bonus (${bonusUse}) + Payme bilan to'landi`);
const cust2 = (await api(M, 'GET', `/customers/${cust.id}`)).j;
ok(cust2.visits === 2 && cust2.bonus_history.length >= 3, `bonus tarixi: ${cust2.bonus_history.length} yozuv, qoldiq ${cust2.bonus_balance}`);

// ---------- Smena hisobotida usullar ----------
const x = (await api(K, 'GET', '/shifts/current')).j;
ok(x.methods.uzqr === 50000 && x.methods.click > 0 && x.methods.payme > 0, `X-hisobot usullar bo'yicha: ${JSON.stringify(x.methods)}`);
ok(x.expected_cash === 100000 + (x.methods.cash ?? 0), `kutilgan naqd faqat naqd qismdan: ${x.expected_cash}`);

// ---------- Fiskal ----------
await api(M, 'PATCH', `/products/${osh.id}`, { mxik_code: '10202001001000000' });
ok((await api(M, 'PATCH', `/products/${osh.id}`, { mxik_code: '123' })).status === 400, "noto'g'ri MXIK → 400");
const fp = (await api(K, 'GET', `/orders/${id}/fiscal`)).j;
ok(Math.abs(fp.items.reduce((a, l) => a + l.amount, 0) - fp.total) < 0.01, `fiskal qatorlar yig'indisi = jami (${fp.total})`);
ok(fp.received_cash + fp.received_card === fp.total && fp.missing_mxik.length > 0, `naqd ${fp.received_cash} / naqdsiz ${fp.received_card}; MXIK yo'q: ${fp.missing_mxik.length} qator`);
const fs = await api(K, 'POST', `/orders/${id}/fiscal`, { fiscal_sign: '123456789012', url: 'https://ofd.soliq.uz/check?t=1' });
ok(fs.j.fiscal.status === 'done', 'fiskal belgi saqlandi');
const miss = (await api(M, 'GET', '/reports/fiscal-missing')).j;
ok(!miss.some((r) => r.id === id) && miss.some((r) => r.id === id2), 'fiskallanmagan cheklar hisobotida faqat #' + id2);

// ---------- Bekor qilish bonusni qaytaradi ----------
const before = (await api(M, 'GET', `/customers/${cust.id}`)).j.bonus_balance;
await api(M, 'POST', `/orders/${id2}/cancel`, { reason: 'sinov' });
const after = (await api(M, 'GET', `/customers/${cust.id}`)).j;
ok(Math.abs(after.bonus_balance - (before + bonusUse - p2.j.bonus_earned)) < 0.01 && after.visits === 1, `bekor qilinganda bonus qaytdi: ${before} → ${after.bonus_balance}`);

// ---------- Bron ----------
const t2 = floor.halls[0].tables.at(-2);
const at = new Date(Date.now() + 3600_000).toISOString();
const r1 = await api(W, 'POST', '/reservations', { table_id: t2.id, customer_name: 'Bron Mehmon', phone: '+998 91 111 22 33', guests: 6, starts_at: at });
ok(r1.status === 201, 'bron yaratildi');
ok((await api(W, 'POST', '/reservations', { table_id: t2.id, customer_name: 'Boshqa', phone: '911112234', starts_at: new Date(Date.now() + 5400_000).toISOString() })).status === 409, 'shu stolga kesishgan bron → 409');
const fl = (await api(W, 'GET', '/floor')).j;
ok(fl.halls[0].tables.find((t) => t.id === t2.id).reservation?.id === r1.j.id, 'zal xaritasida stol "bron" deb ko\'rinadi');
const seat = await api(W, 'POST', `/reservations/${r1.j.id}/seat`, {});
ok(seat.status === 201 && seat.j.order_id, `mehmon keldi → chek #${seat.j.order_id} ochildi`);
await api(W, 'POST', `/orders/${seat.j.order_id}/cancel`, {});

// ---------- QR-menyu va hisobotlar ----------
const pm = await api(null, 'GET', '/public/menu');
ok(pm.status === 200 && pm.j.categories.length > 0 && pm.j.categories.some((c) => c.products.some((p) => p.options.length)), 'QR-menyu kirishsiz ochiladi, modifikatorlar bilan');
const fc = (await api(M, 'GET', '/reports/food-cost')).j.find((r) => r.id === osh.id);
ok(fc.has_recipe && fc.cost === 14000 && fc.cost_percent === Math.round(14000 / osh.price * 1000) / 10, `food cost: Osh ${fc.cost_percent}%`);
const pmr = (await api(M, 'GET', '/reports/payment-methods')).j;
ok(pmr.some((r) => r.method === 'uzqr'), `to'lov usullari hisoboti: ${pmr.map((r) => r.method).join(', ')}`);
const cr = (await api(M, 'GET', '/reports/customers')).j;
ok(cr.customers >= 1, `mijozlar hisoboti: ${cr.customers} mijoz, ${cr.share}% cheklar`);
ok((await api(W, 'GET', '/ingredients')).status === 403, "ofitsiant omborni ko'ra olmaydi");

const z = await api(K, 'POST', '/shifts/close', { counted_cash: x.expected_cash });
ok(z.j.kind === 'Z', 'smena yopildi');
await api(A, 'PUT', '/settings', { bonus_percent: 0 });
console.log(fails ? `\n${fails} ta sinov o'tmadi` : "\nHamma v4 sinovlari o'tdi");
process.exit(fails ? 1 : 0);
