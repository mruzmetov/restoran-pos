import { ArrowLeftOutlined, CloseOutlined, CopyOutlined, GiftOutlined, MinusOutlined, PlusOutlined, PrinterOutlined, ScissorOutlined, SearchOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Checkbox, Descriptions, Divider, Empty, Flex, Input, InputNumber, Modal, Segmented, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, uuid, copyText } from '../api';
import { isOfflineLocal, ONLINE_PAY_METHODS, useLive, useLocalStatus } from '../local';
import { useAuth } from '../auth';
import { useApproval } from '../components/Approval';
import Receipt, { printNow } from '../components/Receipt';
import { canPay, fmt, ITEM_STATUS, PAY_LABEL, payText, STATUS_LABEL, sum, time, TYPE_LABEL } from '../utils';

type Draft = { product_id: number; name: string; price: number; quantity: number; note: string; sold_by_weight: boolean; modifiers?: number[]; modLabel?: string };

export default function OrderPage() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const { user, settings } = useAuth();
  const { message, modal } = App.useApp();
  const { modal: approvalModal, withApproval } = useApproval();
  const [order, setOrder] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [cat, setCat] = useState<number | 'all'>('all');
  const [search, setSearch] = useState('');
  const draftKey = `pos.draft.${id}`;
  const [draft, setDraft] = useState<Draft[]>(() => { try { return JSON.parse(localStorage.getItem(draftKey) || '[]'); } catch { return []; } });
  const [busy, setBusy] = useState(false);
  const [weightFor, setWeightFor] = useState<any>(null);
  const [weight, setWeight] = useState<number | null>(null);
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'pre' | 'final' | null>(null);
  const [groups, setGroups] = useState<Map<number, any>>(new Map());
  const [modFor, setModFor] = useState<any>(null);
  const [custOpen, setCustOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [fiscalOpen, setFiscalOpen] = useState(false);

  const load = useCallback(() => api(`/orders/${id}`).then(setOrder).catch((e) => message.error(e.message)), [id, message]);
  useEffect(() => {
    load();
    api('/products?active=1').then(setProducts);
    api('/categories').then((c) => setCats(c.filter((x: any) => x.is_active)));
    api('/modifier-groups').then((g: any[]) => setGroups(new Map(g.filter((x) => x.is_active).map((x) => [x.id, { ...x, modifiers: x.modifiers.filter((m: any) => m.is_active) }]))));
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  useLive(load, (p) => p.includes('/orders') || p.includes('/kitchen') || p.includes('/items'));
  useEffect(() => { localStorage.setItem(draftKey, JSON.stringify(draft)); }, [draft, draftKey]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => (cat === 'all' || p.category_id === cat) && (!q || p.name.toLowerCase().includes(q) || p.barcode === q));
  }, [products, cat, search]);

  const add = (p: any, quantity = 1, mods: any[] = []) => {
    if (!p.available) return message.warning(`'${p.name}' tugagan (stop-list).`);
    const ids = mods.map((m) => m.id).sort((a, b) => a - b);
    const key = ids.join(',');
    const price = p.price + mods.reduce((a, m) => a + m.price, 0);
    const modLabel = mods.map((m) => (m.price ? `+${m.name}` : m.name)).join(', ');
    setDraft((d) => {
      const i = d.findIndex((x) => x.product_id === p.id && !x.note && !p.sold_by_weight && (x.modifiers ?? []).join(',') === key);
      if (i >= 0) return d.map((x, j) => (j === i ? { ...x, quantity: x.quantity + quantity } : x));
      return [...d, { product_id: p.id, name: p.name, price, quantity, note: '', sold_by_weight: p.sold_by_weight, modifiers: ids, modLabel }];
    });
  };
  const productGroups = (p: any) => (p.modifier_group_ids ?? []).map((g: number) => groups.get(g)).filter((g: any) => g && g.modifiers.length);
  const clickProduct = (p: any) => {
    if (p.sold_by_weight) { setWeight(null); setWeightFor(p); return; }
    if (productGroups(p).length) { if (!p.available) return message.warning(`'${p.name}' tugagan (stop-list).`); setModFor(p); return; }
    add(p);
  };
  const change = (i: number, delta: number) => setDraft((d) => d.flatMap((x, j) => (j !== i ? [x] : x.quantity + delta <= 0 ? [] : [{ ...x, quantity: x.quantity + delta }])));

  const run = async (fn: () => Promise<any>, ok?: string) => {
    setBusy(true);
    try { const r = await fn(); if (r) { setOrder(r); if (ok) message.success(ok); } return r; }
    catch (e: any) { message.error(e.message); load(); }
    finally { setBusy(false); }
  };

  const send = () => run(async () => {
    const r = await api(`/orders/${id}/items`, { body: { client_id: uuid(), items: draft.map(({ product_id, quantity, note, modifiers }) => ({ product_id, quantity, note, modifiers })) } });
    setDraft([]);
    api('/products?active=1').then(setProducts);
    return r;
  }, 'Oshxonaga yuborildi');

  const cancelLine = (it: any) => {
    let reason = '';
    modal.confirm({
      title: `"${it.name}" ni bekor qilish`,
      content: it.status === 'new' ? 'Oshxona hali boshlamagan.' : <Input placeholder="Sababi (majburiy)" onChange={(e) => (reason = e.target.value)} />,
      okText: 'Bekor qilish', okButtonProps: { danger: true }, cancelText: 'Orqaga',
      onOk: () => run(() => withApproval((approval) => api(`/orders/${id}/items/${it.id}/cancel`, { body: { reason, approval } })), 'Bekor qilindi'),
    });
  };

  const cancelOrder = () => {
    let reason = '';
    modal.confirm({
      title: `Chek #${id} ni butunlay bekor qilish`,
      content: <Input placeholder="Sababi" onChange={(e) => (reason = e.target.value)} />,
      okText: 'Chekni bekor qilish', okButtonProps: { danger: true }, cancelText: 'Orqaga',
      onOk: async () => { const r = await run(() => withApproval((approval) => api(`/orders/${id}/cancel`, { body: { reason, approval } }))); if (r) { setDraft([]); nav('/floor'); } },
    });
  };

  if (!order) return <Spin />;
  const open = order.status === 'open';
  const draftTotal = draft.reduce((s, d) => s + Math.round(d.price * d.quantity), 0);
  const active = order.items.filter((i: any) => i.status !== 'canceled');
  const readyCount = order.items.filter((i: any) => i.status === 'ready').length;
  const batches = [...new Set(order.items.map((i: any) => i.batch))] as number[];

  return (
    <>
      {approvalModal}
      <Flex align="center" gap={12} style={{ marginBottom: 12 }} wrap>
        <Button icon={<ArrowLeftOutlined />} onClick={() => nav('/floor')}>Zal</Button>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Chek #{order.id} · {order.table ? `${order.table.hall} · stol ${order.table.name}` : TYPE_LABEL[order.type]}
        </Typography.Title>
        <Tag color={open ? 'blue' : order.status === 'paid' ? 'green' : 'red'}>{STATUS_LABEL[order.status]}</Tag>
        <span style={{ color: 'var(--muted)' }}>{order.waiter.name} · {order.guests} kishi · {time(order.created_at)}</span>
        {order.phone && <span>📞 {order.phone} {order.address}</span>}
        {order.customer && <Tag icon={<GiftOutlined />} color="purple">{order.customer.name || order.customer.phone} · bonus {fmt(order.customer.bonus_balance)}{order.customer.discount_percent ? ` · −${order.customer.discount_percent}%` : ''}</Tag>}
        {order.split_from && <Tag>#{order.split_from} dan bo'lingan</Tag>}
      </Flex>

      <div className="order-layout">
        {/* ---------- Menyu ---------- */}
        <div>
          {open ? (
            <>
              <Flex gap={8} style={{ marginBottom: 10 }} wrap>
                <Input allowClear prefix={<SearchOutlined />} placeholder="Taom qidirish yoki shtrix-kod" value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: 320 }} size="large"
                  onPressEnter={() => { const p = products.find((x) => x.barcode && x.barcode === search.trim()); if (p) { clickProduct(p); setSearch(''); } }} />
              </Flex>
              <div className="cat-scroll">
                <Segmented size="large" value={cat} onChange={(v) => setCat(v as any)}
                  options={[{ value: 'all', label: 'Hammasi' }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} />
              </div>
              <div className="menu-grid">
                {visible.map((p) => (
                  <div key={p.id} className={`menu-item ${p.available ? '' : 'off'}`} onClick={() => clickProduct(p)}>
                    <span className="n">{p.name}</span>
                    <Flex justify="space-between" align="end">
                      <span className="p">{fmt(p.price)}{p.sold_by_weight ? '/kg' : ''}</span>
                      {p.track_stock && <Tag color={p.stock <= p.low_stock ? 'red' : 'default'} style={{ margin: 0 }}>{p.stock}</Tag>}
                    </Flex>
                  </div>
                ))}
              </div>
              {!visible.length && <Empty description="Taom topilmadi" />}
            </>
          ) : (
            <Alert type={order.status === 'paid' ? 'success' : 'warning'} showIcon
              title={order.status === 'paid' ? `To'langan: ${sum(order.total)} (${payText(order) || PAY_LABEL[order.payment_method] || ''})` : `Bekor qilingan: ${order.cancel_reason || ''}`}
              description={order.status === 'paid' && <Flex vertical gap={4} style={{ marginTop: 6 }}>
                {order.payments.map((p: any, i: number) => <span key={i}>{PAY_LABEL[p.method] ?? p.method}: <b>{sum(p.amount)}</b>{p.reference ? ` · ${p.reference}` : ''}</span>)}
                {order.bonus_earned > 0 && <span>Bonus yig'ildi: +{sum(order.bonus_earned)}</span>}
                <span>Fiskal: {order.fiscal.status === 'done' ? <Tag color="green">berilgan · {order.fiscal.sign}</Tag> : <Tag color="orange">berilmagan</Tag>}
                  {canPay(user?.role) && <a onClick={() => setFiscalOpen(true)}>fiskal ma'lumot</a>}</span>
              </Flex>} />
          )}
        </div>

        {/* Telefonda chek paneli menyu ostida qoladi: pastdagi tugma unga olib boradi. */}
        {draft.length > 0 && (
          <Button className="mobile-cart-fab" type="primary" size="large" icon={<SendOutlined />}
            onClick={() => document.querySelector('.ticket-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            Savat: {draft.reduce((n, d) => n + (d.sold_by_weight ? 1 : d.quantity), 0)} ta · {sum(draftTotal)}
          </Button>
        )}
        {/* ---------- Chek paneli ---------- */}
        <Card className="ticket-panel" styles={{ body: { padding: 14 } }}>
          {draft.length > 0 && (
            <>
              <Typography.Text strong>Yangi (hali yuborilmagan)</Typography.Text>
              {draft.map((d, i) => (
                <div key={i} className="line-row">
                  <div style={{ flex: 1 }}>
                    <div>{d.name}</div>
                    {d.modLabel && <div style={{ fontSize: 12, color: '#2f80ed' }}>{d.modLabel}</div>}
                    {d.note && <div style={{ fontSize: 12, color: '#d46b08' }}>✎ {d.note}</div>}
                    <a style={{ fontSize: 12 }} onClick={() => setNoteFor(i)}>izoh</a>
                  </div>
                  {d.sold_by_weight ? <span>{d.quantity} kg</span> : (
                    <Space.Compact>
                      <Button size="small" icon={<MinusOutlined />} onClick={() => change(i, -1)} />
                      <Button size="small" style={{ width: 36 }}>{d.quantity}</Button>
                      <Button size="small" icon={<PlusOutlined />} onClick={() => change(i, 1)} />
                    </Space.Compact>
                  )}
                  <span style={{ width: 80, textAlign: 'right' }}>{fmt(d.price * d.quantity)}</span>
                  <Button size="small" type="text" icon={<CloseOutlined />} onClick={() => setDraft((x) => x.filter((_, j) => j !== i))} />
                </div>
              ))}
              <Button type="primary" size="large" block icon={<SendOutlined />} loading={busy} style={{ margin: '10px 0' }} onClick={send}>
                Oshxonaga yuborish · {sum(draftTotal)}
              </Button>
              <Divider style={{ margin: '8px 0' }} />
            </>
          )}

          {order.items.length === 0 && draft.length === 0 && <Empty description="Menyudan taom tanlang" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
          {batches.map((b) => (
            <div key={b}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>{b}-yuborish · {time(order.items.find((i: any) => i.batch === b)?.created_at)}</div>
              {order.items.filter((i: any) => i.batch === b).map((it: any) => (
                <div key={it.id} className={`line-row ${it.status === 'canceled' ? 'canceled' : ''}`}>
                  <div style={{ flex: 1 }}>
                    {it.name} {it.modifiers && <span style={{ fontSize: 12, color: '#2f80ed' }}>({it.modifiers})</span>} {it.note && <span style={{ fontSize: 12, color: '#d46b08' }}>✎ {it.note}</span>}
                    <div><Tag color={ITEM_STATUS[it.status].color} style={{ fontSize: 11 }}>{ITEM_STATUS[it.status].label}</Tag></div>
                  </div>
                  <span>{it.quantity}{it.sold_by_weight ? ' kg' : ''} ×</span>
                  <span style={{ width: 80, textAlign: 'right' }}>{fmt(it.total)}</span>
                  {open && it.status !== 'canceled' && <Button size="small" type="text" danger icon={<CloseOutlined />} onClick={() => cancelLine(it)} />}
                </div>
              ))}
            </div>
          ))}

          <div className="totals" style={{ marginTop: 12 }}>
            <div className="row"><span>Jami</span><span>{sum(order.subtotal)}</span></div>
            {order.discount_amount > 0 && <div className="row" style={{ color: '#cf1322' }}><span>Chegirma {order.discount_type === 'percent' ? `${order.discount}%` : ''}</span><span>−{sum(order.discount_amount)}</span></div>}
            {order.service_amount > 0 && <div className="row"><span>Xizmat haqi {order.service_percent}%</span><span>{sum(order.service_amount)}</span></div>}
            <div className="row"><b>To'lov</b><span className="big-number">{sum(order.total)}</span></div>
          </div>

          {open && (
            <Flex vertical gap={8} style={{ marginTop: 12 }}>
              {readyCount > 0 && <Button onClick={() => run(() => api(`/orders/${id}/served`, { method: 'POST' }), 'Belgilandi')}>Tayyor taomlar berildi ({readyCount})</Button>}
              <Flex gap={8}>
                <Button block icon={<UserOutlined />} onClick={() => setCustOpen(true)}>{order.customer ? 'Mijoz' : 'Mijoz / bonus'}</Button>
                <Button block icon={<ScissorOutlined />} disabled={active.length < 2} onClick={() => setSplitOpen(true)}>Chekni bo'lish</Button>
              </Flex>
              <Flex gap={8}>
                <Button block onClick={() => setDiscountOpen(true)} disabled={!active.length}>Chegirma</Button>
                <Button block icon={<PrinterOutlined />} disabled={!active.length} onClick={() => { setPrintMode('pre'); printNow(); }}>Hisob</Button>
              </Flex>
              {canPay(user?.role) && (
                <Button type="primary" size="large" block disabled={!active.length || draft.length > 0} onClick={() => setPayOpen(true)}>
                  {draft.length ? 'Avval yangi taomlarni yuboring' : `To'lash · ${sum(order.total)}`}
                </Button>
              )}
              <Flex gap={8}>
                {order.type === 'dine_in' && <Button block onClick={() => setMoveOpen(true)}>Stolni almashtirish</Button>}
                <Button block danger onClick={cancelOrder}>Chekni bekor qilish</Button>
              </Flex>
            </Flex>
          )}
          {order.status === 'paid' && <Button block icon={<PrinterOutlined />} style={{ marginTop: 12 }} onClick={() => { setPrintMode('final'); printNow(); }}>Chekni qayta chop etish</Button>}
        </Card>
      </div>

      {printMode && <Receipt order={order} precheck={printMode === 'pre'} />}

      <Modal open={!!weightFor} title={`${weightFor?.name} — og'irlik (kg)`} okText="Qo'shish" cancelText="Bekor"
        onCancel={() => setWeightFor(null)} onOk={() => { if (weight && weight > 0) { add(weightFor, Math.round(weight * 1000) / 1000); setWeightFor(null); } }}>
        <InputNumber autoFocus size="large" style={{ width: '100%' }} min={0.001} step={0.1} precision={3} value={weight} onChange={setWeight} suffix="kg"
          onPressEnter={() => { if (weight && weight > 0) { add(weightFor, Math.round(weight * 1000) / 1000); setWeightFor(null); } }} />
        {weight ? <p>Narx: <b>{sum(Math.round(weightFor.price * weight))}</b></p> : null}
      </Modal>

      <NoteModal open={noteFor != null} initial={noteFor != null ? draft[noteFor]?.note : ''} onClose={() => setNoteFor(null)}
        onSave={(note) => { setDraft((d) => d.map((x, j) => (j === noteFor ? { ...x, note } : x))); setNoteFor(null); }} />

      {discountOpen && <DiscountModal order={order} max={Number(settings.max_staff_discount || 20)} role={user!.role} onClose={() => setDiscountOpen(false)}
        onApply={(discount, discount_type) => run(() => withApproval((approval) => api(`/orders/${id}/discount`, { body: { discount, discount_type, approval } })), 'Chegirma qo\'llandi').then((r) => r && setDiscountOpen(false))} />}

      {payOpen && <PayModal order={order} onClose={() => setPayOpen(false)} onPaid={(r) => {
        setPayOpen(false); setOrder(r); localStorage.removeItem(draftKey);
        modal.success({ title: `To'landi · ${sum(r.total)}`, content: <>{r.cash_given > 0 && <div className="big-number">Qaytim: {sum(r.change_amount)}</div>}{r.bonus_earned > 0 && <div>Mijozga bonus: +{sum(r.bonus_earned)}</div>}<div style={{ color: 'var(--muted)', marginTop: 6 }}>Fiskal chekni onlayn NKM orqali bering.</div></>,
          okText: 'Chekni chop etish va zalga qaytish', onOk: () => { setPrintMode('final'); printNow(); setTimeout(() => nav('/floor'), 800); } });
      }} />}

      {modFor && <ModifierModal product={modFor} groups={productGroups(modFor)} onClose={() => setModFor(null)} onAdd={(mods) => { add(modFor, 1, mods); setModFor(null); }} />}
      {custOpen && <CustomerModal order={order} onClose={() => setCustOpen(false)}
        onSave={(body) => run(() => api(`/orders/${id}/customer`, { body }), 'Saqlandi').then((r) => r && setCustOpen(false))} />}
      {splitOpen && <SplitModal order={order} onClose={() => setSplitOpen(false)} onSplit={(item_ids) => run(async () => {
        const r = await api(`/orders/${id}/split`, { body: { item_ids } });
        setSplitOpen(false);
        modal.confirm({ title: `Yangi chek #${r.created.id} ochildi · ${sum(r.created.total)}`, content: "Tanlangan taomlar yangi chekka o'tdi. Unga o'tasizmi?",
          okText: "Yangi chekka o'tish", cancelText: 'Shu yerda qolish', onOk: () => nav(`/order/${r.created.id}`) });
        return r.original;
      })} />}
      {fiscalOpen && <FiscalModal order={order} onClose={() => setFiscalOpen(false)} onSaved={(r) => { setOrder(r); setFiscalOpen(false); }} />}

      {moveOpen && <MoveModal order={order} onClose={() => setMoveOpen(false)} onMove={(table_id) => run(() => api(`/orders/${id}`, { method: 'PATCH', body: { table_id } }), 'Stol almashtirildi').then(() => setMoveOpen(false))} />}
    </>
  );
}

function NoteModal({ open, initial, onClose, onSave }: { open: boolean; initial: string; onClose: () => void; onSave: (n: string) => void }) {
  const [v, setV] = useState('');
  useEffect(() => { if (open) setV(initial || ''); }, [open, initial]);
  const quick = ['Achchiq', 'Achchiqsiz', 'Piyozsiz', 'Tezroq', 'Kichik porsiya', 'Alohida likopchada'];
  return (
    <Modal open={open} title="Oshpazga izoh" okText="Saqlash" cancelText="Bekor" onCancel={onClose} onOk={() => onSave(v.trim())}>
      <Input.TextArea autoFocus rows={2} value={v} maxLength={200} onChange={(e) => setV(e.target.value)} />
      <Flex gap={6} wrap style={{ marginTop: 8 }}>{quick.map((q) => <Tag.CheckableTag key={q} checked={false} onChange={() => setV((x) => (x ? `${x}, ${q}` : q))}>{q}</Tag.CheckableTag>)}</Flex>
    </Modal>
  );
}

function DiscountModal({ order, max, role, onClose, onApply }: { order: any; max: number; role: string; onClose: () => void; onApply: (v: number, t: string) => void }) {
  const [type, setType] = useState<string>(order.discount_type || 'percent');
  const [value, setValue] = useState<number | null>(order.discount || null);
  const amount = value ?? 0;
  const pct = type === 'percent' ? amount : order.subtotal ? (amount / order.subtotal) * 100 : 0;
  const tooLarge = type === 'fixed' ? amount > order.subtotal : amount > 100;
  const needsManager = pct > max && role !== 'admin' && role !== 'manager';
  return (
    <Modal open title="Chekka chegirma" onCancel={onClose} footer={[
      <Button key="0" danger onClick={() => onApply(0, 'percent')}>Chegirmasiz</Button>,
      <Button key="c" onClick={onClose}>Bekor</Button>,
      <Button key="ok" type="primary" disabled={tooLarge} onClick={() => onApply(amount, type)}>Qo'llash</Button>,
    ]}>
      <Flex vertical gap={12}>
        <Segmented block options={[{ label: 'Foiz, %', value: 'percent' }, { label: "Summa, so'm", value: 'fixed' }]} value={type} onChange={(v) => { setType(v as string); setValue(null); }} />
        <InputNumber autoFocus size="large" style={{ width: '100%' }} min={0} value={value} onChange={setValue} suffix={type === 'percent' ? '%' : "so'm"} />
        <Flex gap={8}>{[5, 10, 15, 20].map((p) => <Button key={p} style={{ flex: 1 }} onClick={() => { setType('percent'); setValue(p); }}>{p}%</Button>)}</Flex>
        {needsManager && <Alert type="warning" showIcon title={`Xodimlar ${max}% gacha chegirma beradi. Bu ${pct.toFixed(1)}% — menejer PIN'i so'raladi.`} />}
        {tooLarge && <Alert type="error" showIcon title="Chegirma chek summasidan katta." />}
      </Flex>
    </Modal>
  );
}

function PayModal({ order, onClose, onPaid }: { order: any; onClose: () => void; onPaid: (o: any) => void }) {
  const { message } = App.useApp();
  const { settings } = useAuth();
  const enabled = (settings.payment_methods || 'cash,card,visa,uzqr,click,payme,uzum').split(',').filter(Boolean);
  const methods = order.customer && order.customer.bonus_balance > 0 ? [...enabled, 'bonus'] : enabled;
  // Internetsiz (lokal Wi-Fi rejimi) QR/onlayn to'lovlarni tasdiqlab bo'lmaydi — naqd yoki karta terminali.
  const offline = isOfflineLocal(useLocalStatus());
  const blocked = (m: string) => offline && ONLINE_PAY_METHODS.includes(m);
  type Row = { method: string; amount: number | null; reference?: string };
  const [rows, setRows] = useState<Row[]>([{ method: 'cash', amount: order.total }]);
  const [cash, setCash] = useState<number | null>(order.total);
  const [busy, setBusy] = useState(false);
  const total = order.total;
  const paidSum = rows.reduce((a, r) => a + (r.amount ?? 0), 0);
  const rest = Math.round((total - paidSum) * 100) / 100;
  const cashPart = rows.filter((r) => r.method === 'cash').reduce((a, r) => a + (r.amount ?? 0), 0);
  const change = (cash ?? 0) - cashPart;
  const bonusPart = rows.filter((r) => r.method === 'bonus').reduce((a, r) => a + (r.amount ?? 0), 0);
  const maxBonus = order.customer ? Math.min(order.customer.bonus_balance, Math.floor((total * Number(settings.bonus_max_pay_percent ?? 50)) / 100)) : 0;
  const missingMxik = settings.fiscal_warn === '1' ? [...new Set(order.items.filter((i: any) => i.status !== 'canceled' && !i.mxik_code).map((i: any) => i.name))] : [];
  useEffect(() => { setCash(cashPart || null); }, [cashPart]);

  // Usul tugmasi: bitta usul bo'lsa almashtiradi, aks holda qolgan summani shu usul bilan qo'shadi.
  const pick = (m: string) => {
    if (m === 'bonus') {
      const amt = Math.min(maxBonus, rows.length === 1 ? total : Math.max(rest, 0) || maxBonus);
      if (amt <= 0) return message.warning("Bonus yetarli emas.");
      setRows((r) => {
        const others = r.filter((x) => x.method !== 'bonus');
        const left = total - amt;
        if (others.length === 1) return [{ method: 'bonus', amount: amt }, { ...others[0], amount: left }];
        return [{ method: 'bonus', amount: amt }, ...others];
      });
      return;
    }
    if (rows.length === 1 && rest === 0) return setRows([{ method: m, amount: total }]);
    if (rest > 0) setRows((r) => [...r, { method: m, amount: rest }]);
    else message.info("Summa to'liq taqsimlangan. Avval qatordagi summani kamaytiring.");
  };
  const quick = [...new Set([cashPart, Math.ceil(cashPart / 10000) * 10000, Math.ceil(cashPart / 50000) * 50000, Math.ceil(cashPart / 100000) * 100000])].filter((x) => x > 0);
  const valid = !rows.some((r) => blocked(r.method)) && rest === 0 && rows.every((r) => (r.amount ?? 0) > 0) && (!cashPart || change >= 0) && bonusPart <= maxBonus + 0.001;
  const pay = async () => {
    setBusy(true);
    try {
      onPaid(await api(`/orders/${order.id}/pay`, { body: {
        payments: total > 0 ? rows.map((r) => ({ method: r.method, amount: r.amount, reference: r.reference || undefined })) : [],
        cash_given: cashPart ? cash : undefined,
      } }));
    } catch (e: any) { message.error(e.message); if (e.fields?.shift) setTimeout(() => (window.location.href = '/shift'), 1200); }
    finally { setBusy(false); }
  };
  return (
    <Modal open width={620} title={`To'lov · chek #${order.id}`} onCancel={onClose} okText="To'lovni tasdiqlash" cancelText="Bekor" onOk={pay}
      okButtonProps={{ size: 'large', loading: busy, disabled: !valid }}>
      <Flex vertical gap={12}>
        <div style={{ textAlign: 'center' }}><div>To'lanadi</div><div className="big-number">{sum(total)}</div></div>
        {offline && <Alert type="info" showIcon title="Internet yo'q: QR va onlayn to'lovlar vaqtincha o'chirilgan. Naqd yoki karta terminalidan foydalaning — chek fiskal navbatga tushadi." />}
        <div className="pay-methods">
          {methods.map((m) => (
            <Button key={m} size="large" disabled={blocked(m)} title={blocked(m) ? "Internet yo'q" : undefined} onClick={() => pick(m)} type={rows.some((r) => r.method === m) ? 'primary' : 'default'}>
              {PAY_LABEL[m]}{m === 'bonus' ? ` (${fmt(order.customer.bonus_balance)})` : ''}
            </Button>
          ))}
        </div>
        {rows.map((r, i) => (
          <Flex key={i} gap={8} align="center">
            <Select style={{ width: 170 }} value={r.method} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, method: v } : y)))}
              options={methods.map((m) => ({ value: m, label: PAY_LABEL[m], disabled: blocked(m) }))} />
            <InputNumber style={{ flex: 1 }} min={0} value={r.amount} suffix="so'm" onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, amount: v } : y)))}
              formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} parser={(v) => Number((v || '').replace(/\s/g, '')) as any} />
            {r.method !== 'cash' && r.method !== 'bonus' && <Input style={{ width: 120 }} placeholder="tranzaksiya №" value={r.reference} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, reference: e.target.value } : y)))} />}
            {rows.length > 1 && <Button type="text" icon={<CloseOutlined />} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} />}
          </Flex>
        ))}
        {rest !== 0 && <Alert type={rest > 0 ? 'warning' : 'error'} showIcon title={rest > 0 ? `Yana ${sum(rest)} taqsimlang (usul tugmasini bosing)` : `Ortiqcha: ${sum(-rest)}`} />}
        {bonusPart > maxBonus + 0.001 && <Alert type="error" showIcon title={`Bonus bilan ko'pi bilan ${sum(maxBonus)} to'lash mumkin.`} />}
        {cashPart > 0 && (
          <>
            <Typography.Text strong>Mijoz bergan naqd pul</Typography.Text>
            <InputNumber size="large" style={{ width: '100%' }} min={0} value={cash} onChange={setCash} suffix="so'm" onPressEnter={() => valid && pay()}
              formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} parser={(v) => Number((v || '').replace(/\s/g, '')) as any} />
            <Flex gap={8} wrap>{quick.map((q) => <Button key={q} onClick={() => setCash(q)}>{fmt(q)}</Button>)}</Flex>
            <div style={{ textAlign: 'center', fontSize: 20 }}>{change >= 0 ? <>Qaytim: <b>{sum(change)}</b></> : <span style={{ color: '#cf1322' }}>Yetishmaydi: {sum(-change)}</span>}</div>
          </>
        )}
        {rows.some((r) => ['card', 'visa'].includes(r.method)) && <Alert type="info" showIcon title="Terminalda to'lov o'tganini (slip) tekshirib, keyin tasdiqlang." />}
        {rows.some((r) => ['uzqr', 'click', 'payme', 'uzum', 'qr'].includes(r.method)) && <Alert type="info" showIcon title="QR to'lov faqat kassada tasdiqlangach hisoblanadi — mijoz telefonidagi skrinshot tasdiq emas." />}
        {missingMxik.length > 0 && <Alert type="warning" showIcon title={`MXIK kodi yo'q: ${missingMxik.slice(0, 4).join(', ')}${missingMxik.length > 4 ? '…' : ''}`} description="Fiskal chek uchun Boshqaruv → Menyu da MXIK (IKPU) kodini kiriting." />}
      </Flex>
    </Modal>
  );
}

function ModifierModal({ product, groups, onClose, onAdd }: { product: any; groups: any[]; onClose: () => void; onAdd: (mods: any[]) => void }) {
  const [sel, setSel] = useState<Record<number, number[]>>(() => Object.fromEntries(groups.map((g) => [g.id, g.min_select === 1 && g.max_select === 1 ? [g.modifiers[0].id] : []])));
  const toggle = (g: any, mid: number) => setSel((s) => {
    const cur = s[g.id] ?? [];
    if (g.max_select === 1) return { ...s, [g.id]: cur.includes(mid) && g.min_select === 0 ? [] : [mid] };
    return { ...s, [g.id]: cur.includes(mid) ? cur.filter((x) => x !== mid) : cur.length < g.max_select ? [...cur, mid] : cur };
  });
  const chosen = groups.flatMap((g) => g.modifiers.filter((m: any) => (sel[g.id] ?? []).includes(m.id)));
  const okAll = groups.every((g) => (sel[g.id] ?? []).length >= g.min_select);
  const price = product.price + chosen.reduce((a: number, m: any) => a + m.price, 0);
  return (
    <Modal open title={product.name} onCancel={onClose} okText={`Qo'shish · ${sum(price)}`} cancelText="Bekor" okButtonProps={{ disabled: !okAll, size: 'large' }} onOk={() => onAdd(chosen)}>
      <Flex vertical gap={14}>
        {groups.map((g) => (
          <div key={g.id}>
            <Typography.Text strong>{g.name}</Typography.Text>{' '}
            <span style={{ color: 'var(--muted)', fontSize: 12 }}>{g.min_select ? `majburiy, ${g.max_select === 1 ? 'bittasini' : `${g.min_select}–${g.max_select} ta`} tanlang` : `ixtiyoriy${g.max_select > 1 ? `, ${g.max_select} tagacha` : ''}`}</span>
            <Flex gap={8} wrap style={{ marginTop: 6 }}>
              {g.modifiers.map((m: any) => (
                <Button key={m.id} size="large" type={(sel[g.id] ?? []).includes(m.id) ? 'primary' : 'default'} onClick={() => toggle(g, m.id)}>
                  {m.name}{m.price ? ` +${fmt(m.price)}` : ''}
                </Button>
              ))}
            </Flex>
          </div>
        ))}
      </Flex>
    </Modal>
  );
}

function CustomerModal({ order, onClose, onSave }: { order: any; onClose: () => void; onSave: (b: any) => void }) {
  const [phone, setPhone] = useState(order.customer?.phone ?? order.phone ?? '');
  const [name, setName] = useState('');
  const [found, setFound] = useState<any[]>([]);
  useEffect(() => {
    const d = phone.replace(/\D/g, '');
    if (d.length < 4) { setFound([]); return; }
    const t = setTimeout(() => api(`/customers?search=${encodeURIComponent(d)}`).then(setFound).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [phone]);
  return (
    <Modal open title="Mijoz (bonus va chegirma)" onCancel={onClose} footer={[
      order.customer && <Button key="d" danger onClick={() => onSave({ customer_id: null })}>Mijozni olib tashlash</Button>,
      <Button key="c" onClick={onClose}>Bekor</Button>,
      <Button key="ok" type="primary" disabled={phone.replace(/\D/g, '').length < 9} onClick={() => onSave({ phone, name })}>Biriktirish</Button>,
    ]}>
      <Flex vertical gap={10}>
        {order.customer && <Alert type="success" title={`${order.customer.name || 'Mijoz'} · ${order.customer.phone}`} description={`${order.customer.visits} tashrif · bonus ${sum(order.customer.bonus_balance)}${order.customer.discount_percent ? ` · doimiy chegirma ${order.customer.discount_percent}%` : ''}`} />}
        <Input size="large" autoFocus inputMode="tel" prefix="+" placeholder="998 90 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
        {found.length > 0 && found.slice(0, 5).map((c) => (
          <Card key={c.id} size="small" hoverable onClick={() => onSave({ customer_id: c.id })}>
            <b>{c.name || 'Ismsiz'}</b> · {c.phone} · {c.visits} tashrif · bonus {fmt(c.bonus_balance)}{c.discount_percent ? ` · −${c.discount_percent}%` : ''}
          </Card>
        ))}
        {found.length === 0 && phone.replace(/\D/g, '').length >= 9 && <Input placeholder="Yangi mijoz ismi (ixtiyoriy)" value={name} onChange={(e) => setName(e.target.value)} />}
        <Typography.Text type="secondary">Raqam bo'yicha topiladi; topilmasa yangi mijoz yaratiladi. Bonus to'lovdan keyin avtomatik yig'iladi.</Typography.Text>
      </Flex>
    </Modal>
  );
}

function SplitModal({ order, onClose, onSplit }: { order: any; onClose: () => void; onSplit: (ids: number[]) => void }) {
  const items = order.items.filter((i: any) => i.status !== 'canceled');
  const [sel, setSel] = useState<number[]>([]);
  const moved = items.filter((i: any) => sel.includes(i.id)).reduce((a: number, i: any) => a + i.total, 0);
  return (
    <Modal open title="Chekni bo'lish — yangi chekka o'tadigan taomlar" onCancel={onClose} okText={`Yangi chek · ${sum(moved)}`} cancelText="Bekor"
      okButtonProps={{ disabled: !sel.length || sel.length === items.length }} onOk={() => onSplit(sel)}>
      <Checkbox.Group style={{ display: 'flex', flexDirection: 'column', gap: 8 }} value={sel} onChange={(v) => setSel(v as number[])}
        options={items.map((i: any) => ({ value: i.id, label: <span>{i.name}{i.modifiers ? ` (${i.modifiers})` : ''} × {i.quantity} — <b>{fmt(i.total)}</b></span> }))} />
      <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>Har bir mehmon o'z cheki bo'yicha alohida to'laydi. Xizmat haqi har ikki chekka qo'llanadi.</Typography.Paragraph>
    </Modal>
  );
}

function FiscalModal({ order, onClose, onSaved }: { order: any; onClose: () => void; onSaved: (o: any) => void }) {
  const { message } = App.useApp();
  const [data, setData] = useState<any>(null);
  const [sign, setSign] = useState(order.fiscal.sign || '');
  const [url, setUrl] = useState(order.fiscal.url || '');
  useEffect(() => { api(`/orders/${order.id}/fiscal`).then(setData).catch((e) => message.error(e.message)); }, [order.id, message]);
  const save = (status: string) => api(`/orders/${order.id}/fiscal`, { body: { fiscal_sign: sign, url, status } }).then(onSaved).catch((e) => message.error(e.message));
  return (
    <Modal open width={720} title={`Fiskal chek · #${order.id}`} onCancel={onClose} footer={[
      <Button key="copy" icon={<CopyOutlined />} disabled={!data} onClick={() => copyText(JSON.stringify(data, null, 2)).then(() => message.success('Nusxalandi')).catch(() => message.error("Nusxalab bo'lmadi"))}>JSON nusxalash</Button>,
      <Button key="err" danger onClick={() => save('error')}>Xato deb belgilash</Button>,
      <Button key="ok" type="primary" disabled={!sign} onClick={() => save('done')}>Saqlash</Button>,
    ]}>
      {!data ? <Spin /> : (
        <Flex vertical gap={12}>
          <Descriptions size="small" column={3} bordered items={[
            { label: 'Jami', children: sum(data.total) }, { label: 'Naqd', children: sum(data.received_cash) }, { label: 'Naqdsiz', children: sum(data.received_card) },
          ]} />
          {data.missing_mxik.length > 0 && <Alert type="warning" showIcon title={`MXIK kodi yo'q qatorlar: ${data.missing_mxik.join(', ')}`} />}
          <Table size="small" rowKey={(_, i) => String(i)} pagination={false} dataSource={data.items} columns={[
            { title: 'Nomi', dataIndex: 'name' }, { title: 'MXIK', dataIndex: 'mxik', render: (v) => v || <Tag color="orange">yo'q</Tag> },
            { title: 'Soni', dataIndex: 'quantity' }, { title: 'Summa', dataIndex: 'amount', render: fmt }, { title: 'QQS', dataIndex: 'vat', render: fmt },
          ]} />
          <Typography.Text type="secondary">Chekni onlayn NKM / fiskal modulda bering, so'ng chekdagi fiskal belgi (FP) va OFD havolasini kiriting. Ma'lumot soliq tekshiruvida kassa hisobotlari bilan solishtiriladi.</Typography.Text>
          <Input placeholder="Fiskal belgi (FP)" value={sign} onChange={(e) => setSign(e.target.value)} />
          <Input placeholder="OFD / soliq havolasi (QR ichidagi URL)" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Flex>
      )}
    </Modal>
  );
}

function MoveModal({ order, onClose, onMove }: { order: any; onClose: () => void; onMove: (id: number) => void }) {
  const [halls, setHalls] = useState<any[]>([]);
  const [v, setV] = useState<number | null>(null);
  useEffect(() => { api('/halls').then(setHalls); }, []);
  return (
    <Modal open title="Chekni boshqa stolga o'tkazish" okText="O'tkazish" cancelText="Bekor" onCancel={onClose} onOk={() => v && onMove(v)} okButtonProps={{ disabled: !v }}>
      <Select style={{ width: '100%' }} size="large" placeholder="Stolni tanlang" value={v} onChange={setV} showSearch optionFilterProp="label"
        options={halls.filter((h) => h.is_active).map((h) => ({ label: h.name, options: h.tables.filter((t: any) => t.is_active && t.id !== order.table?.id).map((t: any) => ({ value: t.id, label: `${h.name} · ${t.name}` })) }))} />
    </Modal>
  );
}
