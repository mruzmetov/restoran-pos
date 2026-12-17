import { App, Button, Card, Checkbox, Form, Input, InputNumber, Switch, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ALL_PAY_METHODS, dateTime, PAY_LABEL } from '../utils';

export default function SettingsPage() {
  const { message } = App.useApp();
  const { user, reloadSettings } = useAuth();
  const [form] = Form.useForm();
  const [notif, setNotif] = useState<any>(null);
  const loadNotif = useCallback(() => api('/notifications').then(setNotif), []);
  useEffect(() => { api('/settings').then((s) => form.setFieldsValue({
    ...s, service_percent: Number(s.service_percent), vat_percent: Number(s.vat_percent), max_staff_discount: Number(s.max_staff_discount),
    bonus_percent: Number(s.bonus_percent ?? 0), bonus_max_pay_percent: Number(s.bonus_max_pay_percent ?? 50),
    public_menu: s.public_menu === '1', fiscal_warn: s.fiscal_warn === '1', payment_methods: (s.payment_methods || 'cash').split(','),
  })); loadNotif(); }, [form, loadNotif]);
  const admin = user?.role === 'admin';
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 900 }}>
      <Card title="Restoran sozlamalari">
        <Form form={form} layout="vertical" disabled={!admin} onFinish={async (v) => { try { await api('/settings', { method: 'PUT', body: v }); reloadSettings(); message.success('Saqlandi'); } catch (e: any) { message.error(e.message); } }}>
          <Form.Item name="restaurant_name" label="Nomi" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="address" label="Manzil (chekda)"><Input /></Form.Item>
          <Form.Item name="phone" label="Telefon (chekda)"><Input /></Form.Item>
          <Form.Item name="receipt_footer" label="Chek ostidagi matn"><Input /></Form.Item>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Form.Item name="service_percent" label="Xizmat haqi, % (zalda)"><InputNumber min={0} max={50} /></Form.Item>
            <Form.Item name="vat_percent" label="QQS, % (narx ichida)"><InputNumber min={0} max={30} /></Form.Item>
            <Form.Item name="max_staff_discount" label="Xodim chegirma chegarasi, %"><InputNumber min={0} max={100} /></Form.Item>
          </div>
          <Form.Item name="payment_methods" label="Kassada ko'rinadigan to'lov usullari" extra="2026-yil 1-iyuldan yuridik shaxslar uchun UzQR (yagona QR) majburiy.">
            <Checkbox.Group options={ALL_PAY_METHODS.map((m) => ({ value: m, label: PAY_LABEL[m] }))} />
          </Form.Item>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Form.Item name="bonus_percent" label="Bonus yig'ish, % (0 = o'chiq)"><InputNumber min={0} max={30} /></Form.Item>
            <Form.Item name="bonus_max_pay_percent" label="Bonus bilan to'lash chegarasi, %"><InputNumber min={0} max={100} /></Form.Item>
            <Form.Item name="public_menu" label="QR-menyu (/m)" valuePropName="checked"><Switch /></Form.Item>
            <Form.Item name="fiscal_warn" label="MXIK yo'q bo'lsa ogohlantirish" valuePropName="checked"><Switch /></Form.Item>
          </div>
          <Typography.Paragraph type="secondary">QR-menyu manzili: <code>{window.location.origin}/m</code> — shu havolani QR-kodga aylantirib stollarga qo'ying.</Typography.Paragraph>
          <Typography.Paragraph type="secondary">Xizmat haqi va QQS yangi ochiladigan cheklarga qo'llanadi. QQS rejimini buxgalteringiz bilan aniqlang (qo'llanma 14.11).</Typography.Paragraph>
          {admin && <Button type="primary" htmlType="submit">Saqlash</Button>}
        </Form>
      </Card>
      <Card title="Telegram xabarnomalar" extra={notif && (notif.configured ? <Tag color="green">ulangan</Tag> : <Tag color="orange">sozlanmagan</Tag>)}>
        {notif && !notif.configured && (
          <Typography.Paragraph>
            Bot token va chat ID Cloudflare'da maxfiy sozlama sifatida saqlanadi:<br />
            <code>npx wrangler secret put TELEGRAM_BOT_TOKEN</code><br /><code>npx wrangler secret put TELEGRAM_CHAT_ID</code>
          </Typography.Paragraph>
        )}
        <Typography.Paragraph type="secondary">Yuboriladi: yetkazib berish buyurtmasi, chek/taom bekor qilinishi, zaxira kam qolishi, smena yopilishi (Z), har kuni 00:05 da kunlik hisobot.</Typography.Paragraph>
        {admin && <Button style={{ marginBottom: 12 }} onClick={() => api('/notifications/test', { method: 'POST' }).then(() => { message.success('Yuborildi'); loadNotif(); }).catch((e) => message.error(e.message))}>Sinov xabari</Button>}
        <Table rowKey="id" size="small" dataSource={notif?.items ?? []} pagination={{ pageSize: 10 }} columns={[
          { title: 'Vaqt', dataIndex: 'created_at', render: dateTime, width: 150 }, { title: 'Turi', dataIndex: 'kind' },
          { title: 'Matn', dataIndex: 'text', render: (v) => <span style={{ fontSize: 12 }}>{v.replace(/<[^>]+>/g, '').slice(0, 80)}</span> },
          { title: 'Holat', dataIndex: 'status', render: (v: any, r: any) => <>{<Tag color={v === 'sent' ? 'green' : v === 'failed' ? 'red' : 'blue'}>{v}</Tag>}{v === 'failed' && <a onClick={() => api(`/notifications/${r.id}/retry`, { method: 'POST' }).then(loadNotif)}>qayta</a>}</> },
        ]} />
      </Card>
    </div>
  );
}
