import { PlusOutlined } from '@ant-design/icons';
import { App, Button, DatePicker, Flex, Form, Input, InputNumber, Modal, Select, Table, Tag, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { dateTime, RES_STATUS, sum } from '../utils';

/** Stol bron qilish: ro'yxat, yangi bron, "mehmon keldi" → chek ochiladi. */
export default function Reservations() {
  const { message, modal } = App.useApp();
  const nav = useNavigate();
  const [day, setDay] = useState<Dayjs>(dayjs());
  const [rows, setRows] = useState<any[]>([]);
  const [halls, setHalls] = useState<any[]>([]);
  const [edit, setEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const load = useCallback(() => api(`/reservations?from=${day.format('YYYY-MM-DD')}&to=${day.add(6, 'd').format('YYYY-MM-DD')}`).then(setRows).catch((e) => message.error(e.message)), [day, message]);
  useEffect(() => { load(); api('/halls').then(setHalls); }, [load]);

  const save = async () => {
    const v = await form.validateFields();
    const body = { ...v, starts_at: v.starts_at.toISOString() };
    try {
      if (edit.id) await api(`/reservations/${edit.id}`, { method: 'PATCH', body }); else await api('/reservations', { body });
      setEdit(null); load(); message.success('Saqlandi');
    } catch (e: any) { message.error(e.message); }
  };
  const setStatus = (r: any, status: string) => api(`/reservations/${r.id}`, { method: 'PATCH', body: { status } }).then(load).catch((e) => message.error(e.message));
  const seat = (r: any) => api(`/reservations/${r.id}/seat`, { method: 'POST' }).then((x) => nav(`/order/${x.order_id}`)).catch((e) => message.error(e.message));
  const tables = halls.filter((h) => h.is_active).map((h) => ({ label: h.name, options: h.tables.filter((t: any) => t.is_active).map((t: any) => ({ value: t.id, label: `${h.name} · ${t.name} (${t.seats} o'rin)` })) }));

  return (
    <>
      <Flex gap={8} wrap align="center" style={{ marginBottom: 12 }}>
        <DatePicker value={day} onChange={(v) => v && setDay(v)} allowClear={false} />
        <Typography.Text type="secondary">dan 7 kun</Typography.Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); form.setFieldsValue({ guests: 2, duration_min: 120, starts_at: dayjs().add(1, 'h').startOf('hour') }); setEdit({}); }}>Yangi bron</Button>
      </Flex>
      <Table rowKey="id" size="small" dataSource={rows} pagination={false} columns={[
        { title: 'Vaqt', dataIndex: 'starts_at', render: (v, r) => <b style={{ opacity: r.status === 'booked' ? 1 : 0.5 }}>{dateTime(v)}</b> },
        { title: 'Stol', dataIndex: 'table_name', render: (v) => v ?? <Tag color="orange">stolsiz</Tag> },
        { title: 'Mehmon', render: (_, r) => <>{r.customer_name} <span style={{ color: 'var(--muted)' }}>+{r.phone}</span></> },
        { title: 'Kishi', dataIndex: 'guests', align: 'right' },
        { title: 'Oldindan to\'lov', dataIndex: 'deposit', render: (v) => (v ? sum(v) : '—') },
        { title: 'Izoh', dataIndex: 'note' },
        { title: 'Holat', dataIndex: 'status', render: (v) => <Tag color={RES_STATUS[v].color}>{RES_STATUS[v].label}</Tag> },
        { title: '', render: (_, r) => r.status === 'booked' ? (
          <Flex gap={6}>
            <Button size="small" type="primary" onClick={() => seat(r)}>Keldi → chek</Button>
            <Button size="small" onClick={() => { form.setFieldsValue({ ...r, starts_at: dayjs(r.starts_at) }); setEdit(r); }}>Tahrir</Button>
            <Button size="small" onClick={() => setStatus(r, 'no_show')}>Kelmadi</Button>
            <Button size="small" danger onClick={() => modal.confirm({ title: 'Bron bekor qilinsinmi?', okText: 'Ha', cancelText: "Yo'q", onOk: () => setStatus(r, 'canceled') })}>Bekor</Button>
          </Flex>
        ) : r.order_id ? <a onClick={() => nav(`/order/${r.order_id}`)}>chek #{r.order_id}</a> : null },
      ]} />
      <Modal open={!!edit} title={edit?.id ? `Bron #${edit.id}` : 'Yangi bron'} onOk={save} onCancel={() => setEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={form} layout="vertical">
          <Flex gap={12}>
            <Form.Item name="starts_at" label="Sana va vaqt" rules={[{ required: true }]} style={{ flex: 1 }}><DatePicker showTime={{ format: 'HH:mm', minuteStep: 15 }} format="DD.MM.YYYY HH:mm" style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="duration_min" label="Davomiyligi, daq" style={{ width: 130 }}><InputNumber min={15} max={1440} step={30} style={{ width: '100%' }} /></Form.Item>
          </Flex>
          <Form.Item name="table_id" label="Stol"><Select allowClear showSearch optionFilterProp="label" options={tables} /></Form.Item>
          <Flex gap={12}>
            <Form.Item name="customer_name" label="Mehmon ismi" rules={[{ required: true }]} style={{ flex: 1 }}><Input /></Form.Item>
            <Form.Item name="phone" label="Telefon" rules={[{ required: true }]} style={{ flex: 1 }}><Input inputMode="tel" placeholder="+998" /></Form.Item>
          </Flex>
          <Flex gap={12}>
            <Form.Item name="guests" label="Kishi" style={{ flex: 1 }}><InputNumber min={1} max={500} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="deposit" label="Oldindan to'lov, so'm" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          </Flex>
          <Form.Item name="note" label="Izoh"><Input placeholder="tug'ilgan kun, tort, dekor..." /></Form.Item>
        </Form>
      </Modal>
      <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>Bron qilingan stol zal xaritasida 3 soat oldin ko'k ramka bilan ko'rinadi. Mehmon raqami mijozlar bazasiga avtomatik qo'shiladi.</Typography.Paragraph>
    </>
  );
}
