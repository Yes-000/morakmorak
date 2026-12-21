import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './ErrorBoundary';
import { isLoggedIn, reportError } from './serverApi';
import { ErrorReporter, installErrorReporting } from '../shared/errorReport';
import './styles.css';

// 오류 보고: 고정 코드만, 로그인 상태에서만. 통계 동의 여부는 서버가 본다.
const errorReporter = new ErrorReporter(reportError, isLoggedIn);
installErrorReporting(errorReporter);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary onError={() => errorReporter.send('render_error')}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
