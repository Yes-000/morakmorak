import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App';
import AdminPage from './ui/AdminPage';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { api, loadToken } from './application/api';
import { ErrorReporter, installErrorReporting } from './application/errorReport';
import './ui/styles.css';

// 오류 보고: 고정 코드만, 로그인 상태에서만. 통계 동의 여부는 서버가 본다.
const errorReporter = new ErrorReporter(
  (code) => api.reportError(code),
  () => loadToken() !== null,
);
installErrorReporting(errorReporter);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary onError={() => errorReporter.send('render_error')}>
      {window.location.pathname === '/admin' ? <AdminPage /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
