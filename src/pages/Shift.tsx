import { App, Button, Card, Descriptions, Flex, Form, Input, InputNumber, Modal, Spin, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useLive } from '../local';
import { useAuth } from '../auth';
import { dateTime, isManager, PAY_LABEL, sum } from '../utils';

function Report({ r }: { r: any }) {
  return (
    <Descriptions bordered size="small" column={1} styles={{ label: { width: 220 } }}>
      <Descriptions.Item label="Kassir">{r.cashier}</Descriptions.Item>
      <Descriptions.Item label="Ochilgan / yopilgan">{dateTime(r.opened_at)} {r.closed_at ? `— ${dateTime(r.closed_at)}` : ''}</Descriptions.Item>
      <Descriptions.Item label="Cheklar">{r.paid_count} ta to'langan, {r.canceled_count} ta bekor</Descriptions.Item>
      <Descriptions.Item label="Tushum"><b>{sum(r.revenue)}</b></Descriptions.Item>
      <Descriptions.Item label="To'lov usullari">
        {Object.keys(r.methods ?? {}).length ? Object.entries(r.methods).map(([m, v]) => <div key={m}>{PAY_LABEL[m] ?? m}: <b>{sum(v as number)}</b></div>) : '—'}
      </Descriptions.Item>
      <Descriptions.Item label="Chegirmalar / Xizmat haqi">{sum(r.discounts)} / {sum(r.service)}</Descriptions.Item>
      <Descriptions.Item label="Boshlang'ich qoldiq">{sum(r.opening_float)}</Descriptions.Item>
      <Descriptions.Item label="Kirim / Chiqim">+{sum(r.cash_in)} / −{sum(r.cash_out)}</Descriptions.Item>
      <Descriptions.Item label="Kassada bo'lishi kerak (naqd)"><b>{sum(r.expected_cash)}</b></Descriptions.Item>
      {r.counted_cash != null && <Descriptions.Item label="Sanalgan">{sum(r.counted_cash)}</Descriptions.Item>}
      {r.difference != null && <Descriptions.Item label="Farq"><Tag color={r.difference === 0 ? 'green' : r.difference > 0 ? 'blue' : 'red'}>{r.difference > 0 ? '+' : ''}{sum(r.difference)}</Tag></Descriptions.Item>}
    </Descriptions>
  );
}

export default function ShiftPage() {
  const { user } = useAuth();
  const { message } = App.useApp();
  const [cur, setCur] = useState<any>(undefined);
  const [history, setHistory] = useState<any[]>([]);
  const [modal, setModal] = useState<null | 'open' | 'cash' | 'close'>(null);
  const [view, setView] = useState<any>(null);
  const [form] = Form.useForm();
  const load = useCallback(() => {
    api('/shifts/current').then(setCur).catch((e) => message.error(e.message));
    api('/shifts').then(setHistory);
  }, [message]);
  useEffect(load, [load]);
  useLive(load, (p) => p.includes('/shifts') || p.includes('/pay'));

  const submit = async () => {
    const v = await form.validateFields();
    try {
      if (modal === 'open') await api('/shifts/open', { body: v });
      if (modal === 'cash') await api('/shifts/cash', { body: { amount: v.direction === 'out' ? -v.amount : v.amount, reason: v.reason } });
      if (modal === 'close') { const z = await api('/shifts/close', { body: v }); setView(z); }
      setModal(null); form.resetFields(); load();
    } catch (e: any) { message.error(e.message); }
  };

  if (cur === undefined) return <Spin />;
  return (
    <>
      <Card title={cur ? <>Joriy smena #{cur.id} <Tag color="green">ochiq</Tag> (X-hisobot)</> : 'Smena yopiq'} style={{ maxWidth: 760 }}
        extra={cur ? (
          <Flex gap={8}>
            <Button onClick={() => { form.resetFields(); form.setFieldsValue({ direction: 'in' }); setModal('cash'); }}>Kirim / chiqim</Button>
            <Button onClick={load}>Yangilash</Button>
            <Button type="primary" danger onClick={() => { form.resetFields(); setModal('close'); }}>Smenani yopish (Z)</Button>
          </Flex>
        ) : <Button type="primary" size="large" onClick={() => { form.resetFields(); setModal('open'); }}>Smenani ochish</Button>}>
        {cur ? <Report r={cur} /> : <Typography.Paragraph>To'lov qabul qilish uchun smenani oching va kassadagi boshlang'ich naqd pulni kiriting.</Typography.Paragraph>}
      </Card>

      <Typography.Title level={5} style={{ marginTop: 24 }}>Smenalar tarixi{isManager(user?.role) ? ' (hammasi)' : ''}</Typography.Title>
      <Table rowKey="id" size="small" dataSource={history} pagination={{ pageSize: 20 }}
        onRow={(r) => ({ onClick: () => api(`/shifts/${r.id}`).then(setView), style: { cursor: 'pointer' } })}
        columns={[
          { title: '#', dataIndex: 'id' }, { title: 'Kassir', dataIndex: 'cashier' },
          { title: 'Ochilgan', dataIndex: 'opened_at', render: dateTime }, { title: 'Yopilgan', dataIndex: 'closed_at', render: dateTime },
          { title: 'Kutilgan', dataIndex: 'expected_cash', render: (v) => v != null && sum(v) },
          { title: 'Farq', dataIndex: 'difference', render: (v) => v != null && <Tag color={v === 0 ? 'green' : v > 0 ? 'blue' : 'red'}>{sum(v)}</Tag> },
        ]} />

      <Modal open={!!modal} onCancel={() => setModal(null)} onOk={submit} okText="Tasdiqlash" cancelText="Bekor"
        title={modal === 'open' ? 'Smenani ochish' : modal === 'cash' ? 'Kassaga kirim / chiqim' : 'Smenani yopish — naqd pulni sanang'}>
        <Form form={form} layout="vertical">
          {modal === 'open' && <Form.Item name="opening_float" label="Kassadagi boshlang'ich naqd" initialValue={0} rules={[{ required: true }]}><InputNumber size="large" min={0} style={{ width: '100%' }} suffix="so'm" /></Form.Item>}
          {modal === 'cash' && <>
            <Form.Item name="direction" label="Turi"><SegButtons /></Form.Item>
            <Form.Item name="amount" label="Summa" rules={[{ required: true }]}><InputNumber size="large" min={1} style={{ width: '100%' }} suffix="so'm" /></Form.Item>
            <Form.Item name="reason" label="Sabab" rules={[{ required: true }]}><Input placeholder="masalan: bozorlik, inkassatsiya" /></Form.Item>
          </>}
          {modal === 'close' && <>
            <Form.Item name="counted_cash" label="Kassada sanalgan naqd" rules={[{ required: true }]} extra="Kutilgan summa yopilgandan keyin ko'rsatiladi — avval o'zingiz sanang."><InputNumber size="large" min={0} style={{ width: '100%' }} suffix="so'm" /></Form.Item>
            <Form.Item name="note" label="Izoh"><Input /></Form.Item>
          </>}
        </Form>
      </Modal>

      <Modal open={!!view} title={view ? `${view.kind}-hisobot · smena #${view.id}` : ''} footer={<Button onClick={() => setView(null)}>Yopish</Button>} onCancel={() => setView(null)} width={640}>
        {view && <Report r={view} />}
      </Modal>
    </>
  );
}

function SegButtons({ value, onChange }: { value?: string; onChange?: (v: string) => void }) {
  return (
    <Flex gap={8}>
      <Button type={value === 'in' ? 'primary' : 'default'} onClick={() => onChange?.('in')}>Kirim (+)</Button>
      <Button type={value === 'out' ? 'primary' : 'default'} danger={value === 'out'} onClick={() => onChange?.('out')}>Chiqim (−)</Button>
    </Flex>
  );
}
