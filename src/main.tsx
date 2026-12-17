import { App as AntApp } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/uz-latn';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { AuthProvider } from './auth';
import './styles.css';
import { ThemeProvider } from './theme';

dayjs.locale('uz-latn');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AntApp>
        <AuthProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AuthProvider>
      </AntApp>
    </ThemeProvider>
  </StrictMode>,
);
