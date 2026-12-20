// 데스크톱 계정 카테고리(설정 패널 안): 이메일 로그인/가입/비밀번호 찾기,
// 공식 형태의 카카오·Google 버튼, 내 데이터 내보내기(GET /me/export),
// 계정 삭제(DELETE /me). 로그인·로그아웃은 외부 앱/웹으로 보내지 않고
// 패널 안에서 끝낸다. 소셜 로그인은 앱 안 로그인 창(메인 프로세스)에서
// 진행하고 1회용 코드를 받아 POST /auth/exchange로 세션과 바꾼다.
// 로그인 화면은 아이디(이메일)+비밀번호만, 닉네임은 회원가입 때만 받는다.
// 로그아웃 버튼은 프로필 카드 안에 두고, 계정 삭제 카드는 맨 아래에 둔다.
// 비로그인 상태에서는 로그인·회원가입 버튼을 위와 맨 밑에 보여준다.
// 로그인 상태(토큰 있음)에서는 로그인·회원가입·소셜 버튼을
// 어디에도 남기지 않고, 서버가 알려준 로그인 방식(user.authProvider)을
// '카카오로 로그인'/'Google로 로그인'/'이메일로 로그인'으로 보여준다.
// 그룹 관리는 웹으로 보내지 않고 그룹 카테고리에서
// 끝낸다. 토큰은 safeStorage(OS 키체인/DPAPI)에 암호화 보관한다.
// 카드 행 아이콘은 선 아이콘(LineIcon)이고, 카카오·구글은 브랜드 로고라 원색을 유지한다.
import { useEffect, useRef, useState } from 'react';
import {
  API_BASE,
  AUTH_CHANGED_EVENT,
  USER_KEY,
  clearAuthToken,
  isLoggedIn,
  loadToken,
  saveAuthToken,
} from './serverApi';
import { checkNickname } from '../shared/nickname';
import { LineIcon } from './LineIcon';

export type AuthProvider = 'kakao' | 'google' | 'email';

interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  friendCode: string;
  /** 서버가 알려주는 로그인 방식. 모르면 null */
  authProvider?: AuthProvider | null;
}

/** 로그인 상태 계정 화면에 보여줄 로그인 방식 문구. 모르면 null */
export function authProviderLabel(
  provider: AuthProvider | null | undefined,
): string | null {
  switch (provider) {
    case 'kakao':
      return '카카오로 로그인';
    case 'google':
      return 'Google로 로그인';
    case 'email':
      return '이메일로 로그인';
    default:
      return null;
  }
}

function normalizeAuthProvider(v: unknown): AuthProvider | null {
  return v === 'kakao' || v === 'google' || v === 'email' ? v : null;
}

function loadUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw || !loadToken()) return null;
    const user = JSON.parse(raw) as AuthUser;
    return { ...user, authProvider: normalizeAuthProvider(user.authProvider) };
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
  email_taken: '이미 가입된 이메일이에요. 로그인해 주세요.',
  invalid_credentials: '아이디(이메일)이나 비밀번호가 맞지 않아요.',
  login_locked: '로그인 시도가 많아 잠시 잠겼어요. 15분 뒤에 다시 해주세요.',
  account_suspended: '정지된 계정이에요.',
  confirm_required: '삭제 확인이 필요해요. 다시 시도해 주세요.',
  invalid_recovery_code: '복구 코드가 맞지 않아요.',
  invalid_token: '재설정 링크가 만료됐거나 이미 쓰였어요. 메일을 다시 받아 주세요.',
  invalid_code: '소셜 로그인 코드가 만료됐어요. 다시 시도해 주세요.',
  provider_not_configured: '아직 준비 중인 로그인 방식이에요.',
  rate_limited: '요청이 많아요. 잠시 뒤에 다시 해주세요.',
};

export type AccountAuthMode = 'login' | 'register' | 'forgot';

/**
 * 비밀번호 찾기 입력에서 재설정 토큰만 뽑는다.
 * 메일 링크 전체(reset_token=...)를 붙여넣어도, 토큰만 붙여넣어도 된다.
 */
export function parseResetTokenInput(input: string): string {
  const value = input.trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.searchParams.get('reset_token')?.trim() ?? '';
  } catch {
    const match = value.match(/reset_token=([^&\s]+)/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch { return match[1]; }
    }
    return value;
  }
}

/** 카카오 공식 심볼(말풍선). 이모지가 아니라 브랜드 SVG다. */
function KakaoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#000000"
        d="M12 3.5c-4.97 0-9 3.13-9 7 0 2.44 1.6 4.58 4 5.83-.17.63-.64 2.27-.73 2.63-.11.44.16.43.34.31.15-.1 2.37-1.62 2.74-1.87.85.13 1.74.2 2.65.2 4.97 0 9-3.13 9-7s-4.03-7-9-7z"
      />
    </svg>
  );
}

/** Google 공식 G 로고(원색). 이모지가 아니라 브랜드 SVG다. */
function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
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
  const [providers, setProviders] = useState<{
    kakao: boolean; google: boolean; emailMail: boolean;
  } | null>(null);
  const [authMode, setAuthMode] = useState<AccountAuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const formRef = useRef<HTMLDivElement>(null);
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
      .then((r) => setProviders({
        kakao: !!r.kakao, google: !!r.google, emailMail: !!r.emailMail,
      }))
      .catch(() => setProviders({ kakao: false, google: false, emailMail: false }));
  }, [loggedIn]);

  const openAuthMode = (mode: AccountAuthMode) => {
    setAuthMode(mode);
    setMessage('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** 로그인/가입/소셜 교환 응답을 패널 안에서 바로 로그인 상태로 반영한다. */
  const applyAuthResponse = async (r: Record<string, unknown>) => {
    await saveAuthToken(String(r.token));
    localStorage.setItem(USER_KEY, JSON.stringify(r.user));
    const authUser = r.user as AuthUser;
    setUser({
      ...authUser,
      authProvider: normalizeAuthProvider(authUser.authProvider),
    });
    setLoggedIn(true);
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    setPassword('');
  };

  const auth = async (register: boolean) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setMessage('아이디(이메일)를 입력해 주세요.');
      return;
    }
    if (register) {
      const check = checkNickname(name);
      if (!check.ok) {
        setMessage(check.message);
        return;
      }
      if (password.length < 8) {
        setMessage('비밀번호는 8자 이상으로 정해 주세요.');
        return;
      }
    } else if (!password) {
      setMessage('비밀번호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const r = await call(register ? '/auth/register' : '/auth/login',
        register
          ? { email: trimmedEmail, password, name: name.trim() }
          : { email: trimmedEmail, password });
      // 가입 직후 한 번만 주는 복구 코드를 반드시 보여준다(잊으면 재설정 불가).
      if (register && typeof r.recoveryCode === 'string') setRecoveryCode(r.recoveryCode);
      await applyAuthResponse(r);
      setMessage('');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '문제가 생겼어요. 잠시 뒤에 다시 해주세요.');
    } finally {
      setBusy(false);
    }
  };

  /**
   * 소셜 로그인: 외부 브라우저/웹으로 보내지 않고 앱 안 로그인 창에서
   * 진행한다. 창이 돌려준 1회용 코드를 세션으로 교환해 패널에서 끝낸다.
   */
  const socialLogin = async (provider: 'kakao' | 'google') => {
    const bridge = window.morak;
    if (!bridge?.openSocialLogin) {
      setMessage('소셜 로그인은 UnM 앱 안에서만 할 수 있어요.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await bridge.openSocialLogin(provider);
      if (result.cancelled) {
        setMessage('소셜 로그인을 취소했어요.');
        return;
      }
      if (!result.code) {
        setMessage(result.error === 'access_denied'
          ? '소셜 로그인을 취소했어요.'
          : '소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요.');
        return;
      }
      const r = await call('/auth/exchange', { code: result.code });
      await applyAuthResponse(r);
      setMessage('');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요.');
    } finally {
      setBusy(false);
    }
  };

  /** 비밀번호 찾기: 재설정 메일 요청(계정 존재 여부와 무관하게 같은 안내). */
  const requestResetMail = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setMessage('아이디(이메일)를 먼저 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      await call('/auth/password-reset/request', { email: trimmedEmail });
      setMessage('가입된 이메일이면 재설정 링크를 보냈어요. 메일 링크를 아래 칸에 붙여넣어 주세요.');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '메일을 보내지 못했어요. 잠시 뒤 다시 해주세요.');
    } finally {
      setBusy(false);
    }
  };

  /**
   * 비밀번호 찾기 확정: 메일 링크 토큰이 있으면 메일 경로,
   * 없으면 복구 코드 경로로 실제 서버 재설정을 호출한다.
   */
  const resetPassword = async () => {
    if (newPassword.length < 8) {
      setMessage('새 비밀번호는 8자 이상으로 정해 주세요.');
      return;
    }
    const mailToken = parseResetTokenInput(resetTokenInput);
    if (!mailToken && !resetCode.trim()) {
      setMessage('메일 링크를 붙여넣거나 복구 코드를 입력해 주세요.');
      return;
    }
    if (!mailToken && (!email.trim() || !email.trim().includes('@'))) {
      setMessage('복구 코드로 재설정하려면 아이디(이메일)도 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const r = mailToken
        ? await call('/auth/password-reset/confirm', { token: mailToken, newPassword })
        : await call('/auth/reset-password', {
            email: email.trim(), recoveryCode: resetCode.trim(), newPassword,
          });
      setRecoveryCode(typeof r.recoveryCode === 'string' ? r.recoveryCode : null);
      setResetCode('');
      setResetTokenInput('');
      setNewPassword('');
      setPassword('');
      setAuthMode('login');
      setMessage('비밀번호를 바꿨어요. 새 복구 코드를 보관하고 다시 로그인해 주세요.');
    } catch (e) {
      setMessage(MESSAGES[(e as Error).message] ?? '재설정에 실패했어요. 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    try { await call('/auth/logout', {}); } catch { /* 무시 */ }
    await clearAuthToken();
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setLoggedIn(false);
    setDeleteOpen(false);
    setAuthMode('login');
    setPassword('');
    setMessage('');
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
    const providerLabel = authProviderLabel(user?.authProvider);
    return (
      <div className="account">
        <div className="card-row">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="user" size={21} /></span>
          <div className="card-row-body">
            <strong>{user ? `${user.name} 님` : '로그인 중'}</strong>
            <p>
              {providerLabel
                ? `${providerLabel}${user?.email ? ` · ${user.email}` : ''}`
                : (user?.email ?? '로그인 중이에요.')}
              {' · 개수 기록은 기본 비공개예요.'}
            </p>
          </div>
          <div className="card-row-control">
            <button
              type="button"
              title="이 PC에서만 로그아웃해요. 기록은 이 기기에 남아요."
              onClick={() => void logout()}
            >
              로그아웃
            </button>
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
        {message && <p className="note" role="status">{message}</p>}
        {/* 계정 삭제는 계정 화면 맨 아래에 둔다 */}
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
      </div>
    );
  }

  const social = [
    {
      id: 'kakao' as const,
      // 카카오 공식 버튼 문구
      label: '카카오 로그인',
      ready: providers?.kakao,
      icon: <KakaoIcon />,
    },
    {
      id: 'google' as const,
      // Google 공식 버튼 문구
      label: 'Google 계정으로 로그인',
      ready: providers?.google,
      icon: <GoogleIcon />,
    },
  ];

  const modeTitle = authMode === 'register'
    ? '회원가입'
    : authMode === 'forgot'
      ? '비밀번호 찾기'
      : '로그인';
  const modeDescription = authMode === 'register'
    ? '닉네임과 아이디(이메일), 비밀번호로 가입해요.'
    : authMode === 'forgot'
      ? '메일 링크나 복구 코드로 새 비밀번호를 정해요.'
      : '로그인 없이도 그대로 쓸 수 있어요. 로그인하면 그룹을 만들고 친구와 함께 앉을 수 있어요.';

  return (
    <div className="account" ref={formRef}>
      <div className="card-row card-row-stacked">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="key" size={21} /></span>
        <div className="card-row-body">
          <strong>{modeTitle}</strong>
          <p>{modeDescription}</p>
        </div>
      </div>

      {authMode !== 'forgot' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void auth(authMode === 'register');
          }}
        >
          <div className="account-form">
            {/* 닉네임은 회원가입 때만 받는다. 로그인 화면은 아이디+비밀번호만. */}
            {authMode === 'register' && (
              <input placeholder="닉네임" value={name} maxLength={20}
                aria-label="닉네임" autoComplete="nickname"
                onChange={(e) => setName(e.target.value)} />
            )}
            <input placeholder="아이디(이메일)" type="email" value={email}
              aria-label="아이디(이메일)" autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} />
            <input
              placeholder={authMode === 'register' ? '비밀번호 (8자 이상)' : '비밀번호'}
              type="password" value={password}
              aria-label="비밀번호"
              autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
              onChange={(e) => setPassword(e.target.value)} />
          </div>
          {authMode === 'register' && (
            <p className="note">
              {providers?.emailMail
                ? '가입하면 이메일 인증 메일을 보내요. 비밀번호를 잊으면 메일 링크나 복구 코드로 재설정할 수 있어요.'
                : '비밀번호 재설정 메일은 아직 준비 중이에요. 가입 직후 보여주는 복구 코드를 꼭 보관해 주세요.'}
            </p>
          )}
          <div className="row account-submit-row">
            <button type="submit" className="primary-inline" disabled={busy}>
              {authMode === 'register' ? '회원가입' : '로그인'}
            </button>
          </div>
          <div className="row account-mode-links">
            {authMode === 'login' ? (
              <>
                <button type="button" disabled={busy} onClick={() => openAuthMode('forgot')}>
                  비밀번호 찾기
                </button>
                <button type="button" disabled={busy} onClick={() => openAuthMode('register')}>
                  회원가입
                </button>
              </>
            ) : (
              <button type="button" disabled={busy} onClick={() => openAuthMode('login')}>
                이미 계정이 있어요. 로그인
              </button>
            )}
          </div>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void resetPassword();
          }}
        >
          <div className="account-form">
            <input placeholder="아이디(이메일)" type="email" value={email}
              aria-label="아이디(이메일)" autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} />
          </div>
          {providers?.emailMail ? (
            <div className="row">
              <button type="button" disabled={busy} onClick={() => void requestResetMail()}>
                재설정 메일 보내기
              </button>
            </div>
          ) : providers ? (
            <p className="note">재설정 메일은 아직 준비 중이에요. 복구 코드로 재설정해 주세요.</p>
          ) : null}
          <div className="account-form">
            <input placeholder="메일 링크 또는 토큰 붙여넣기" value={resetTokenInput}
              aria-label="메일 링크 또는 토큰"
              onChange={(e) => setResetTokenInput(e.target.value)} />
            <input placeholder="또는 복구 코드" value={resetCode}
              aria-label="복구 코드"
              onChange={(e) => setResetCode(e.target.value)} />
            <input placeholder="새 비밀번호 (8자 이상)" type="password" value={newPassword}
              aria-label="새 비밀번호" autoComplete="new-password"
              onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <div className="row account-submit-row">
            <button type="submit" className="primary-inline" disabled={busy}>
              비밀번호 재설정
            </button>
          </div>
          <div className="row account-mode-links">
            <button type="button" disabled={busy} onClick={() => openAuthMode('login')}>
              로그인으로 돌아가기
            </button>
          </div>
        </form>
      )}

      {/* 공식 형태 소셜 버튼: 브랜드 심볼+문구, 이모지 없음.
          누르면 외부 브라우저가 아니라 앱 안 로그인 창이 열린다. */}
      <div className="social-login-buttons">
        {social.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`social-login-btn social-login-${p.id}`}
            disabled={busy || !p.ready}
            title={p.ready ? p.label : `${p.label} (준비 중)`}
            aria-label={p.ready ? p.label : `${p.label} (준비 중)`}
            onClick={() => void socialLogin(p.id)}
          >
            <span className="social-login-icon" aria-hidden="true">{p.icon}</span>
            <span>{p.ready ? p.label : `${p.label} (준비 중)`}</span>
          </button>
        ))}
      </div>
      {recoveryCode && (
        <p className="note" role="status">
          복구 코드: <strong>{recoveryCode}</strong> — 안전한 곳에 보관해 주세요.
        </p>
      )}
      {message && <p className="note" role="status">{message}</p>}
      {/* 계정 설정 맨 밑에도 로그인/회원가입 진입점을 둔다 */}
      <div className="row account-bottom-actions">
        <button
          type="button"
          className="primary-inline"
          disabled={busy}
          onClick={() => openAuthMode('login')}
        >
          로그인
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => openAuthMode('register')}
        >
          회원가입
        </button>
      </div>
    </div>
  );
}
