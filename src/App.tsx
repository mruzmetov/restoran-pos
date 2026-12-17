import { LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Dropdown, Menu, Spin, Tag, Tooltip } from 'antd';
import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import AuditPage from './admin/Audit';
import Dashboard from './admin/Dashboard';
import Devices from './admin/Devices';
import Inventory from './admin/Inventory';
import MenuAdmin from './admin/MenuAdmin';
import SettingsPage from './admin/Settings';
import TablesAdmin from './admin/TablesAdmin';
import UsersPage from './admin/Users';
import { useAuth, type User } from './auth';
import Customers from './pages/Customers';
import Floor from './pages/Floor';
import Kitchen from './pages/Kitchen';
import Login from './pages/Login';
import OrderPage from './pages/OrderPage';
import OrdersList from './pages/OrdersList';
import Profile from './pages/Profile';
import PublicMenu from './pages/PublicMenu';
import Reservations from './pages/Reservations';
import ShiftPage from './pages/Shift';
import { isOfflineLocal, useLocalStatus } from './local';
import { ThemeToggle } from './theme';
import { canPay, isManager, ROLE_LABEL } from './utils';

export const homeFor = (u: User) => (u.role === 'cook' ? '/kitchen' : '/floor');

function Shell({ children }: { children: ReactNode }) {
  const { user, logout, settings } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const r = user!.role;
  const local = useLocalStatus();
  const items = [
    r !== 'cook' && { key: '/floor', label: 'Zal' },
    r !== 'cook' && { key: '/orders', label: 'Cheklar' },
    r !== 'cook' && { key: '/reservations', label: 'Bron' },
    r !== 'cook' && { key: '/customers', label: 'Mijozlar' },
    r !== 'waiter' && { key: '/kitchen', label: 'Oshxona' },
    r !== 'waiter' && { key: '/bar', label: 'Bar' },
    canPay(r) && { key: '/shift', label: 'Smena' },
    isManager(r) && {
      key: 'admin', label: 'Boshqaruv', children: [
        { key: '/admin', label: 'Hisobotlar' },
        { key: '/admin/menu', label: 'Menyu, modifikator, texkarta' },
        { key: '/admin/inventory', label: 'Ombor (ingredientlar)' },
        { key: '/admin/tables', label: 'Zallar va stollar' },
        r === 'admin' && { key: '/admin/users', label: 'Xodimlar' },
        { key: '/admin/devices', label: 'Telefonlarni ulash (Wi-Fi)' },
        { key: '/admin/settings', label: 'Sozlamalar va Telegram' },
        { key: '/admin/audit', label: 'Audit jurnali' },
      ].filter(Boolean),
    },
  ].filter(Boolean) as any[];
  const selected = '/' + loc.pathname.split('/').filter(Boolean).slice(0, loc.pathname.startsWith('/admin') ? 2 : 1).join('/');
  return (
    <>
      <div className="app-header no-print">
        <span className="brand">{settings.restaurant_name || 'Restoran POS'}</span>
        <Menu mode="horizontal" selectedKeys={[selected]} items={items} onClick={(e) => nav(e.key)} />
        <LocalBadge onClick={isManager(r) ? () => nav('/admin/devices') : undefined} />
        <ThemeToggle />
        <Dropdown menu={{ items: [
          { key: 'p', icon: <UserOutlined />, label: 'Profil va parol', onClick: () => nav('/profile') },
          { key: 'l', icon: <LogoutOutlined />, label: 'Chiqish', danger: true, onClick: logout },
        ] }}>
          <Button type="text" className="user-btn" icon={<UserOutlined />}><span className="user-name">{user!.full_name || user!.username}</span> <Tag style={{ marginLeft: 6 }}>{ROLE_LABEL[r]}</Tag></Button>
        </Dropdown>
      </div>
      {settings.mirror_mode === '1' && local.mode === 'cloud' && (
        <Alert banner type="info" className="no-print" title="Bu bulut nusxasi: hisobotlar va tarixni ko'rish mumkin. Buyurtma va to'lovlar restorandagi lokal serverda (Wi-Fi) qilinadi." />
      )}
      {isOfflineLocal(local) && local.cloud_linked && (
        <Alert banner type="warning" className="no-print" title="Internet yo'q — tizim lokal rejimda ishlayapti. Hamma ma'lumot saqlanadi va internet qaytganda bulutga o'zi yuboriladi." />
      )}
      {local.mode === 'local' && local.online && !!local.fiscal_pending && canPay(r) && (
        <Alert banner type="warning" className="no-print" title={`Internet qaytdi: ${local.fiscal_pending} ta chek fiskallanmagan. Ularni fiskal kassada chiqarib, chekda belgilang.`}
          action={isManager(r) ? <Button size="small" onClick={() => nav('/admin/devices')}>Ko'rish</Button> : undefined} />
      )}
      <div className="page">{children}</div>
    </>
  );
}

/** Sarlavhadagi belgi: lokal server rejimi, internet va yuborilmagan o'zgarishlar. */
function LocalBadge({ onClick }: { onClick?: () => void }) {
  const s = useLocalStatus();
  if (s.mode !== 'local') return null;
  const color = !s.cloud_linked ? 'default' : s.online ? (s.pending ? 'gold' : 'green') : 'red';
  const text = !s.cloud_linked ? 'Lokal' : s.online ? (s.pending ? `Sinxron: ${s.pending}` : 'Lokal · onlayn') : 'Lokal · internet yo\'q';
  const tip = !s.cloud_linked ? 'Lokal server, bulut ulanmagan' : s.online ? 'Internet bor, ma\'lumotlar bulutga yuborilmoqda' : 'Internet yo\'q: hammasi shu yerda saqlanadi, keyin yuboriladi';
  return <Tooltip title={tip}><Tag className="local-badge" color={color} style={{ cursor: onClick ? 'pointer' : undefined, marginRight: 0 }} onClick={onClick}>{text}</Tag></Tooltip>;
}

function Guard({ roles, children }: { roles?: string[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return <Shell>{children}</Shell>;
}

const M = ['admin', 'manager'];
const C = ['admin', 'manager', 'cashier'];
const S = ['admin', 'manager', 'cashier', 'waiter'];
const K = ['admin', 'manager', 'cashier', 'cook'];

export default function App() {
  const { user, loading } = useAuth();
  if (window.location.pathname === '/m') return <PublicMenu />;
  if (loading) return <Spin size="large" style={{ display: 'block', marginTop: '30vh' }} />;
  return (
    <Routes>
 <Route path="/m" element={<PublicMenu />} />
      <Route path="/reservations" element={<Guard roles={S}><Reservations /></Guard>} />
      <Route path="/customers" element={<Guard roles={S}><Customers /></Guard>} />
      <Route path="/admin/inventory" element={<Guard roles={M}><Inventory /></Guard>} />
      <Route path="/login" element={user ? <Navigate to={homeFor(user)} replace /> : <Login />} />
      <Route path="/floor" element={<Guard roles={S}><Floor /></Guard>} />
      <Route path="/order/:id" element={<Guard roles={S}><OrderPage /></Guard>} />
      <Route path="/orders" element={<Guard roles={S}><OrdersList /></Guard>} />
      <Route path="/kitchen" element={<Guard roles={K}><Kitchen station="kitchen" /></Guard>} />
      <Route path="/bar" element={<Guard roles={K}><Kitchen station="bar" /></Guard>} />
      <Route path="/shift" element={<Guard roles={C}><ShiftPage /></Guard>} />
      <Route path="/profile" element={<Guard><Profile /></Guard>} />
      <Route path="/admin" element={<Guard roles={M}><Dashboard /></Guard>} />
      <Route path="/admin/menu" element={<Guard roles={M}><MenuAdmin /></Guard>} />
      <Route path="/admin/tables" element={<Guard roles={M}><TablesAdmin /></Guard>} />
      <Route path="/admin/users" element={<Guard roles={['admin']}><UsersPage /></Guard>} />
      <Route path="/admin/devices" element={<Guard roles={M}><Devices /></Guard>} />
      <Route path="/admin/settings" element={<Guard roles={M}><SettingsPage /></Guard>} />
      <Route path="/admin/audit" element={<Guard roles={M}><AuditPage /></Guard>} />
      <Route path="*" element={<Navigate to={user ? homeFor(user) : '/login'} replace />} />
    </Routes>
  );
}
