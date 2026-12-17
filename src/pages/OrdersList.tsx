import { App, DatePicker, Flex, Segmented, Table, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { useLive } from '../local';
import { dateTime, payText, STATUS_LABEL, sum, TYPE_LABEL } from '../utils';

export default function OrdersList() {
  const [status, setStatus] = useState<string>('open');
  const [range, setRange] = useState<[Dayjs, Dayjs]>([dayjs(), dayjs()]);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();
  const { message } = App.useApp();
  const load = useCallback((quiet = false) => {
    if (!quiet) setLoading(true);
    const q = new URLSearchParams({ ...(status !== 'all' ? { status } : {}), from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD') });
    api(`/orders?${q}`).then(setRows).catch((e) => message.error(e.message)).finally(() => setLoading(false));
  }, [status, range, message]);
  useEffect(() => load(), [load]);
  useLive(() => load(true), (p) => p.includes('/orders'));
  const total = rows.filter((r) => r.status === 'paid').reduce((s, r) => s + r.total, 0);
  return (
    <>
      <Flex gap={12} wrap style={{ marginBottom: 12 }} align="center">
        <Segmented size="large" value={status} onChange={(v) => setStatus(v as string)} options={[{ value: 'open', label: 'Ochiq' }, { value: 'paid', label: "To'langan" }, { value: 'canceled', label: 'Bekor' }, { value: 'all', label: 'Hammasi' }]} />
        {status !== 'open' && <DatePicker.RangePicker value={range} onChange={(v) => v && setRange(v as any)} allowClear={false} />}
        {status === 'paid' && <b>Jami: {sum(total)}</b>}
      </Flex>
      <Table rowKey="id" loading={loading} dataSource={rows} size="middle" pagination={{ pageSize: 50 }}
        onRow={(r) => ({ onClick: () => nav(`/order/${r.id}`), style: { cursor: 'pointer' } })}
        columns={[
          { title: '#', dataIndex: 'id', width: 70 },
          { title: 'Turi / stol', render: (_, r) => r.table_name ? `${r.hall_name} · ${r.table_name}` : <>{TYPE_LABEL[r.type]} {r.customer_name}</> },
          { title: 'Ofitsiant', dataIndex: 'waiter_name' },
          { title: 'Ochilgan', dataIndex: 'created_at', render: dateTime },
          { title: 'Holat', dataIndex: 'status', render: (s, r) => <><Tag color={s === 'paid' ? 'green' : s === 'open' ? 'blue' : 'red'}>{STATUS_LABEL[s]}{s === 'paid' && payText(r) ? ` · ${payText(r)}` : ''}</Tag>{s === 'paid' && r.fiscal_status !== 'done' && r.total > 0 && <Tag color="orange">fiskal yo'q</Tag>}</> },
          { title: 'Summa', dataIndex: 'total', align: 'right', render: (v) => <b>{sum(v)}</b> },
        ]} />
    </>
  );
}
