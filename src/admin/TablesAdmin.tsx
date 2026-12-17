import { PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, Flex, Form, Input, InputNumber, Modal, Switch, Table } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

export default function TablesAdmin() {
  const { message } = App.useApp();
  const [halls, setHalls] = useState<any[]>([]);
  const [hallEdit, setHallEdit] = useState<any>(null);
  const [tableEdit, setTableEdit] = useState<any>(null);
  const [bulk, setBulk] = useState<any>(null);
  const [hf] = Form.useForm(); const [tf] = Form.useForm(); const [bf] = Form.useForm();
  const load = useCallback(() => api('/halls').then(setHalls), []);
  useEffect(() => { load(); }, [load]);
  const err = (e: any) => message.error(e.message);

  const saveHall = async () => { const v = await hf.validateFields(); try { hallEdit.id ? await api(`/halls/${hallEdit.id}`, { method: 'PATCH', body: v }) : await api('/halls', { body: v }); setHallEdit(null); load(); } catch (e) { err(e); } };
  const saveTable = async () => { const v = await tf.validateFields(); try { tableEdit.id ? await api(`/tables/${tableEdit.id}`, { method: 'PATCH', body: v }) : await api('/tables', { body: { ...v, hall_id: tableEdit.hall_id } }); setTableEdit(null); load(); } catch (e) { err(e); } };
  const saveBulk = async () => {
    const v = await bf.validateFields();
    try { for (let i = v.from; i <= v.to; i++) await api('/tables', { body: { hall_id: bulk.hall_id, name: `${v.prefix ?? ''}${i}`, seats: v.seats, sort: i } }); setBulk(null); load(); } catch (e) { err(e); load(); }
  };

  return (
    <>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 12 }} onClick={() => { hf.resetFields(); setHallEdit({}); }}>Yangi zal</Button>
      <Flex vertical gap={12}>
        {halls.map((h) => (
          <Card key={h.id} size="small" title={<>{h.name} {!h.is_active && '(yopiq)'}</>} extra={<Flex gap={8}>
            <Button size="small" onClick={() => { hf.setFieldsValue(h); setHallEdit(h); }}>Tahrirlash</Button>
            <Button size="small" onClick={() => { bf.resetFields(); bf.setFieldsValue({ from: h.tables.length + 1, to: h.tables.length + 5, seats: 4 }); setBulk({ hall_id: h.id }); }}>Bir nechta stol</Button>
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { tf.resetFields(); tf.setFieldsValue({ seats: 4, sort: h.tables.length + 1 }); setTableEdit({ hall_id: h.id }); }}>Stol</Button>
          </Flex>}>
            <Table rowKey="id" size="small" pagination={false} dataSource={h.tables} columns={[
              { title: 'Stol', dataIndex: 'name', render: (v, r) => <a onClick={() => { tf.setFieldsValue(r); setTableEdit(r); }}>{v}</a> },
              { title: "O'rinlar", dataIndex: 'seats' }, { title: 'Tartib', dataIndex: 'sort' },
              { title: 'Faol', dataIndex: 'is_active', render: (v: any, r: any) => <Switch size="small" checked={v} onChange={(x) => api(`/tables/${r.id}`, { method: 'PATCH', body: { is_active: x } }).then(load)} /> },
            ]} />
          </Card>
        ))}
      </Flex>
      <Modal open={!!hallEdit} title="Zal" onOk={saveHall} onCancel={() => setHallEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={hf} layout="vertical"><Form.Item name="name" label="Nomi" rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="sort" label="Tartib"><InputNumber /></Form.Item>
          {hallEdit?.id && <Form.Item name="is_active" label="Faol" valuePropName="checked"><Switch /></Form.Item>}</Form>
      </Modal>
      <Modal open={!!tableEdit} title="Stol" onOk={saveTable} onCancel={() => setTableEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={tf} layout="vertical"><Form.Item name="name" label="Nomi/raqami" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="seats" label="O'rinlar"><InputNumber min={1} /></Form.Item><Form.Item name="sort" label="Tartib"><InputNumber /></Form.Item></Form>
      </Modal>
      <Modal open={!!bulk} title="Bir nechta stol qo'shish" onOk={saveBulk} onCancel={() => setBulk(null)} okText="Qo'shish" cancelText="Bekor">
        <Form form={bf} layout="vertical"><Form.Item name="prefix" label="Old qo'shimcha (masalan A)"><Input /></Form.Item>
          <Flex gap={12}><Form.Item name="from" label="Dan" rules={[{ required: true }]}><InputNumber min={1} /></Form.Item><Form.Item name="to" label="Gacha" rules={[{ required: true }]}><InputNumber min={1} /></Form.Item>
            <Form.Item name="seats" label="O'rinlar"><InputNumber min={1} /></Form.Item></Flex></Form>
      </Modal>
    </>
  );
}
