import { Empty, Segmented, Spin, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { fmt } from '../utils';

/** Mijozlar uchun QR-menyu (kirishsiz): stolga yopishtirilgan QR-kod shu sahifani ochadi. */
export default function PublicMenu() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [cat, setCat] = useState<number | null>(null);
  useEffect(() => {
    fetch('/api/public/menu').then(async (r) => { const j: any = await r.json(); if (!r.ok) throw new Error(j.detail); setData(j); setCat(j.categories[0]?.id ?? null); })
      .catch((e) => setErr(e.message || 'Menyu ochilmadi'));
  }, []);
  if (err) return <div className="qr-menu"><Empty description={err} /></div>;
  if (!data) return <Spin size="large" style={{ display: 'block', marginTop: '30vh' }} />;
  const c = data.categories.find((x: any) => x.id === cat) ?? data.categories[0];
  return (
    <div className="qr-menu">
      <Typography.Title level={3} style={{ marginBottom: 0 }}>{data.restaurant.name}</Typography.Title>
      <Typography.Text type="secondary">{data.restaurant.address} {data.restaurant.phone}</Typography.Text>
      <div className="cat-scroll" style={{ marginTop: 12 }}>
        <Segmented value={c?.id} onChange={(v) => setCat(v as number)} options={data.categories.map((x: any) => ({ value: x.id, label: x.name }))} />
      </div>
      {c?.products.map((p: any) => (
        <div key={p.id} className="dish" style={{ opacity: p.available ? 1 : 0.45 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 16 }}>{p.name} {!p.available && <Tag>tugagan</Tag>}</div>
            {p.description && <div style={{ color: 'var(--muted)', fontSize: 13 }}>{p.description}</div>}
            {p.options.map((o: any) => <div key={o.name} style={{ fontSize: 12, color: 'var(--muted)' }}>{o.name}: {o.items.map((i: any) => i.price ? `${i.name} +${fmt(i.price)}` : i.name).join(', ')}</div>)}
            <div style={{ color: 'var(--price)', fontWeight: 700, marginTop: 4 }}>{fmt(p.price)} so'm{p.sold_by_weight ? ' / kg' : ''}</div>
          </div>
          {p.image_url && <img src={p.image_url} alt="" loading="lazy" />}
        </div>
      ))}
      {data.restaurant.service_percent > 0 && <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>Zalda xizmat haqi: {data.restaurant.service_percent}%</Typography.Paragraph>}
    </div>
  );
}
