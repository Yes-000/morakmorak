// 계정 탭: 로그인/회원가입/소셜 로그인, 기존 친구 관리, 개수 공유 동의,
// 통계 동의, 내보내기/삭제, 관리자 섹션(관리자 계정일 때만 표시).
// 로그인 없이도 앱은 쓸 수 있고, 친구 동기화만 로그인이 필요하다.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AUTH_CHANGED_EVENT,
  api, clearAuth, clearPendingResetToken, errorMessage, loadToken, loadUser,
  pendingResetToken, requiredConsent, socialStartUrl,
  type AuthUser, type Providers, type ServerFriend,
} from '../application/api';
import { copyText } from './links';
import { validateNickname } from './stageRules';
import { AuthProviderBadge, SocialLoginButtons } from './SocialButtons';
import { RequiredConsent } from './RequiredConsent';
import { Character } from './Character';
import type { AdminSharedCharacter } from '../application/api';

export type AccountAuthMode = 'login' | 'register';

interface Props {
  /** 프로필 등에서 로그인/회원가입 버튼으로 들어온 경우의 초기 모드. */
  initialAuthMode?: AccountAuthMode;
  /** 같은 모드로 다시 눌러도 폼 모드를 다시 맞추기 위한 신호. */
  authModeNonce?: number;
  showToast: (msg: string) => void;
  mode: string;
  todayCount: number;
  today: string;
  /** 로컬 기록 내보내기 코드(백업용). */
  backupCode: string;
  /** 백업 코드 복원. 성공하면 true. */
  onRestore: (code: string) => boolean;
}

export function AccountSection(props: Props) {
  const [user, setUser] = useState<AuthUser | null>(() => loadUser());
  const [providers, setProviders] = useState<Providers | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [isRegister, setIsRegister] = useState(props.initialAuthMode === 'register');
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.initialAuthMode) setIsRegister(props.initialAuthMode === 'register');
  }, [props.initialAuthMode, props.authModeNonce]);
  const [busy, setBusy] = useState(false);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const consentAgreed = termsAgreed && privacyAgreed;
  const [friends, setFriends] = useState<ServerFriend[]>([]);
  const [statsConsent, setStatsConsent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(() => pendingResetToken() !== null);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const refreshFriends = useCallback(async () => {
    try {
      const r = await api.friends();
      setFriends(r.friends);
    } catch { /* 오프라인이면 무시 */ }
  }, []);

  // 설정 화면 상단에서 로그아웃하면 이 화면도 즉시 비로그인으로 맞춘다.
  useEffect(() => {
    const onAuthChanged = () => {
      if (!loadToken()) { setUser(null); }
    };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
  }, []);

  useEffect(() => {
    api.providers().then(setProviders).catch(() => setProviders({ email: true, kakao: false, google: false }));
    if (loadToken()) {
      api.me().then((r) => setUser(r.user)).catch(() => setUser(null));
      refreshFriends();
    }
  }, [refreshFriends]);

  const submit = async () => {
    let registerName = name.trim();
    if (isRegister && !consentAgreed) {
      props.showToast('이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.');
      return;
    }
    if (isRegister) {
      const checked = validateNickname(name);
      if (!checked.ok) {
        props.showToast(checked.reason);
        return;
      }
      registerName = checked.value;
      setName(checked.value);
    }
    setBusy(true);
    try {
      let u: AuthUser;
      if (isRegister) {
        const r = await api.register(
          email.trim(), password, registerName,
          requiredConsent(termsAgreed, privacyAgreed));
        u = r.user;
        setRecoveryCode(r.recoveryCode);
        // 인증 메일 발송 결과(실패 포함)를 가입 직후 바로 알려준다.
        if (r.verificationEmail && !r.verificationEmail.sent) {
          props.showToast(r.verificationEmail.message);
        }
      } else {
        u = await api.login(email.trim(), password);
      }
      setUser(u);
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      setPassword('');
      props.showToast(isRegister ? '가입했어요. 그룹을 만들어 그룹코드를 공유해 보세요.' : '로그인했어요.');
      refreshFriends();
    } catch (e) {
      props.showToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const openAuthForm = (mode: AccountAuthMode) => {
    setIsRegister(mode === 'register');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const logout = async () => {
    await api.logout();
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    setUser(null);
    props.showToast('로그아웃했어요.');
  };

  // 메일 링크 재설정 확정. 서버가 전 세션을 폐기하므로 로컬 로그인도 비운다.
  const confirmMailReset = async () => {
    const mailToken = pendingResetToken();
    if (!mailToken) return;
    setBusy(true);
    try {
      const r = await api.confirmPasswordResetMail(mailToken, newPassword);
      clearPendingResetToken();
      clearAuth();
      setUser(null);
        setNewPassword('');
      setRecoveryCode(r.recoveryCode);
      setResetOpen(false);
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      props.showToast('비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.');
    } catch (e) {
      props.showToast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <>
      <div className="card settings-card" ref={formRef}>
<p className="hint block">로그인 없이도 쓸 수 있어요. 실제 친구와 주고받을 때만 필요해요.</p>
        <div className="segmented" role="tablist" aria-label="로그인 또는 회원가입">
          <button type="button" className={!isRegister ? 'segment picked' : 'segment'}
            onClick={() => setIsRegister(false)}>로그인</button>
          <button type="button" className={isRegister ? 'segment picked' : 'segment'}
            onClick={() => setIsRegister(true)}>회원가입</button>
        </div>
        {/* 로그인: 아이디(이메일)+비밀번호만. 닉네임은 회원가입 때만 받는다. */}
        {isRegister && (
          <input className="text-input" placeholder="닉네임" aria-label="닉네임" value={name} maxLength={20}
            onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        )}
        <input className="text-input" placeholder="아이디 (이메일)" aria-label="아이디 (이메일)" type="email" value={email}
          onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <input className="text-input" placeholder="비밀번호 (8자 이상)" aria-label="비밀번호" type="password" value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={isRegister ? 'new-password' : 'current-password'} />
        <RequiredConsent
          termsAgreed={termsAgreed}
          privacyAgreed={privacyAgreed}
          onTermsChange={setTermsAgreed}
          onPrivacyChange={setPrivacyAgreed}
        />
        <button type="button" className="primary wide"
          disabled={busy || (isRegister && !consentAgreed)} onClick={submit}>
          {isRegister ? '회원가입' : '로그인'}
        </button>
        {isRegister && (
          <p className="hint block">
            {providers?.emailMail
              ? '가입하면 이메일 인증 메일을 보내요. 비밀번호를 잊으면 메일 링크나 복구 코드로 재설정할 수 있어요.'
              : '비밀번호 재설정 메일은 아직 준비 중이에요. 가입 직후 보여주는 복구 코드를 꼭 보관해 주세요.'}
          </p>
        )}
        <span className="login-divider"><i />또는<i /></span>
        <SocialLoginButtons
          onSocialLogin={(provider) => {
            if (!consentAgreed) {
              props.showToast('이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.');
              return;
            }
            window.location.href = socialStartUrl(provider, true);
          }}
          kakaoReady={Boolean(providers?.kakao)}
          googleReady={Boolean(providers?.google)}
        />
        <button type="button" className="sub-btn wide" aria-expanded={resetOpen}
          onClick={() => setResetOpen(!resetOpen)}>
          비밀번호 찾기
        </button>
        {resetOpen && (
          <>
            {pendingResetToken() ? (
              <p className="hint block">메일 링크로 들어왔어요. 새 비밀번호를 정해 주세요.</p>
            ) : (
              <>
                <input className="text-input" placeholder="아이디 (이메일)" aria-label="비밀번호 찾기 아이디 (이메일)"
                  type="email" value={email} autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)} />
                {providers?.emailMail ? (
                  <button type="button" className="sub-btn wide" disabled={busy}
                    onClick={async () => {
                      if (!email.trim()) { props.showToast('아이디(이메일)를 먼저 입력해 주세요.'); return; }
                      setBusy(true);
                      try {
                        const r = await api.requestPasswordResetMail(email.trim());
                        props.showToast(r.message ??
                          '가입된 이메일이면 재설정 링크를 보냈어요. 메일함을 확인해 주세요.');
                      } catch (e) { props.showToast(errorMessage(e)); } finally { setBusy(false); }
                    }}>
                    재설정 링크 메일로 받기
                  </button>
                ) : (
                  <p className="hint block">
                    메일 발송 연동 전이라 재설정 링크 메일은 아직 보낼 수 없어요.
                    가입할 때 받은 복구 코드로 아래에서 재설정해 주세요.
                  </p>
                )}
                <input className="text-input" placeholder="복구 코드" aria-label="복구 코드" value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)} />
              </>
            )}
            <input className="text-input" placeholder="새 비밀번호 (8자 이상)" aria-label="새 비밀번호" type="password"
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            <button type="button" className="primary wide" disabled={busy}
              onClick={async () => {
                if (pendingResetToken()) { await confirmMailReset(); return; }
                setBusy(true);
                try {
                  const r = await api.resetPassword(email.trim(), resetCode.trim(), newPassword);
                  setRecoveryCode(r.recoveryCode);
                  setNewPassword('');
                  props.showToast('비밀번호를 바꿨어요. 새 복구 코드를 보관해 주세요.');
                  setResetOpen(false);
                } catch (e) { props.showToast(errorMessage(e)); } finally { setBusy(false); }
              }}>
              비밀번호 재설정
            </button>
          </>
        )}
        {recoveryCode && (
          <p className="hint block">
            복구 코드: <strong>{recoveryCode}</strong>{' '}
            <button type="button" className="sub-btn"
              onClick={() => copyText(recoveryCode).then(() => props.showToast('복구 코드를 복사했어요.'))}>
              복사
            </button>
            <br />비밀번호를 잊었을 때 필요해요. 안전한 곳에 보관해 주세요.
          </p>
        )}
        <p className="hint block">
          소셜 로그인은 닉네임만 받아요. 19세 이상.{' '}
          <a href="/privacy.html" target="_blank" rel="noreferrer">개인정보처리방침</a>{' · '}
          <a href="/terms.html" target="_blank" rel="noreferrer">이용약관</a>
        </p>
      </div>
      {/* 계정 설정 맨 밑에도 로그인/회원가입 진입점을 둔다. */}
      <div className="card settings-card account-auth-actions">
        <span className="cell-label">계정</span>
        <div className="sub-row">
          <button type="button" className="primary" onClick={() => openAuthForm('login')}>
            로그인
          </button>
          <button type="button" className="sub-btn" onClick={() => openAuthForm('register')}>
            회원가입
          </button>
        </div>
      </div>
      </>
    );
  }

  const accepted = friends.filter((f) => f.status === 'accepted');
  const incoming = friends.filter((f) => f.status === 'pending' && f.direction === 'incoming');
  const outgoing = friends.filter((f) => f.status === 'pending' && f.direction === 'outgoing');

  return (
    <>
      {pendingResetToken() && (
        <div className="card settings-card">
          <p className="hint block">
            메일 링크로 들어왔어요. 새 비밀번호를 정해 주세요.
            바꾸면 모든 기기에서 로그아웃돼요.
          </p>
          <input className="text-input" placeholder="새 비밀번호 (8자 이상)" aria-label="새 비밀번호" type="password"
            value={newPassword} autoComplete="new-password"
            onChange={(e) => setNewPassword(e.target.value)} />
          <button type="button" className="primary wide" disabled={busy}
            onClick={() => void confirmMailReset()}>
            비밀번호 재설정
          </button>
        </div>
      )}
      <div className="card settings-card">
        <div className="account-profile-row">
          <p className="hint block account-identity">
            <span>
              {user.name}{user.email ? ` · ${user.email}` : ''}
            </span>
            <AuthProviderBadge provider={user.authProvider} />
          </p>
          <button type="button" className="sub-btn account-logout-btn"
            onClick={() => void logout()}>
            로그아웃
          </button>
        </div>
        {recoveryCode && (
          <p className="hint block">
            복구 코드: <strong>{recoveryCode}</strong>{' '}
            <button type="button" className="sub-btn"
              onClick={() => copyText(recoveryCode).then(() => props.showToast('복구 코드를 복사했어요.'))}>
              복사
            </button>
            <br />비밀번호를 잊었을 때 필요해요. 안전한 곳에 보관해 주세요.
          </p>
        )}
        {incoming.map((f) => (
          <div key={f.id} className="row-gap">
            <span>{f.display_name} 님이 친구 요청을 보냈어요</span>
            <button type="button" className="primary"
              onClick={async () => { await api.acceptFriend(f.id); refreshFriends(); }}>
              수락
            </button>
          </div>
        ))}
        {outgoing.map((f) => (
          <p key={f.id} className="hint block">{f.display_name} 님 수락 대기 중</p>
        ))}
        {accepted.map((f) => (
          <div key={f.id} className="friend-row">
            <span>{f.display_name}</span>
            <label className="share-toggle">
              <input type="checkbox" checked={f.i_share === 1}
                onChange={async (e) => {
                  const enabled = e.target.checked;
                  try {
                    await api.setShare(f.id, enabled);
                    if (enabled) await api.uploadCount(props.today, props.todayCount);
                    props.showToast(enabled
                      ? `${f.display_name} 님에게 오늘 개수만 보여줘요.`
                      : '개수 공유를 껐어요. 즉시 차단돼요.');
                    refreshFriends();
                  } catch (err) { props.showToast(errorMessage(err)); }
                }} />
              오늘 개수 공유
            </label>
            <button type="button" className="sub-btn"
              onClick={async () => { await api.removeFriend(f.id); refreshFriends(); }}>
              친구 끊기
            </button>
            <button type="button" className="sub-btn"
              onClick={async () => {
                const reason = window.prompt('신고 사유를 적어 주세요');
                if (!reason) return;
                try {
                  await api.report(f.id, reason);
                  props.showToast('신고했어요. 72시간 안에 확인할게요.');
                } catch (e) { props.showToast(errorMessage(e)); }
              }}>
              신고
            </button>
            <button type="button" className="sub-btn"
              onClick={async () => {
                if (!window.confirm(`${f.display_name} 님을 차단할까요? 친구 관계와 공유가 끊기고, 주고받은 채팅·파일도 숨겨져요.`)) return;
                await api.block(f.id);
                props.showToast('차단했어요.');
                refreshFriends();
              }}>
              차단
            </button>
          </div>
        ))}
        <p className="hint block">
          개수 공유는 친구별로 직접 켠 경우에만, 오늘 개수 숫자만 보여줘요.
          끄면 즉시 차단돼요. 캐릭터 위치는 서버로 보내지 않아요.
        </p>
        <label className="share-toggle">
          <input type="checkbox" checked={statsConsent}
            onChange={async (e) => {
              const enabled = e.target.checked;
              setStatsConsent(enabled);
              try {
                await api.setStatsConsent(enabled, props.mode);
                props.showToast(enabled ? '익명 통계에 참여해요.' : '통계 참여를 껐어요.');
              } catch (err) { props.showToast(errorMessage(err)); }
            }} />
          익명 통계 참여 (모드·기능 사용 합계만, 개인 기록은 안 보내요)
        </label>
        <div className="row-gap">
          <button type="button" className="sub-btn"
            onClick={async () => {
              try {
                const data = await api.exportData();
                await copyText(JSON.stringify(data, null, 2));
                props.showToast('내 데이터를 복사했어요.');
              } catch (e) { props.showToast(errorMessage(e)); }
            }}>
            내 데이터 내보내기
          </button>
          <button type="button" className="sub-btn"
            onClick={async () => {
              try {
                await api.putBackup(props.backupCode);
                props.showToast('기록을 백업했어요. 다른 기기에서 복원할 수 있어요.');
              } catch (e) { props.showToast(errorMessage(e)); }
            }}>
            기록 백업
          </button>
          <button type="button" className="sub-btn"
            onClick={async () => {
              try {
                const r = await api.getBackup();
                if (!r.data) { props.showToast('백업이 없어요.'); return; }
                props.showToast(props.onRestore(r.data)
                  ? '백업에서 기록을 복원했어요.'
                  : '복원에 실패했어요.');
              } catch (e) { props.showToast(errorMessage(e)); }
            }}>
            기록 복원
          </button>
          {user.email && !user.emailVerified && (
            <button type="button" className="sub-btn"
              onClick={async () => {
                try {
                  const r = await api.requestEmailVerification();
                  props.showToast(r.alreadyVerified
                    ? '이미 인증된 이메일이에요.'
                    : r.message ?? '인증 메일을 보냈어요. 메일함에서 링크를 눌러 주세요.');
                } catch (e) { props.showToast(errorMessage(e)); }
              }}>
              이메일 인증 메일 보내기
            </button>
          )}
          {user.email && (
            <button type="button" className="sub-btn"
              onClick={async () => {
                const pw = window.prompt('복구 코드를 새로 발급해요. 옛 코드는 무효가 돼요. 비밀번호를 입력해 주세요.');
                if (!pw) return;
                try {
                  const r = await api.reissueRecoveryCode(pw);
                  setRecoveryCode(r.recoveryCode);
                  props.showToast('새 복구 코드를 보관해 주세요.');
                } catch (e) { props.showToast(errorMessage(e)); }
              }}>
              복구 코드 재발급
            </button>
          )}
        </div>
        <p className="hint block">
          <a href="/privacy.html" target="_blank" rel="noreferrer">개인정보처리방침</a>{' · '}
          <a href="/terms.html" target="_blank" rel="noreferrer">이용약관</a>
        </p>
      </div>
      {/* 관리자 화면은 앱 안에 표시하지 않는다. 권한 있는 계정만 /admin으로 본다. */}
      {/* 계정 삭제는 계정 화면 맨 아래에 둔다. */}
      <div className="card settings-card account-delete-card">
        <span className="cell-label">계정 삭제</span>
        <DeleteAccount user={user} showToast={props.showToast}
          onDeleted={() => { setUser(null); }} />
      </div>
    </>
  );
}

function DeleteAccount(props: {
  user: AuthUser;
  showToast: (msg: string) => void;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  if (!open) {
    return (
      <button type="button" className="sub-btn wide" onClick={() => setOpen(true)}>
        계정 삭제
      </button>
    );
  }
  return (
    <div>
      <p className="hint block">
        계정과 서버 데이터(친구 관계, 공유 개수, 이벤트)가 모두 삭제돼요.
        이 기기의 로컬 기록은 남아요.
      </p>
      {props.user.email && (
        <input className="text-input" type="password" placeholder="비밀번호 확인" value={password}
          onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      )}
      <div className="row-gap">
        <button type="button" className="primary"
          onClick={async () => {
            try {
              await api.deleteAccount(
                props.user.email ? { password } : { confirm: 'DELETE' });
              const { clearAuth } = await import('../application/api');
              clearAuth();
              window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
              props.showToast('계정을 삭제했어요.');
              props.onDeleted();
            } catch (e) { props.showToast(errorMessage(e)); }
          }}>
          정말 삭제
        </button>
        <button type="button" className="sub-btn" onClick={() => setOpen(false)}>취소</button>
      </div>
    </div>
  );
}

export function AdminSection(props: { showToast: (msg: string) => void }) {
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [users, setUsers] = useState<Record<string, unknown>[]>([]);
  const [reports, setReports] = useState<Record<string, unknown>[]>([]);
  const [audit, setAudit] = useState<Record<string, unknown>[]>([]);
  const [pending, setPending] = useState<AdminSharedCharacter[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [s, u, r, a] = await Promise.all([
        api.adminStats(), api.adminUsers(), api.adminReports(), api.adminAudit(),
      ]);
      setStats(s); setUsers(u.users ?? []); setReports(r.reports ?? []); setAudit(a.audit ?? []);
      const q = await api.adminSharedCharacters('pending_review');
      setPending(q.characters ?? []);
    } catch (e) { props.showToast(errorMessage(e)); }
  }, [props]);

  useEffect(() => { refresh(); }, [refresh]);

  const fmt = (v: unknown) => (v === null || v === undefined ? '숨김(5명 미만)' : String(v));
  const list = (v: unknown, key: string) =>
    Array.isArray(v)
      ? v.map((r) => `${(r as Record<string, unknown>)[key]}: ${fmt((r as Record<string, unknown>).count ?? (r as Record<string, unknown>).total)}`).join(' · ') || '없음'
      : '없음';

  return (
    <div className="card settings-card">
      <h3>관리자</h3>
      <p className="hint block">
        집계 통계와 최소 메타데이터만 보여요. 회원의 개수 기록·채팅 내용은
        관리자도 볼 수 없어요.
      </p>
      {stats && (
        <div className="admin-stats">
          <p><strong>핵심 지표</strong> 기록 지속: {stats.recordStreak
            ? `평균 ${String((stats.recordStreak as Record<string, unknown>).avgRecordedDays)}일`
            : '숨김(5명 미만)'} · 페이스메이커 OFF 비율: {stats.paceToggle
            ? String((stats.paceToggle as Record<string, unknown>).offRatio)
            : '숨김(5명 미만)'}</p>
          <p>전체 가입자 {fmt(stats.totalUsers)} · DAU {fmt(stats.dau)} · WAU {fmt(stats.wau)} · MAU {fmt(stats.mau)}</p>
          <p>재방문율 D1 {fmt(stats.retentionD1)} · D7 {fmt(stats.retentionD7)} · D14 {fmt(stats.retentionD14)}</p>
          <p>모드 분포: {list(stats.modeDistribution, 'mode')}</p>
          <p>플랫폼: {list(stats.platformDistribution, 'platform')}</p>
          <p>버전: {list(stats.versionDistribution, 'version')}</p>
          <p>기능 사용(7일): {list(stats.featureUsage7d, 'name')}</p>
          <p className="hint block">{String(stats.note ?? '')}</p>
        </div>
      )}
      <h4>캐릭터 심사 대기 ({pending.length})</h4>
      {pending.length === 0 && <p className="hint block">심사 대기 중인 캐릭터가 없어요.</p>}
      {pending.map((c) => (
        <div key={c.id} className="friend-row">
          <Character label={c.name} size={56} custom={{name:c.name,size:c.size,palette:c.palette,pixels:c.pixels}} bare swirl={false} />
          <span>
            {c.name} · 만든 사람 {c.author?.name ?? '-'} ·{' '}
            {new Date(c.createdAt).toLocaleString()}
            {c.aiVerdict ? ` · AI ${c.aiVerdict}${c.aiReason ? `: ${c.aiReason}` : ''}` : ''}
            {Number(c.openReportCount) > 0 ? ` · 신고 ${c.openReportCount}건` : ''}
          </span>
          <button type="button" className="sub-btn"
            onClick={async () => {
              try { await api.adminCharacterAction(c.id, 'approve'); props.showToast('승인했어요. 공유 탭에 공개돼요.'); refresh(); }
              catch (e) { props.showToast(errorMessage(e)); }
            }}>승인</button>
          <button type="button" className="sub-btn danger"
            onClick={async () => {
              if (!window.confirm(`'${c.name}' 캐릭터를 거절할까요?`)) return;
              try { await api.adminCharacterAction(c.id, 'reject'); props.showToast('거절했어요.'); refresh(); }
              catch (e) { props.showToast(errorMessage(e)); }
            }}>거절</button>
        </div>
      ))}
      <NoticeForm showToast={props.showToast} />
      <h4>회원</h4>
      {users.map((u) => (
        <div key={String(u.id)} className="friend-row">
          <span>
            {String(u.display_name)} · {String(u.email ?? u.providers ?? '소셜')} ·{' '}
            {new Date(Number(u.created_at)).toLocaleDateString()} · {String(u.status)}
            {Number(u.open_reports) > 0 ? ` · 신고 ${String(u.open_reports)}건` : ''}
          </span>
          {u.status === 'suspended' ? (
            <button type="button" className="sub-btn"
              onClick={async () => { await api.adminAction(String(u.id), 'unsuspend'); refresh(); }}>
              정지 해제
            </button>
          ) : (
            <button type="button" className="sub-btn"
              onClick={async () => { await api.adminAction(String(u.id), 'suspend'); refresh(); }}>
              정지
            </button>
          )}
          <button type="button" className="sub-btn"
            onClick={async () => {
              if (window.confirm('이 계정을 삭제할까요?')) {
                await api.adminAction(String(u.id), 'delete'); refresh();
              }
            }}>
            삭제
          </button>
        </div>
      ))}
      <h4>신고</h4>
      {reports.length === 0 && <p className="hint block">신고가 없어요.</p>}
      {reports.map((r) => (
        <div key={String(r.id)} className="friend-row">
          <span>{String(r.reporter_name)} → {String(r.target_name)}: {String(r.reason)} ({String(r.status)})</span>
          {r.status === 'open' && (
            <button type="button" className="sub-btn"
              onClick={async () => { await api.adminResolveReport(Number(r.id)); refresh(); }}>
              처리 완료
            </button>
          )}
        </div>
      ))}
      <h4>감사 로그</h4>
      {audit.slice(0, 20).map((a) => (
        <p key={String(a.id)} className="hint block">
          {new Date(Number(a.created_at)).toLocaleString()} · {String(a.action)} · 대상 {String(a.target_id ?? '-')}
        </p>
      ))}
    </div>
  );
}


function NoticeForm(props: { showToast: (msg: string) => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <div>
      <h4>공지 등록</h4>
      <input className="text-input" placeholder="공지 제목" value={title} maxLength={100}
        onChange={(e) => setTitle(e.target.value)} />
      <input className="text-input" placeholder="공지 내용" value={body} maxLength={1000}
        onChange={(e) => setBody(e.target.value)} />
      <button type="button" className="sub-btn"
        onClick={async () => {
          try {
            await api.adminCreateNotice(title.trim(), body.trim());
            props.showToast('공지를 등록했어요.');
            setTitle(''); setBody('');
          } catch (e) { props.showToast(errorMessage(e)); }
        }}>
        공지 등록
      </button>
    </div>
  );
}
