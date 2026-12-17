import { createPortal } from 'react-dom';
import { useAuth } from '../auth';
import { dateTime, fmt, PAY_LABEL, TYPE_LABEL } from '../utils';

/** 80 mm chek (4.4). window.print() faqat shu blokni chop etadi (styles.css @media print). */
export default function Receipt({ order, precheck }: { order: any; precheck?: boolean }) {
  const { settings } = useAuth();
  if (!order) return null;
  const items = order.items.filter((i: any) => i.status !== 'canceled');
  return createPortal(
    <div id="receipt-print" className="receipt">
      <div className="c b">{settings.restaurant_name}</div>
      {settings.address && <div className="c">{settings.address}</div>}
      {settings.phone && <div className="c">{settings.phone}</div>}
      <hr />
      <div className="c b">{precheck ? 'HISOB (to\'lov uchun emas)' : `CHEK #${order.id}`}</div>
      <div className="r"><span>{TYPE_LABEL[order.type]}{order.table ? `: ${order.table.hall} · ${order.table.name}` : ''}</span><span>{order.guests} kishi</span></div>
      <div>Ofitsiant: {order.waiter?.name}</div>
      <div>{dateTime(order.paid_at || order.created_at)}</div>
      <hr />
      {items.map((i: any) => (
        <div key={i.id}>
          <div>{i.name}{i.modifiers ? ` (${i.modifiers})` : ''}</div>
          <div className="r"><span>&nbsp;&nbsp;{i.quantity}{i.sold_by_weight ? ' kg' : ''} × {fmt(i.price)}</span><span>{fmt(i.total)}</span></div>
        </div>
      ))}
      <hr />
      <div className="r"><span>Jami</span><span>{fmt(order.subtotal)}</span></div>
      {order.discount_amount > 0 && <div className="r"><span>Chegirma{order.discount_type === 'percent' ? ` ${order.discount}%` : ''}</span><span>−{fmt(order.discount_amount)}</span></div>}
      {order.service_amount > 0 && <div className="r"><span>Xizmat haqi {order.service_percent}%</span><span>{fmt(order.service_amount)}</span></div>}
      <div className="r b"><span>TO'LOV</span><span>{fmt(order.total)} so'm</span></div>
      {order.vat_amount > 0 && <div className="r"><span>shu jumladan QQS {order.vat_rate}%</span><span>{fmt(order.vat_amount)}</span></div>}
      {!precheck && order.payments?.length > 0 && (
        <>
          {order.payments.map((p: any, i: number) => <div key={i} className="r"><span>{PAY_LABEL[p.method] ?? p.method}</span><span>{fmt(p.amount)}</span></div>)}
          {order.cash_given > 0 && <><div className="r"><span>Naqd berildi</span><span>{fmt(order.cash_given)}</span></div><div className="r"><span>Qaytim</span><span>{fmt(order.change_amount)}</span></div></>}
        </>
      )}
      {order.customer && (
        <>
          <hr />
          <div>Mijoz: {order.customer.name || ''} ***{String(order.customer.phone).slice(-4)}</div>
          {!precheck && order.bonus_earned > 0 && <div className="r"><span>Bonus yig'ildi</span><span>+{fmt(order.bonus_earned)}</span></div>}
          <div className="r"><span>Bonus balansi</span><span>{fmt(order.customer.bonus_balance)}</span></div>
        </>
      )}
      <hr />
      <div className="c">{settings.receipt_footer}</div>
      {!precheck && (order.fiscal?.status === 'done'
        ? <div className="c" style={{ fontSize: 10, marginTop: 4 }}>Fiskal belgi: {order.fiscal.sign}{order.fiscal.url ? <><br />{order.fiscal.url}</> : null}</div>
        : <div className="c" style={{ fontSize: 10, marginTop: 4 }}>Fiskal chek onlayn NKM / fiskal modul orqali beriladi</div>)}
    </div>,
    document.body,
  );
}

export function printNow() { setTimeout(() => window.print(), 50); }
