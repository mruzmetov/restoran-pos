import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Divider, Drawer, Flex, Form, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { dateTime, fmt, STATION_LABEL, UNIT_LABEL } from '../utils';

export default function MenuAdmin() {
  const { message } = App.useApp();
  const [products, setProducts] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [filter, setFilter] = useState<{ cat?: number; q: string }>({ q: '' });
  const [edit, setEdit] = useState<any>(null);
  const [catEdit, setCatEdit] = useState<any>(null);
  const [stockFor, setStockFor] = useState<any>(null);
  const [moves, setMoves] = useState<any[] | null>(null);
  const [form] = Form.useForm();
  const [cform] = Form.useForm();
  const [sform] = Form.useForm();
  const [groups, setGroups] = useState<any[]>([]);
  const [ings, setIngs] = useState<any[]>([]);
  const [recipe, setRecipe] = useState<{ ingredient_id: number | null; quantity: number | null }[]>([]);
  const load = useCallback(() => {
    api('/products').then(setProducts); api('/categories').then(setCats);
    api('/modifier-groups').then(setGroups); api('/ingredients').then(setIngs);
  }, []);
  const openProduct = (r: any) => {
    form.resetFields(); form.setFieldsValue(r); setEdit(r); setRecipe([]);
    if (r.id) api(`/products/${r.id}/recipe`).then((x: any[]) => setRecipe(x.map((y) => ({ ingredient_id: y.ingredient_id, quantity: y.quantity }))));
  };
  const ingById = new Map(ings.map((i) => [i.id, i]));
  const recipeCost = recipe.reduce((a, r) => a + (r.ingredient_id && r.quantity ? (ingById.get(r.ingredient_id)?.cost ?? 0) * r.quantity : 0), 0);
  useEffect(load, [load]);
  const err = (e: any) => message.error(e.message);

  const saveProduct = async () => {
    const { modifier_group_ids, ...v } = await form.validateFields();
    try {
      let pid = edit.id;
      if (pid) await api(`/products/${pid}`, { method: 'PATCH', body: v });
      else pid = (await api('/products', { body: v })).id;
      await api(`/products/${pid}/modifier-groups`, { method: 'PUT', body: { group_ids: modifier_group_ids ?? [] } });
      const rows = recipe.filter((r) => r.ingredient_id && r.quantity && r.quantity > 0);
      if (rows.length || edit.recipe_count) await api(`/products/${pid}/recipe`, { method: 'PUT', body: { items: rows } });
      message.success('Saqlandi'); setEdit(null); load();
    } catch (e) { err(e); }
  };
  const saveCat = async () => {
    const v = await cform.validateFields();
    try {
      if (catEdit.id) await api(`/categories/${catEdit.id}`, { method: 'PATCH', body: v }); else await api('/categories', { body: v });
      setCatEdit(null); load();
    } catch (e) { err(e); }
  };
  const saveStock = async () => {
    const v = await sform.validateFields();
    try { await api(`/products/${stockFor.id}/stock`, { body: v }); setStockFor(null); load(); message.success('Zaxira yangilandi'); } catch (e) { err(e); }
  };
  const toggle = (p: any, field: string, value: boolean) => api(`/products/${p.id}`, { method: 'PATCH', body: { [field]: value } }).then(load).catch(err);

  const rows = products.filter((p) => (!filter.cat || p.category_id === filter.cat) && (!filter.q || p.name.toLowerCase().includes(filter.q.toLowerCase())));
  return (
    <>
    <Tabs items={[
      {
        key: 'p', label: `Taomlar (${products.length})`, children: (
          <>
            <Flex gap={8} wrap style={{ marginBottom: 12 }}>
              <Input.Search placeholder="Qidirish" allowClear style={{ width: 240 }} onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} />
              <Select allowClear placeholder="Kategoriya" style={{ width: 200 }} options={cats.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => setFilter((f) => ({ ...f, cat: v }))} />
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openProduct({ category_id: filter.cat, is_active: true })}>Yangi taom</Button>
            </Flex>
            <Table rowKey="id" size="small" dataSource={rows} pagination={{ pageSize: 50 }} columns={[
              { title: 'Nomi', dataIndex: 'name', render: (v, r) => <a onClick={() => openProduct(r)}>{v}</a> },
              { title: 'Kategoriya', dataIndex: 'category_name' },
              { title: 'Narx', dataIndex: 'price', align: 'right', render: (v, r) => `${fmt(v)}${r.sold_by_weight ? '/kg' : ''}` },
              { title: 'Tannarx', dataIndex: 'cost', align: 'right', render: (v, r) => r.recipe_cost != null ? <span title="texnologik kartadan">{fmt(r.recipe_cost)} <Tag color="green" style={{ marginInlineEnd: 0 }}>karta</Tag></span> : fmt(v) },
              { title: 'Food cost', align: 'right', render: (_, r) => { const c = r.recipe_cost ?? r.cost; if (!r.price || !c) return '—'; const p = Math.round((c / r.price) * 100); return <Tag color={p > 40 ? 'red' : p > 30 ? 'orange' : 'green'}>{p}%</Tag>; } },
              { title: 'MXIK', dataIndex: 'mxik_code', render: (v) => v ? <span style={{ fontSize: 12 }}>{v}</span> : <Tag color="orange">yo'q</Tag> },
              { title: "Bo'lim", dataIndex: 'effective_station', render: (v) => STATION_LABEL[v] },
              { title: 'Zaxira', render: (_, r) => r.track_stock ? <a onClick={() => { sform.resetFields(); sform.setFieldsValue({ kind: 'purchase' }); setStockFor(r); }}><Tag color={r.stock <= r.low_stock ? 'red' : 'green'}>{r.stock}{r.sold_by_weight ? ' kg' : ''}</Tag></a> : <span style={{ color: 'var(--muted)' }}>—</span> },
              { title: 'Sotuvda', render: (_, r) => <Switch size="small" checked={r.is_active} onChange={(v) => toggle(r, 'is_active', v)} /> },
            ]} />
          </>
        ),
      },
      {
        key: 'c', label: `Kategoriyalar (${cats.length})`, children: (
          <>
            <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 12 }} onClick={() => { cform.resetFields(); cform.setFieldsValue({ station: 'kitchen', sort: cats.length + 1 }); setCatEdit({}); }}>Yangi kategoriya</Button>
            <Table rowKey="id" size="small" dataSource={cats} pagination={false} columns={[
              { title: 'Tartib', dataIndex: 'sort', width: 80 },
              { title: 'Nomi', dataIndex: 'name', render: (v, r) => <a onClick={() => { cform.setFieldsValue(r); setCatEdit(r); }}>{v}</a> },
              { title: "Qaysi ekranga boradi", dataIndex: 'station', render: (v) => STATION_LABEL[v] },
              { title: 'Faol', dataIndex: 'is_active', render: (v, r) => <Switch size="small" checked={v} onChange={(x) => api(`/categories/${r.id}`, { method: 'PATCH', body: { is_active: x } }).then(load)} /> },
              { title: '', render: (_, r) => <Popconfirm title="O'chirilsinmi? Taomlar kategoriyasiz qoladi." onConfirm={() => api(`/categories/${r.id}`, { method: 'DELETE' }).then(load).catch(err)}><a style={{ color: 'red' }}>o'chirish</a></Popconfirm> },
            ]} />
          </>
        ),
      },
      { key: 'm', label: `Modifikatorlar (${groups.length})`, children: <ModifierGroups groups={groups} reload={load} /> },
    ]} />

    <Drawer open={!!edit} title={edit?.id ? edit.name : 'Yangi taom'} size={460} onClose={() => setEdit(null)}
      extra={<Space>{edit?.id && <Popconfirm title="O'chirilsinmi? Sotilgan bo'lsa faqat faolsizlantiriladi." onConfirm={() => api(`/products/${edit.id}`, { method: 'DELETE' }).then(() => { setEdit(null); load(); }).catch(err)}><Button danger>O'chirish</Button></Popconfirm>}<Button type="primary" onClick={saveProduct}>Saqlash</Button></Space>}>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="Nomi" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="category_id" label="Kategoriya"><Select allowClear options={cats.map((c) => ({ value: c.id, label: c.name }))} /></Form.Item>
        <Flex gap={12}>
          <Form.Item name="price" label="Narx, so'm" rules={[{ required: true }]} style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="cost" label="Tannarx, so'm" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
        </Flex>
        <Form.Item name="station" label="Bo'lim (bo'sh = kategoriyadagidek)"><Select allowClear options={Object.entries(STATION_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>
        <Flex gap={24}>
          <Form.Item name="sold_by_weight" label="Vazn bo'yicha (kg)" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="track_stock" label="Zaxira hisobi" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="is_active" label="Sotuvda" valuePropName="checked"><Switch /></Form.Item>
        </Flex>
        <Form.Item noStyle shouldUpdate>{() => form.getFieldValue('track_stock') && (
          <Flex gap={12}>
            {!edit?.id && <Form.Item name="stock" label="Boshlang'ich qoldiq" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>}
            <Form.Item name="low_stock" label="Ogohlantirish chegarasi" style={{ flex: 1 }}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          </Flex>
        )}</Form.Item>
        <Form.Item name="modifier_group_ids" label="Modifikatorlar (garnir, o'lcham, qo'shimcha)">
          <Select mode="multiple" allowClear options={groups.map((g) => ({ value: g.id, label: `${g.name} (${g.modifiers.length})` }))} />
        </Form.Item>
        <Flex gap={12}>
          <Form.Item name="mxik_code" label="MXIK (IKPU) kodi" style={{ flex: 2 }} extra={<a href="https://tasnif.soliq.uz" target="_blank" rel="noreferrer">tasnif.soliq.uz</a>}><Input maxLength={17} inputMode="numeric" placeholder="17 raqam" /></Form.Item>
          <Form.Item name="package_code" label="O'lchov / qadoq kodi" style={{ flex: 1 }}><Input /></Form.Item>
        </Flex>
        <Divider titlePlacement="start" style={{ margin: '4px 0 12px' }}>Texnologik karta (1 {form.getFieldValue('sold_by_weight') ? 'kg' : 'porsiya'} uchun)</Divider>
        {recipe.map((r, i) => (
          <Flex key={i} gap={8} style={{ marginBottom: 8 }} align="center">
            <Select style={{ flex: 1 }} showSearch optionFilterProp="label" placeholder="Ingredient" value={r.ingredient_id}
              onChange={(v) => setRecipe((x) => x.map((y, j) => (j === i ? { ...y, ingredient_id: v } : y)))}
              options={ings.map((g) => ({ value: g.id, label: `${g.name} (${UNIT_LABEL[g.unit]})` }))} />
            <InputNumber style={{ width: 120 }} min={0} step={0.01} value={r.quantity} placeholder="miqdor"
              suffix={r.ingredient_id ? ingById.get(r.ingredient_id)?.unit : ''} onChange={(v) => setRecipe((x) => x.map((y, j) => (j === i ? { ...y, quantity: v } : y)))} />
            <span style={{ width: 70, textAlign: 'right', fontSize: 12 }}>{r.ingredient_id && r.quantity ? fmt((ingById.get(r.ingredient_id)?.cost ?? 0) * r.quantity) : ''}</span>
            <Button type="text" icon={<DeleteOutlined />} onClick={() => setRecipe((x) => x.filter((_, j) => j !== i))} />
          </Flex>
        ))}
        <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
          <Button size="small" icon={<PlusOutlined />} onClick={() => setRecipe((x) => [...x, { ingredient_id: null, quantity: null }])} disabled={!ings.length}>Ingredient</Button>
          {recipe.length > 0 && <span>Tannarx: <b>{fmt(recipeCost)}</b>{form.getFieldValue('price') ? ` · ${Math.round((recipeCost / form.getFieldValue('price')) * 100)}%` : ''}</span>}
        </Flex>
        {!ings.length && <Alert type="info" showIcon style={{ marginBottom: 12 }} title="Avval Ombor bo'limida ingredientlar qo'shing." />}
        <Form.Item name="barcode" label="Shtrix-kod"><Input /></Form.Item>
        <Form.Item name="description" label="Tavsif"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="image_url" label="Rasm manzili (https://...)"><Input /></Form.Item>
        <Form.Item name="sort" label="Tartib raqami"><InputNumber style={{ width: '100%' }} /></Form.Item>
      </Form>
    </Drawer>

    <Modal open={!!catEdit} title={catEdit?.id ? 'Kategoriya' : 'Yangi kategoriya'} onOk={saveCat} onCancel={() => setCatEdit(null)} okText="Saqlash" cancelText="Bekor">
      <Form form={cform} layout="vertical">
        <Form.Item name="name" label="Nomi" rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="station" label="Buyurtma qaysi ekranga boradi"><Segmented options={Object.entries(STATION_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>
        <Form.Item name="sort" label="Tartib"><InputNumber /></Form.Item>
      </Form>
    </Modal>

    <Modal open={!!stockFor} title={`Zaxira: ${stockFor?.name} (hozir ${stockFor?.stock})`} onOk={saveStock} onCancel={() => setStockFor(null)} okText="Saqlash" cancelText="Bekor"
      footer={(orig) => <Flex justify="space-between"><Button onClick={() => api(`/products/${stockFor.id}/movements`).then(setMoves)}>Harakatlar tarixi</Button><Space>{orig}</Space></Flex>}>
      <Form form={sform} layout="vertical">
        <Form.Item name="kind" label="Harakat"><Segmented options={[{ value: 'purchase', label: 'Kirim' }, { value: 'write_off', label: 'Hisobdan chiqarish' }, { value: 'adjustment', label: 'Tuzatish (±)' }]} /></Form.Item>
        <Form.Item name="quantity" label="Miqdor" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="note" label="Izoh"><Input placeholder="yetkazib beruvchi, sabab..." /></Form.Item>
      </Form>
    </Modal>

    <Modal open={!!moves} title="Zaxira harakatlari" footer={null} onCancel={() => setMoves(null)} width={640}>
      <Table rowKey="id" size="small" dataSource={moves ?? []} pagination={{ pageSize: 15 }} columns={[
        { title: 'Vaqt', dataIndex: 'created_at', render: dateTime }, { title: 'Turi', dataIndex: 'kind' },
        { title: 'Miqdor', dataIndex: 'quantity', render: (v) => <span style={{ color: v < 0 ? 'red' : 'green' }}>{v > 0 ? '+' : ''}{v}</span> },
        { title: 'Chek', dataIndex: 'order_id' }, { title: 'Kim', dataIndex: 'username' }, { title: 'Izoh', dataIndex: 'note' },
      ]} />
    </Modal>
    </>
  );
}


function ModifierGroups({ groups, reload }: { groups: any[]; reload: () => void }) {
  const { message } = App.useApp();
  const [edit, setEdit] = useState<any>(null);
  const [form] = Form.useForm();
  const err = (e: any) => message.error(e.message);
  const save = async () => {
    const v = await form.validateFields();
    try {
      if (edit.id) await api(`/modifier-groups/${edit.id}`, { method: 'PATCH', body: v });
      else await api('/modifier-groups', { body: v });
      setEdit(null); reload();
    } catch (e) { err(e); }
  };
  const addMod = (g: any) => {
    let name = ''; let price = 0;
    Modal.confirm({
      title: `${g.name}: yangi variant`, okText: "Qo'shish", cancelText: 'Bekor',
      content: <Flex vertical gap={8}><Input placeholder="Nomi (masalan: Kartoshka fri)" onChange={(e) => (name = e.target.value)} /><InputNumber style={{ width: '100%' }} min={0} placeholder="Qo'shimcha narx, so'm" onChange={(v) => (price = Number(v) || 0)} /></Flex>,
      onOk: () => api(`/modifier-groups/${g.id}/modifiers`, { body: { name, price } }).then(reload).catch((e) => { err(e); throw e; }),
    });
  };
  return (
    <>
      <Typography.Paragraph type="secondary">Masalan: "Garnir" (majburiy, 1 ta) — Guruch, Kartoshka fri +5 000; "Qo'shimcha" (ixtiyoriy, 3 tagacha) — Pishloq +4 000. Guruhni taomga Taomlar bo'limida biriktiring.</Typography.Paragraph>
      <Button type="primary" icon={<PlusOutlined />} style={{ marginBottom: 12 }} onClick={() => { form.resetFields(); form.setFieldsValue({ min_select: 0, max_select: 1 }); setEdit({}); }}>Yangi guruh</Button>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {groups.map((g) => (
          <Card key={g.id} size="small" title={<a onClick={() => { form.setFieldsValue(g); setEdit(g); }}>{g.name}</a>}
            extra={<Space><Tag>{g.min_select ? `majburiy ${g.min_select}` : 'ixtiyoriy'} · max {g.max_select}</Tag>
              <Popconfirm title="Guruh o'chirilsinmi?" onConfirm={() => api(`/modifier-groups/${g.id}`, { method: 'DELETE' }).then(reload).catch(err)}><a style={{ color: 'red' }}><DeleteOutlined /></a></Popconfirm></Space>}>
            {g.modifiers.map((m: any) => (
              <Flex key={m.id} justify="space-between" align="center" style={{ padding: '4px 0' }}>
                <span style={{ opacity: m.is_active ? 1 : 0.4 }}>{m.name}</span>
                <Space>
                  <span>{m.price ? `+${fmt(m.price)}` : '—'}</span>
                  <Switch size="small" checked={m.is_active} onChange={(x) => api(`/modifiers/${m.id}`, { method: 'PATCH', body: { is_active: x } }).then(reload)} />
                  <Popconfirm title="O'chirilsinmi?" onConfirm={() => api(`/modifiers/${m.id}`, { method: 'DELETE' }).then(reload)}><a><DeleteOutlined /></a></Popconfirm>
                </Space>
              </Flex>
            ))}
            <Button size="small" type="dashed" block icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => addMod(g)}>Variant</Button>
          </Card>
        ))}
      </div>
      <Modal open={!!edit} title={edit?.id ? edit.name : 'Yangi modifikator guruhi'} onOk={save} onCancel={() => setEdit(null)} okText="Saqlash" cancelText="Bekor">
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Nomi" rules={[{ required: true }]}><Input placeholder="Garnir" /></Form.Item>
          <Flex gap={12}>
            <Form.Item name="min_select" label="Kamida tanlash (0 = ixtiyoriy)" style={{ flex: 1 }}><InputNumber min={0} max={20} style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="max_select" label="Ko'pi bilan" style={{ flex: 1 }}><InputNumber min={1} max={20} style={{ width: '100%' }} /></Form.Item>
          </Flex>
        </Form>
      </Modal>
    </>
  );
}
