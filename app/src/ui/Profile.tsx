// 프로필 탭: 내 캐릭터·닉네임·상태·오늘 기록·계정·설정 진입.
// 닉네임 저장은 App의 handleSaveNickname, 상태 변경은 prefs를 그대로 쓴다.
// 계정 상세(친구 공유·백업·삭제 등)는 설정 계정 탭에 그대로 있고,
// 여기서는 상태 표시와 로그인/로그아웃만 맡는다.
import { useEffect, useState } from 'react';
import { Character } from './Character';
import { LineIcon } from './LineIcon';
import { PRESENCE_LABEL, type Prefs, type Presence } from './prefs';
import { MODE_LABEL, type QuitMode } from '../domain/model';
import { validateNickname } from './stageRules';
import { errorMessage, type AuthUser } from '../application/api';
import { AuthProviderBadge } from './SocialButtons';
import { todaySummary } from './mainTabs';
import type { AppliedCustomCharacter } from '../domain/customCharacter';

export interface ProfileProps {
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
  effectivePresence: Presence;
  profileName: string;
  cushionColor: string;
  myCustom?: AppliedCustomCharacter | null;
  swirl: boolean;
  quitCampaign: boolean;
  mode: QuitMode;
  hide: boolean;
  todayCount: number | null;
  lastRecordAt: number | null;
  authUser: AuthUser | null;
  onSaveNickname: (name: string) => Promise<string>;
  onOpenCharacters: () => void;
  onOpenSettings: () => void;
  onOpenAccount: (mode?: 'login' | 'register') => void;
  onOpenRecord: () => void;
  onLogout: () => Promise<void>;
  onNotice: (msg: string) => void;
}

export function Profile(props: ProfileProps) {
  const { prefs, onPrefs } = props;
  const name = props.profileName.trim() || '나';
  const summary = todaySummary({
    quitCampaign: props.quitCampaign,
    hide: props.hide,
    count: props.todayCount,
    lastAt: props.lastRecordAt,
  });
  const [nicknameDraft, setNicknameDraft] = useState(props.profileName);
  const [nicknameMsg, setNicknameMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => setNicknameDraft(props.profileName), [props.profileName]);

  return (
    <section className="screen profile-screen">
      <h1 className="settings-title">프로필</h1>

      <div className="card profile-hero">
        {/* 설정 내 프로필의 크기·투명도 설정을 히어로에도 그대로 반영한다. */}
        <span style={{ opacity: prefs.stageOpacity, lineHeight: 0 }}>
        <Character
          bare
          label={name}
          size={Math.round(96 * prefs.characterScale)}
          bodyColor={props.cushionColor}
          variant={prefs.variant}
          custom={props.myCustom ?? null}
          swirl={props.swirl}
          pose={
            props.effectivePresence === 'offline'
              ? 'sleep'
              : props.effectivePresence === 'away'
                ? 'doze'
                : 'idle'
          }
        />
        </span>
        <span className="profile-name">{name}</span>
        <span className="profile-presence">
          <span
            className={`presence-dot presence-${props.effectivePresence}`}
            aria-hidden="true"
          />
          {PRESENCE_LABEL[props.effectivePresence]}
          {prefs.presenceMode === 'auto' ? ' · 자동' : ' · 고정'}
        </span>
        <span className="profile-status">
          {prefs.statusEmoji} {prefs.statusMessage.trim() || '옆자리를 지키는 중'}
        </span>
        <span className="demo-badge">
          {props.quitCampaign ? MODE_LABEL[props.mode] : '캐릭터 메신저'}
        </span>
      </div>

      <div className="card settings-card">
        <span className="cell-label">닉네임</span>
        <div className="nickname-row">
          <input
            className="text-input"
            value={nicknameDraft}
            maxLength={20}
            placeholder="예: 은상 (1~20자)"
            aria-label="닉네임"
            onChange={(e) => {
              setNicknameDraft(e.target.value);
              setNicknameMsg(null);
            }}
          />
          <button
            type="button"
            className="sub-btn nickname-save"
            disabled={saving || nicknameDraft.trim() === props.profileName.trim()}
            onClick={async () => {
              const checked = validateNickname(nicknameDraft);
              if (!checked.ok) {
                setNicknameMsg(checked.reason);
                return;
              }
              setSaving(true);
              try {
                const msg = await props.onSaveNickname(checked.value);
                setNicknameMsg(msg);
                props.onNotice(msg);
              } catch (e) {
                setNicknameMsg(
                  e instanceof Error && !(e as { code?: string }).code
                    ? e.message
                    : errorMessage(e),
                );
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? '저장 중…' : '저장'}
          </button>
        </div>
        {nicknameMsg && <p className="hint block">{nicknameMsg}</p>}

        <span className="cell-label">내 상태</span>
        <div className="segmented" role="radiogroup" aria-label="내 상태">
          <button
            type="button"
            role="radio"
            aria-checked={prefs.presenceMode === 'auto'}
            className={prefs.presenceMode === 'auto' ? 'segment picked' : 'segment'}
            onClick={() => onPrefs({ presenceMode: 'auto' })}
          >
            자동
          </button>
          {(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => {
            const picked = prefs.presenceMode === 'manual' && prefs.presence === p;
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={picked}
                className={picked ? 'segment picked' : 'segment'}
                onClick={() => onPrefs({ presenceMode: 'manual', presence: p })}
              >
                <span className={`presence-dot presence-${p}`} aria-hidden="true" />
                {PRESENCE_LABEL[p]}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className="card profile-record-card"
        aria-label={props.quitCampaign ? '오늘 기록 열기' : '대화 기록 열기'}
        onClick={props.onOpenRecord}
      >
        <span className="profile-record-text">
          <span className="cell-label">{props.quitCampaign ? '오늘 기록' : '대화 기록'}</span>
          <strong>{summary.headline}</strong>
          {summary.detail && <span className="hint block">{summary.detail}</span>}
        </span>
        <span className="home-card-arrow" aria-hidden="true"><LineIcon name="chevronRight" size={20} /></span>
      </button>

      <div className="card settings-card">
        <span className="cell-label">계정</span>
        {props.authUser ? (
          <>
            <p className="profile-account account-identity">
              <span>
                {props.authUser.name}
                {props.authUser.email ? ` · ${props.authUser.email}` : ''}
              </span>
              <AuthProviderBadge provider={props.authUser.authProvider} />
            </p>
            <div className="sub-row">
              <button type="button" className="sub-btn" onClick={() => props.onOpenAccount()}>
                계정 관리
              </button>
              <button
                type="button"
                className="primary"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  try {
                    await props.onLogout();
                  } finally {
                    setLoggingOut(false);
                  }
                }}
              >
                {loggingOut ? '로그아웃 중…' : '로그아웃'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="hint block">로그인 없이도 쓸 수 있어요. 실제 친구와 주고받을 때만 필요해요.</p>
            <div className="sub-row">
              <button type="button" className="primary" onClick={() => props.onOpenAccount('login')}>
                로그인
              </button>
              <button type="button" className="sub-btn" onClick={() => props.onOpenAccount('register')}>
                회원가입
              </button>
            </div>
          </>
        )}
      </div>

      <button
        type="button"
        className="group-entry-card"
        aria-label="캐릭터 만들기·공유판 열기"
        onClick={props.onOpenCharacters}
      >
        <span className="group-entry-icon" aria-hidden="true">
          <LineIcon name="palette" size={24} />
        </span>
        <span className="group-entry-text">
          <strong>내 도트 캐릭터</strong>
          <span>
            {props.myCustom
              ? `“${props.myCustom.name}” 적용 중 · 만들기·공유판·즐겨찾기`
              : '직접 찍어 만들기 · 공유판 랭킹·즐겨찾기'}
          </span>
        </span>
        <span className="group-entry-arrow" aria-hidden="true"><LineIcon name="chevronRight" size={22} /></span>
      </button>

      <button
        type="button"
        className="group-entry-card"
        aria-label="설정 열기"
        onClick={props.onOpenSettings}
      >
        <span className="group-entry-icon" aria-hidden="true">
          <LineIcon name="sliders" size={24} />
        </span>
        <span className="group-entry-text">
          <strong>설정</strong>
          <span>내 캐릭터(종류·색·크기·투명도) · 그룹 · 기록 · 계정</span>
        </span>
        <span className="group-entry-arrow" aria-hidden="true"><LineIcon name="chevronRight" size={22} /></span>
      </button>
    </section>
  );
}
