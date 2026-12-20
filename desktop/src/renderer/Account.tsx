// 데스크톱 계정 카테고리: 이메일 로그인/가입, 소셜 로그인 동그란 아이콘
// 버튼, 로그아웃, 내 데이터 내보내기(GET /me/export), 계정 삭제
// (DELETE /me). 로그인 상태(토큰 있음)에서는 로그인·회원가입·소셜 버튼을
// 어디에도 남기지 않는다. 그룹 관리는 웹으로 보내지 않고 그룹 카테고리에서
// 끝낸다. 토큰은 safeStorage(OS 키체인/DPAPI)에 암호화 보관한다.
// 카드 행 아이콘은 선 아이콘(LineIcon)이고, 카카오·구글은 브랜드 로고라 원색을 유지한다.
import { useEffect, useState } from 'react';
import {
  API_BASE,
  AUTH_CHANGED_EVENT,
  USER_KEY,
  WEB_BASE,
  clearAuthToken,
  isLoggedIn,
  loadToken,
  openExternal,
  saveAuthToken,
} from './serverApi';
import { checkNickname } from '../shared/nickname';
import { LineIcon } from './LineIcon';

interface AuthUser { id: string; email: string | null; name: string; friendCode: string }

function loadUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw && loadToken() ? (JSON.parse(raw) as AuthUser) : null;
  } catch { return null; }
}

async function call(
  path: string,
  body?: unknown,
  method?: string,
): Promise<Record<string, unknown>> {
  const token = loadToken();
  const res = await fetch(API_BASE + path, {
    signal: AbortSignal.timeout(15_000),
    method: method ?? (body !== undefined ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      'X-Platform': 'desktop',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.error ?? 'unknown'));
  return data;
}

const MESSAGES: Record<string, string> = {
  invalid_input: '입력값을 확인해 주세요. 비밀번호는 8자 이상이에요.',
  email_taken: '이미 가입된 이메일이에요.',
  invalid_credentials: '이메일이나 비밀번호가 맞지 않아요.',
  login_locked: '로그인 시도가 많아 잠시 잠겼어요. 15분 뒤에 다시 해주세요.',
  account_suspended: '정지된 계정이에요.',
  confirm_required: '삭제 확인이 필요해요. 다시 시도해 주세요.',
  invalid_recovery_code: '복구 코드가 맞지 않아요.',
};

function KakaoIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#3c1e1e"
        d="M12 3.5c-4.97 0-9 3.13-9 7 0 2.44 1.6 4.58 4 5.83-.17.63-.64 2.27-.73 2.63-.11.44.16.43.34.31.15-.1 2.37-1.62 2.74-1.87.85.13 1.74.2 2.65.2 4.97 0 9-3.13 9-7s-4.03-7-9-7z"
      />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

export function AccountSection() {
  const [user, setUser] = useState<AuthUser | null>(loadUser);
  // 사용자 캐시가 없어도 토큰이 있으면 로그인 상태다. 그 경우에도
  // 로그인·회원가입·소셜 버튼은 보이지 않는다.
  const [loggedIn, setLoggedIn] = useState<boolean>(isLoggedIn);
  const [providers, setProviders] = useState<{ kakao: boolean; google: boolean } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => {
      setLoggedIn(isLoggedIn());
      setUser(loadUser());
    };
    sync();
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (loggedIn) return;
    call('/auth/providers')
      .then((r) => setProviders({ kakao: !!r.kakao, google: !!r.google }))
      .catch(() => setProviders({ kakao: false, google: false }));
  }, [loggedIn]);

  const auth = async (register: boolean) => {
    if (register && name.trim()) {
      const check = checkNickname(name);
      if (!check.ok) {
        setMessage(check.message);
        return;
      }
    }
    try {
      const r = await call(register ? '/auth/register' : '/auth/login',
        register ? { email, password, name } : { email, password });
      await saveAuthToken(String(r.token));
      localStorage.setItem(USER_KEY, JSON.stringify(r.user));
      // 가입 직후 한 번만 주는 복구 코드를 반드시 보여준다(잊으면 재설정 불가).
      if (register && typeof r.recoveryCode === 'string') setRecoveryCode(r.recoveryCode);
      setUser(r.user as AuthUser);
      setLoggedIn(true);
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      setPassword('');
      setMessage('');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '문제가 생겼어요. 잠시 뒤에 다시 해주세요.');
    }
  };

  const resetPassword = async () => {
    try {
      const r = await call('/auth/reset-password', {
        email: email.trim(), recoveryCode: resetCode.trim(), newPassword,
      });
      setRecoveryCode(typeof r.recoveryCode === 'string' ? r.recoveryCode : null);
      setResetOpen(false);
      setNewPassword('');
      setMessage('비밀번호를 바꿨어요. 새 복구 코드를 보관하고 다시 로그인해 주세요.');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '재설정에 실패했어요. 다시 해 주세요.');
    }
  };

  const logout = async () => {
    try { await call('/auth/logout', {}); } catch { /* 무시 */ }
    await clearAuthToken();
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setLoggedIn(false);
    setDeleteOpen(false);
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  };

  const exportData = async () => {
    setBusy(true);
    try {
      const data = await call('/me/export');
      const text = JSON.stringify(data, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        setMessage('내 데이터를 클립보드에 복사했어요.');
      } catch {
        setMessage('복사가 안 됐어요. 잠시 뒤에 다시 해 주세요.');
      }
    } catch {
      setMessage('데이터를 불러오지 못했어요. 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    setBusy(true);
    try {
      await call(
        '/me',
        user?.email ? { password: deletePassword } : { confirm: 'DELETE' },
        'DELETE',
      );
      await clearAuthToken();
      localStorage.removeItem(USER_KEY);
      setUser(null);
      setLoggedIn(false);
      setDeleteOpen(false);
      setDeletePassword('');
      setMessage('계정을 삭제했어요. 이 기기의 로컬 기록은 남아요.');
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '계정을 삭제하지 못했어요. 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  if (loggedIn) {
    return (
      <div className="account">
        <div className="card-row">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="user" size={21} /></span>
          <div className="card-row-body">
            <strong>{user ? `${user.name} 님` : '로그인 중'}</strong>
            <p>{user?.email ?? '소셜 계정으로 로그인했어요.'} 개수 기록은 기본 비공개예요.</p>
          </div>
        </div>
        {recoveryCode && (
          <div className="card-row">
            <span className="card-row-icon" aria-hidden="true"><LineIcon name="key" size={21} /></span>
            <div className="card-row-body">
              <strong>복구 코드: {recoveryCode}</strong>
              <p>비밀번호를 잊었을 때 필요해요. 안전한 곳에 보관해 주세요. 다시 보여주지 않아요.</p>
            </div>
            <div className="card-row-control">
              <button type="button" onClick={() => {
                void navigator.clipboard?.writeText(recoveryCode).catch(() => undefined);
                setMessage('복구 코드를 복사했어요.');
              }}>복사</button>
            </div>
          </div>
        )}
        <div className="card-row">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="download" size={21} /></span>
          <div className="card-row-body">
            <strong>내 데이터 내보내기</strong>
            <p>서버에 있는 내 계정·그룹·공유 정보를 복사해요.</p>
          </div>
          <div className="card-row-control">
            <button type="button" disabled={busy} onClick={() => void exportData()}>
              내보내기
            </button>
          </div>
        </div>
        <div className="card-row">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="logout" size={21} /></span>
          <div className="card-row-body">
            <strong>로그아웃</strong>
            <p>이 PC에서만 로그아웃해요. 기록은 이 기기에 남아요.</p>
          </div>
          <div className="card-row-control">
            <button type="button" onClick={() => void logout()}>로그아웃</button>
          </div>
        </div>
        <div className="card-row">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="trash" size={21} /></span>
          <div className="card-row-body">
            <strong className="danger-text">계정 삭제</strong>
            <p>계정과 서버 데이터(친구 관계, 공유 개수, 이벤트)가 모두 삭제돼요. 이 기기의 로컬 기록은 남아요.</p>
            {deleteOpen && (
              <>
                {user?.email && (
                  <input
                    className="card-input"
                    type="password"
                    placeholder="비밀번호 확인"
                    aria-label="비밀번호 확인"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                  />
                )}
                <div className="row">
                  <button
                    type="button"
                    className="danger-text"
                    disabled={busy || Boolean(user?.email && !deletePassword)}
                    onClick={() => void deleteAccount()}
                  >
                    정말 삭제
                  </button>
                  <button type="button" onClick={() => setDeleteOpen(false)}>취소</button>
                </div>
              </>
            )}
          </div>
          {!deleteOpen && (
            <div className="card-row-control">
              <button type="button" className="danger-text" onClick={() => setDeleteOpen(true)}>
                계정 삭제
              </button>
            </div>
          )}
        </div>
        {message && <p className="note" role="status">{message}</p>}
      </div>
    );
  }

  const social = [
    {
      id: 'kakao' as const,
      label: '카카오로 로그인',
      ready: providers?.kakao,
      icon: <KakaoIcon />,
    },
    {
      id: 'google' as const,
      label: '구글로 로그인',
      ready: providers?.google,
      icon: <GoogleIcon />,
    },
  ];

  return (
    <div className="account">
      <div className="card-row card-row-stacked">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="key" size={21} /></span>
        <div className="card-row-body">
          <strong>로그인</strong>
          <p>로그인 없이도 그대로 쓸 수 있어요. 로그인하면 그룹을 만들고 친구와 함께 앉을 수 있어요.</p>
        </div>
      </div>
      <div className="account-form">
        <input placeholder="닉네임 (가입할 때만)" value={name} maxLength={20}
          aria-label="닉네임"
          onChange={(e) => setName(e.target.value)} />
        <input placeholder="이메일" type="email" value={email}
          aria-label="이메일"
          onChange={(e) => setEmail(e.target.value)} />
        <input placeholder="비밀번호 (8자 이상)" type="password" value={password}
          aria-label="비밀번호"
          onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="row">
        <button type="button" className="primary-inline" onClick={() => auth(false)}>로그인</button>
        <button type="button" onClick={() => auth(true)}>회원가입</button>
      </div>
      <div className="social-row">
        <span className="social-label">소셜 로그인</span>
        {social.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`social-btn social-${p.id}`}
            disabled={!p.ready}
            title={p.ready ? p.label : `${p.label} (준비 중)`}
            aria-label={p.ready ? p.label : `${p.label} (준비 중)`}
            onClick={() => openExternal(
              `${API_BASE}/auth/oauth/${p.id}/start?redirect=${encodeURIComponent(WEB_BASE + '/auth-callback')}`)}
          >
            {p.icon}
          </button>
        ))}
        {providers && (!providers.kakao || !providers.google) && (
          <span className="note social-note">일부는 준비 중이에요</span>
        )}
      </div>
      <div className="row">
        <button type="button" onClick={() => setResetOpen(!resetOpen)}>
          비밀번호를 잊었어요 (복구 코드로 재설정)
        </button>
      </div>
      {resetOpen && (
        <div className="account-form">
          <input placeholder="복구 코드" value={resetCode} aria-label="복구 코드"
            onChange={(e) => setResetCode(e.target.value)} />
          <input placeholder="새 비밀번호 (8자 이상)" type="password" value={newPassword}
            aria-label="새 비밀번호"
            onChange={(e) => setNewPassword(e.target.value)} />
          <button type="button" className="primary-inline" onClick={() => void resetPassword()}>
            비밀번호 재설정
          </button>
        </div>
      )}
      {recoveryCode && (
        <p className="note" role="status">
          복구 코드: <strong>{recoveryCode}</strong> — 안전한 곳에 보관해 주세요.
        </p>
      )}
      {message && <p className="note" role="status">{message}</p>}
    </div>
  );
}
