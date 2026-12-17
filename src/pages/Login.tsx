import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { ThemeToggle } from '../theme';

export default function Login() {
  const { login } = useAuth();
  const [setup, setSetup] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/setup').then((r) => setSetup(r.needs_setup)).catch(() => {}); }, []);

  const submit = async (v: any) => {
    setBusy(true); setErr('');
    try {
      if (setup) {
        await api('/setup', { body: v });
        setSetup(false);
      }
      await login(v.username, v.password);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: '100%', display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg,#1f6f43,#0f3d24)' }}>
      <Card style={{ width: 380 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
          <Typography.Title level={3} style={{ marginTop: 0 }}>{setup ? 'Birinchi sozlash' : 'Restoran POS'}</Typography.Title>
          <ThemeToggle />
        </div>
        {setup && <Alert type="info" showIcon style={{ marginBottom: 16 }} title="Tizimda hali foydalanuvchi yo'q. Administrator hisobini yarating." />}
        {err && <Alert type="error" showIcon style={{ marginBottom: 16 }} title={err} />}
        <Form layout="vertical" onFinish={submit} size="large" autoComplete="off">
          {setup && <Form.Item name="restaurant_name" label="Restoran nomi" rules={[{ required: true }]}><Input /></Form.Item>}
          {setup && <Form.Item name="full_name" label="Ismingiz"><Input /></Form.Item>}
          <Form.Item name="username" label="Login" rules={[{ required: true, message: 'Login kiriting' }]}><Input autoFocus autoCapitalize="none" /></Form.Item>
          <Form.Item name="password" label="Parol" rules={[{ required: true, message: 'Parol kiriting' }]} extra={setup ? 'Kamida 8 belgi, harf va raqam' : undefined}>
            <Input.Password />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={busy}>{setup ? 'Yaratish va kirish' : 'Kirish'}</Button>
        </Form>
      </Card>
    </div>
  );
}
