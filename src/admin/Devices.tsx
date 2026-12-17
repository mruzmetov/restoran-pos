// Telefonlarni ulash: lokal server manzillari, QR kodlar va bulut sinxronizatsiyasi holati.
import { CloudSyncOutlined, WifiOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Col, Descriptions, Empty, Flex, Row, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { refreshLocalStatus, useLocalStatus } from '../local';
import { dateTime } from '../utils';

export default function Devices() {
  const s = useLocalStatus();
  const { message } = App.useApp();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);

  if (s.mode === 'unknown') return null;
  if (s.mode !== 'local') {
    return (
      <Card title="Wi-Fi rejimi (internetsiz ishlash)">
        <Alert type="info" showIcon title="Siz hozir bulut versiyasidasiz."
          description={<>
            Internet uzilganda ham ishlash uchun restorandagi kompyuterda lokal serverni ishga tushiring
            (<b>start-local.bat</b>). Ofitsiantlar telefonda o'sha kompyuterning Wi-Fi manziliga kiradi,
            internet qaytganda hamma ma'lumot shu bulutga o'zi yuboriladi. Batafsil: <b>LOKAL-SERVER.md</b>.
          </>} />
      </Card>
    );
  }
  const sync = async () => {
    setBusy(true);
    try {
      await api('/local/sync-now', { method: 'POST' });
      message.success('Bulutga yuborildi');
    } catch (e: any) { message.error(e.message); }
    finally { setBusy(false); void refreshLocalStatus(); }
  };
  const urls = s.lan_urls ?? [];
  return (
    <Flex vertical gap={16}>
      <Card title={<><WifiOutlined /> Telefonlarni ulash</>}>
        <Typography.Paragraph>
          Telefon shu kompyuter bilan <b>bir xil Wi-Fi</b> tarmog'iga ulangan bo'lsin. Kamerani QR kodga tuting
          yoki brauzerga manzilni yozing. Internet shart emas.
        </Typography.Paragraph>
        {urls.length ? (
          <Row gutter={[24, 24]}>
            {urls.map((u) => (
              <Col key={u} xs={24} sm={12} md={8}>
                <Flex vertical align="center" gap={8} className="qr-box">
                  <img src={`/api/local/qr.svg?u=${encodeURIComponent(u)}`} alt={u} width={200} height={200} />
                  <Typography.Text copyable strong style={{ fontSize: 18 }}>{u}</Typography.Text>
                </Flex>
              </Col>
            ))}
          </Row>
        ) : <Empty description="Tarmoq topilmadi. Kompyuter Wi-Fi yoki kabel orqali routerga ulanganini tekshiring." />}
        <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
          Hozir real vaqtda ulangan qurilmalar: <b>{s.clients ?? 0}</b>. Telefon brauzerida "Bosh ekranga qo'shish" qilsangiz ilova kabi ochiladi.
        </Typography.Paragraph>
      </Card>
      <Card title={<><CloudSyncOutlined /> Bulut bilan sinxronizatsiya</>}
        extra={s.cloud_linked && <Button type="primary" loading={busy || s.syncing} disabled={!s.online} onClick={sync}>Hozir yuborish</Button>}>
        {!s.cloud_linked ? (
          <Alert type="warning" showIcon title="Bulut ulanmagan"
            description="local.config.json faylida cloud_url va sync_key ni to'ldiring va serverni qayta ishga tushiring. Shungacha hamma narsa faqat shu kompyuterda saqlanadi." />
        ) : (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Internet">{s.online ? <Tag color="green">bor</Tag> : <Tag color="red">yo'q — lokal rejim</Tag>}</Descriptions.Item>
            <Descriptions.Item label="Yuborilmagan o'zgarishlar">{s.pending ? <Tag color="orange">{s.pending} ta</Tag> : <Tag color="green">hammasi yuborilgan</Tag>}</Descriptions.Item>
            <Descriptions.Item label="Oxirgi sinxron">{s.last_sync_at ? dateTime(s.last_sync_at) : '—'}</Descriptions.Item>
            {s.last_error && <Descriptions.Item label="Xato"><Typography.Text type="danger">{s.last_error}</Typography.Text></Descriptions.Item>}
          </Descriptions>
        )}
      </Card>
      <Card title="Fiskal navbat">
        {s.fiscal_pending ? (
          <Alert type="warning" showIcon title={`${s.fiscal_pending} ta to'langan chek fiskallanmagan`}
            description="Internetsiz paytda yopilgan cheklar shu yerda to'planadi. Internet qaytgach har birini ochib, fiskal chekni chiqaring va belgilang."
            action={<Button onClick={() => nav('/admin')}>Ro'yxatni ochish</Button>} />
        ) : <Alert type="success" showIcon title="Hamma cheklar fiskallangan" />}
      </Card>
    </Flex>
  );
}
