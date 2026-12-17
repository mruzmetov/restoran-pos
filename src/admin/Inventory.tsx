import { PlusOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Col, Flex, Form, Input, InputNumber, Modal, Row, Segmented, Statistic, Switch, Table, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { dateTime, fmt, sum, UNIT_LABEL } from '../utils';

const KIND: Record<string, string> = { purchase: 'Kirim', sale: 'Sotuv', refund: 'Qaytdi', write_off: 'Hisobdan chiqarish', adjustment: 'Tuzatish', opening: "Boshlang'ich", inventory: 'Inventarizatsiya' };

/** Ombor: ingredientlar, kirim (o'rtacha tannarx), isrof, inventarizatsiya. */
export default function Inventory() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const [moveFor, setMoveFor] = useState<any>(null);
  const [moves, setMoves] = useState<any[] | null>(null);
  const [form] = Form.useForm();
  const [mform] = Form.useForm();
  const load = useCallback(() => api('/ingredients').then(setRows).catch((e) => message.error(e.message)), [message]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const v = await form.validateFields();
    try {
      if (edit.id) await api(`/ingredients/${edit.id}`, { method: 'PATCH', body: v }); else await api('/ingredients', { body: v });
      setEdit(null); load(); message.success('Saqlandi');
    } catch (e: any) { message.error(e.message); }
  };
  const saveMove = async () => {
    const v = await mform.validateFields();
    try {
      const r = await api(`/ingredients/${moveFor.id}/stock`, { body: v });
      if (v.kind === 'inventory') message.info(`Farq: ${r.difference > 0 ? '+' : ''}${r.difference} ${moveFor.unit}`); else message.success('Saqlandi');
      setMoveFor(null); load();
    } catch (e: any) { message.error(e.message); }
  };
  const shown = rows.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  const value = rows.reduce((a, r) => a + r.value, 0);
  const problems = rows.filter((r) => r.negative || r.low);
  const kind = Form.useWatch('kind', mform);

  return (
    <>
      <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Ingredientlar" value={rows.length} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Ombor qiymati" value={sum(value)} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Kam qolgan" value={rows.filter((r) => r.low).length} styles={{ content: { color: '#d46b08' } }} /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="Manfiy qoldiq" value={rows.filter((r) => r.negative).length} styles={{ content: { color: '#cf1322' } }} /></Card></Col>
      </Row>
      {problems.some((r) => r.negative) && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title="Ba'zi ingredientlar manfiyga tushgan: kirim kiritilmagan yoki texnologik karta noto'g'ri. Inventarizatsiya qiling." />}
      <Flex gap={8} wrap style={{ marginBottom: 12 }}>
        <Input.Search placeholder="Qidirish" allowClear style={{ width: 240 }} onChange={(e) => setQ(e.target.value)} />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); form.setFieldsValue({ unit: 'kg' }); setEdit({}); }}>Yangi ingredient</Button>
      </Flex>
      <Table rowKey="id" size="small" dataSource={shown} pagination={{ pageSize: 50 }} columns={[
        { title: 'Nomi', dataIndex: 'name', render: (v, r) => <a onClick={() => { form.setFieldsValue(r); setEdit(r); }}>{v}</a> },
        { title: 'Qoldiq', dataIndex: 'stock', align: 'right', render: (v, r) => <Tag color={r.negative ? 'red' : r.low ? 'orange' : 'green'}>{v} {UNIT_LABEL[r.unit]}</Tag> },
        { title: "Tannarx (1 birlik)", dataIndex: 'cost', align: 'right', render: fmt },
        { title: 'Qiymati', dataIndex: 'value', align: 'right', render: fmt },
        { title: 'Kartalarda', dataIndex: 'used_in', align: 'right', render: (v) => v ? `${v} ta taom` : '—' },
        { title: '', render: (_, r) => <Flex gap={8}>
          <Button size="small" onClick={() => { mform.resetFields(); mform.setFieldsValue({ kind: 'purchase', unit_cost: r.cost }); setMoveFor(r); }}>Kirim / chiqim</Button>
          <Button size="small" onClick={() => api(`/ingredients/${r.id}/movements`).then(setMoves)}>Tarix</Button>
        </Flex> },
        { title: 'Faol', dataIndex: 'is_active', render: (v, r) => <Switch size="small" checked={v} onChange={(x) => api(`/ingredients/${r.id}`, { method: 'PATCH', body: { is_active: x } }).then(load)} /> },
      ]} />

      <Modal open={!!edit} title={edit?.id ? edit.name : 'Yangi ingredient'} onOk={save} onCancel={() => setEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Nomi" rules={[{ required: true }]}><Input placeholder="Guruch (devzira)" /></Form.Item>
          <Form.Item name="unit" label="O'lchov birligi"><Segmented options={Object.entries(UNIT_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>
          <Flex gap={12}>
            <Form.Item name="cost" label="1 birlik narxi, so'm" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="low_stock" label="Ogohlantirish chegarasi" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          </Flex>
          {!edit?.id && <Form.Item name="stock" label="Boshlang'ich qoldiq"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>}
        </Form>
      </Modal>

      <Modal open={!!moveFor} title={`${moveFor?.name} · hozir ${moveFor?.stock} ${moveFor ? UNIT_LABEL[moveFor.unit] : ''}`} onOk={saveMove} onCancel={() => setMoveFor(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={mform} layout="vertical">
          <Form.Item name="kind"><Segmented block options={[{ value: 'purchase', label: 'Kirim' }, { value: 'write_off', label: 'Isrof' }, { value: 'inventory', label: 'Inventarizatsiya' }, { value: 'adjustment', label: 'Tuzatish ±' }]} /></Form.Item>
          <Form.Item name="quantity" label={kind === 'inventory' ? 'Sanalgan haqiqiy qoldiq' : 'Miqdor'} rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} suffix={moveFor?.unit} /></Form.Item>
          {kind === 'purchase' && <Form.Item name="unit_cost" label="1 birlik xarid narxi, so'm" extra="O'rtacha tannarx avtomatik qayta hisoblanadi"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>}
          <Form.Item name="note" label="Izoh"><Input placeholder="yetkazib beruvchi, faktura (ESF) raqami, sabab..." /></Form.Item>
        </Form>
      </Modal>

      <Modal open={!!moves} title="Ombor harakatlari" footer={null} onCancel={() => setMoves(null)} width={720}>
        <Table rowKey="id" size="small" dataSource={moves ?? []} pagination={{ pageSize: 15 }} columns={[
          { title: 'Vaqt', dataIndex: 'created_at', render: dateTime }, { title: 'Turi', dataIndex: 'kind', render: (v) => KIND[v] ?? v },
          { title: 'Miqdor', dataIndex: 'quantity', render: (v) => <span style={{ color: v < 0 ? 'red' : 'green' }}>{v > 0 ? '+' : ''}{v}</span> },
          { title: 'Narx', dataIndex: 'unit_cost', render: fmt }, { title: 'Chek', dataIndex: 'order_id' }, { title: 'Kim', dataIndex: 'username' }, { title: 'Izoh', dataIndex: 'note' },
        ]} />
      </Modal>
      <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>
        Sotuvda texnologik karta bo'yicha ingredientlar avtomatik hisobdan chiqariladi; oshxona boshlamagan taom bekor qilinsa omborga qaytadi.
        Qoldiq manfiyga tushsa ham savdo to'xtamaydi — bu kirim kiritilmaganini bildiradi.
      </Typography.Paragraph>
    </>
  );
}
