// 설정 창: 왼쪽 아이콘+라벨 사이드바 + 큰 제목 + 한 줄 설명 +
// 카드형 행(아이콘+제목+설명+토글/슬라이더/드롭다운). 카테고리·항목
// 배치는 웹 설정과 같다(shared/panelTabs.ts): 캐릭터 종류·색·크기·
// 투명도·이름표·김은 내 프로필, 말풍선은 표시, 위치·모니터는 화면
// 배치, 소리는 소리, 단축키·제스처는 바로 가기 키, 버전·약관은 정보.
// 기존 기능은 카테고리에 재배치만 했고 삭제하지 않았다. 없는 기능
// (선물/상점/의자/오브젝트/배경)은 만들지 않는다. 자동 실행·모니터 선택·
// 단축키는 실제 동작하는 것만 표시한다.
// 그룹 만들기/가입/삭제는 ServerGroups가 이 창 안에서 끝내고, 기록
// 카테고리는 기록 탭과 같은 본문(recordContent)을 재사용한다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Character, type Presence } from './Character';
import type { ChatEntry } from '../shared/chat';
import { ChatHistoryRows } from './ChatHistoryList';
import type { ActivitySettings, DisplayInfo, MyActivity } from '../shared/types';
import {
  BUBBLE_THEMES,
  CHARACTER_COLORS,
  CHARACTER_KINDS,
  DesktopSettings,
  STATUS_EMOJIS,
  type CharacterKind,
  type ThemeMode,
} from '../shared/desktopSettings';
import { PRESENCE_LABEL, type PresenceState } from '../shared/presence';
import { QUIT_MODE_LABEL, type QuitMode } from '../shared/quit';
import {
  settingsCategories,
  type SettingsCategory,
} from '../shared/panelTabs';
import { ONBOARDING_COPY } from '../shared/onboarding';
import { playSound } from './sound';
import { NICKNAME_MAX_LENGTH } from '../shared/nickname';
import { AccountSection } from './Account';
import { LineIcon, type LineIconName } from './LineIcon';
import { ServerGroups, type ServerGroupsState } from './ServerGroups';
import type { AppliedCustomCharacter } from '../shared/customCharacter';
import {
  API_BASE,
  AUTH_CHANGED_EVENT,
  USER_KEY,
  WEB_BASE,
  buildActivityDetail,
  clearAuthToken,
  isLoggedIn,
  checkServerHealth,
  composeActivityText,
  detailLinkFor,
  openExternal,
  type ServerGroup,
} from './serverApi';
import pkg from '../../package.json';
import {
  CONTACT_EMAIL,
  contactMailto,
  desktopPlatformLabel,
} from '../shared/contact';

const MANUAL_PRESETS = ['음악 듣는 중', '문서 작업 중', '쉬는 중', '커피 마시는 중', '산책 중'];

export interface SettingsFriend {
  id: string;
  name: string;
  color: string;
  kind: CharacterKind;
  presence: Presence;
  /** 주민 태그 */
  tag?: string;
  /** 성격·일과 한 줄(주민) */
  sub?: string;
}

interface Props {
  settings: DesktopSettings;
  onChange: (patch: Partial<DesktopSettings>) => void;
  /** 지금 캐릭터에 표시되는 유효 상태(자동 판정 또는 수동 값) */
  effectivePresence: PresenceState;
  /** 자동 판정 결과. 자동 모드에서 현재 판정 상태로 보여준다 */
  autoPresence: PresenceState;
  /** 시스템 전체 무입력을 받는 환경인지(Electron). 아니면 이 창 상호작용만으로 판정 */
  systemIdleAvailable: boolean;
  myName: string;
  /** 닉네임 검증·저장·서버 동기화. 결과 안내 문구를 돌려준다 */
  onSaveNickname: (name: string) => Promise<{ ok: boolean; message: string }>;
  cushionColor: string;
  onCushionColor: (color: string) => void;
  activity: MyActivity;
  onActivitySettings: (patch: Partial<ActivitySettings>) => void;
  onReplayOnboarding: () => void;
  onHide: () => void;
  onQuit: () => void;
  /** 대화 기록. ChatBar 기록 팝오버와 같은 저장소·같은 상태를 본다 */
  chatHistory: ChatEntry[];
  onClearChatHistory: () => void;
  /** 기록 탭에서 바로 채팅 보내기(말풍선·기록은 App의 sendChat이 맡는다) */
  onSendChat?: (text: string) => void;
  /** 지금 무대 그룹 친구 목록(버튼 없음, 제스처만) */
  friends: SettingsFriend[];
  /** 값이 바뀌면 계정 카테고리를 연다(그룹 섹션의 로그인 진입점) */
  focusAccountNonce?: number;
  /** 처음 열 카테고리(?settings= 재현용) */
  initialCategory?: SettingsCategory;
  localFileUrls?: Record<string, string>;
  onDownloadFile?: (entry: ChatEntry) => void;
  /** 감연 캠페인 온/오프(기본 OFF). 켰을 때만 감연 요소가 나타난다 */
  quitCampaignOn: boolean;
  onQuitCampaignOn: (on: boolean) => void;
  /** 캠페인 세부 방식(줄이는 연습/끊는 중). 꺼져 있으면 messenger */
  quitMode: QuitMode;
  onQuitMode: (mode: QuitMode) => void;
  pacemakerNameplate: boolean;
  onPacemakerNameplate: (v: boolean) => void;
  pacemakerInConceal: boolean;
  onPacemakerInConceal: (v: boolean) => void;
  /** 기록 본문 중 감연 부분(오늘·페이스·발자국·막대·공유). 모바일 기록 순서대로 배치한다 */
  recordContent: ReactNode;
  /** 기록 본문 중 내보내기/가져오기/기록 삭제 부분(대화 기록 뒤에 온다) */
  recordDataContent?: ReactNode;
  /** 계정 기록 백업용 내보내기 코드 */
  backupCode?: string;
  /** 계정 기록 복원 */
  onRestoreRecord?: (code: string) => boolean;
  serverGroups: ServerGroup[];
  serverGroupsState: ServerGroupsState;
  serverGroupId: string;
  onSelectServerGroup: (id: string) => void;
  onServerGroupsChange: (groups: ServerGroup[]) => void;
  onRefreshServerGroups: () => void;
  /** 도트 캐릭터 적용/해제(로컬 설정 + 서버 PUT은 App이 맡는다) */
  onCustomCharacterChange?: (applied: AppliedCustomCharacter | null) => void;
  /** 캐릭터 탭(도트 에디터·공유판) 열기. 웹 설정의 진입 카드와 같다. */
  onOpenCharacters?: () => void;
}

function CardRow({
  icon,
  iconClassName,
  title,
  description,
  children,
  stacked,
}: {
  icon: LineIconName;
  /** 상태 색이 필요한 행만(서버 연결 등). 기본은 무채색 선 아이콘이다 */
  iconClassName?: string;
  title: string;
  description?: string;
  children?: ReactNode;
  /** 컨트롤을 제목 아래 전체 너비로 둘 때(입력·그리드·슬라이더) */
  stacked?: boolean;
}) {
  return (
    <div className={`card-row${stacked ? ' card-row-stacked' : ''}`}>
      <span className={`card-row-icon${iconClassName ? ` ${iconClassName}` : ''}`} aria-hidden="true">
        <LineIcon name={icon} size={21} />
      </span>
      <div className="card-row-body">
        <strong>{title}</strong>
        {description ? <p>{description}</p> : null}
        {stacked ? children : null}
      </div>
      {!stacked && children ? <div className="card-row-control">{children}</div> : null}
    </div>
  );
}

function ToggleControl({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      className="switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function RangeControl({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="range-row card-range">
      <span>
        {label} <em>{format(value)}</em>
      </span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ChatHistorySection({
  history,
  onClear,
  onSendChat,
  localFileUrls,
  onDownloadFile,
}: {
  history: ChatEntry[];
  onClear: () => void;
  onSendChat?: (text: string) => void;
  localFileUrls?: Record<string, string>;
  onDownloadFile?: (entry: ChatEntry) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !onSendChat) return;
    setDraft('');
    onSendChat(text);
  };
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [history.length]);

  return (
    <>
      <div className="settings-history-head chat-sticky-bar">
        <span className="settings-history-title"><LineIcon name="chat" size={16} /> 대화 {history.length}개</span>
        <button type="button" className="ghost" disabled={history.length === 0}
          onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}><LineIcon name="arrow-up" size={14} /> 맨 위</button>
        <button type="button" className="ghost" disabled={history.length === 0}
          onClick={() => { const el = scrollRef.current; el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }}><LineIcon name="arrow-down" size={14} /> 맨 아래</button>
        <button
          type="button"
          className="ghost danger-text"
          disabled={history.length === 0}
          onClick={() => {
            if (window.confirm('대화 기록을 모두 지울까요? 되돌릴 수 없어요.')) onClear();
          }}
        >
          기록 지우기
        </button>
      </div>
      <p className="note">최근 3일만 이 기기에 남아요.</p>
      <div className="settings-history" ref={scrollRef} role="log" aria-label="대화 기록">
        {history.length === 0 ? (
          <p className="note">아직 대화가 없어요. 채팅 입력창에서 한마디 건네보세요.</p>
        ) : (
          <ChatHistoryRows
            history={history}
            localFileUrls={localFileUrls}
            onDownloadFile={onDownloadFile}
          />
        )}
      </div>
      {onSendChat && (
        <form className="chat-bar record-chat-bar" onSubmit={send}>
          <input
            className="chat-input"
            value={draft}
            maxLength={80}
            placeholder="여기서 바로 말하기"
            aria-label="메시지 입력"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="chat-send" disabled={!draft.trim()} aria-label="보내기">
            <LineIcon name="arrow-up" size={19} />
          </button>
        </form>
      )}
    </>
  );
}

const SHORTCUTS: { keys: string[]; title: string; description: string; icon: LineIconName }[] = [
  { keys: ['Ctrl', 'Alt', 'M'], title: '캐릭터 가리기 / 다시 보기', description: '무대 캐릭터를 숨기거나 다시 보여줘요.', icon: 'eye-off' },
  { keys: ['Ctrl', 'Alt', 'I'], title: '채팅 입력창 포커스', description: '채팅 입력창으로 바로 이동해요.', icon: 'pencil' },
  { keys: ['Ctrl', 'Alt', 'H'], title: '대화 기록 열기 / 닫기', description: '최근 대화 기록을 열거나 닫아요.', icon: 'history' },
  { keys: ['Ctrl', 'Alt', '1~3'], title: '로컬 그룹 전환', description: '무대 로컬 그룹 1~3번으로 바꿔요.', icon: 'users' },
];

const GESTURES: { gesture: string; title: string; description: string; icon: LineIconName }[] = [
  { gesture: '친구 클릭', title: '말랑공 던지기', description: '맞아도 말풍선 문구는 없어요.', icon: 'ball' },
  { gesture: '내 캐릭터 더블클릭', title: '커졌다 작아지기', description: '내 캐릭터만 커졌다 작아지고, 상대에게도 보여요.', icon: 'expand' },
  { gesture: '내 캐릭터 클릭', title: '채팅 포커스', description: '채팅 입력을 바로 열어요. 감연 캠페인을 켜면 오늘 기록도 함께 열려요.', icon: 'chat' },
  { gesture: '길게 누르기', title: '자리 고정 / 해제', description: '내 화면에서만 고정돼요. 내 캐릭터·상대 모두 돼요.', icon: 'pin' },
  { gesture: '캐릭터 끌기', title: '자리 옮기기', description: '드래그 중 꾹 누르면 놓을 때 고정돼요.', icon: 'move' },
  { gesture: '캐릭터 호버', title: '활동·음악 보기', description: '활동과 음악은 호버할 때만 알약으로 보여요.', icon: 'eye' },
];

export function SettingsPanel(props: Props) {
  const {
    settings: s,
    onChange,
    effectivePresence,
    autoPresence,
    systemIdleAvailable,
    myName,
    onSaveNickname,
    cushionColor,
    onCushionColor,
    activity,
    onActivitySettings,
    onReplayOnboarding,
    onHide,
    onQuit,
    chatHistory,
    onClearChatHistory,
    onSendChat,
    friends,
    focusAccountNonce = 0,
    initialCategory = 'profile',
    localFileUrls,
    onDownloadFile,
    quitCampaignOn,
    onQuitCampaignOn,
    quitMode,
    onQuitMode,
    pacemakerNameplate,
    onPacemakerNameplate,
    pacemakerInConceal,
    onPacemakerInConceal,
    recordContent,
    recordDataContent,
    backupCode,
    onRestoreRecord,
    serverGroups,
    serverGroupsState,
    serverGroupId,
    onSelectServerGroup,
    onServerGroupsChange,
    onRefreshServerGroups,
    onCustomCharacterChange,
    onOpenCharacters,
  } = props;

  const [category, setCategory] = useState<SettingsCategory>(initialCategory);
  useEffect(() => {
    if (focusAccountNonce > 0) setCategory('account');
  }, [focusAccountNonce]);
  const [nicknameDraft, setNicknameDraft] = useState(myName);
  const [nicknameMessage, setNicknameMessage] = useState('');
  useEffect(() => setNicknameDraft(myName), [myName]);

  const [displays, setDisplays] = useState<DisplayInfo[] | null>(null);
  useEffect(() => {
    if (category !== 'layout' || typeof window === 'undefined' || !window.morak) return;
    let alive = true;
    void window.morak.getDisplays().then((list) => {
      if (alive) setDisplays(list);
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [category]);

  const [health, setHealth] = useState<'checking' | 'ok' | 'fail'>('checking');
  const checkHealth = () => {
    setHealth('checking');
    void checkServerHealth().then((ok) => setHealth(ok ? 'ok' : 'fail'));
  };
  useEffect(() => {
    if (category === 'info') checkHealth();
    // 카테고리를 열 때만 확인한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  const categories = settingsCategories();
  const current = categories.find((c) => c.id === category) ?? categories[0];
  const saveNickname = () =>
    void onSaveNickname(nicknameDraft).then((r) => setNicknameMessage(r.message));

  // 설정 상단 고정 계정 행(모바일과 같다): 로그인 상태·방식·로그아웃을
  // 카테고리와 무관하게 맨 위에 보여준다.
  const [authUser, setAuthUser] = useState<{
    name: string;
    email: string | null;
    authProvider?: string | null;
  } | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    const sync = () => {
      setLoggedIn(isLoggedIn());
      try {
        const raw = localStorage.getItem(USER_KEY);
        setAuthUser(raw ? JSON.parse(raw) : null);
      } catch {
        setAuthUser(null);
      }
    };
    sync();
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, sync);
  }, []);
  const providerLabel =
    authUser?.authProvider === 'kakao'
      ? '카카오로 로그인'
      : authUser?.authProvider === 'google'
        ? 'Google로 로그인'
        : authUser?.authProvider === 'email'
          ? '이메일로 로그인'
          : null;
  const logoutFromHeader = async () => {
    setLoggingOut(true);
    try {
      const { loadToken } = await import('./serverApi');
      const token = loadToken();
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Platform': 'desktop',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: '{}',
      }).catch(() => undefined);
    } catch {
      /* 무시 */
    }
    await clearAuthToken();
    localStorage.removeItem(USER_KEY);
    setLoggingOut(false);
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  };

  // 정보 카테고리 업데이트 확인(모바일 버전 섹션과 같은 자리)
  const [updateState, setUpdateState] = useState<
    'idle' | 'checking' | 'latest' | 'available' | 'fail'
  >('idle');
  const [latestVersion, setLatestVersion] = useState('');
  const checkUpdate = async () => {
    setUpdateState('checking');
    try {
      const res = await fetch(`${WEB_BASE}/desktop-version.json`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('bad');
      const data = (await res.json()) as { version?: string };
      setLatestVersion(data.version ?? '');
      setUpdateState(
        data.version && data.version !== pkg.version ? 'available' : 'latest',
      );
    } catch {
      setUpdateState('fail');
    }
  };

  return (
    <div className="settings-layout">
      <nav className="settings-sidebar" aria-label="설정 카테고리">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={category === c.id ? 'settings-nav active' : 'settings-nav'}
            aria-current={category === c.id ? 'page' : undefined}
            onClick={() => setCategory(c.id)}
          >
            <span className="settings-nav-icon" aria-hidden="true"><LineIcon name={c.icon} size={19} /></span>
            <span className="settings-nav-label">{c.label}</span>
          </button>
        ))}
      </nav>

      <div className="settings-content">
        <div className="card-row settings-account-head">
          <span className="card-row-icon" aria-hidden="true"><LineIcon name="user" size={21} /></span>
          <div className="card-row-body">
            {loggedIn ? (
              <>
                <strong>
                  {authUser
                    ? `${authUser.name}${authUser.email ? ` · ${authUser.email}` : ''}`
                    : '로그인 중'}
                </strong>
                {providerLabel ? <p>{providerLabel}</p> : null}
              </>
            ) : (
              <p>로그인하면 실제 친구와 그룹을 만들 수 있어요.</p>
            )}
          </div>
          <div className="card-row-control row">
            {loggedIn ? (
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void logoutFromHeader()}
              >
                {loggingOut ? '로그아웃 중…' : '로그아웃'}
              </button>
            ) : (
              <>
                <button type="button" onClick={() => setCategory('account')}>
                  로그인
                </button>
                <button type="button" onClick={() => setCategory('account')}>
                  회원가입
                </button>
              </>
            )}
          </div>
        </div>
        <header className="settings-head">
          <h2>{current.label}</h2>
          <p>{current.description}</p>
        </header>

        {category === 'profile' && (
          <>
            <div className="profile-preview">
              <Character
                name={myName || '나'}
                bodyColor={cushionColor}
                kind={s.characterKind}
                custom={s.customCharacter}
                presence={effectivePresence}
                bubble={null}
                mini
                displayScale={s.charSize}
                opacity={s.charOpacity}
                onHoverChange={() => undefined}
                onClick={() => undefined}
              />
              <div className="profile-preview-text">
                <strong>{s.statusEmoji} {myName || '나'}</strong>
                <span>{s.statusMessage || '상태 메시지가 없어요'}</span>
                <span>
                  {s.presenceMode === 'auto' ? '자동' : '수동'} · {PRESENCE_LABEL[effectivePresence]}
                </span>
                {activity.settings.detailSharing && s.musicSharing && s.musicTitle ? (
                  <span className="profile-music"><LineIcon name="music" size={14} /> {s.musicTitle}</span>
                ) : null}
              </div>
              {s.showNameplate && (
                <span className="nameplate nameplate-preview">
                  <span className={`dot dot-${effectivePresence}`} />
                  {myName || '나'} <span className="nameplate-me">· 나</span>
                </span>
              )}
              <span
                className="bubble bubble-preview-inline"
                style={{ fontSize: `${0.75 * s.bubbleSize}rem`, opacity: s.bubbleOpacity }}
              >
                옆에 앉아 있어요
              </span>
            </div>

            <CardRow icon="pencil" title="닉네임" description={`이름표에 보이는 이름이에요. ${NICKNAME_MAX_LENGTH}자까지 쓸 수 있어요.`} stacked>
              <div className="row nickname-row">
                <input
                  value={nicknameDraft}
                  maxLength={NICKNAME_MAX_LENGTH + 5}
                  placeholder="예: 은상 (1~20자)"
                  aria-label="닉네임"
                  onChange={(e) => setNicknameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveNickname();
                  }}
                />
                <span className="char-count" aria-hidden="true">
                  {[...nicknameDraft].length}/{NICKNAME_MAX_LENGTH}
                </span>
                <button type="button" className="primary-inline" onClick={saveNickname}>
                  저장
                </button>
              </div>
              {nicknameMessage && <p className="note">{nicknameMessage}</p>}
            </CardRow>

            <CardRow icon="chat" title="상태 메시지" description="캐릭터에 호버할 때만 보여요." stacked>
              <input
                className="card-input"
                value={s.statusMessage}
                maxLength={30}
                placeholder="예: 옆자리를 지키는 중"
                aria-label="상태 메시지"
                onChange={(e) => onChange({ statusMessage: e.target.value })}
              />
            </CardRow>
            <CardRow icon="smile" title="상태 이모지" stacked>
              <div className="emoji-row" role="group" aria-label="상태 이모지">
                {STATUS_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    className={s.statusEmoji === e ? 'emoji-chip active' : 'emoji-chip'}
                    aria-pressed={s.statusEmoji === e}
                    aria-label={`상태 이모지 ${e}`}
                    onClick={() => onChange({ statusEmoji: e })}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </CardRow>

            <CardRow
              icon="monitor"
              title="현재 활동 공유"
              description="기본 켜짐. 켜져 있으면 지금 쓰는 앱 이름 같은 상위 활동이 ‘카카오톡 하는 중’처럼 호버할 때만 보여요. 세부 활동(곡명·영상 제목)도 기본으로 켜져 있어 함께 보이니, 세부만 숨기려면 아래 눈을 감아 주세요. 로그인한 경우 서버와 동기화되고, 끄면 서버 문구도 삭제돼요. 창 제목은 읽지 않고 활동 기록은 저장하지 않아요."
            >
              <ToggleControl
                label="현재 활동 공유"
                checked={activity.settings.sharing}
                onChange={(v) => onActivitySettings({ sharing: v })}
              />
            </CardRow>
            <CardRow
              icon={activity.settings.detailSharing ? 'eye' : 'eye-off'}
              title="세부 활동 보이기"
              description={
                activity.settings.detailSharing
                  ? '눈 뜸(기본) · 곡명·영상 제목 같은 세부까지 함께 보여요.'
                  : '눈 감음 · 세부만 숨고 앱 이름 같은 상위 활동은 그대로 보여요.'
              }
            >
              <button
                type="button"
                className="activity-eye-btn"
                aria-pressed={activity.settings.detailSharing}
                aria-label={
                  activity.settings.detailSharing
                    ? '세부 활동 숨기기'
                    : '세부 활동 보이기'
                }
                onClick={() =>
                  onActivitySettings({
                    detailSharing: !activity.settings.detailSharing,
                  })
                }
              >
                <LineIcon
                  name={activity.settings.detailSharing ? 'eye' : 'eye-off'}
                  size={22}
                />
              </button>
            </CardRow>
            

            <CardRow
              icon="music"
              title="재생 중인 음악 공유"
              description="세부 활동이에요. 위 눈을 뜬 경우에만 곡명이 함께 보여요. 곡은 직접 입력해요."
            >
              <ToggleControl
                label="재생 중인 음악 공유"
                checked={s.musicSharing}
                onChange={(v) => onChange({ musicSharing: v })}
              />
            </CardRow>
            {s.musicSharing && (
            <CardRow icon="headphones" title="지금 듣는 곡" stacked>
              <input
                className="card-input"
                value={s.musicTitle}
                maxLength={40}
                placeholder="예: 아이유 — 밤편지"
                aria-label="지금 듣는 곡"
                disabled={!s.musicSharing}
                onChange={(e) => onChange({ musicTitle: e.target.value })}
              />
              <input
                className="card-input"
                value={s.musicUrl}
                maxLength={500}
                placeholder="곡 링크 (선택, 비우면 이름 검색으로 열려요)"
                aria-label="곡 링크"
                disabled={!s.musicSharing}
                onChange={(e) => onChange({ musicUrl: e.target.value })}
              />
              {activity.settings.sharing &&
              activity.settings.detailSharing &&
              detailLinkFor(
                buildActivityDetail(s.musicSharing, s.musicTitle),
                s.musicUrl,
              ) ? (
                <button
                  type="button"
                  className="member-activity-link"
                  onClick={() =>
                    openExternal(
                      detailLinkFor(
                        buildActivityDetail(s.musicSharing, s.musicTitle),
                        s.musicUrl,
                      )!,
                    )
                  }
                >
                  내 세부 링크 확인하기 🔗
                </button>
              ) : null}
            </CardRow>
            )}

            <CardRow icon="presence" title="내 상태" description={`기본은 자동이에요. 지금은 ${PRESENCE_LABEL[effectivePresence]}으로 보여요.`} stacked>
              <div className="segmented" role="group" aria-label="내 상태">
                <button
                  type="button"
                  className={s.presenceMode === 'auto' ? 'active' : ''}
                  aria-pressed={s.presenceMode === 'auto'}
                  onClick={() => onChange({ presenceMode: 'auto' })}
                >
                  자동
                </button>
                {(
                  [
                    ['online', '활동중'],
                    ['away', '자리비움'],
                    ['offline', '오프라인'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={
                      s.presenceMode === 'manual' && s.manualPresence === value
                        ? 'active'
                        : ''
                    }
                    aria-pressed={
                      s.presenceMode === 'manual' && s.manualPresence === value
                    }
                    onClick={() =>
                      onChange({ presenceMode: 'manual', manualPresence: value })
                    }
                  >
                    <span className={`dot dot-${value} presence-dot`} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </CardRow>
            <CardRow icon="presence" title="자동 자리비움" description="자동 상태일 때 이 시간 동안 조작이 없으면 자리비움으로 바뀌어요." stacked>
              <div className="segmented" role="group" aria-label="자동 자리비움">
                {(
                  [
                    [0, '안 함'],
                    [1, '1분'],
                    [3, '3분'],
                    [5, '5분'],
                    [10, '10분'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={s.awayMinutes === value ? 'active' : ''}
                    aria-pressed={s.awayMinutes === value}
                    onClick={() => onChange({ awayMinutes: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="note">
                {s.presenceMode === 'auto'
                  ? `자동 판정 중 · 현재 ${PRESENCE_LABEL[autoPresence]}. ` +
                    (s.awayMinutes > 0
                      ? `${systemIdleAvailable ? 'PC 전체에서' : '이 창에서'} ${s.awayMinutes}분 입력이 없으면 자리비움, 1시간이면 오프라인으로 바뀌어요.`
                      : '자리비움 전환은 꺼져 있고, 1시간 입력이 없으면 오프라인으로 바뀌어요.')
                  : `수동 설정 중 · ${PRESENCE_LABEL[s.manualPresence]}. 자동을 누르면 입력 상태에 따라 자동으로 판정해요.`}
              </p>
            </CardRow>

            <h3 className="settings-subhead">꾸미기</h3>
            <CardRow
              icon="grid"
              title="도트 캐릭터 만들기 · 공유"
              description="직접 찍어 만든 캐릭터와 공유판 랭킹·좋아요·즐겨찾기는 캐릭터 탭에서 해요. 공유 등록은 심사 후 공개돼요."
              stacked
            >
              <button
                type="button"
                className="character-entry-btn"
                aria-label="캐릭터 탭 열기"
                onClick={() => onOpenCharacters?.()}
              >
                <span>
                  <strong>내 도트 캐릭터</strong>
                  <span>
                    {s.customCharacter
                      ? `“${s.customCharacter.name}” 적용 중 · 만들기·공유판·즐겨찾기`
                      : '도트 찍어 만들기 · 공유판·즐겨찾기'}
                  </span>
                </span>
                <LineIcon name="chevron-right" size={20} />
              </button>
            </CardRow>
            <CardRow icon="palette" title="캐릭터" stacked>
              <div className="kind-row" role="group" aria-label="캐릭터 종류">
                {CHARACTER_KINDS.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    className={!s.customCharacter && s.characterKind === k.id ? 'kind-card active' : 'kind-card'}
                    aria-pressed={!s.customCharacter && s.characterKind === k.id}
                    onClick={() => onChange({ characterKind: k.id })}
                  >
                    {!s.customCharacter && s.characterKind === k.id && (
                      <span className="kind-check" aria-hidden="true"><LineIcon name="check" size={12} /></span>
                    )}
                    <Character
                      name={k.label}
                      bodyColor={cushionColor}
                      kind={k.id}
                      presence="online"
                      bubble={null}
                      mini
                      onHoverChange={() => undefined}
                      onClick={() => undefined}
                    />
                    <span>{k.label}</span>
                  </button>
                ))}
              </div>
            </CardRow>
            <CardRow icon="palette" title="색상" stacked>
              <div className="swatch-row" role="group" aria-label="캐릭터 색상">
                {CHARACTER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={!s.customCharacter && cushionColor === c ? 'swatch active' : 'swatch'}
                    style={{ background: c }}
                    aria-label={`색상 ${c}`}
                    aria-pressed={!s.customCharacter && cushionColor === c}
                    onClick={() => onCushionColor(c)}
                  >
                    {!s.customCharacter && cushionColor === c ? <LineIcon name="check" size={14} /> : null}
                  </button>
                ))}
              </div>
              {s.customCharacter && (
                <p className="note">
                  지금은 도트 캐릭터 '{s.customCharacter.name}'을(를) 쓰고 있어요.
                  위 프리셋 종류·색을 고르면 도트 적용이 해제돼요.
                </p>
              )}
            </CardRow>

            <CardRow icon="expand" title="캐릭터 크기" description="무대 전원 같은 크기예요. 실제 크기로 미리 보여줘요." stacked>
              <div className="size-preview" aria-label={`실제 크기 미리보기 ${Math.round(56 * s.charSize)}px, 불투명도 ${Math.round(s.charOpacity * 100)}%`}>
                <Character
                  name={myName || '나'}
                  bodyColor={cushionColor}
                  kind={s.characterKind}
                  custom={s.customCharacter}
                  presence={effectivePresence}
                  bubble={null}
                  mini
                  displayScale={s.charSize}
                  opacity={s.charOpacity}
                  onHoverChange={() => undefined}
                  onClick={() => undefined}
                />
                <span className="size-preview-label">
                  무대 실제 크기 {Math.round(56 * s.charSize)}px · {Math.round(s.charSize * 100)}%
                </span>
              </div>
              <RangeControl
                label="캐릭터 크기"
                value={s.charSize}
                min={0.6}
                max={1.6}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onChange({ charSize: v })}
              />
            </CardRow>
            <CardRow icon="eye" title="캐릭터 불투명도" stacked>
              <RangeControl
                label="캐릭터 불투명도"
                value={s.charOpacity}
                min={0.5}
                max={1}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onChange({ charOpacity: v })}
              />
            </CardRow>
            <CardRow icon="tag" title="이름표 표시" description="상태 점과 닉네임 알약을 캐릭터 아래에 보여줘요.">
              <ToggleControl
                label="이름표 표시"
                checked={s.showNameplate}
                onChange={(v) => onChange({ showNameplate: v })}
              />
            </CardRow>
            <CardRow icon="wind" title="머리 위 김 한 줄" description="전원 같은 김이에요. 개수·상태와 무관해요.">
              <ToggleControl
                label="머리 위 김 한 줄"
                checked={s.showSteam}
                onChange={(v) => onChange({ showSteam: v })}
              />
            </CardRow>
            <h3 className="settings-subhead">데스크톱 전용</h3>
            <CardRow
              icon="pin"
              title="수동 활동 문구"
              description={`감지가 안 될 때 쓰는 문구예요. 상대에게 보이는 미리보기: ${
                activity.settings.sharing
                  ? (composeActivityText(
                      activity.label ?? activity.previewLabel,
                      activity.settings.detailSharing
                        ? buildActivityDetail(s.musicSharing, s.musicTitle)
                        : null,
                    ) ?? '말풍선 없음')
                  : '활동 비공개'
              }`}
              stacked
            >
              <select
                className="card-input"
                value={activity.settings.manualStatus ?? ''}
                aria-label="수동 활동 문구"
                onChange={(e) => onActivitySettings({ manualStatus: e.target.value || null })}
              >
                <option value="">표시 안 함</option>
                {MANUAL_PRESETS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </CardRow>
            
          </>
        )}

        {category === 'groups' && (
          <>
            <ServerGroups
              groups={serverGroups}
              state={serverGroupsState}
              selectedId={serverGroupId}
              onSelect={onSelectServerGroup}
              onGroupsChange={onServerGroupsChange}
              onRefresh={onRefreshServerGroups}
              onNeedLogin={() => setCategory('account')}
              myCharacter={{
                kind: s.characterKind,
                color: cushionColor,
                custom: s.customCharacter,
              }}
            />
            <h3 className="settings-subhead">옆자리 주민</h3>
            <p className="note">실제 사람이 아닌 주민이에요. 친구 클릭=말랑공 · 내 캐릭터 더블클릭=커지기 · 길게 누르기=고정</p>
            {friends.filter((f) => f.tag === '주민').length === 0 ? (
              <p className="note">지금 무대에 앉은 주민이 없어요.</p>
            ) : (
              <ul className="friend-list">
                {friends.filter((f) => f.tag === '주민').map((f) => (
                  <li key={f.id} className="friend-row">
                    <div className="friend-head">
                      <Character
                        name={f.name}
                        bodyColor={f.color}
                        kind={f.kind}
                        presence={f.presence}
                        bubble={null}
                        mini
                        onHoverChange={() => undefined}
                        onClick={() => undefined}
                      />
                      <div className="friend-meta">
                        <strong>{f.name}</strong>
                        {f.tag && <span className="role-tag">{f.tag}</span>}
                        {f.sub && <span className="friend-sub">{f.sub}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {category === 'records' && (
          <>
            {!quitCampaignOn && (
              <>
                <h3 className="settings-subhead">대화 기록</h3>
                <ChatHistorySection
                  history={chatHistory}
                  onClear={onClearChatHistory}
                  onSendChat={onSendChat}
                  localFileUrls={localFileUrls}
                  onDownloadFile={onDownloadFile}
                />
              </>
            )}
            <CardRow
              icon="leaf"
              title="감연 캠페인"
              description={
                quitCampaignOn
                  ? `켜짐 · ${QUIT_MODE_LABEL[quitMode]} · 피웠을 때 +1, 잘못 눌렀을 때 −1`
                  : '기본 꺼짐. 켜면 +1/-1 기록과 요즘의 나 페이스메이커가 나타나요. 꺼도 기존 기록은 지워지지 않아요.'
              }
            >
              <ToggleControl
                label="감연 캠페인"
                checked={quitCampaignOn}
                onChange={onQuitCampaignOn}
              />
            </CardRow>
            {quitCampaignOn && (
              <CardRow icon="leaf" title="감연 방식" stacked>
                  <div className="segmented" role="group" aria-label="감연 방식">
                    {(
                      [
                        ['reduce', '줄이는 연습'],
                        ['quit', '끊는 중'],
                      ] as [QuitMode, string][]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={quitMode === value ? 'active' : ''}
                        aria-pressed={quitMode === value}
                        onClick={() => onQuitMode(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="note">{ONBOARDING_COPY.notice}</p>
              </CardRow>
            )}
            {quitCampaignOn && recordContent}
            {quitCampaignOn && (
              <>
                <CardRow
                  icon="tag"
                  title="요즘의 나 이름표"
                  description="끄면 페이스를 눌러 볼 수 없어요."
                >
                  <ToggleControl
                    label="요즘의 나 이름표"
                    checked={pacemakerNameplate}
                    onChange={onPacemakerNameplate}
                  />
                </CardRow>
                <CardRow
                  icon="eye-off"
                  title="가림 모드"
                  description="개수·발자국 등 감연 요소를 숨겨요."
                >
                  <ToggleControl
                    label="가림 모드"
                    checked={s.conceal}
                    onChange={(v) => onChange({ conceal: v })}
                  />
                </CardRow>
                <CardRow
                  icon="eye-off"
                  title="가림 중에도 요즘의 나 보이기"
                  description="기본 꺼짐. 가림 모드에서는 개수·발자국과 함께 숨겨요."
                >
                  <ToggleControl
                    label="가림 중에도 요즘의 나 보이기"
                    checked={pacemakerInConceal}
                    onChange={onPacemakerInConceal}
                  />
                </CardRow>
                <h3 className="settings-subhead">대화 기록</h3>
                <ChatHistorySection
                  history={chatHistory}
                  onClear={onClearChatHistory}
                  onSendChat={onSendChat}
                  localFileUrls={localFileUrls}
                  onDownloadFile={onDownloadFile}
                />
              </>
            )}
            {recordDataContent}
          </>
        )}

        {category === 'general' && (
          <>
            <CardRow icon="contrast" title="테마" description="기본은 밝게예요. 패널·입력창·도크 색이 바뀌고, 투명한 오버레이 배경은 그대로예요." stacked>
              <div className="segmented" role="group" aria-label="테마">
                {(
                  [
                    ['light', '밝게'],
                    ['dark', '어둡게'],
                    ['system', '시스템'],
                  ] as [ThemeMode, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={s.themeMode === value ? 'active' : ''}
                    aria-pressed={s.themeMode === value}
                    onClick={() => onChange({ themeMode: value, darkMode: value === 'dark' })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </CardRow>
            <CardRow icon="bell-off" title="조용히 모드" description="말풍선·효과음을 끄고 캐릭터를 옅게 해요.">
              <ToggleControl label="조용히 모드" checked={s.quiet} onChange={(v) => onChange({ quiet: v })} />
            </CardRow>
            <CardRow icon="expand" title="글자 크기" description="패널과 도크 글자를 키워요." stacked>
              <div className="segmented" role="group" aria-label="글자 크기">
                {(
                  [
                    [1, '보통'],
                    [1.125, '크게'],
                    [1.25, '아주 크게'],
                  ] as [number, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={s.textScale === value ? 'active' : ''}
                    aria-pressed={s.textScale === value}
                    onClick={() => onChange({ textScale: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </CardRow>
            <CardRow icon="wind" title="움직임 줄이기" description="기기 설정과 별개로 애니메이션과 캐릭터 움직임을 줄여요.">
              <ToggleControl label="움직임 줄이기" checked={s.reduceMotion} onChange={(v) => onChange({ reduceMotion: v })} />
            </CardRow>
            
            
            <CardRow icon="rotate" title="처음 안내" description="캐릭터를 처음부터 다시 골라요. 캠페인 설정과 기록은 그대로예요.">
              <button type="button" onClick={onReplayOnboarding}>처음 안내 다시 보기</button>
            </CardRow>
            <h3 className="settings-subhead">데스크톱 전용</h3>
            <CardRow icon="rocket" title="시작 시 자동 실행" description="로그인 시 함께 켜져요.">
              <ToggleControl
                label="시작 시 자동 실행"
                checked={s.launchAtLogin}
                onChange={(v) => onChange({ launchAtLogin: v })}
              />
            </CardRow>
            <CardRow icon="power" title="UnM 종료" description="캐릭터와 패널을 모두 닫아요.">
              <button type="button" onClick={onQuit}>종료</button>
            </CardRow>
            

          </>
        )}

        {category === 'display' && (
          <>
            <div className="size-preview display-size-preview" aria-label="말풍선 미리보기">
              <Character
                name={myName || '나'}
                bodyColor={cushionColor}
                kind={s.characterKind}
                custom={s.customCharacter}
                presence={effectivePresence}
                bubble={null}
                mini
                displayScale={s.charSize}
                opacity={s.charOpacity}
                onHoverChange={() => undefined}
                onClick={() => undefined}
              />
              <span
                className="bubble bubble-preview-inline"
                style={{ fontSize: `${0.75 * s.bubbleSize}rem`, opacity: s.bubbleOpacity }}
              >
                옆에 앉아 있어요
              </span>
            </div>
            <CardRow icon="chat" title="말풍선" description="표시 시간은 글자 수에 비례해 늘어나요." stacked>
              <RangeControl
                label="표시 시간"
                value={s.bubbleSeconds / 6}
                min={0.5}
                max={2}
                step={0.1}
                format={(v) => `${v.toFixed(1)}배`}
                onChange={(v) => onChange({ bubbleSeconds: v * 6 })}
              />
              <RangeControl
                label="말풍선 크기"
                value={s.bubbleSize}
                min={0.85}
                max={1.25}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onChange({ bubbleSize: v })}
              />
              <RangeControl
                label="말풍선 투명도"
                value={s.bubbleOpacity}
                min={0.55}
                max={1}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onChange({ bubbleOpacity: v })}
              />
              </CardRow>
            <p className="note">상대 클릭=말랑공 던지기 · 내 캐릭터 더블클릭=커지기 · 길게 누르기=내 화면에서만 고정</p>
            <h3 className="settings-subhead">데스크톱 전용</h3>
            <CardRow icon="palette" title="말풍선 컬러" stacked>
              <div className="segmented" role="group" aria-label="말풍선 컬러">
                {BUBBLE_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    className={s.bubbleTheme === theme.id ? 'active' : ''}
                    aria-pressed={s.bubbleTheme === theme.id}
                    onClick={() => onChange({ bubbleTheme: theme.id })}
                  >
                    {theme.label}
                  </button>
                ))}
              </div>
            </CardRow>
          </>
        )}

        {category === 'layout' && (
          <>
            <CardRow icon="layout" title="캐릭터 위치" description="캐릭터가 앉을 화면 가장자리를 골라요." stacked>
              <div className="layout-preview" role="group" aria-label="캐릭터 위치">
                <button
                  type="button"
                  className={s.stageEdge === 'top' ? 'layout-edge layout-edge-top active' : 'layout-edge layout-edge-top'}
                  aria-pressed={s.stageEdge === 'top'}
                  onClick={() => onChange({ stageEdge: 'top' })}
                >
                  상단
                </button>
                <div className="layout-middle">
                  <button
                    type="button"
                    className={s.stageEdge === 'left' ? 'layout-edge layout-edge-left active' : 'layout-edge layout-edge-left'}
                    aria-pressed={s.stageEdge === 'left'}
                    onClick={() => onChange({ stageEdge: 'left' })}
                  >
                    좌측
                  </button>
                  <span className="layout-screen" aria-hidden="true">
                    <span className="layout-screen-label">내 화면</span>
                  </span>
                  <button
                    type="button"
                    className={s.stageEdge === 'right' ? 'layout-edge layout-edge-right active' : 'layout-edge layout-edge-right'}
                    aria-pressed={s.stageEdge === 'right'}
                    onClick={() => onChange({ stageEdge: 'right' })}
                  >
                    우측
                  </button>
                </div>
                <button
                  type="button"
                  className={s.stageEdge === 'bottom' ? 'layout-edge layout-edge-bottom active' : 'layout-edge layout-edge-bottom'}
                  aria-pressed={s.stageEdge === 'bottom'}
                  onClick={() => onChange({ stageEdge: 'bottom' })}
                >
                  하단
                </button>
              </div>
            </CardRow>

            <h3 className="settings-subhead">데스크톱 전용</h3>
            <CardRow icon="monitor" title="모니터" description="무대가 앉을 모니터를 골라요." stacked>
              {typeof window === 'undefined' || !window.morak ? (
                <p className="note">모니터 선택은 데스크톱 앱에서만 할 수 있어요.</p>
              ) : displays === null ? (
                <p className="note">모니터를 불러오는 중이에요…</p>
              ) : (
                <div className="display-list" role="group" aria-label="모니터 선택">
                  {displays.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={d.current ? 'display-option active' : 'display-option'}
                      aria-pressed={d.current}
                      onClick={() =>
                        void window.morak?.selectDisplay(d.id).then(setDisplays).catch(() => undefined)
                      }
                    >
                      <span>{d.label}</span>
                      <small>{d.width}×{d.height}</small>
                      {d.current && <span className="kind-check" aria-hidden="true"><LineIcon name="check" size={12} /></span>}
                    </button>
                  ))}
                </div>
              )}
            </CardRow>
            <CardRow icon="pin" title="항상 위에 표시" description="다른 창보다 앞에 캐릭터를 보여줘요.">
              <ToggleControl
                label="항상 위에 표시"
                checked={s.alwaysOnTop}
                onChange={(v) => onChange({ alwaysOnTop: v })}
              />
            </CardRow>
            <CardRow icon="eye-off" title="지금 가리기" description="Ctrl+Alt+M이나 트레이 메뉴로 다시 볼 수 있어요.">
              <button type="button" onClick={onHide}>가리기</button>
            </CardRow>

          </>
        )}

        {category === 'sound' && (
          <>
            <CardRow icon="bell" title="앱 밖 알림" description="패널을 보고 있지 않을 때 채팅·파일·말랑공을 OS 알림으로 알려요. 내용은 알림에 넣지 않아요.">
              <ToggleControl label="앱 밖 알림" checked={s.notifyOutside} onChange={(v) => onChange({ notifyOutside: v })} />
            </CardRow>
            <CardRow icon="volume" title="말풍선 소리" description="말풍선이 뜰 때 짧은 소리가 나요.">
              <ToggleControl label="말풍선 소리" checked={s.soundOn} onChange={(v) => onChange({ soundOn: v })} />
            </CardRow>
            <CardRow icon="volume" title="던지기 소리" description="눈덩이를 던지고 맞을 때 소리가 나요. 말풍선 소리를 끄면 함께 꺼져요.">
              <ToggleControl label="던지기 소리" checked={s.throwSound} onChange={(v) => onChange({ throwSound: v })} />
            </CardRow>
            <CardRow icon="sliders" title="소리 크기" stacked>
              <RangeControl
                label="소리 크기"
                value={s.soundVolume}
                min={0}
                max={1}
                step={0.05}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => onChange({ soundVolume: v })}
              />
            </CardRow>
            <CardRow icon="chat" title="소리 들어보기" description="현재 크기로 수신음을 미리 들어요.">
              <button type="button" onClick={() => playSound('receive', true, s.soundVolume)}>
                소리 들어보기
              </button>
            </CardRow>
            <h3 className="settings-subhead">데스크톱 전용</h3>
            <CardRow icon="ball" title="던지기 소리 들어보기" description="말랑공을 던질 때 나는 소리예요.">
              <button type="button" onClick={() => playSound('throw', true, s.soundVolume)}>
                들어보기
              </button>
            </CardRow>

          </>
        )}

        {category === 'shortcuts' && (
          <>
            {SHORTCUTS.map((sc) => (
              <CardRow key={sc.title} icon={sc.icon} title={sc.title} description={sc.description}>
                <span className="shortcut-keys">
                  {sc.keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </span>
              </CardRow>
            ))}
            <p className="note">다른 앱이 같은 단축키를 쓰고 있으면 동작하지 않을 수 있어요.</p>
            <h3 className="settings-subhead">제스처</h3>
            {GESTURES.map((g) => (
              <CardRow key={g.title} icon={g.icon} title={g.title} description={g.description}>
                <span className="gesture-label">{g.gesture}</span>
              </CardRow>
            ))}

          </>
        )}

        {category === 'info' && (
          <>
            <h3 className="settings-subhead">버전</h3>
            <CardRow
              icon="leaf"
              title={`UnM v${pkg.version}`}
              description={
                updateState === 'available'
                  ? `새 버전 v${latestVersion}이 있어요. 앱 안에서 자동 업데이트되거나, 다운로드 페이지에서 받을 수 있어요.`
                  : updateState === 'latest'
                    ? '최신 버전이에요.'
                    : updateState === 'fail'
                      ? '업데이트 확인에 실패했어요. 연결을 확인해 주세요.'
                      : '화면 가장자리 캐릭터 메신저. 혼자가 아니라, 옆자리에서 함께해요.'
              }
            >
              <div className="row">
                <button
                  type="button"
                  disabled={updateState === 'checking'}
                  onClick={() => void checkUpdate()}
                >
                  {updateState === 'checking' ? '확인 중…' : '업데이트 확인'}
                </button>
                <button type="button" onClick={() => openExternal(`${WEB_BASE}/download`)}>
                  앱 다운로드 페이지
                </button>
              </div>
            </CardRow>
            <h3 className="settings-subhead">연결 상태</h3>
            <CardRow
              icon="presence"
              iconClassName={`health-${health}`}
              title={
                health === 'ok'
                  ? '온라인'
                  : health === 'fail'
                    ? '오프라인'
                    : '연결 확인 중이에요'
              }
              description={`${loggedIn ? '로그인됨' : '로그인 안 됨'} · 그룹·로그인 서버 상태예요. 기록은 이 기기에도 남아요.`}
            >
              <button type="button" onClick={checkHealth}>다시 확인</button>
            </CardRow>
            <h3 className="settings-subhead">문의하기</h3>
            <CardRow
              icon="mail"
              title="메일로 문의하기"
              description={`메일 앱으로 ${CONTACT_EMAIL}에 보내요. 앱 버전과 플랫폼이 제목에 자동으로 들어가고, 보내기 전에 지울 수 있어요.`}
            >
              <button
                type="button"
                onClick={() =>
                  openExternal(
                    contactMailto(pkg.version, desktopPlatformLabel(navigator)),
                  )
                }
              >
                문의하기 <LineIcon name="external" size={13} />
              </button>
            </CardRow>
            <h3 className="settings-subhead">약관</h3>
            <CardRow icon="file" title="개인정보처리방침" description="어떤 정보를 어떻게 다루는지 적어 뒀어요.">
              <button type="button" onClick={() => openExternal(`${WEB_BASE}/privacy.html`)}>
                보기 <LineIcon name="external" size={13} />
              </button>
            </CardRow>
            <CardRow icon="file" title="이용약관" description="서비스 이용 조건이에요.">
              <button type="button" onClick={() => openExternal(`${WEB_BASE}/terms.html`)}>
                보기 <LineIcon name="external" size={13} />
              </button>
            </CardRow>
            <p className="note">
              파일 첨부는 사진·영상·PDF·txt 2MB까지예요. 19세 이상 전용 ·
              의료 서비스를 대신하지 않아요 · 금연상담 1544-9030
            </p>
          </>
        )}

        {category === 'account' && (
          <AccountSection backupCode={backupCode} onRestore={onRestoreRecord} />
        )}

      </div>
    </div>
  );
}
