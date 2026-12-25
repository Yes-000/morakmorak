// 별도 관리자 화면(/admin). 앱 안에는 관리자 표시를 두지 않는다.
// 권한 없는 방문자에게는 존재를 드러내지 않고 없는 페이지처럼 보인다.
// 관리자 계정으로 먼저 로그인한 뒤 이 주소로 들어와야 열린다.
// 서버 API도 관리자 목록(ADMIN_USER_IDS)에 있는 계정만 허용한다.
import { useCallback, useEffect, useState } from 'react';
import { api, loadUser } from '../application/api';
import { AdminSection } from './Account';

type State = 'loading' | 'hidden' | 'ok';

export default function AdminPage() {
  const [state, setState] = useState<State>('loading');
  const [toast, setToast] = useState('');
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3500);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await api.me();
        await api.adminStats();
        setState('ok');
      } catch {
        setState('hidden');
      }
    })();
  }, []);

  if (state === 'loading') return <main className="admin-page" />;
  if (state === 'hidden') {
    return (
      <main className="admin-page">
        <h1>페이지를 찾을 수 없어요</h1>
        <p className="hint block"><a href="/">처음으로 가기</a></p>
      </main>
    );
  }
  return (
    <main className="admin-page">
      <h1>UnM 관리자</h1>
      {toast && <p className="hint block" role="status">{toast}</p>}
      <p className="hint block">
        {loadUser()?.name ?? ''} 님으로 로그인했어요.{' '}
        <button type="button" className="sub-btn"
          onClick={async () => { await api.logout(); window.location.href = '/'; }}>
          로그아웃
        </button>{' '}
        <a className="sub-btn" href="/">앱으로 가기</a>
      </p>
      <AdminSection showToast={showToast} />
    </main>
  );
}
