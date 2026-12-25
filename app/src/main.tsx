import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { api, loadToken } from './application/api';
import { ErrorReporter, installErrorReporting } from './application/errorReport';
import './ui/styles.css';

// 관리자 화면은 /admin에서만 lazy 로딩해 앱 번들에 넣지 않는다.
const AdminPage = lazy(() => import('./ui/AdminPage'));

// 오류 보고: 고정 코드만, 로그인 상태에서만. 통계 동의 여부는 서버가 본다.
const errorReporter = new ErrorReporter(
  (code) => api.reportError(code),
  () => loadToken() !== null,
);
installErrorReporting(errorReporter);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary onError={() => errorReporter.send('render_error')}>
      {window.location.pathname === '/admin' ? (
        <Suspense fallback={<main className="admin-page" aria-busy="true" />}>
          <AdminPage />
        </Suspense>
      ) : <App />}
    </ErrorBoundary>
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
