// 데스크톱 계정 카테고리(설정 패널 안). 항목·이름·순서는 모바일 웹
// 계정 설정(app/src/ui/Account.tsx)과 통일한다. 서버는 같은 서버라
// 엔드포인트도 모바일 api.ts와 같은 것을 쓴다.
//
// 비로그인: 안내 → 로그인/회원가입 탭 → (회원가입만 닉네임)
// 아이디 (이메일) → 비밀번호 (8자 이상) → 로그인/회원가입 버튼 →
// (회원가입 안내) → 카카오 로그인 / Google 계정으로 로그인 →
// 비밀번호 찾기 펼침 → 복구 코드 → 개인정보처리방침·이용약관 →
// 맨 아래 "계정" 카드의 로그인/회원가입 버튼.
// 비밀번호 찾기는 데스크톱 방식(메일 링크 붙여넣기)을 유지하되
// 모바일 항목 순서(아이디 입력 → 재설정 링크 메일로 받기 → 복구 코드 →
// 새 비밀번호 → 비밀번호 재설정) 안에 메일 링크 칸을 끼워 넣는다.
//
// 로그인: 프로필 행(이름 · 이메일 + 로그인 방식 배지 + 로그아웃) →
// 복구 코드(있을 때) → 친구 요청 수락 → 수락 대기 안내 → 친구별 행
// (오늘 개수 공유/친구 끊기/신고/차단) → 개수 공유 안내 →
// 익명 통계 참여 → 내 데이터 내보내기/기록 백업/기록 복원/
// 이메일 인증 메일 보내기/복구 코드 재발급 → 약관 링크 →
// 계정 삭제 카드 맨 아래. 관리자 섹션은 데스크톱에 아직 없다.
//
// 로그인·로그아웃은 외부 앱/웹으로 보내지 않고 패널 안에서 끝낸다.
// 소셜 로그인은 앱 안 로그인 창(메인 프로세스)에서 진행하고 1회용
// 코드를 받아 POST /auth/exchange로 세션과 바꾼다. 로그인 화면은
// 아이디 (이메일)+비밀번호만, 닉네임은 회원가입 때만 받는다.
// 로그인 상태(토큰 있음)에서는 로그인·회원가입·소셜 버튼을 어디에도
// 남기지 않는다. 토큰은 safeStorage(OS 키체인/DPAPI)에 암호화 보관한다.
// 카드 행 아이콘은 선 아이콘(LineIcon)이고, 카카오·구글은 브랜드
// 로고라 원색을 유지한다.
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { PRIVACY_VERSION, TERMS_VERSION } from '../shared/types';
import { LineIcon } from './LineIcon';

export type AuthProvider = 'kakao' | 'google' | 'email';

interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  friendCode: string;
  /** 서버가 알려주는 로그인 방식. 모르면 null */
  authProvider?: AuthProvider | null;
  /** 이메일 소유 확인 여부(미확인도 로그인 가능). */
  emailVerified?: boolean;
}

/** 모바일 api.ts의 ServerFriend와 같은 모양(GET /friends). */
interface ServerFriend {
  id: string;
  display_name: string;
  status: 'pending' | 'accepted';
  direction: 'incoming' | 'outgoing';
  i_share: number;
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
  if (!res.ok) {
    const err = new Error(String(data.error ?? 'unknown')) as Error & { serverMessage?: string };
    // 메일 실패처럼 서버가 안내 문구를 준 경우 화면에 그대로 보여준다.
    if (typeof data.message === 'string') err.serverMessage = data.message;
    throw err;
  }
  return data;
}

const MESSAGES: Record<string, string> = {
  invalid_input: '입력값을 확인해 주세요. 비밀번호는 8자 이상이에요.',
  email_taken: '이미 가입된 이메일이에요. 로그인해 주세요.',
  invalid_credentials: '이메일이나 비밀번호가 맞지 않아요.',
  login_locked: '로그인 시도가 많아 잠시 잠겼어요. 15분 뒤에 다시 해주세요.',
  account_suspended: '정지된 계정이에요.',
  confirm_required: '삭제 확인이 필요해요. 다시 시도해 주세요.',
  invalid_recovery_code: '복구 코드가 맞지 않아요.',
  invalid_token: '재설정 링크가 만료됐거나 이미 쓰였어요. 메일을 다시 받아 주세요.',
  invalid_code: '소셜 로그인 코드가 만료됐어요. 다시 시도해 주세요.',
  provider_not_configured: '아직 준비 중인 로그인 방식이에요.',
  rate_limited: '요청이 많아요. 잠시 뒤에 다시 해주세요.',
  mail_not_configured: '메일 발송이 아직 준비 중이에요. 복구 코드를 보관해 주세요.',
  mail_send_failed: '메일 발송에 실패했어요. 잠시 후 다시 보내기를 눌러 주세요. 계속 안 오면 스팸함을 확인하거나, 복구 코드로 비밀번호를 재설정할 수 있어요.',
  no_email: '이메일 계정이 아니에요.',
  backup_unreadable: '백업을 읽을 수 없어요. 잠시 뒤에 다시 해 주세요.',
  blocked: '차단 관계라 할 수 없어요.',
  not_found: '찾을 수 없어요. 입력한 내용을 확인해 주세요.',
  unauthorized: '로그인이 필요해요.',
  sharing_off: '개수 공유를 먼저 켜 주세요.',
  consent_required: '통계 동의가 필요해요.',
  signup_consent_required: '이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.',
};

function errorText(e: unknown, fallback: string): string {
  const serverMessage = (e as { serverMessage?: unknown })?.serverMessage;
  if (typeof serverMessage === 'string' && serverMessage) return serverMessage;
  return MESSAGES[(e as Error).message] ?? fallback;
}

export type AccountAuthMode = 'login' | 'register';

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

/** 개인정보처리방침·이용약관 링크(외부 브라우저로 연다). */
function LegalLinks({ withSocialNote = false }: { withSocialNote?: boolean }) {
  const open = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    openExternal(WEB_BASE + path);
  };
  return (
    <p className="note">
      {withSocialNote && '소셜 로그인은 닉네임만 받아요. 19세 이상. '}
      <a href={`${WEB_BASE}/privacy.html`} onClick={open('/privacy.html')}>
        개인정보처리방침
      </a>
      {' · '}
      <a href={`${WEB_BASE}/terms.html`} onClick={open('/terms.html')}>
        이용약관
      </a>
    </p>
  );
}

/**
 * 가입 필수 동의 체크(이용약관·개인정보처리방침). 선택 동의(통계/공유)와
 * 분리해 두 항목을 모두 체크해야 신규 가입(이메일/소셜)을 진행할 수 있다.
 * 기존 계정 로그인에는 동의 기록을 새로 만들지 않는다.
 */
function RequiredConsent(props: {
  termsAgreed: boolean;
  privacyAgreed: boolean;
  onTermsChange: (agreed: boolean) => void;
  onPrivacyChange: (agreed: boolean) => void;
}) {
  const open = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    openExternal(WEB_BASE + path);
  };
  return (
    <div className="required-consent">
      <p className="note">
        신규 가입 시 필수 동의예요. 이미 계정이 있으면 로그인에 동의 기록을
        새로 만들지 않아요.
      </p>
      <label>
        <input
          type="checkbox"
          checked={props.termsAgreed}
          onChange={(e) => props.onTermsChange(e.target.checked)}
        />
        {' '}(필수){' '}
        <a href={`${WEB_BASE}/terms.html`} onClick={open('/terms.html')}>이용약관</a>
        에 동의합니다
      </label>
      <label>
        <input
          type="checkbox"
          checked={props.privacyAgreed}
          onChange={(e) => props.onPrivacyChange(e.target.checked)}
        />
        {' '}(필수){' '}
        <a href={`${WEB_BASE}/privacy.html`} onClick={open('/privacy.html')}>
          개인정보처리방침
        </a>
        에 동의합니다
      </label>
    </div>
  );
}

export interface AccountSectionProps {
  /** 로컬 기록 내보내기 코드(기록 백업용). 없으면 백업 버튼이 비활성이다. */
  backupCode?: string;
  /** 백업 코드 복원. 성공하면 true. 없으면 복원 버튼이 비활성이다. */
  onRestore?: (code: string) => boolean;
}

export function AccountSection(props: AccountSectionProps = {}) {
  const [user, setUser] = useState<AuthUser | null>(loadUser);
  // 사용자 캐시가 없어도 토큰이 있으면 로그인 상태다. 그 경우에도
  // 로그인·회원가입·소셜 버튼은 보이지 않는다.
  const [loggedIn, setLoggedIn] = useState<boolean>(isLoggedIn);
  const [providers, setProviders] = useState<{
    kakao: boolean; google: boolean; emailMail: boolean;
  } | null>(null);
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [friends, setFriends] = useState<ServerFriend[]>([]);
  const [statsConsent, setStatsConsent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const formRef = useRef<HTMLDivElement>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const consentAgreed = termsAgreed && privacyAgreed;
  const requiredConsent = {
    termsAgreed,
    privacyAgreed,
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
  };

  const refreshFriends = useCallback(async () => {
    try {
      const r = await call('/friends');
      setFriends(Array.isArray(r.friends) ? (r.friends as ServerFriend[]) : []);
    } catch { /* 오프라인이면 무시 */ }
  }, []);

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

  // 로그인 상태면 친구 목록과 내 정보(이메일 인증 여부 등)를 서버에서 맞춘다.
  useEffect(() => {
    if (!loggedIn) return;
    refreshFriends();
    call('/me')
      .then((r) => {
        if (!r.user || typeof r.user !== 'object') return;
        const fresh = r.user as AuthUser;
        localStorage.setItem(USER_KEY, JSON.stringify(fresh));
        setUser({
          ...fresh,
          authProvider: normalizeAuthProvider(fresh.authProvider),
        });
      })
      .catch(() => { /* 오프라인이면 캐시를 그대로 쓴다 */ });
  }, [loggedIn, refreshFriends]);

  const openAuthForm = (mode: AccountAuthMode) => {
    setIsRegister(mode === 'register');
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

  const auth = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setMessage('아이디 (이메일)를 입력해 주세요.');
      return;
    }
    if (isRegister && !consentAgreed) {
      setMessage('이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.');
      return;
    }
    if (isRegister) {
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
      const r = await call(isRegister ? '/auth/register' : '/auth/login',
        isRegister
          ? {
              email: trimmedEmail, password, name: name.trim(),
              consent: requiredConsent,
            }
          : { email: trimmedEmail, password });
      // 가입 직후 한 번만 주는 복구 코드를 반드시 보여준다(잊으면 재설정 불가).
      if (isRegister && typeof r.recoveryCode === 'string') setRecoveryCode(r.recoveryCode);
      await applyAuthResponse(r);
      // 인증 메일 발송 결과(실패 포함)를 가입 직후 바로 알려준다.
      const mail = r.verificationEmail as { sent?: boolean; message?: string } | undefined;
      setMessage(isRegister && mail && !mail.sent && mail.message ? mail.message : '');
    } catch (e) {
      setMessage(errorText(e, '문제가 생겼어요. 잠시 뒤에 다시 해주세요.'));
    } finally {
      setBusy(false);
    }
  };

  /**
   * 소셜 로그인: 외부 브라우저/웹으로 보내지 않고 앱 안 로그인 창에서
   * 진행한다. 창이 돌려준 1회용 코드를 세션으로 교환해 패널에서 끝낸다.
   */
  const socialLogin = async (provider: 'kakao' | 'google') => {
    if (!consentAgreed) {
      setMessage('이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.');
      return;
    }
    const bridge = window.morak;
    if (!bridge?.openSocialLogin) {
      setMessage('소셜 로그인은 UnM 앱 안에서만 할 수 있어요.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await bridge.openSocialLogin(provider, requiredConsent);
      if (result.cancelled) {
        setMessage('소셜 로그인을 취소했어요.');
        return;
      }
      if (!result.code) {
        setMessage(result.error === 'access_denied'
          ? '소셜 로그인을 취소했어요.'
          : result.error === 'signup_consent_required'
            ? '이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.'
            : '소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요.');
        return;
      }
      const r = await call('/auth/exchange', { code: result.code });
      await applyAuthResponse(r);
      setMessage('');
    } catch (e) {
      setMessage(errorText(e, '소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요.'));
    } finally {
      setBusy(false);
    }
  };

  /** 비밀번호 찾기: 재설정 메일 요청(계정 존재 여부와 무관하게 같은 안내). */
  const requestResetMail = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setMessage('아이디 (이메일)를 먼저 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const r = await call('/auth/password-reset/request', { email: trimmedEmail });
      setMessage(typeof r.message === 'string' && r.message
        ? r.message
        : '가입된 이메일이면 재설정 링크를 보냈어요. 메일 링크를 아래 칸에 붙여넣어 주세요.');
    } catch (e) {
      setMessage(errorText(e, '메일을 보내지 못했어요. 잠시 뒤 다시 해주세요.'));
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
      setMessage('복구 코드로 재설정하려면 아이디 (이메일)도 입력해 주세요.');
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
      setIsRegister(false);
      setResetOpen(false);
      setMessage('비밀번호를 바꿨어요. 새 복구 코드를 보관하고 다시 로그인해 주세요.');
    } catch (e) {
      setMessage(errorText(e, '재설정에 실패했어요. 다시 해 주세요.'));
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
    setFriends([]);
    setStatsConsent(false);
    setDeleteOpen(false);
    setIsRegister(false);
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
        setMessage('내 데이터를 복사했어요.');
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
      setFriends([]);
      setDeleteOpen(false);
      setDeletePassword('');
      setMessage('계정을 삭제했어요. 이 기기의 로컬 기록은 남아요.');
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    } catch (e) {
      setMessage(errorText(e, '계정을 삭제하지 못했어요. 다시 해 주세요.'));
    } finally {
      setBusy(false);
    }
  };

  const copyRecoveryCode = () => {
    if (!recoveryCode) return;
    void navigator.clipboard?.writeText(recoveryCode).catch(() => undefined);
    setMessage('복구 코드를 복사했어요.');
  };

  const recoveryCodeNote = recoveryCode && (
    <p className="note" role="status">
      복구 코드: <strong>{recoveryCode}</strong>{' '}
      <button type="button" onClick={copyRecoveryCode}>복사</button>
      <br />비밀번호를 잊었을 때 필요해요. 안전한 곳에 보관해 주세요.
    </p>
  );

  if (loggedIn) {
    const providerLabel = authProviderLabel(user?.authProvider);
    const accepted = friends.filter((f) => f.status === 'accepted');
    const incoming = friends.filter(
      (f) => f.status === 'pending' && f.direction === 'incoming',
    );
    const outgoing = friends.filter(
      (f) => f.status === 'pending' && f.direction === 'outgoing',
    );
    return (
      <div className="account">
        <div className="card-row card-row-stacked">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="user" size={21} /></span>
          <div className="card-row-body">
            <div className="row">
              <strong>
                {user
                  ? `${user.name}${user.email ? ` · ${user.email}` : ''}`
                  : '로그인 중'}
              </strong>
              {providerLabel && <span className="note">{providerLabel}</span>}
              <button
                type="button"
                style={{ marginLeft: 'auto' }}
                title="이 PC에서만 로그아웃해요. 기록은 이 기기에 남아요."
                onClick={() => void logout()}
              >
                로그아웃
              </button>
            </div>
            {recoveryCodeNote}
            {incoming.map((f) => (
              <div key={f.id} className="row">
                <span>{f.display_name} 님이 친구 요청을 보냈어요</span>
                <button
                  type="button"
                  className="primary-inline"
                  onClick={async () => {
                    try {
                      await call(`/friends/${encodeURIComponent(f.id)}/accept`, {});
                      refreshFriends();
                    } catch (e) {
                      setMessage(errorText(e, '수락하지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  수락
                </button>
              </div>
            ))}
            {outgoing.map((f) => (
              <p key={f.id} className="note">{f.display_name} 님 수락 대기 중</p>
            ))}
            {accepted.map((f) => (
              <div key={f.id} className="row">
                <span>{f.display_name}</span>
                <label>
                  <input
                    type="checkbox"
                    checked={f.i_share === 1}
                    onChange={async (e) => {
                      const enabled = e.target.checked;
                      try {
                        // 데스크톱에는 오늘 개수가 없어 uploadCount는 생략한다.
                        await call('/share', { friendId: f.id, enabled }, 'PUT');
                        setMessage(enabled
                          ? `${f.display_name} 님에게 오늘 개수만 보여줘요.`
                          : '개수 공유를 껐어요. 즉시 차단돼요.');
                        refreshFriends();
                      } catch (err) {
                        setMessage(errorText(err, '개수 공유를 바꾸지 못했어요.'));
                        refreshFriends();
                      }
                    }}
                  />
                  {' '}오늘 개수 공유
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await call(`/friends/${encodeURIComponent(f.id)}`, undefined, 'DELETE');
                      refreshFriends();
                    } catch (e) {
                      setMessage(errorText(e, '친구를 끊지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  친구 끊기
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const reason = window.prompt('신고 사유를 적어 주세요');
                    if (!reason) return;
                    try {
                      await call('/reports', { targetId: f.id, reason });
                      setMessage('신고했어요. 72시간 안에 확인할게요.');
                    } catch (e) {
                      setMessage(errorText(e, '신고하지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  신고
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm(`${f.display_name} 님을 차단할까요? 친구 관계와 공유가 끊기고, 주고받은 채팅·파일도 숨겨져요.`)) return;
                    try {
                      await call('/blocks', { targetId: f.id });
                      setMessage('차단했어요.');
                      refreshFriends();
                    } catch (e) {
                      setMessage(errorText(e, '차단하지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  차단
                </button>
              </div>
            ))}
            <p className="note">
              개수 공유는 친구별로 직접 켠 경우에만, 오늘 개수 숫자만 보여줘요.
              끄면 즉시 차단돼요. 캐릭터 위치는 서버로 보내지 않아요.
            </p>
            <div className="row">
              <label>
                <input
                  type="checkbox"
                  checked={statsConsent}
                  onChange={async (e) => {
                    const enabled = e.target.checked;
                    setStatsConsent(enabled);
                    try {
                      await call(
                        '/me/stats-consent',
                        { enabled, mode: 'messenger' },
                        'PUT',
                      );
                      setMessage(enabled ? '익명 통계에 참여해요.' : '통계 참여를 껐어요.');
                    } catch (err) {
                      setStatsConsent(!enabled);
                      setMessage(errorText(err, '통계 참여를 바꾸지 못했어요.'));
                    }
                  }}
                />
                {' '}익명 통계 참여 (모드·기능 사용 합계만, 개인 기록은 안 보내요)
              </label>
            </div>
            <div className="row">
              <button type="button" disabled={busy} onClick={() => void exportData()}>
                내 데이터 내보내기
              </button>
              <button
                type="button"
                disabled={busy || !props.backupCode}
                title={props.backupCode ? undefined : '이 화면에서는 기록 백업을 쓸 수 없어요.'}
                onClick={async () => {
                  if (!props.backupCode) return;
                  try {
                    await call('/me/backup', { data: props.backupCode }, 'PUT');
                    setMessage('기록을 백업했어요. 다른 기기에서 복원할 수 있어요.');
                  } catch (e) {
                    setMessage(errorText(e, '기록을 백업하지 못했어요. 다시 해 주세요.'));
                  }
                }}
              >
                기록 백업
              </button>
              <button
                type="button"
                disabled={busy || !props.onRestore}
                title={props.onRestore ? undefined : '이 화면에서는 기록 복원을 쓸 수 없어요.'}
                onClick={async () => {
                  if (!props.onRestore) return;
                  try {
                    const r = await call('/me/backup');
                    if (typeof r.data !== 'string' || !r.data) {
                      setMessage('백업이 없어요.');
                      return;
                    }
                    setMessage(props.onRestore(r.data)
                      ? '백업에서 기록을 복원했어요.'
                      : '복원에 실패했어요.');
                  } catch (e) {
                    setMessage(errorText(e, '기록을 복원하지 못했어요. 다시 해 주세요.'));
                  }
                }}
              >
                기록 복원
              </button>
              {user?.email && !user.emailVerified && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      const r = await call('/auth/email-verification/request', {});
                      setMessage(r.alreadyVerified
                        ? '이미 인증된 이메일이에요.'
                        : typeof r.message === 'string' && r.message
                          ? r.message
                          : '인증 메일을 보냈어요. 메일함에서 링크를 눌러 주세요.');
                    } catch (e) {
                      setMessage(errorText(e, '인증 메일을 보내지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  이메일 인증 메일 보내기
                </button>
              )}
              {user?.email && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const pw = window.prompt('복구 코드를 새로 발급해요. 옛 코드는 무효가 돼요. 비밀번호를 입력해 주세요.');
                    if (!pw) return;
                    try {
                      const r = await call('/auth/recovery-code', { password: pw });
                      if (typeof r.recoveryCode === 'string') setRecoveryCode(r.recoveryCode);
                      setMessage('새 복구 코드를 보관해 주세요.');
                    } catch (e) {
                      setMessage(errorText(e, '복구 코드를 발급하지 못했어요. 다시 해 주세요.'));
                    }
                  }}
                >
                  복구 코드 재발급
                </button>
              )}
            </div>
            {message && <p className="note" role="status">{message}</p>}
            <LegalLinks />
          </div>
        </div>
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

  return (
    <div className="account" ref={formRef}>
      <div className="card-row card-row-stacked">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="key" size={21} /></span>
        <div className="card-row-body">
          <p className="note">로그인 없이도 쓸 수 있어요. 실제 친구와 주고받을 때만 필요해요.</p>
          <div className="segmented" role="tablist" aria-label="로그인 또는 회원가입">
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              className={!isRegister ? 'active' : undefined}
              onClick={() => setIsRegister(false)}
            >
              로그인
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              className={isRegister ? 'active' : undefined}
              onClick={() => setIsRegister(true)}
            >
              회원가입
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void auth();
            }}
          >
            <div className="account-form">
              {/* 닉네임은 회원가입 때만 받는다. 로그인 화면은 아이디+비밀번호만. */}
              {isRegister && (
                <input placeholder="닉네임" value={name} maxLength={20}
                  aria-label="닉네임" autoComplete="nickname"
                  onChange={(e) => setName(e.target.value)} />
              )}
              <input placeholder="아이디 (이메일)" type="email" value={email}
                aria-label="아이디 (이메일)" autoComplete="email"
                onChange={(e) => setEmail(e.target.value)} />
              <input
                placeholder="비밀번호 (8자 이상)"
                type="password" value={password}
                aria-label="비밀번호"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                onChange={(e) => setPassword(e.target.value)} />
            </div>
            <RequiredConsent
              termsAgreed={termsAgreed}
              privacyAgreed={privacyAgreed}
              onTermsChange={setTermsAgreed}
              onPrivacyChange={setPrivacyAgreed}
            />
            <div className="row account-submit-row">
              <button type="submit" className="primary-inline"
                disabled={busy || (isRegister && !consentAgreed)}>
                {isRegister ? '회원가입' : '로그인'}
              </button>
            </div>
          </form>
          {isRegister && (
            <p className="note">
              {providers?.emailMail
                ? '가입하면 이메일 인증 메일을 보내요. 비밀번호를 잊으면 메일 링크나 복구 코드로 재설정할 수 있어요.'
                : '비밀번호 재설정 메일은 아직 준비 중이에요. 가입 직후 보여주는 복구 코드를 꼭 보관해 주세요.'}
            </p>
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
          <div className="row account-mode-links">
            <button
              type="button"
              disabled={busy}
              aria-expanded={resetOpen}
              onClick={() => setResetOpen(!resetOpen)}
            >
              비밀번호 찾기
            </button>
          </div>
          {resetOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void resetPassword();
              }}
            >
              <div className="account-form">
                <input placeholder="아이디 (이메일)" type="email" value={email}
                  aria-label="비밀번호 찾기 아이디 (이메일)" autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)} />
              </div>
              {providers?.emailMail ? (
                <div className="row">
                  <button type="button" disabled={busy} onClick={() => void requestResetMail()}>
                    재설정 링크 메일로 받기
                  </button>
                </div>
              ) : providers ? (
                <p className="note">
                  메일 발송 연동 전이라 재설정 링크 메일은 아직 보낼 수 없어요.
                  가입할 때 받은 복구 코드로 아래에서 재설정해 주세요.
                </p>
              ) : null}
              <div className="account-form">
                {/* 데스크톱은 메일 링크를 붙여넣어 재설정한다(모바일 순서 안). */}
                <input placeholder="메일 링크 또는 토큰 붙여넣기" value={resetTokenInput}
                  aria-label="메일 링크 또는 토큰"
                  onChange={(e) => setResetTokenInput(e.target.value)} />
                <input placeholder="복구 코드" value={resetCode}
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
            </form>
          )}
          {recoveryCodeNote}
          {message && <p className="note" role="status">{message}</p>}
          <LegalLinks withSocialNote />
        </div>
      </div>
      {/* 계정 설정 맨 밑에도 로그인/회원가입 진입점을 둔다 */}
      <div className="card-row card-row-stacked">
        <span className="card-row-icon" aria-hidden="true"><LineIcon name="user" size={21} /></span>
        <div className="card-row-body">
          <strong>계정</strong>
          <div className="row account-bottom-actions">
            <button
              type="button"
              className="primary-inline"
              disabled={busy}
              onClick={() => openAuthForm('login')}
            >
              로그인
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => openAuthForm('register')}
            >
              회원가입
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
