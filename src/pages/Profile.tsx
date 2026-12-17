import { App, Button, Card, Form, Input } from 'antd';
import { api } from '../api';
import { useAuth } from '../auth';
import { isManager, ROLE_LABEL } from '../utils';

export default function Profile() {
  const { user, logout } = useAuth();
  const { message } = App.useApp();
  const [f1] = Form.useForm();
  const [f2] = Form.useForm();
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 480 }}>
      <Card title={`${user!.full_name || user!.username} · ${ROLE_LABEL[user!.role]}`}>
        <Form form={f1} layout="vertical" onFinish={async (v) => {
          try { await api('/me/password', { body: v }); message.success("Parol o'zgardi. Qaytadan kiring."); logout(); } catch (e: any) { message.error(e.message); }
        }}>
          <Form.Item name="old_password" label="Joriy parol" rules={[{ required: true }]}><Input.Password /></Form.Item>
          <Form.Item name="new_password" label="Yangi parol" rules={[{ required: true, min: 8 }]} extra="Kamida 8 belgi, harf va raqam"><Input.Password /></Form.Item>
          <Button htmlType="submit" type="primary">Parolni o'zgartirish</Button>
        </Form>
      </Card>
      {isManager(user!.role) && (
        <Card title="Tasdiq PIN-kodi" extra="kassir/ofitsiant so'rovlarini tasdiqlash uchun">
          <Form form={f2} layout="vertical" onFinish={async (v) => {
            try { await api('/me/pin', { body: v }); message.success("PIN o'rnatildi"); f2.resetFields(); } catch (e: any) { message.error(e.message); }
          }}>
            <Form.Item name="pin" label="Yangi PIN (4-8 raqam)" rules={[{ required: true, pattern: /^\d{4,8}$/ }]}><Input.Password inputMode="numeric" /></Form.Item>
            <Form.Item name="password" label="Parolingiz (tasdiqlash uchun)" rules={[{ required: true }]}><Input.Password /></Form.Item>
            <Button htmlType="submit">PIN o'rnatish</Button>
          </Form>
        </Card>
      )}
    </div>
  );
}
