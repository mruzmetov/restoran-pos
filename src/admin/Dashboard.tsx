import { DownloadOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, DatePicker, Flex, Row, Statistic, Table, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, tokens } from '../api';
import { fmt, PAY_LABEL, sum } from '../utils';

const COLORS = ['#1f6f43', '#2f80ed', '#f2994a', '#9b51e0', '#eb5757'];
const presets = [
  { label: 'Bugun', value: [dayjs(), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Kecha', value: [dayjs().add(-1, 'd'), dayjs().add(-1, 'd')] as [Dayjs, Dayjs] },
  { label: '7 kun', value: [dayjs().add(-6, 'd'), dayjs()] as [Dayjs, Dayjs] },
  { label: '30 kun', value: [dayjs().add(-29, 'd'), dayjs()] as [Dayjs, Dayjs] },
  { label: 'Shu oy', value: [dayjs().startOf('month'), dayjs()] as [Dayjs, Dayjs] },
];

export default function Dashboard() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs().add(-6, 'd'), dayjs()]);
  const [d, setD] = useState<any>({});
  const { message } = App.useApp();
  const q = `from=${range[0].format('YYYY-MM-DD')}&to=${range[1].format('YYYY-MM-DD')}`;
  useEffect(() => {
    const names = ['summary', 'daily', 'hourly', 'top-products', 'payment-methods', 'waiters', 'categories', 'low-stock', 'food-cost', 'ingredients', 'fiscal-missing', 'customers'];
    Promise.all(names.map((n) => api(`/reports/${n}?${q}`))).then((r) => setD(Object.fromEntries(names.map((n, i) => [n, r[i]])))).catch((e) => message.error(e.message));
  }, [q, message]);

  const download = async () => {
    const r = await fetch(`/api/reports/export.csv?${q}`, { headers: { authorization: `Bearer ${tokens.get()?.access}` } });
    if (!r.ok) return message.error('Yuklab bo\'lmadi');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = `cheklar_${range[0].format('YYYY-MM-DD')}_${range[1].format('YYYY-MM-DD')}.csv`;
    a.click();
  };

  const s = d.summary ?? {};
  return (
    <>
      <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
        <DatePicker.RangePicker value={range} onChange={(v) => v && setRange(v as any)} presets={presets} allowClear={false} />
        <Button icon={<DownloadOutlined />} onClick={download}>Excel (CSV)</Button>
      </Flex>
      <Row gutter={[12, 12]}>
        {[
          ['Tushum', sum(s.revenue)], ['Cheklar', s.orders], ["O'rtacha chek", sum(s.average_check)], ['Mehmonlar', s.guests],
          ['Chegirmalar', sum(s.discounts)], ['Xizmat haqi', sum(s.service)], ['Yalpi foyda (QQSsiz − tannarx)', sum(s.gross_margin)], ['Bekor qilingan', `${s.canceled_count ?? 0} ta · ${sum(s.canceled_total)}`],
          ['Food cost', `${s.food_cost_percent ?? 0}%`], ['Mijozli cheklar', `${d.customers?.share ?? 0}% · ${d.customers?.customers ?? 0} mijoz`],
          ['Bonus: yig\'ildi / sarflandi', `${fmt(d.customers?.bonus_earned)} / ${fmt(d.customers?.bonus_spent)}`], ['Fiskal chek berilmagan', `${(d['fiscal-missing'] ?? []).length} ta`],
        ].map(([t, v]) => <Col key={t as string} xs={12} md={6}><Card size="small"><Statistic title={t} value={v as any} /></Card></Col>)}
      </Row>
      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} lg={14}>
          <Card size="small" title="Kunlik tushum">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={d.daily ?? []}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="day" tickFormatter={(v) => v.slice(5)} /><YAxis tickFormatter={(v) => `${Math.round(v / 1000)}k`} width={50} />
                <Tooltip formatter={(v: any) => sum(v)} /><Bar dataKey="revenue" name="Tushum" fill="#1f6f43" radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title="Soatlar bo'yicha (cheklar soni)">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={(d.hourly ?? []).filter((h: any) => h.hour >= 7 || h.orders)}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="hour" /><YAxis allowDecimals={false} width={30} />
                <Tooltip formatter={(v: any, n: any) => (n === 'Tushum' ? sum(v) : v)} /><Bar dataKey="orders" name="Cheklar" fill="#2f80ed" radius={[4, 4, 0, 0]} /></BarChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card size="small" title="To'lov usullari">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart><Pie data={d['payment-methods'] ?? []} dataKey="revenue" nameKey="method" outerRadius={80} label={(e: any) => PAY_LABEL[e.method] ?? e.method}>
                {(d['payment-methods'] ?? []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
                <Tooltip formatter={(v: any) => sum(v)} /></PieChart>
            </ResponsiveContainer>
          </Card>
        </Col>
        <Col xs={24} lg={16}>
          <Card size="small" title="Kategoriyalar">
            <Table size="small" rowKey="name" pagination={false} dataSource={d.categories ?? []} columns={[
              { title: 'Kategoriya', dataIndex: 'name' }, { title: 'Soni', dataIndex: 'quantity', align: 'right' }, { title: 'Tushum', dataIndex: 'revenue', align: 'right', render: sum },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Eng ko'p sotilgan taomlar">
            <Table size="small" rowKey="product_id" pagination={false} dataSource={d['top-products'] ?? []} columns={[
              { title: 'Taom', dataIndex: 'name' }, { title: 'Soni', dataIndex: 'quantity', align: 'right' },
              { title: 'Tushum', dataIndex: 'revenue', align: 'right', render: sum },
              { title: 'Marja', align: 'right', render: (_: any, r: any) => r.revenue ? `${Math.round(((r.revenue - r.cost) / r.revenue) * 100)}%` : '' },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title="Ofitsiantlar">
            <Table size="small" rowKey="id" pagination={false} dataSource={d.waiters ?? []} columns={[
              { title: 'Ofitsiant', dataIndex: 'name' }, { title: 'Cheklar', dataIndex: 'orders', align: 'right' }, { title: 'Mehmon', dataIndex: 'guests', align: 'right' },
              { title: "O'rtacha", dataIndex: 'average_check', align: 'right', render: fmt }, { title: 'Tushum', dataIndex: 'revenue', align: 'right', render: sum },
              { title: 'Xizmat', dataIndex: 'service', align: 'right', render: fmt },
            ]} />
          </Card>
          {(d['low-stock'] ?? []).length > 0 && (
            <Card size="small" title="Zaxira kam qolgan" style={{ marginTop: 12 }}>
              {d['low-stock'].map((p: any) => <Tag key={p.id} color={p.stock <= 0 ? 'red' : 'orange'} style={{ marginBottom: 6 }}>{p.name}: {p.stock}{p.sold_by_weight ? ' kg' : ''}</Tag>)}
            </Card>
          )}
          {(d.ingredients ?? []).length > 0 && (
            <Card size="small" title="Ombor: kam qolgan / manfiy ingredientlar" style={{ marginTop: 12 }}>
              {d.ingredients.map((p: any) => <Tag key={p.id} color={p.negative ? 'red' : 'orange'} style={{ marginBottom: 6 }}>{p.name}: {p.stock} {p.unit}</Tag>)}
            </Card>
          )}
        </Col>
        <Col xs={24} lg={14}>
          <Card size="small" title="Food cost: taom tannarxi va marja (texnologik karta bo'yicha)">
            <Table size="small" rowKey="id" pagination={{ pageSize: 10 }} dataSource={(d['food-cost'] ?? []).filter((r: any) => r.sold > 0 || r.has_recipe)} columns={[
              { title: 'Taom', dataIndex: 'name', render: (v: string, r: any) => <>{v} {!r.has_recipe && <Tag>kartasiz</Tag>}</> },
              { title: 'Narx', dataIndex: 'price', align: 'right', render: fmt }, { title: 'Tannarx', dataIndex: 'cost', align: 'right', render: fmt },
              { title: 'Food cost', dataIndex: 'cost_percent', align: 'right', sorter: (a: any, b: any) => (a.cost_percent ?? 0) - (b.cost_percent ?? 0),
                render: (v: number | null) => v == null ? '—' : <Tag color={v > 40 ? 'red' : v > 30 ? 'orange' : 'green'}>{v}%</Tag> },
              { title: 'Sotildi', dataIndex: 'sold', align: 'right' }, { title: 'Tushum', dataIndex: 'revenue', align: 'right', render: fmt },
            ]} />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title="Fiskal chek berilmagan cheklar">
            <Table size="small" rowKey="id" pagination={{ pageSize: 8 }} dataSource={d['fiscal-missing'] ?? []} locale={{ emptyText: 'Hammasi fiskallangan' }} columns={[
              { title: 'Chek', dataIndex: 'id', render: (v: number) => <a href={`/order/${v}`}>#{v}</a> }, { title: 'Kassir', dataIndex: 'cashier' },
              { title: 'Summa', dataIndex: 'total', align: 'right', render: fmt }, { title: 'Holat', dataIndex: 'fiscal_status', render: (v: string) => <Tag color={v === 'error' ? 'red' : 'orange'}>{v === 'error' ? 'xato' : "yo'q"}</Tag> },
            ]} />
          </Card>
        </Col>
      </Row>
    </>
  );
}
