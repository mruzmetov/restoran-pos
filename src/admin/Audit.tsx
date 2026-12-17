import { Button, Table } from 'antd';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { dateTime } from '../utils';

const LABEL: Record<string, string> = {
  'auth.login': 'Kirish', 'auth.logout': 'Chiqish', 'order.open': 'Chek ochildi', 'order.pay': "To'lov", 'order.cancel': 'Chek bekor', 'order.item_cancel': 'Taom bekor',
  'order.discount': 'Chegirma', 'order.update': 'Chek tahriri', 'shift.open': 'Smena ochildi', 'shift.close': 'Smena yopildi', 'shift.cash': 'Kassa kirim/chiqim',
  'product.create': 'Taom qo\'shildi', 'product.update': 'Taom tahriri', 'product.delete': "Taom o'chirildi", 'user.create': 'Xodim qo\'shildi', 'user.update': 'Xodim tahriri', 'settings.update': 'Sozlamalar',
};

export default function AuditPage() {
  const [rows, setRows] = useState<any[]>([]);
  const more = (before?: number) => api(`/audit?limit=100${before ? `&before=${before}` : ''}`).then((r) => setRows((x) => (before ? [...x, ...r] : r)));
  useEffect(() => { more(); }, []);
  return (
    <>
      <Table rowKey="id" size="small" dataSource={rows} pagination={false} columns={[
        { title: 'Vaqt', dataIndex: 'created_at', render: dateTime, width: 150 },
        { title: 'Kim', render: (_, r) => r.full_name || r.username || '—' },
        { title: 'Amal', dataIndex: 'action', render: (v) => LABEL[v] ?? v },
        { title: 'Obyekt', render: (_, r) => r.entity ? `${r.entity} #${r.entity_id ?? ''}` : '' },
        { title: 'Tafsilot', dataIndex: 'details', render: (v) => <code style={{ fontSize: 11 }}>{v === '{}' ? '' : v.slice(0, 160)}</code> },
        { title: 'IP', dataIndex: 'ip' },
      ]} />
      {rows.length > 0 && <Button style={{ marginTop: 12 }} onClick={() => more(rows[rows.length - 1].id)}>Yana yuklash</Button>}
    </>
  );
}
