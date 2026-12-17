import { CalendarOutlined, CarOutlined, PlusOutlined, ShoppingOutlined } from '@ant-design/icons';
import { App, Badge, Button, Card, Empty, Flex, Form, Input, InputNumber, List, Modal, Segmented, Space, Spin, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, uuid } from '../api';
import { useLive } from '../local';
import { minutesAgo, sum, time, TYPE_LABEL } from '../utils';

export default function Floor() {
  const [data, setData] = useState<any>(null);
  const [hall, setHall] = useState<number | null>(null);
  const [newFor, setNewFor] = useState<any>(null); // { type, table? }
  const [pick, setPick] = useState<any>(null);
  const nav = useNavigate();
  const { message } = App.useApp();
  const [form] = Form.useForm();

  const load = useCallback(() => api('/floor').then((d) => { setData(d); setHall((h) => h ?? d.halls[0]?.id ?? null); }).catch((e) => message.error(e.message)), [message]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);
  useLive(load);

  if (!data) return <Spin />;
  const h = data.halls.find((x: any) => x.id === hall) ?? data.halls[0];

  const openTable = (t: any) => {
    if (t.orders.length === 1) return nav(`/order/${t.orders[0].id}`);
    if (t.orders.length > 1) return setPick(t);
    form.resetFields();
    setNewFor({ type: 'dine_in', table: t });
  };

  const create = async () => {
    const v = await form.validateFields();
    try {
      const o = await api('/orders', { body: { ...v, type: newFor.type, table_id: newFor.table?.id, client_id: uuid() } });
      nav(`/order/${o.id}`);
    } catch (e: any) { message.error(e.message); }
  };

  return (
    <>
      <Flex wrap gap={8} justify="space-between" style={{ marginBottom: 16 }}>
        {data.halls.length > 0 ? (
          <div className="cat-scroll" style={{ marginBottom: 0 }}><Segmented size="large" value={h?.id} onChange={(v) => setHall(v as number)}
            options={data.halls.map((x: any) => ({ value: x.id, label: `${x.name} (${x.tables.filter((t: any) => t.orders.length).length}/${x.tables.length})` }))} /></div>
        ) : <span />}
        <Flex wrap gap={8}>
          <Button size="large" icon={<CalendarOutlined />} onClick={() => nav('/reservations')}>Bron</Button>
          <Button size="large" icon={<ShoppingOutlined />} onClick={() => { form.resetFields(); setNewFor({ type: 'takeaway' }); }}>Olib ketish</Button>
          <Button size="large" icon={<CarOutlined />} onClick={() => { form.resetFields(); setNewFor({ type: 'delivery' }); }}>Yetkazib berish</Button>
        </Flex>
      </Flex>

      {!data.halls.length && <Empty description="Zallar va stollar hali qo'shilmagan. Boshqaruv → Zallar va stollar." />}
      {h && (
        <div className="table-grid">
          {h.tables.map((t: any) => {
            const busy = t.orders.length > 0;
            const ready = t.orders.some((o: any) => o.ready_count > 0);
            const total = t.orders.reduce((s: number, o: any) => s + o.total, 0);
            return (
              <div key={t.id} className={`table-card ${busy ? 'busy' : ''} ${ready ? 'ready' : ''} ${!busy && t.reservation ? 'reserved' : ''}`} onClick={() => openTable(t)}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="name">{t.name}</span>
                  {t.orders.length > 1 && <Badge count={t.orders.length} />}
                </div>
                {busy ? (
                  <>
                    <div><b>{sum(total)}</b></div>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>{t.orders[0].waiter.name} · {minutesAgo(t.orders[0].created_at)} daq</div>
                    {ready && <Tag color="green">Taom tayyor!</Tag>}
                  </>
                ) : <div style={{ color: 'var(--muted)' }}>{t.seats} o'rin · bo'sh</div>}
                {t.reservation && <Tag color="blue" style={{ marginTop: 4 }}>Bron {time(t.reservation.starts_at)} · {t.reservation.guests} kishi</Tag>}
              </div>
            );
          })}
        </div>
      )}

      {data.other.length > 0 && (
        <Card title="Olib ketish va yetkazib berish" style={{ marginTop: 24 }}>
          <List dataSource={data.other} renderItem={(o: any) => (
            <List.Item onClick={() => nav(`/order/${o.id}`)} style={{ cursor: 'pointer' }}
              extra={<b>{sum(o.total)}</b>}>
              <List.Item.Meta title={<>#{o.id} <Tag>{TYPE_LABEL[o.type]}</Tag>{o.ready_count > 0 && <Tag color="green">Tayyor</Tag>}</>}
                description={`${o.customer_name || 'Mijoz'} ${o.phone} · ${o.waiter.name} · ${minutesAgo(o.created_at)} daq`} />
            </List.Item>
          )} />
        </Card>
      )}

      <Modal open={!!newFor} title={newFor?.table ? `Stol ${newFor.table.name} — yangi chek` : TYPE_LABEL[newFor?.type]}
        okText="Chek ochish" cancelText="Bekor" onOk={create} onCancel={() => setNewFor(null)} destroyOnHidden>
        <Form form={form} layout="vertical" initialValues={{ guests: 2 }}>
          {newFor?.type === 'dine_in' && <Form.Item name="guests" label="Mehmonlar soni"><InputNumber min={1} max={100} size="large" style={{ width: '100%' }} /></Form.Item>}
          {newFor?.type !== 'dine_in' && <>
            <Form.Item name="customer_name" label="Mijoz ismi"><Input /></Form.Item>
            <Form.Item name="phone" label="Telefon" rules={newFor?.type === 'delivery' ? [{ required: true }] : []}><Input inputMode="tel" placeholder="+998" /></Form.Item>
          </>}
          {newFor?.type === 'delivery' && <Form.Item name="address" label="Manzil" rules={[{ required: true }]}><Input.TextArea rows={2} /></Form.Item>}
          <Form.Item name="note" label="Izoh"><Input /></Form.Item>
        </Form>
      </Modal>

      <Modal open={!!pick} title={`Stol ${pick?.name}`} footer={null} onCancel={() => setPick(null)}>
        <List dataSource={pick?.orders ?? []} renderItem={(o: any) => (
          <List.Item onClick={() => nav(`/order/${o.id}`)} style={{ cursor: 'pointer' }} extra={<b>{sum(o.total)}</b>}>
            #{o.id} · {o.waiter.name} · {o.guests} kishi
          </List.Item>
        )} />
        <Button block icon={<PlusOutlined />} onClick={() => { const t = pick; setPick(null); form.resetFields(); setNewFor({ type: 'dine_in', table: t }); }}>
          Shu stolda yana chek ochish
        </Button>
      </Modal>
      <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>Ekran har 10 soniyada yangilanadi. Yashil stol — oshxonada taom tayyor.</Typography.Paragraph>
    </>
  );
}
