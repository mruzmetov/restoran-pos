import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { Button, ConfigProvider, theme as antdTheme, Tooltip } from 'antd';
import uzUZ from 'antd/locale/uz_UZ';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Mode = 'light' | 'dark';
const KEY = 'pos.theme';
const ThemeCtx = createContext<{ mode: Mode; toggle: () => void }>({ mode: 'light', toggle: () => {} });

/** Standart — yorug' rejim. Tanlov shu qurilmada (localStorage) saqlanadi. */
export function readMode(): Mode {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(readMode);
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#1a201d' : '#1f6f43');
    try { localStorage.setItem(KEY, mode); } catch { /* maxfiy rejim */ }
  }, [mode]);
  const dark = mode === 'dark';
  return (
    <ThemeCtx.Provider value={{ mode, toggle: () => setMode((m) => (m === 'dark' ? 'light' : 'dark')) }}>
      <ConfigProvider locale={uzUZ} theme={{
        algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: { colorPrimary: dark ? '#2e9a5e' : '#1f6f43', borderRadius: 8, fontSize: 15, ...(dark ? { colorBgLayout: '#0f1412', colorBgContainer: '#1a201d' } : {}) },
      }}>
        {children}
      </ConfigProvider>
    </ThemeCtx.Provider>
  );
}

export const useTheme = () => useContext(ThemeCtx);

export function ThemeToggle() {
  const { mode, toggle } = useTheme();
  const dark = mode === 'dark';
  return (
    <Tooltip title={dark ? "Yorug' rejim" : "Qorong'i rejim"}>
      <Button type="text" shape="circle" aria-label={dark ? "Yorug' rejimga o'tish" : "Qorong'i rejimga o'tish"}
        icon={dark ? <SunOutlined /> : <MoonOutlined />} onClick={toggle} />
    </Tooltip>
  );
}
