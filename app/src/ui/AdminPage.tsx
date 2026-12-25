// 별도 관리자 화면(/admin). 앱 안에는 관리자 표시를 두지 않는다.
// 권한 없는 방문자에게는 존재를 드러내지 않고 없는 페이지처럼 보인다.
// 관리자 계정으로 먼저 로그인한 뒤 이 주소로 들어와야 열린다.
// 서버 API도 관리자 목록(ADMIN_USER_IDS)에 있는 계정만 허용한다.
// 이 파일은 main.tsx에서 lazy 로딩돼 앱 번들과 분리된다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError, api, loadUser, type AdminOverview,
} from '../application/api';
import pkg from '../../package.json';
import { DashboardSection } from './admin/Dashboard';
import { InboxSection } from './admin/Inbox';
import { UsersSection } from './admin/Users';
import { GroupsSection } from './admin/Groups';
import { CharactersSection } from './admin/Characters';
import { NoticesSection } from './admin/Notices';
import { AuditSection, OpsSection, StatsSection } from './admin/StatsOps';
import { adminErrorMessage, type AdminCtx, type AdminMenu } from './admin/shared';

const MENUS: { key: AdminMenu; label: string }[] = [
  { key: 'dashboard', label: '대시보드' },
  { key: 'inbox', label: '처리함' },
  { key: 'users', label: '회원' },
  { key: 'groups', label: '그룹' },
  { key: 'characters', label: '캐릭터' },
  { key: 'notices', label: '공지' },
  { key: 'stats', label: '통계' },
  { key: 'ops', label: '운영상태' },
  { key: 'audit', label: '감사로그' },
];

function menuFromHash(): AdminMenu {
  const key = window.location.hash.replace(/^#\/?/, '');
  return MENUS.some((m) => m.key === key) ? (key as AdminMenu) : 'dashboard';
}

type State = 'loading' | 'hidden' | 'error' | 'ok';

export default function AdminPage() {
  const [state, setState] = useState<State>('loading');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [adminName, setAdminName] = useState('');
  const [menu, setMenu] = useState<AdminMenu>(() => menuFromHash());
  const [userQuery, setUserQuery] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4500);
  }, []);

  const loadOverview = useCallback(async (initial: boolean) => {
    try {
      const me = await api.me();
      setAdminName(me.user?.name ?? loadUser()?.name ?? '');
      const data = await api.adminOverview();
      setOverview(data);
      setState('ok');
    } catch (e) {
      if (!initial) {
        showToast(adminErrorMessage(e));
        return;
      }
      // 권한 없음(401/403/404)은 존재를 드러내지 않고 없는 페이지처럼 보인다.
      // 그 밖의 오류(서버·네트워크·재인증)는 재시도할 수 있게 안내한다.
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        setState('hidden');
      } else {
        setState('error');
        showToast(adminErrorMessage(e));
      }
    }
  }, [showToast]);

  useEffect(() => { void loadOverview(true); }, [loadOverview]);

  useEffect(() => {
    const onHash = () => setMenu(menuFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((next: AdminMenu, opts?: { userQuery?: string }) => {
    if (opts?.userQuery !== undefined) setUserQuery(opts.userQuery);
    setMenu(next);
    const hash = `#/${next}`;
    if (window.location.hash !== hash) {
      window.history.pushState(null, '', hash);
    }
    window.scrollTo({ top: 0 });
  }, []);

  const refreshOverview = useCallback(() => { void loadOverview(false); }, [loadOverview]);

  const ctx: AdminCtx = useMemo(
    () => ({ showToast, go, refreshOverview, userQuery }),
    [showToast, go, refreshOverview, userQuery]);

  if (state === 'loading') return <main className="admin-page" aria-busy="true" />;
  if (state === 'hidden') {
    return (
      <main className="admin-page admin-hidden">
        <h1>페이지를 찾을 수 없어요</h1>
        <p className="hint block"><a href="/">처음으로 가기</a></p>
      </main>
    );
  }
  if (state === 'error' || !overview) {
    return (
      <main className="admin-page admin-hidden">
        <h1>UnM 관리자</h1>
        <p className="hint block">
          관리자 정보를 불러오지 못했어요. 다시 로그인했는지 확인한 뒤
          다시 시도해 주세요.
        </p>
        <p className="hint block">
          <button type="button" className="sub-btn"
            onClick={() => { setState('loading'); void loadOverview(true); }}>
            다시 시도
          </button>{' '}
          <a className="sub-btn" href="/">앱으로 가기</a>
        </p>
        {toast && <div className="toast" role="status">{toast}</div>}
      </main>
    );
  }

  const pendingTotal = overview.openReports + overview.pendingCharacters;
  const activeLabel = MENUS.find((m) => m.key === menu)?.label ?? '';

  return (
    <main className="admin-page">
      <header className="adm-header">
        <div className="adm-header-title">
          <h1>UnM 관리자</h1>
          <span className="adm-version">v{pkg.version}</span>
        </div>
        <div className="adm-header-actions">
          <button type="button" className={`adm-btn${pendingTotal > 0 ? ' alert' : ''}`}
            onClick={() => go('inbox')}>
            미처리 {pendingTotal}건
          </button>
          {adminName && <span className="adm-header-user">{adminName} 님</span>}
          <a className="adm-btn" href="/">앱으로 가기</a>
          <button type="button" className="adm-btn"
            onClick={async () => { await api.logout(); window.location.href = '/'; }}>
            로그아웃
          </button>
        </div>
      </header>

      <div className="adm-layout">
        <nav className="adm-nav" aria-label="관리자 메뉴">
          {MENUS.map((m) => (
            <button key={m.key} type="button"
              className={`adm-nav-btn${menu === m.key ? ' picked' : ''}`}
              aria-current={menu === m.key ? 'page' : undefined}
              onClick={() => go(m.key)}>
              <span>{m.label}</span>
              {m.key === 'inbox' && pendingTotal > 0 && (
                <span className="adm-nav-badge">{pendingTotal}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="adm-content">
          <h2 className="adm-content-title">{activeLabel}</h2>
          {menu === 'dashboard' && <DashboardSection ctx={ctx} overview={overview} />}
          {menu === 'inbox' && <InboxSection ctx={ctx} />}
          {menu === 'users' && <UsersSection ctx={ctx} />}
          {menu === 'groups' && <GroupsSection ctx={ctx} />}
          {menu === 'characters' && <CharactersSection ctx={ctx} />}
          {menu === 'notices' && <NoticesSection ctx={ctx} />}
          {menu === 'stats' && <StatsSection ctx={ctx} />}
          {menu === 'ops' && <OpsSection ctx={ctx} />}
          {menu === 'audit' && <AuditSection ctx={ctx} />}
        </div>
      </div>

      {toast && <div className="toast adm-toast" role="status">{toast}</div>}
    </main>
  );
}
