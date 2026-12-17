import { PlusOutlined } from '@ant-design/icons';
import { App, Button, Form, Input, Modal, Select, Switch, Table, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { dateTime, ROLE_LABEL } from '../utils';

export default function UsersPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [edit, setEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const load = useCallback(() => api('/users').then(setRows), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const v = await form.validateFields();
    Object.keys(v).forEach((k) => (v[k] === '' || v[k] == null) && delete v[k]);
    try { edit.id ? await api(`/users/${edit.id}`, { method: 'PATCH', body: v }) : await api('/users', { body: v }); message.success('Saqlandi'); setEdit(null); load(); }
    catch (e: any) { message.error(e.message); }
  };
  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 12 }} onClick={() => { form.resetFields(); form.setFieldsValue({ role: 'waiter' }); setEdit({}); }}>Yangi xodim</Button>
      <Table rowKey="id" dataSource={rows} size="middle" pagination={false} columns={[
        { title: 'Login', dataIndex: 'username', render: (v, r) => <a onClick={() => { form.resetFields(); form.setFieldsValue({ full_name: r.full_name, role: r.role }); setEdit(r); }}>{v}</a> },
        { title: 'Ism', dataIndex: 'full_name' },
        { title: 'Rol', dataIndex: 'role', render: (v) => <Tag>{ROLE_LABEL[v]}</Tag> },
        { title: 'PIN', dataIndex: 'has_pin', render: (v, r) => (r.role === 'admin' || r.role === 'manager') && (v ? <Tag color="green">bor</Tag> : <Tag color="orange">yo'q</Tag>) },
        { title: 'Oxirgi kirish', dataIndex: 'last_login', render: dateTime },
        { title: 'Faol', dataIndex: 'is_active', render: (v, r) => <Switch checked={v} onChange={(x) => api(`/users/${r.id}`, { method: 'PATCH', body: { is_active: x } }).then(load).catch((e) => message.error(e.message))} /> },
      ]} />
      <Modal open={!!edit} title={edit?.id ? `Xodim: ${edit.username}` : 'Yangi xodim'} onOk={save} onCancel={() => setEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={form} layout="vertical" autoComplete="off">
          {!edit?.id && <Form.Item name="username" label="Login" rules={[{ required: true, pattern: /^[a-zA-Z0-9_.-]{3,50}$/, message: '3-50 lotin harf/raqam' }]}><Input /></Form.Item>}
          <Form.Item name="full_name" label="Ism familiya"><Input /></Form.Item>
          <Form.Item name="role" label="Rol" rules={[{ required: true }]}><Select options={Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>
          <Form.Item name="password" label={edit?.id ? 'Yangi parol (bo\'sh = o\'zgarmaydi)' : 'Parol'} rules={edit?.id ? [] : [{ required: true, min: 8 }]} extra="Kamida 8 belgi, harf va raqam"><Input.Password autoComplete="new-password" /></Form.Item>
          <Form.Item noStyle shouldUpdate>{() => ['admin', 'manager'].includes(form.getFieldValue('role')) && <Form.Item name="pin" label="Tasdiq PIN (4-8 raqam)"><Input.Password inputMode="numeric" autoComplete="new-password" /></Form.Item>}</Form.Item>
        </Form>
      </Modal>
    </>
  );
}
