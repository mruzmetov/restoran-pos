import { CheckOutlined, SoundOutlined } from '@ant-design/icons';
import { App, Button, Card, Empty, Flex, Switch, Tag, Typography } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useLive } from '../local';
import { ITEM_STATUS, minutesAgo, time, TYPE_LABEL } from '../utils';

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + 0.25);
  } catch { /* brauzer ovozni bloklagan */ }
}

/** Oshxona/bar ekrani (KDS). Taomga bosish: yangi → tayyorlanmoqda → tayyor. */
export default function Kitchen({ station }: { station: 'kitchen' | 'bar' }) {
  const [groups, setGroups] = useState<any[] | null>(null);
  const [sound, setSound] = useState(true);
  const [, tick] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  const { message } = App.useApp();

  const load = useCallback(() => api(`/kitchen?station=${station}`).then((g: any[]) => {
    const keys = new Set(g.map((x) => x.key));
    if (seen.current && sound && g.some((x) => !seen.current!.has(x.key))) beep();
    seen.current = keys;
    setGroups(g);
  }).catch((e) => message.error(e.message)), [station, sound, message]);

  useEffect(() => { seen.current = null; load(); const t = setInterval(load, 5000); const t2 = setInterval(() => tick((x) => x + 1), 30000); return () => { clearInterval(t); clearInterval(t2); }; }, [load]);
  useLive(load);

  const setStatus = async (ids: number[], status: string) => {
    try { await api('/kitchen/status', { body: { ids, status } }); load(); } catch (e: any) { message.error(e.message); }
  };
  const next = (s: string) => (s === 'new' ? 'cooking' : s === 'cooking' ? 'ready' : null);

  const active = (groups ?? []).filter((g) => g.items.some((i: any) => i.status !== 'ready'));
  const done = (groups ?? []).filter((g) => g.items.every((i: any) => i.status === 'ready'));

  return (
    <>
      <Flex justify="space-between" align="center" style={{ marginBottom: 12 }}>
        <Typography.Title level={3} style={{ margin: 0 }}>{station === 'bar' ? 'Bar' : 'Oshxona'} · {active.length} ta buyurtma</Typography.Title>
        <span><SoundOutlined /> Ovoz <Switch checked={sound} onChange={setSound} /></span>
      </Flex>
      {groups && !active.length && <Empty description="Hozircha yangi buyurtma yo'q" />}
      <div className="kds-grid">
        {active.map((g) => {
          const mins = minutesAgo(g.created_at);
          return (
            <Card key={g.key} size="small" className={`kds-card ${mins >= 20 ? 'late' : ''}`}
              title={<Flex justify="space-between"><span>#{g.order_id} · {g.table ?? TYPE_LABEL[g.type]}</span><Tag color={mins >= 20 ? 'red' : mins >= 10 ? 'orange' : 'default'}>{mins} daq</Tag></Flex>}
              extra={null}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>{g.waiter} · {time(g.created_at)}{g.batch > 1 ? ` · ${g.batch}-yuborish` : ''}</div>
              {g.note && <div style={{ color: '#d46b08' }}>✎ {g.note}</div>}
              {g.items.map((i: any) => (
                <div key={i.id} className="item" onClick={() => { const n = next(i.status); if (n) setStatus([i.id], n); }}>
                  <span className="q">{i.quantity}{i.sold_by_weight ? 'kg' : '×'}</span>
                  <span style={{ flex: 1, textDecoration: i.status === 'ready' ? 'line-through' : undefined }}>
                    {i.name}{i.modifiers && <div style={{ color: '#2f80ed', fontSize: 14, fontWeight: 600 }}>{i.modifiers}</div>}{i.note && <div style={{ color: '#d46b08', fontSize: 13 }}>✎ {i.note}</div>}
                  </span>
                  <Tag color={ITEM_STATUS[i.status].color}>{ITEM_STATUS[i.status].label}</Tag>
                </div>
              ))}
              <Button type="primary" block icon={<CheckOutlined />} style={{ marginTop: 8 }}
                onClick={() => setStatus(g.items.filter((i: any) => i.status !== 'ready').map((i: any) => i.id), 'ready')}>Hammasi tayyor</Button>
            </Card>
          );
        })}
      </div>
      {done.length > 0 && (
        <>
          <Typography.Title level={5} style={{ marginTop: 24 }}>Tayyor, ofitsiant kutilmoqda (so'nggi 30 daqiqa)</Typography.Title>
          <Flex gap={8} wrap>
            {done.map((g) => (
              <Tag key={g.key} color="green" style={{ padding: '4px 8px', fontSize: 14, cursor: 'pointer' }} onClick={() => setStatus(g.items.map((i: any) => i.id), 'cooking')}>
                #{g.order_id} {g.table ?? TYPE_LABEL[g.type]} · {g.items.length} ta
              </Tag>
            ))}
          </Flex>
          <Typography.Text type="secondary">Xato bilan "tayyor" qilingan bo'lsa, tegini bosing — qayta tayyorlanmoqda holatiga qaytadi.</Typography.Text>
        </>
      )}
    </>
  );
}
