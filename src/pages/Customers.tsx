import { GiftOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, Descriptions, Drawer, Flex, Form, Input, InputNumber, Modal, Segmented, Switch, Table, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { useAuth } from '../auth';
import { dateTime, fmt, isManager, STATUS_LABEL, sum } from '../utils';

/** Mijozlar bazasi: tashriflar, sarflagan summa, bonus va doimiy chegirma (CRM). */
export default function Customers() {
  const { message } = App.useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const mgr = isManager(user?.role);
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const [view, setView] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const load = useCallback(() => api(`/customers?search=${encodeURIComponent(q)}&sort=${sort}`).then(setRows).catch((e) => message.error(e.message)), [q, sort, message]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const open = (id: number) => api(`/customers/${id}`).then(setView);

  const save = async () => {
    const v = await form.validateFields();
    try {
      if (edit.id) await api(`/customers/${edit.id}`, { method: 'PATCH', body: v }); else await api('/customers', { body: v });
      setEdit(null); load(); if (view) open(view.id); message.success('Saqlandi');
    } catch (e: any) { message.error(e.message); }
  };
  const bonus = () => {
    let amount = 0; let note = '';
    Modal.confirm({
      title: 'Bonusni o\'zgartirish', okText: 'Saqlash', cancelText: 'Bekor',
      content: <Flex vertical gap={8}><InputNumber style={{ width: '100%' }} placeholder="± summa, so'm" onChange={(v) => (amount = Number(v) || 0)} /><Input placeholder="Sabab (tug'ilgan kun, tuzatish...)" onChange={(e) => (note = e.target.value)} /></Flex>,
      onOk: () => api(`/customers/${view.id}/bonus`, { body: { amount, note } }).then(() => { open(view.id); load(); }).catch((e) => { message.error(e.message); throw e; }),
    });
  };

  return (
    <>
      <Flex gap={8} wrap style={{ marginBottom: 12 }}>
        <Input.Search placeholder="Ism yoki telefon" allowClear style={{ width: 260 }} onChange={(e) => setQ(e.target.value)} />
        <Segmented value={sort} onChange={(v) => setSort(v as string)} options={[{ value: 'recent', label: "So'nggi tashrif" }, { value: 'spent', label: "Ko'p sarflagan" }]} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); setEdit({}); }}>Yangi mijoz</Button>
      </Flex>
      <Table rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} onRow={(r) => ({ onClick: () => open(r.id), style: { cursor: 'pointer' } })} columns={[
        { title: 'Mijoz', dataIndex: 'name', render: (v, r) => <>{v || <i>ismsiz</i>} {!r.is_active && <Tag color="red">blok</Tag>}</> },
        { title: 'Telefon', dataIndex: 'phone', render: (v) => `+${v}` },
        { title: 'Tashrif', dataIndex: 'visits', align: 'right' },
        { title: 'Sarflagan', dataIndex: 'total_spent', align: 'right', render: fmt },
        { title: "O'rtacha chek", dataIndex: 'average_check', align: 'right', render: fmt },
        { title: 'Bonus', dataIndex: 'bonus_balance', align: 'right', render: (v) => v ? <Tag color="purple">{fmt(v)}</Tag> : '—' },
        { title: 'Chegirma', dataIndex: 'discount_percent', render: (v) => v ? `${v}%` : '—' },
        { title: "So'nggi tashrif", dataIndex: 'last_visit', render: dateTime },
      ]} />

      <Drawer open={!!view} size={560} title={view ? `${view.name || 'Mijoz'} · +${view.phone}` : ''} onClose={() => setView(null)}
        extra={<Flex gap={8}>{mgr && <Button icon={<GiftOutlined />} onClick={bonus}>Bonus ±</Button>}<Button onClick={() => { form.setFieldsValue(view); setEdit(view); }}>Tahrirlash</Button></Flex>}>
        {view && (
          <Flex vertical gap={12}>
            <Descriptions size="small" bordered column={2} items={[
              { label: 'Tashriflar', children: view.visits }, { label: 'Sarflagan', children: sum(view.total_spent) },
              { label: 'Bonus', children: sum(view.bonus_balance) }, { label: 'Doimiy chegirma', children: `${view.discount_percent}%` },
              { label: "Tug'ilgan kun", children: view.birthday || '—' }, { label: 'Izoh', children: view.note || '—' },
            ]} />
            <Card size="small" title="Cheklar">
              <Table rowKey="id" size="small" pagination={false} dataSource={view.orders} onRow={(r: any) => ({ onClick: () => nav(`/order/${r.id}`), style: { cursor: 'pointer' } })} columns={[
                { title: '#', dataIndex: 'id' }, { title: 'Vaqt', dataIndex: 'created_at', render: dateTime },
                { title: 'Holat', dataIndex: 'status', render: (v) => STATUS_LABEL[v] }, { title: 'Summa', dataIndex: 'total', align: 'right', render: fmt },
              ]} />
            </Card>
            <Card size="small" title="Bonus tarixi">
              <Table rowKey="id" size="small" pagination={false} dataSource={view.bonus_history} columns={[
                { title: 'Vaqt', dataIndex: 'created_at', render: dateTime }, { title: 'Chek', dataIndex: 'order_id' },
                { title: 'Summa', dataIndex: 'amount', align: 'right', render: (v) => <span style={{ color: v < 0 ? 'red' : 'green' }}>{v > 0 ? '+' : ''}{fmt(v)}</span> },
                { title: 'Izoh', dataIndex: 'note' },
              ]} />
            </Card>
          </Flex>
        )}
      </Drawer>

      <Modal open={!!edit} title={edit?.id ? 'Mijozni tahrirlash' : 'Yangi mijoz'} onOk={save} onCancel={() => setEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Ism"><Input /></Form.Item>
          <Form.Item name="phone" label="Telefon" rules={[{ required: true }]}><Input inputMode="tel" placeholder="+998 90 123 45 67" /></Form.Item>
          <Form.Item name="birthday" label="Tug'ilgan kun (YYYY-MM-DD)"><Input placeholder="1990-05-21" /></Form.Item>
          <Form.Item name="note" label="Izoh"><Input placeholder="sevimli stol, allergiya..." /></Form.Item>
          {mgr && <Flex gap={16}>
            <Form.Item name="discount_percent" label="Doimiy chegirma, %"><InputNumber min={0} max={100} /></Form.Item>
            {edit?.id && <Form.Item name="is_active" label="Faol" valuePropName="checked"><Switch /></Form.Item>}
          </Flex>}
        </Form>
      </Modal>
    </>
  );
}
