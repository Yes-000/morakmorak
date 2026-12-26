// 설정 전면 화면. 카테고리 순서·이름은 SIDEY_IA.md 공통 구조를 따른다
// (내 프로필/그룹/기록/일반/표시/화면 배치/소리/계정/정보, 바로 가기
// 키는 데스크톱 전용이라 제외). 왼쪽 아이콘 레일 + 큰 제목 + 한 줄
// 설명 + 카드형 행(아이콘+제목+설명+토글/슬라이더)이고, 좁은 화면
// (<=359px)에서는 레일이 상단 가로 스크롤 카테고리로 바뀐다.
// 예전 "고급 설정" 접기에 있던 항목도 각 카테고리로 펼쳤고, 없는
// 기능은 만들지 않았다. 설정에서 시작한 일(그룹 만들기/가입/삭제,
// 닉네임, 로그인)은 설정 안에서 끝난다.
// 항목 배치: 캐릭터(종류·색·크기·투명도·이름표·김)는 내 프로필,
// 그룹은 그룹, 기록·감연은 기록, 계정은 계정, 테마·조용히는 일반.
// 같은 항목을 두 카테고리에 중복으로 두지 않는다.
// 표시 설정은 prefs(localStorage 별도 키), 이름·방석 색·김·활동 공유·
// 가림·감연 캠페인·개수 기록은 AppState를 쓴다. 기본은 캐릭터 메신저,
// 감연 캠페인은 선택 기능이라 꺼져 있으면 감연 요소가 보이지 않는다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Character, pixelColor } from './Character';
import { LineIcon, type LineIconName } from './LineIcon';
import { CounterButtons, CountBars, Footprints } from './Counter';
import { FileBubble } from './FileBubble';
import { validateNickname } from './stageRules';
import {
  buildActivityDetail,
  buildActivityText,
  composeActivityText,
  detailLinkFor,
} from './activitySync';
import {
  AUTH_CHANGED_EVENT,
  errorMessage,
  type AuthUser,
  type ServerGroup,
} from '../application/api';
import { Groups, type GroupsChange } from './Groups';
import { AccountSection, type AccountAuthMode } from './Account';
import { AuthProviderBadge } from './SocialButtons';
import {
  defaultSettingsTab,
  settingsTabs,
  type SettingsTab,
} from './mainFeel';
import { copyText } from './links';
import { CONTACT_EMAIL, contactMailto, webPlatformLabel } from './contact';
import pkg from '../../package.json';
import type { AppliedCustomCharacter } from '../domain/customCharacter';
import {
  MODE_LABEL,
  computePace,
  effectiveMode,
  countOfDay,
  exportCode,
  paceLine,
  recentDays,
  recordedAverage,
  todayKey,
  type AppState,
  type QuitMode,
} from '../domain/model';
import {
  CHARACTER_COLORS,
  PRESENCE_LABEL,
  STATUS_EMOJIS,
  VARIANTS,
  appendChat,
  clearChat,
  formatChatTime,
  groupMembers,
  loadChat,
  playPop,
  requestStageGather,
  type ChatEntry,
  type DarkMode,
  type Prefs,
  type StagePosition,
  type Presence,
} from './prefs';

export interface QuitSettingsProps {
  state: AppState;
  now: Date;
  demo: boolean;
  onPlus: () => void;
  onMinus: () => void;
  onSetMode: (mode: QuitMode) => void;
  onToggleQuitCampaign: (on: boolean) => void;
  onToggleShareCount: () => void;
  onTogglePacemaker: () => void;
  onTogglePacemakerNameplate: () => void;
  onTogglePacemakerInHide: () => void;
  onClearRecords: () => void;
  onImport: (code: string) => boolean;
  showToast: (msg: string) => void;
}

export interface SettingsProps {
  prefs: Prefs;
  initialTab?: SettingsTab;
  /** 계정 탭을 로그인/회원가입 모드로 열 때의 초기 모드. */
  accountAuthMode?: AccountAuthMode;
  accountAuthModeNonce?: number;
  /** 설정 화면 상단에서 바로 로그아웃한다. */
  onLogout?: () => Promise<void>;
  quit: QuitSettingsProps;
  hide: boolean;
  /** 내 상태 유효값(자동 판정 또는 수동 고정). 미리보기·현재 상태 표시에 쓴다. */
  effectivePresence: Presence;
  onPrefs: (patch: Partial<Prefs>) => void;
  profileName: string;
  cushionColor: string;
  /** 적용 중인 자체 도트 캐릭터. 프리셋을 고르면 해제된다. */
  myCustom?: AppliedCustomCharacter | null;
  /** 캐릭터 탭(만들기·공유판) 열기. */
  onOpenCharacters: () => void;
  /** 프리셋 종류/색을 고를 때 커스텀 적용을 해제한다. */
  onPickPreset: () => void;
  onSetProfile: (name: string, cushionColor: string) => void;
  swirl: boolean;
  onToggleSwirl: () => void;
  activityShare: boolean;
  /** 세부 보이기 눈 토글(기본 켜짐). 상위가 켜져 있어도 감으면 세부만 숨는다. */
  activityDetailShare: boolean;
  /** 서버에 저장된 현재 상위 활동 문구(자동 감지 기기가 보낸 문구일 수 있다). */
  serverActivity?: string | null;
  /** 서버에 저장된 세부 문구(눈을 뜬 경우에만 온다). */
  serverActivityDetail?: string | null;
  serverActivityDetailUrl?: string | null;
  onToggleActivityShare: () => void;
  onToggleActivityDetailShare: () => void;
  /** 로그인 여부(닉네임·활동 동기화 안내). */
  loggedIn: boolean;
  /** 닉네임 저장(검증+로컬 반영+로그인 시 서버 동기화). 성공 문구를 돌려준다. */
  onSaveNickname: (name: string) => Promise<string>;
  /** 실제 친구 그룹(서버). 그룹 카테고리 안에서 인라인으로 렌더한다. */
  authUser: AuthUser | null;
  groups: ServerGroup[];
  groupsLoading: boolean;
  groupsError: string | null;
  onRefreshGroups: (opts?: { silent?: boolean }) => Promise<boolean>;
  /** 낙관적 업데이트용 그룹 목록 업데이터(App 상태). */
  onGroupsChange: GroupsChange;
  onNotice: (msg: string) => void;
  /** 카테고리 전환 알림(하단 탭 활성 표시 동기화). */
  onTabChange?: (tab: SettingsTab) => void;
  onToggleHide: () => void;
  onReviewOnboarding: () => void;
  /** 기록 탭에서 바로 채팅 보내기. 기록에 쌓인 전체 목록을 돌려준다. */
  onSendChat?: (text: string) => ChatEntry[];
  /** 표시 중인 그룹이 있으면 선택한 그룹으로만 채팅이 나간다. */
  groupChatEnabled?: boolean;
  chatGroups?: { id: string; name: string }[];
  selectedChatGroupId?: string | null;
  onSelectChatGroup?: (groupId: string) => void;
}

export type { SettingsTab };

/** 카테고리 아이콘·한 줄 설명 (SIDEY_IA 표와 같은 순서·이름). */
const CATEGORY_META: Record<SettingsTab, { icon: LineIconName; desc: string }> = {
  profile: { icon: 'user', desc: '캐릭터 종류·색·크기·투명도와 닉네임, 상태를 정해요.' },
  group: { icon: 'users', desc: '함께 앉을 친구 그룹을 만들고 관리해요.' },
  record: { icon: 'note', desc: '대화 기록을 봐요. 감연 캠페인을 켜면 오늘 개수도 함께 봐요.' },
  general: { icon: 'gear', desc: '테마와 조용히 모드를 정해요.' },
  display: { icon: 'monitor', desc: '채팅 말풍선이 보이는 방식을 정해요.' },
  layout: { icon: 'compass', desc: '캐릭터들이 어느 가장자리에 설지 정해요.' },
  sound: { icon: 'volume', desc: '말풍선 소리와 크기를 정해요.' },
  account: { icon: 'key', desc: '로그인과 친구 공유, 데이터 관리를 해요.' },
  info: { icon: 'info', desc: '버전과 연결 상태, 약관을 확인해요.' },
};

function Switch(props: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      className={`switch${props.checked ? ' on' : ''}`}
      onClick={props.onChange}
    >
      <span className="switch-knob" />
    </button>
  );
}

/** 카드형 행 머리: 아이콘 + 제목 + 설명 (+ 오른쪽 컨트롤). */
function RowHead(props: {
  icon: LineIconName;
  label: string;
  desc?: string;
  children?: ReactNode;
}) {
  return (
    <div className="setting-row-head">
      <span className="setting-icon" aria-hidden="true"><LineIcon name={props.icon} size={20} /></span>
      <span className="setting-text">
        {props.label}
        {props.desc && <span className="hint block">{props.desc}</span>}
      </span>
      {props.children}
    </div>
  );
}

/** 토글 카드 행. */
function Toggle(props: {
  icon: LineIconName;
  label: string;
  desc?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="card settings-card setting-row-card">
      <RowHead icon={props.icon} label={props.label} desc={props.desc}>
        <Switch label={props.label} checked={props.checked} onChange={props.onChange} />
      </RowHead>
    </div>
  );
}

/** 컨트롤이 아래에 붙는 카드 행(입력·슬라이더·선택·그리드). */
function Block(props: {
  icon: LineIconName;
  label: string;
  desc?: string;
  headControl?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="card settings-card setting-row-card">
      <RowHead icon={props.icon} label={props.label} desc={props.desc}>
        {props.headControl}
      </RowHead>
      {props.children}
    </div>
  );
}

function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string; ariaLabel?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          aria-label={o.ariaLabel}
          className={props.value === o.value ? 'segment picked' : 'segment'}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * 감연 캠페인 카드(기록 카테고리 전용). 기본 꺼짐인 선택 기능이라
 * 켰을 때만 방식(줄이는 연습/끊는 중) 선택이 나타난다. 꺼도 기록은 남는다.
 */
function QuitCampaignCard(props: { quit: QuitSettingsProps }) {
  const { state } = props.quit;
  const on = state.settings.quitCampaign;
  return (
    <Block
      icon="sparkles"
      label="감연 캠페인"
      desc={
        on
          ? `${MODE_LABEL[effectiveMode(state.settings)].replace('이에요', '')} · 꺼도 기록은 남아요.`
          : '선택 기능이에요. 켜면 +1/−1 카운터와 요즘의 나 페이스메이커가 나타나요.'
      }
      headControl={
        <Switch
          label="감연 캠페인"
          checked={on}
          onChange={() => props.quit.onToggleQuitCampaign(!on)}
        />
      }
    >
      {on && (
        <Segmented<QuitMode>
          label="감연 방식"
          value={effectiveMode(state.settings)}
          options={[
            { value: 'reduce', label: '줄이는 연습' },
            { value: 'quit', label: '끊는 중' },
          ]}
          onChange={props.quit.onSetMode}
        />
      )}
    </Block>
  );
}

function SliderControl(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="setting-block">
      <div className="slider-head">
        <span className="cell-label">{props.label}</span>
        <span className="slider-value">{props.format(props.value)}</span>
      </div>
      <input
        type="range"
        className="slider"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

/**
 * 캐릭터 미리보기: 활동 알약(호버·탭할 때 보이는 모습) + 캐릭터 +
 * 이름표 알약(상태 점 + 활동 아이콘 + 닉네임 · 나).
 * 캐릭터는 무대 실제 크기(기준 56px × 배율)와 불투명도 그대로다.
 * 내 프로필·표시 카테고리가 함께 쓴다.
 */
function CharacterPreview(props: {
  prefs: Prefs;
  profileName: string;
  cushionColor: string;
  myCustom?: AppliedCustomCharacter | null;
  swirl: boolean;
  effectivePresence: Presence;
  activityShare: boolean;
  activityDetailShare: boolean;
  serverActivity?: string | null;
  serverActivityDetail?: string | null;
  serverActivityDetailUrl?: string | null;
}) {
  const { prefs } = props;
  // 미리보기 = 상대 시점 그대로. 서버 문구(다른 기기 자동 감지)가
  // 있으면 그걸 보여준다.
  const previewDetail = props.activityDetailShare
    ? (props.serverActivity
        ? (props.serverActivityDetail ?? null)
        : buildActivityDetail(prefs))
    : null;
  const previewText = props.activityShare
    ? (composeActivityText(
        props.serverActivity ?? buildActivityText(prefs),
        previewDetail,
      ) ?? '활동 비공개')
    : '활동 비공개';
  const previewLink = props.activityShare
    ? detailLinkFor(
        previewDetail,
        props.serverActivity ? props.serverActivityDetailUrl : prefs.musicUrl,
      )
    : null;
  const name = props.profileName.trim() || '나';
  return (
    <div
      className="settings-preview"
      style={
        {
          '--bubble-scale': prefs.bubbleScale,
          '--bubble-opacity': prefs.bubbleOpacity,
        } as React.CSSProperties
      }
    >
      <span className="actor-body preview-actor" style={{ opacity: prefs.stageOpacity }}>
        <Character
          bare
          label={name}
          size={Math.round(56 * prefs.characterScale)}
          bodyColor={props.cushionColor}
          variant={prefs.variant}
          custom={props.myCustom ?? null}
          swirl={props.swirl}
          pose={props.effectivePresence === 'offline' ? 'sleep' : props.effectivePresence === 'away' ? 'doze' : 'idle'}
        />
      </span>
      {/* 활동 알약·이름표를 캐릭터 옆에 쌓아 카드 폭을 채운다.
          세로로만 쌓으면 양옆이 크게 비어 보였다. */}
      <span className="preview-plates">
        <span className="activity-pill preview-activity-pill">
          {/* 상대에게 보이는 문구 그대로: 상위는 기본 표시, 세부는
              눈을 뜬 경우에만 붙는다. 세부 링크가 있으면 눌러 확인한다. */}
          {previewLink ? (
            <a
              className="activity-bubble-link"
              href={previewLink}
              target="_blank"
              rel="noopener noreferrer"
              title="세부 링크 열기"
            >
              {previewText} 🔗
            </a>
          ) : (
            previewText
          )}
        </span>
        {prefs.showNameplate && (
          <span className="nameplate stage-nameplate">
            <span className={`presence-dot presence-${props.effectivePresence}`} aria-hidden="true" />
            <span aria-hidden="true">{prefs.statusEmoji}</span>
            {name} · 나
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * 크기·불투명도 카드 안 실제 크기 미리보기. 상단 미리보기까지
 * 스크롤하지 않아도 슬라이더 옆에서 무대와 같은 크기(56px 기준)와
 * 불투명도로 바로 보인다.
 */
function SizePreview(props: {
  prefs: Prefs;
  profileName: string;
  cushionColor: string;
  myCustom?: AppliedCustomCharacter | null;
  swirl: boolean;
  effectivePresence: Presence;
}) {
  const { prefs } = props;
  const targetPx = Math.round(56 * prefs.characterScale);
  // 캐릭터는 도트 격자 정수 배율로만 그려진다(무대도 같다). 라벨은
  // 목표값이 아니라 실제로 그려지는 폭을 적는다.
  const grid = props.myCustom?.size ?? 28;
  const px = grid * Math.max(1, Math.round(targetPx / grid));
  return (
    <div
      className="size-preview"
      aria-label={`실제 크기 미리보기 ${px}px, 불투명도 ${Math.round(prefs.stageOpacity * 100)}%`}
    >
      <span className="actor-body preview-actor" style={{ opacity: prefs.stageOpacity }}>
        <Character
          bare
          label={props.profileName.trim() || '나'}
          size={targetPx}
          bodyColor={props.cushionColor}
          variant={prefs.variant}
          custom={props.myCustom ?? null}
          swirl={props.swirl}
          pose={props.effectivePresence === 'offline' ? 'sleep' : props.effectivePresence === 'away' ? 'doze' : 'idle'}
        />
      </span>
      <span className="size-preview-label">
        무대 실제 크기 {px}px · 불투명도 {Math.round(prefs.stageOpacity * 100)}%
      </span>
    </div>
  );
}

/**
 * 설정 안 대화 기록. 무대 기록 팝오버와 같은 저장소(morakmorak:chat:v1)를
 * 읽고, 지우면 양쪽 모두 비워진다(무대는 다시 열릴 때 저장소를 읽는다).
 */
function ChatHistorySection(props: {
  onSendChat?: (text: string) => ChatEntry[];
  groupChatEnabled?: boolean;
  chatGroups?: { id: string; name: string }[];
  selectedChatGroupId?: string | null;
  onSelectChatGroup?: (groupId: string) => void;
}) {
  const [history, setHistory] = useState<ChatEntry[]>(() => loadChat());
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 기록 탭에 머무는 동안 들어온 말풍선도 바로 쌓이게 저장소를 다시 읽는다.
  useEffect(() => {
    const id = window.setInterval(() => {
      setHistory((prev) => {
        const next = loadChat();
        const last = (list: ChatEntry[]) => list[list.length - 1]?.id ?? '';
        return next.length === prev.length && last(next) === last(prev) ? prev : next;
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    // 상위가 있으면 말풍선·그룹 전송까지 맡기고, 없으면 기록에만 쌓는다.
    setHistory(
      props.onSendChat
        ? props.onSendChat(text)
        : appendChat({ from: '나', mine: true, kind: 'text', text }),
    );
    inputRef.current?.focus();
  };

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [history.length]);

  const jump = (toBottom: boolean) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: toBottom ? el.scrollHeight : 0, behavior: 'smooth' });
  };
  const dayLabel = (at: number) => {
    const d = new Date(at);
    const today = new Date();
    const same = (x: Date) => x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
    if (same(today)) return '오늘';
    const y = new Date(today); y.setDate(y.getDate() - 1);
    if (same(y)) return '어제';
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  };
  let lastDay = '';

  return (
    <div className="card settings-card chat-history-card">
      {/* 삭제·이동 바는 목록 위에 고정된다. 대화가 쌓여도 맨 위로
          올라가지 않고 바로 지울 수 있다. */}
      <div className="chat-sticky-bar">
        <span className="cell-label icon-label"><LineIcon name="chat" size={16} /> 대화 {history.length}개</span>
        <button type="button" className="text-btn" disabled={history.length === 0}
          onClick={() => jump(false)}><LineIcon name="arrowUp" size={14} /> 맨 위</button>
        <button type="button" className="text-btn" disabled={history.length === 0}
          onClick={() => jump(true)}><LineIcon name="arrowDown" size={14} /> 맨 아래</button>
        <button
          type="button"
          className="text-btn danger-text chat-clear-btn"
          disabled={history.length === 0}
          onClick={() => {
            if (window.confirm('대화 기록을 모두 지울까요? 되돌릴 수 없어요.')) {
              setHistory(clearChat());
            }
          }}
        >
          기록 지우기
        </button>
      </div>
      <div className="settings-history" ref={scrollRef} role="log" aria-label="대화 기록">
        {history.length === 0 ? (
          <p className="hint">아직 대화가 없어요. 무대에서 한마디 보내보세요.</p>
        ) : (
          history.map((entry) => {
            const day = dayLabel(entry.at);
            const divider = day !== lastDay ? ((lastDay = day), day) : null;
            return (
              <div key={entry.id} className="history-item">
                {divider && <div className="history-day">{divider}</div>}
                {entry.kind === 'interaction' ? (
                  <div className="history-row interaction">
                    <span className="history-interaction">{entry.text}</span>
                    <span className="history-time">{formatChatTime(entry.at)}</span>
                  </div>
                ) : (
                  <div className={`history-row${entry.mine ? ' mine' : ''}`}>
                    <span className="history-from">{entry.mine ? '나' : entry.from}</span>
                    {entry.kind === 'file' && entry.attachment ? (
                      <FileBubble attachment={entry.attachment} />
                    ) : entry.kind === 'photo' ? (
                      <img className="history-photo" src={entry.text} alt="보낸 사진" />
                    ) : (
                      <span className={`history-text${entry.kind === 'sticker' ? ' sticker' : ''}`}>
                        {entry.text}
                      </span>
                    )}
                    <span className="history-time">{formatChatTime(entry.at)}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      <p className="hint">최근 3일만 이 기기에 남아요.</p>
      {(props.chatGroups?.length ?? 0) > 1 && (
        <div className="chat-group-row" role="radiogroup" aria-label="채팅 보낼 그룹">
          <span className="chat-group-label">보낼 그룹</span>
          {props.chatGroups!.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={props.selectedChatGroupId === g.id}
              className={`chat-group-chip${props.selectedChatGroupId === g.id ? ' selected' : ''}`}
              onClick={() => props.onSelectChatGroup?.(g.id)}>{g.name}</button>
          ))}
        </div>
      )}
      <form className="chat-bar record-chat-bar" onSubmit={send}>
        <input
          ref={inputRef}
          className="chat-input"
          value={draft}
          maxLength={80}
          placeholder={
            props.groupChatEnabled
              ? `${props.chatGroups?.find((g) => g.id === props.selectedChatGroupId)?.name ?? props.chatGroups?.[0]?.name ?? '그룹'}에 말하기`
              : '여기서 바로 말하기'
          }
          aria-label="메시지 입력"
          enterKeyHint="send"
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => {
            // 키보드가 올라와도 입력창이 가려지지 않게 보이는 자리로 민다.
            window.setTimeout(
              () => inputRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
              300,
            );
          }}
        />
        <button type="submit" className="chat-send" disabled={!draft.trim()} aria-label="보내기">
          <LineIcon name="arrowUp" size={19} />
        </button>
      </form>
    </div>
  );
}

/** 정보 카테고리: 버전·업데이트 확인·연결 상태·문의하기·약관. 없는 경로는 만들지 않는다. */
function InfoSection(props: { loggedIn: boolean }) {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState<{ versionName: string; notes?: string } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const checkUpdate = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      const res = await fetch('/version.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { versionName?: string; notes?: string };
      setLatest({ versionName: data.versionName ?? '알 수 없음', notes: data.notes });
    } catch {
      setCheckError('업데이트 정보를 불러오지 못했어요. 연결을 확인해 주세요.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <Block
        icon="tag"
        label="버전"
        desc={
          latest
            ? `최신 앱 ${latest.versionName}${latest.notes ? ` · ${latest.notes}` : ''}`
            : '웹에서는 새로고침하면 최신 화면을 써요.'
        }
      >
        <button
          type="button"
          className="sub-btn wide"
          disabled={checking}
          onClick={() => void checkUpdate()}
        >
          {checking ? '확인 중…' : '업데이트 확인'}
        </button>
        {checkError && <p className="hint block" role="alert">{checkError}</p>}
        <a className="sub-btn wide info-link-btn" href="/download.html">
          앱 다운로드 페이지
        </a>
      </Block>
      <Block
        icon="wifi"
        label="연결 상태"
        desc={`${online ? '온라인' : '오프라인'} · ${props.loggedIn ? '로그인됨' : '로그인 안 됨'}`}
      />
      <Block
        icon="mail"
        label="문의하기"
        desc={`메일 앱으로 ${CONTACT_EMAIL}에 보내요. 앱 버전과 플랫폼이 제목에 자동으로 들어가고, 보내기 전에 지울 수 있어요.`}
      >
        <a
          className="sub-btn wide info-link-btn"
          href={contactMailto(pkg.version, webPlatformLabel(navigator))}
        >
          메일로 문의하기
        </a>
      </Block>
      <Block icon="file" label="약관" desc="개인정보와 이용 조건을 확인해요.">
        <div className="sub-row">
          <a className="sub-btn info-link-btn" href="/privacy.html" target="_blank" rel="noreferrer">
            개인정보처리방침
          </a>
          <a className="sub-btn info-link-btn" href="/terms.html" target="_blank" rel="noreferrer">
            이용약관
          </a>
        </div>
      </Block>
      <div className="card limit-card">
        <p>파일 첨부는 사진·영상·PDF·txt 2MB까지. 19세 이상 전용 · 의료 서비스를 대신하지 않아요 · 금연상담 <span className="nowrap">1544-9030</span></p>
      </div>
    </>
  );
}

export function Settings(props: SettingsProps) {
  const { prefs, onPrefs } = props;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const quitCampaign = props.quit.state.settings.quitCampaign;
  const [tab, setTab] = useState<SettingsTab>(() =>
    defaultSettingsTab(quitCampaign, props.initialTab),
  );
  useEffect(() => {
    if (props.initialTab) setTab(props.initialTab);
  }, [props.initialTab]);
  const [accountAuthMode, setAccountAuthMode] = useState<AccountAuthMode | undefined>(
    props.accountAuthMode,
  );
  const [accountAuthModeNonce, setAccountAuthModeNonce] = useState(0);
  useEffect(() => {
    if (props.accountAuthMode) {
      setAccountAuthMode(props.accountAuthMode);
      setAccountAuthModeNonce((n) => n + 1);
    }
  }, [props.accountAuthMode, props.accountAuthModeNonce]);
  const { onTabChange } = props;
  useEffect(() => {
    onTabChange?.(tab);
  }, [tab, onTabChange]);
  const railRef = useRef<HTMLElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const firstTabRef = useRef(true);
  useEffect(() => {
    railRef.current
      ?.querySelector('.settings-rail-btn.picked')
      ?.scrollIntoView({ block: 'nearest', inline: 'center' });
    // 카테고리를 바꾸면 큰 제목부터 보이게 맨 위로 올린다(첫 진입 제외).
    if (firstTabRef.current) {
      firstTabRef.current = false;
    } else {
      sectionRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [tab]);
  const members = groupMembers(prefs.activeGroupId);
  // 닉네임 입력은 저장 버튼을 눌러야 반영된다(검증 후 로컬+서버 동기화).
  const [nicknameDraft, setNicknameDraft] = useState(props.profileName);
  const [nicknameMsg, setNicknameMsg] = useState<string | null>(null);
  const [nicknameSaving, setNicknameSaving] = useState(false);
  useEffect(() => {
    setNicknameDraft(props.profileName);
  }, [props.profileName]);

  const preview = (
    <CharacterPreview
      prefs={prefs}
      profileName={props.profileName}
      cushionColor={props.cushionColor}
      myCustom={props.myCustom}
      swirl={props.swirl}
      effectivePresence={props.effectivePresence}
      activityShare={props.activityShare}
      activityDetailShare={props.activityDetailShare}
      serverActivity={props.serverActivity}
      serverActivityDetail={props.serverActivityDetail}
      serverActivityDetailUrl={props.serverActivityDetailUrl}
    />
  );

  const sizePreview = (
    <SizePreview
      prefs={prefs}
      profileName={props.profileName}
      cushionColor={props.cushionColor}
      myCustom={props.myCustom}
      swirl={props.swirl}
      effectivePresence={props.effectivePresence}
    />
  );

  const [loggingOut, setLoggingOut] = useState(false);
  const openAccountAuth = (mode: AccountAuthMode) => {
    setAccountAuthMode(mode);
    setAccountAuthModeNonce((n) => n + 1);
    setTab('account');
  };

  return (
    <section className="screen settings-screen" ref={sectionRef}>
      <p className="settings-eyebrow">설정</p>
      {/* 설정 화면 안에서도 바로 로그인/로그아웃할 수 있게 상단에 둔다. */}
      <div className="card settings-card settings-auth-row">
        {props.authUser ? (
          <>
            <p className="hint block account-identity">
              <span>
                {props.authUser.name}
                {props.authUser.email ? ` · ${props.authUser.email}` : ''}
              </span>
              <AuthProviderBadge provider={props.authUser.authProvider} />
            </p>
            <button
              type="button"
              className="primary settings-auth-btn"
              disabled={loggingOut}
              onClick={async () => {
                setLoggingOut(true);
                try {
                  await props.onLogout?.();
                  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
                } finally {
                  setLoggingOut(false);
                }
              }}
            >
              {loggingOut ? '로그아웃 중…' : '로그아웃'}
            </button>
          </>
        ) : (
          <>
            <p className="hint block">로그인하면 실제 친구와 그룹을 만들 수 있어요.</p>
            <div className="sub-row settings-auth-btns">
              <button type="button" className="primary" onClick={() => openAccountAuth('login')}>
                로그인
              </button>
              <button type="button" className="sub-btn" onClick={() => openAccountAuth('register')}>
                회원가입
              </button>
            </div>
          </>
        )}
      </div>
      <div className="settings-layout">
        <nav className="settings-rail" aria-label="설정 카테고리" ref={railRef}>
          {settingsTabs().map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              aria-label={t.label}
              className={tab === t.id ? 'settings-rail-btn picked' : 'settings-rail-btn'}
              onClick={() => setTab(t.id)}
            >
              <span className="settings-rail-icon" aria-hidden="true">
                <LineIcon name={CATEGORY_META[t.id].icon} size={21} />
              </span>
              <span className="settings-rail-label">{t.label}</span>
            </button>
          ))}
        </nav>

        <div className="settings-content">
          <header className="settings-head">
            <h1 className="settings-title">
              {settingsTabs().find((t) => t.id === tab)?.label}
            </h1>
            <p className="settings-desc">{CATEGORY_META[tab].desc}</p>
          </header>

          {tab === 'profile' && (
            <>
              <Block icon="sparkles" label="설명서" desc="사용법을 다시 봐요.">
                <button type="button" className="sub-btn wide" onClick={props.onReviewOnboarding}>
                  설명서 보기
                </button>
              </Block>
              {preview}
              <Block
                icon="tag"
                label="닉네임"
                desc={
                  nicknameMsg ??
                  (props.loggedIn
                    ? '이름표·그룹·채팅에 반영돼요.'
                    : '로그인하면 그룹·채팅에도 반영돼요.')
                }
              >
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
                    disabled={nicknameSaving || nicknameDraft.trim() === props.profileName.trim()}
                    onClick={async () => {
                      const checked = validateNickname(nicknameDraft);
                      if (!checked.ok) {
                        setNicknameMsg(checked.reason);
                        return;
                      }
                      setNicknameSaving(true);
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
                        setNicknameSaving(false);
                      }
                    }}
                  >
                    {nicknameSaving ? '저장 중…' : '저장'}
                  </button>
                </div>
                <p className="char-count" aria-label={`닉네임 ${nicknameDraft.length}자, 최대 20자`}>
                  {nicknameDraft.length}/20
                </p>
              </Block>

              <Block
                icon="chat"
                label="상태 메시지"
                desc="웹에서 직접 적는 문구예요. 자동 감지 시 그 기기 문구가 보여요."
              >
                <input
                  className="text-input"
                  value={prefs.statusMessage}
                  maxLength={30}
                  placeholder="옆자리를 지키는 중"
                  aria-label="상태 메시지"
                  onChange={(e) => onPrefs({ statusMessage: e.target.value })}
                />
                <p className="char-count">{prefs.statusMessage.length}/30</p>
              </Block>

              <Block icon="smile" label="상태 이모지" desc="이름표와 활동 알약에 함께 보여요.">
                <div className="emoji-row" role="radiogroup" aria-label="상태 이모지">
                  {STATUS_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      role="radio"
                      aria-checked={prefs.statusEmoji === emoji}
                      className={prefs.statusEmoji === emoji ? 'emoji-btn picked' : 'emoji-btn'}
                      onClick={() => onPrefs({ statusEmoji: emoji })}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </Block>

              <Toggle
                icon="activity"
                label="현재 활동 공유"
                desc={
                  props.activityShare
                    ? props.serverActivity &&
                      props.serverActivity !== buildActivityText(prefs)
                      ? `켜짐 · 지금은 “${composeActivityText(props.serverActivity, props.activityDetailShare ? props.serverActivityDetail : null)}”가 그룹 멤버가 내 캐릭터를 눌렀을 때만 보여요.`
                      : `켜짐 · “${composeActivityText(buildActivityText(prefs), props.activityDetailShare ? buildActivityDetail(prefs) : null)}”가 그룹 멤버가 내 캐릭터를 눌렀을 때만 보여요.`
                    : '꺼짐 · 누구에게도 안 보여요. 기본은 켜짐이에요. 켜면 앱 이름 같은 상위 활동이 보이고, 세부 활동(곡명·영상 제목)도 기본으로 켜져 있어 함께 보여요. 세부만 숨기려면 아래 눈을 감아 주세요.'
                }
                checked={props.activityShare}
                onChange={props.onToggleActivityShare}
              />

              <div className="card settings-card setting-row-card">
                <RowHead
                  icon={props.activityDetailShare ? 'eye' : 'eyeOff'}
                  label="세부 활동 보이기"
                  desc={
                    props.activityDetailShare
                      ? '눈 뜸(기본) · 곡명·영상 제목 같은 세부까지 함께 보여요.'
                      : '눈 감음 · 세부만 숨고 앱 이름 같은 상위 활동은 그대로 보여요.'
                  }
                >
                  <button
                    type="button"
                    className="icon-btn activity-eye-btn"
                    aria-pressed={props.activityDetailShare}
                    aria-label={
                      props.activityDetailShare
                        ? '세부 활동 숨기기'
                        : '세부 활동 보이기'
                    }
                    onClick={props.onToggleActivityDetailShare}
                  >
                    <LineIcon
                      name={props.activityDetailShare ? 'eye' : 'eyeOff'}
                      size={22}
                    />
                  </button>
                </RowHead>
              </div>

              <Block
                icon="music"
                label="재생 중인 음악 공유"
                desc="세부 활동이에요. 위 눈을 뜬 경우에만 곡명이 함께 보여요."
                headControl={
                  <Switch
                    label="재생 중인 음악 공유"
                    checked={prefs.musicShare}
                    onChange={() => onPrefs({ musicShare: !prefs.musicShare })}
                  />
                }
              >
                {prefs.musicShare && (
                  <>
                    <input
                      className="text-input"
                      value={prefs.musicTitle}
                      maxLength={40}
                      placeholder="예: 잔잔한 피아노 모음"
                      aria-label="지금 듣는 곡"
                      onChange={(e) => onPrefs({ musicTitle: e.target.value })}
                    />
                    <p className="char-count">{prefs.musicTitle.length}/40</p>
                    <input
                      className="text-input"
                      value={prefs.musicUrl}
                      maxLength={500}
                      placeholder="곡 링크 (선택, 비우면 이름 검색으로 열려요)"
                      aria-label="곡 링크"
                      onChange={(e) => onPrefs({ musicUrl: e.target.value })}
                    />
                  </>
                )}
              </Block>

              <Block
                icon="activity"
                label="내 상태"
                desc={`지금 ${PRESENCE_LABEL[props.effectivePresence]}${prefs.presenceMode === 'auto' ? ' · 자동 판정 중' : ' · 고정됨'}`}
              >
                <Segmented<'auto' | Presence>
                  label="내 상태"
                  value={prefs.presenceMode === 'auto' ? 'auto' : prefs.presence}
                  options={[
                    { value: 'auto', label: '자동' },
                    ...(Object.keys(PRESENCE_LABEL) as Presence[]).map((p) => ({
                      value: p as 'auto' | Presence,
                      label: PRESENCE_LABEL[p],
                    })),
                  ]}
                  onChange={(v) =>
                    v === 'auto'
                      ? onPrefs({ presenceMode: 'auto' })
                      : onPrefs({ presenceMode: 'manual', presence: v })
                  }
                />
                <span className="cell-label">자동 자리비움</span>
                <Segmented<string>
                  label="자동 자리비움"
                  value={String(prefs.awayMinutes)}
                  options={[
                    { value: '0', label: '안 함', ariaLabel: '자동 자리비움 사용 안 함' },
                    { value: '1', label: '1분' },
                    { value: '3', label: '3분' },
                    { value: '5', label: '5분' },
                    { value: '10', label: '10분' },
                  ]}
                  onChange={(v) => onPrefs({ awayMinutes: Number(v) })}
                />
                <p className="hint block">자동 상태일 때 이 시간 동안 안 만지면 자리비움이 돼요.</p>
              </Block>

              <Block icon="palette" label="꾸미기" desc="캐릭터와 색상을 골라요.">
                <button
                  type="button"
                  className="group-entry-card settings-character-entry"
                  aria-label="내 도트 캐릭터 만들기·공유판 열기"
                  onClick={props.onOpenCharacters}
                >
                  <span className="group-entry-icon" aria-hidden="true">
                    <LineIcon name="grid" size={24} />
                  </span>
                  <span className="group-entry-text">
                    <strong>내 도트 캐릭터</strong>
                    <span>
                      {props.myCustom
                        ? `“${props.myCustom.name}” 적용 중 · 만들기·공유판·즐겨찾기`
                        : '도트 찍어 만들기 · 공유판·즐겨찾기'}
                    </span>
                  </span>
                  <span className="group-entry-arrow" aria-hidden="true">
                    <LineIcon name="chevronRight" size={22} />
                  </span>
                </button>
                {props.myCustom && (
                  <p className="hint block">
                    지금은 내 도트 캐릭터가 적용 중이에요. 아래 프리셋을 고르면 프리셋으로
                    돌아가요.
                  </p>
                )}
                <span className="cell-label">캐릭터</span>
                <div className="variant-grid" role="radiogroup" aria-label="캐릭터 종류">
                  {VARIANTS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={!props.myCustom && prefs.variant === v.id}
                      className={!props.myCustom && prefs.variant === v.id ? 'variant-card picked' : 'variant-card'}
                      onClick={() => {
                        props.onPickPreset();
                        onPrefs({ variant: v.id });
                      }}
                    >
                      {!props.myCustom && prefs.variant === v.id && (
                        <span className="variant-check" aria-hidden="true"><LineIcon name="check" size={12} /></span>
                      )}
                      <Character
                        bare
                        label={v.label}
                        size={56}
                        bodyColor={props.cushionColor}
                        variant={v.id}
                        swirl={false}
                      />
                      <span className="variant-label">{v.label}</span>
                      <span className="hint">{v.desc}</span>
                    </button>
                  ))}
                </div>
                <span className="cell-label">색상</span>
                <div className="color-row" role="radiogroup" aria-label="캐릭터 색상">
                  {CHARACTER_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={!props.myCustom && pixelColor(props.cushionColor) === c.color}
                      aria-label={c.label}
                      className={!props.myCustom && pixelColor(props.cushionColor) === c.color ? 'color-swatch picked' : 'color-swatch'}
                      style={{ background: c.color }}
                      onClick={() => {
                        props.onPickPreset();
                        props.onSetProfile(props.profileName, c.color);
                      }}
                    >
                      {!props.myCustom && pixelColor(props.cushionColor) === c.color && (
                        <span className="color-check" aria-hidden="true"><LineIcon name="check" size={14} /></span>
                      )}
                    </button>
                  ))}
                </div>
              </Block>
              {/* 캐릭터 관련 설정은 전부 내 프로필에 모은다
                  (종류·색·크기·투명도·이름표·김). 표시 탭에는
                  말풍선만 남긴다. */}
              <Block icon="expand" label="캐릭터 크기" desc="무대의 모든 캐릭터에 적용돼요.">
                {sizePreview}
                <SliderControl
                  label="전체 캐릭터 크기"
                  value={prefs.characterScale}
                  min={0.4}
                  max={1.6}
                  step={0.05}
                  format={pct}
                  onChange={(characterScale) => onPrefs({ characterScale })}
                />
              </Block>
              <Block icon="opacity" label="캐릭터 불투명도" desc="캐릭터가 화면에 얼마나 또렷하게 보일지 정해요.">
                {sizePreview}
                <SliderControl
                  label="캐릭터 불투명도"
                  value={prefs.stageOpacity}
                  min={0.5}
                  max={1}
                  step={0.05}
                  format={pct}
                  onChange={(stageOpacity) => onPrefs({ stageOpacity })}
                />
              </Block>
              <Toggle
                icon="idCard"
                label="이름표 표시"
                desc="캐릭터 아래 알약 이름표를 보여줘요."
                checked={prefs.showNameplate}
                onChange={() => onPrefs({ showNameplate: !prefs.showNameplate })}
              />
              <Toggle
                icon="users"
                label="이름표에 그룹명 표시"
                desc="기본은 닉네임만 보여요. 켜면 그룹명도 함께 보여요."
                checked={prefs.showGroupName}
                onChange={() => onPrefs({ showGroupName: !prefs.showGroupName })}
              />
              <Toggle
                icon="steam"
                label="머리 위 김 한 줄"
                desc="모두에게 같은 김이 올라요."
                checked={props.swirl}
                onChange={props.onToggleSwirl}
              />
            </>
          )}

          {/* 실제 친구 그룹은 설정 안에서 인라인으로 끝낸다. 만들기·가입·
              삭제가 다른 화면으로 튕기지 않고, 계정 열기는 계정 카테고리
              전환이다. 낙관적 업데이트는 Groups가 그대로 담당한다. */}
          {tab === 'group' && (
            <>
              <Groups
                embedded
                user={props.authUser}
                groups={props.groups}
                loading={props.groupsLoading}
                error={props.groupsError}
                onRefresh={props.onRefreshGroups}
                onGroupsChange={props.onGroupsChange}
                onOpenAccount={(mode) => {
                  if (mode) {
                    setAccountAuthMode(mode);
                    setAccountAuthModeNonce((n) => n + 1);
                  }
                  setTab('account');
                }}
                showToast={props.quit.showToast}
              />
              <h2 className="settings-subhead">옆자리 주민</h2>
              <p className="hint block">
                주민은 실제 사람이 아니에요. 상대 탭=말랑공 던지기, 내 캐릭터 더블탭=커지기.
              </p>
              {members.map((f) => (
                <div key={f.name} className="card settings-card friend-action-card">
                  <div className="friend-action-head">
                    <Character
                      bare
                      label={f.name}
                      size={48}
                      bodyColor={f.color}
                      variant={f.variant}
                      swirl={false}
                      pose={f.presence === 'offline' ? 'sleep' : f.presence === 'away' ? 'doze' : 'idle'}
                    />
                    <span className="friend-name">
                      {f.statusEmoji} {f.name} <span className="resident-badge">주민</span>
                      <span className="hint block">
                        {PRESENCE_LABEL[f.presence]} · {f.personality}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </>
          )}

          {tab === 'record' && (
            <>
              {!quitCampaign ? (
                <>
                  <ChatHistorySection onSendChat={props.onSendChat} groupChatEnabled={props.groupChatEnabled} chatGroups={props.chatGroups} selectedChatGroupId={props.selectedChatGroupId} onSelectChatGroup={props.onSelectChatGroup} />
                  <RecordTab quit={props.quit} hide={props.hide} onToggleHide={props.onToggleHide} />
                </>
              ) : (
                <>
                  <RecordTab quit={props.quit} hide={props.hide} onToggleHide={props.onToggleHide} />
                  <ChatHistorySection onSendChat={props.onSendChat} groupChatEnabled={props.groupChatEnabled} chatGroups={props.chatGroups} selectedChatGroupId={props.selectedChatGroupId} onSelectChatGroup={props.onSelectChatGroup} />
                </>
              )}
            </>
          )}

          {tab === 'general' && (
            <>
              <Block icon="moon" label="테마" desc="기본은 밝게예요. 어둡게나 기기 설정을 따르는 시스템도 고를 수 있어요.">
                <Segmented<DarkMode>
                  label="테마"
                  value={prefs.darkMode}
                  options={[
                    { value: 'light', label: '밝게' },
                    { value: 'dark', label: '어둡게' },
                    { value: 'system', label: '시스템' },
                  ]}
                  onChange={(darkMode) => onPrefs({ darkMode })}
                />
              </Block>
              <Toggle
                icon="users"
                label="주민 보이기"
                desc="켜면 상주 주민도 함께 떠요. 처음에는 내 캐릭터만 보여요."
                checked={prefs.showResidents}
                onChange={() => onPrefs({ showResidents: !prefs.showResidents })}
              />
              <Toggle
                icon="volumeOff"
                label="조용히 모드"
                desc="주민 자동 말풍선·소리를 꺼요."
                checked={prefs.quietMode}
                onChange={() => onPrefs({ quietMode: !prefs.quietMode })}
              />
              <Block icon="expand" label="글자 크기" desc="설정과 카드 화면 글자를 키워요.">
                <Segmented<string>
                  label="글자 크기"
                  value={String(prefs.textScale)}
                  options={[
                    { value: '1', label: '보통' },
                    { value: '1.125', label: '크게' },
                    { value: '1.25', label: '아주 크게' },
                  ]}
                  onChange={(textScale) => onPrefs({ textScale: Number(textScale) })}
                />
              </Block>
              <Toggle
                icon="activity"
                label="움직임 줄이기"
                desc="기기 설정과 별개로 애니메이션과 캐릭터 움직임을 줄여요."
                checked={prefs.reduceMotion}
                onChange={() => onPrefs({ reduceMotion: !prefs.reduceMotion })}
              />
              <Block icon="sparkles" label="설명서" desc="사용법을 다시 봐요.">
                <button type="button" className="sub-btn wide" onClick={props.onReviewOnboarding}>
                  설명서 보기
                </button>
              </Block>
            </>
          )}

          {tab === 'display' && (
            <>
              {preview}
              <Block icon="chat" label="말풍선" desc="채팅 말풍선이 보이는 방식을 정해요.">
                <SliderControl
                  label="표시 시간"
                  value={prefs.bubbleDurationScale}
                  min={0.5}
                  max={2}
                  step={0.1}
                  format={(v) => `${v.toFixed(1)}배`}
                  onChange={(bubbleDurationScale) => onPrefs({ bubbleDurationScale })}
                />
                <SliderControl
                  label="말풍선 크기"
                  value={prefs.bubbleScale}
                  min={0.85}
                  max={1.25}
                  step={0.05}
                  format={pct}
                  onChange={(bubbleScale) => onPrefs({ bubbleScale })}
                />
                <SliderControl
                  label="말풍선 투명도"
                  value={prefs.bubbleOpacity}
                  min={0.55}
                  max={1}
                  step={0.05}
                  format={pct}
                  onChange={(bubbleOpacity) => onPrefs({ bubbleOpacity })}
                />
              </Block>
              <div className="card limit-card">
                <p>상대 탭=말랑공 던지기 · 내 캐릭터 더블탭=커지기(상대에게도 보여요) · 길게 누르기=내 화면에서만 고정</p>
              </div>
            </>
          )}

          {tab === 'layout' && (
            <>
              <Block
                icon="layout"
                label="캐릭터 위치"
                desc="누르면 고정이 풀리고 전원이 그쪽으로 걸어가요."
              >
                <div
                  className={`layout-preview layout-${prefs.stagePosition}`}
                  aria-hidden="true"
                >
                  <span className="layout-dot" />
                  <span className="layout-dot" />
                  <span className="layout-dot" />
                </div>
                <Segmented<StagePosition>
                  label="캐릭터 위치"
                  value={prefs.stagePosition}
                  options={[
                    { value: 'bottom', label: '하단' },
                    { value: 'top', label: '상단' },
                    { value: 'left', label: '좌측' },
                    { value: 'right', label: '우측' },
                  ]}
                  onChange={(stagePosition) => {
                    // 위치 버튼을 누르면 고정이 전부 풀리고 전원이 그 가장자리로 간다.
                    requestStageGather();
                    onPrefs({ stagePosition, stageGatherNonce: prefs.stageGatherNonce + 1 });
                  }}
                />
              </Block>
            </>
          )}

          {tab === 'sound' && (
            <>
              <Toggle
                icon="bell"
                label="앱 밖 알림"
                desc="탭이 뒤에 있을 때 채팅·파일·말랑공을 알려요. 내용은 알림에 넣지 않아요. 탭을 완전히 닫으면 오지 않아요."
                checked={prefs.notifyOutside}
                onChange={() => {
                  if (prefs.notifyOutside) {
                    onPrefs({ notifyOutside: false });
                    return;
                  }
                  if (typeof Notification === 'undefined') {
                    props.quit.showToast('이 브라우저는 알림을 지원하지 않아요.');
                    return;
                  }
                  void Notification.requestPermission().then((permission) => {
                    if (permission === 'granted') {
                      onPrefs({ notifyOutside: true });
                    } else {
                      props.quit.showToast(
                        '알림 권한이 꺼져 있어요. 브라우저 설정에서 허용해 주세요.',
                      );
                    }
                  });
                }}
              />
              <Toggle
                icon="volume"
                label="말풍선 소리"
                desc="말풍선이 뜰 때 짧은 소리를 내요."
                checked={prefs.bubbleSound}
                onChange={() => onPrefs({ bubbleSound: !prefs.bubbleSound })}
              />
              <Toggle
                icon="volume"
                label="던지기 소리"
                desc="눈덩이를 던지고 맞을 때 소리를 내요. 말풍선 소리를 끄면 함께 꺼져요."
                checked={prefs.throwSound}
                onChange={() => onPrefs({ throwSound: !prefs.throwSound })}
              />
              <Block icon="volume" label="소리 크기" desc="말랑공 소리도 같은 크기로 나요.">
                <SliderControl
                  label="소리 크기"
                  value={prefs.soundVolume}
                  min={0}
                  max={1}
                  step={0.05}
                  format={pct}
                  onChange={(soundVolume) => onPrefs({ soundVolume })}
                />
                <button
                  type="button"
                  className="sub-btn wide"
                  onClick={() => playPop(prefs.soundVolume, 'receive')}
                >
                  소리 들어보기
                </button>
              </Block>
            </>
          )}

          {tab === 'account' && (
            <AccountSection
              initialAuthMode={accountAuthMode}
              authModeNonce={accountAuthModeNonce}
              showToast={props.quit.showToast}
              mode={effectiveMode(props.quit.state.settings)}
              today={todayKey(props.quit.now)}
              todayCount={countOfDay(props.quit.state, todayKey(props.quit.now)) ?? 0}
              backupCode={exportCode(props.quit.state)}
              onRestore={props.quit.onImport}
            />
          )}

          {tab === 'info' && <InfoSection loggedIn={props.loggedIn} />}
        </div>
      </div>
    </section>
  );
}

/**
 * 기록 카테고리. 감연 캠페인이 켜져 있을 때만 오늘 큰 숫자+[-1][+1],
 * 페이스, 발자국, 막대, 공유 토글 같은 감연 요소가 보인다. 꺼져 있으면
 * (기본 메신저) 캠페인 카드와 기록 관리(내보내기/삭제)만 남고, 기존
 * 기록은 지워지지 않는다. 목표 개수 설정은 만들지 않는다.
 */
function RecordTab(props: {
  quit: QuitSettingsProps;
  hide: boolean;
  onToggleHide: () => void;
}) {
  const { quit } = props;
  const { state, now } = quit;
  const today = todayKey(now);
  const count = countOfDay(state, today);
  const pace = computePace(state, now);
  const [barDays, setBarDays] = useState<7 | 30>(7);
  const [importText, setImportText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const average = recordedAverage(state, today);
  const campaign = state.settings.quitCampaign;

  const demoCard = quit.demo ? (
    <div className="card settings-card">
      <p>
        <span className="demo-badge">심사 데모</span> 샘플 기록이에요. 실제 기록은 건드리지
        않았고, 새로고침하면 처음 장면으로 돌아가요. 데모 시계는 15:00으로 고정돼 있어요.
      </p>
    </div>
  ) : null;
  const campaignCard = <QuitCampaignCard quit={quit} />;

  return (
    <>
      {!campaign && campaignCard}
      {campaign && (
        <>
          {campaignCard}
          <div className="card settings-card record-today">
            {/* 라벨 왼쪽·숫자 오른쪽 한 줄: 숫자만 가운데 두면 양옆이 크게 빈다. */}
            <div className="record-today-head">
              <span className="cell-label">오늘</span>
              {count === null && (
                <span className="hint record-today-empty">아직 기록이 없어요. 0개비와는 달라요.</span>
              )}
              <p className="record-big-count" aria-label={count === null ? '오늘 아직 기록 없음' : `오늘 ${count}개비`}>
                {count === null ? '—' : count}
                {count !== null && <span className="record-big-unit">개비</span>}
              </p>
            </div>
            <CounterButtons
              size="large"
              onPlus={quit.onPlus}
              onMinus={quit.onMinus}
              minusDisabled={!count}
            />
            <p className="hint">피웠을 때 +1 · 잘못 눌렀을 때 −1</p>
          </div>

          <div className="card settings-card record-pace-card">
            <span className="cell-label">페이스</span>
            <p className="record-pace-line">{paceLine(state, now)}</p>
            {pace.status === 'retired' && (
              <p className="hint">기준이 0으로 이어져 요즘의 나는 조용히 퇴장했어요.</p>
            )}
          </div>
          <Toggle
            icon="footprints"
            label="요즘의 나 페이스메이커"
            desc="기록 3일이면 무대에 등장해요."
            checked={state.settings.pacemaker}
            onChange={quit.onTogglePacemaker}
          />
          <Toggle
            icon="idCard"
            label="요즘의 나 이름표"
            desc="페이스메이커 아래 점선 이름표예요."
            checked={state.settings.pacemakerNameplate}
            onChange={quit.onTogglePacemakerNameplate}
          />
          <Toggle
            icon="eyeOff"
            label="가림 모드"
            desc="개수·발자국을 숨겨요."
            checked={props.hide}
            onChange={props.onToggleHide}
          />
          <Toggle
            icon="eye"
            label="가림 중에도 요즘의 나 보이기"
            desc="가림 중에도 페이스메이커는 보여요."
            checked={state.settings.pacemakerInHide}
            onChange={quit.onTogglePacemakerInHide}
          />

          <div className="card settings-card">
            <span className="cell-label">간격 발자국 · 최근 7일</span>
            <div className="footprint-rows">
              {recentDays(state, today, 7).map((d) => (
                <div
                  key={d.date}
                  className={`footprint-row${d.count === null ? ' unrecorded' : ''}`}
                >
                  <span className="footprint-day">
                    {d.weekday} {Number(d.date.slice(5, 7))}/{Number(d.date.slice(8))}
                  </span>
                  <Footprints
                    times={d.times}
                    nowMs={d.date === today ? now.getTime() : undefined}
                    label={`${d.date} ${d.count === null ? '미기록' : `${d.count}개비`}`}
                  />
                  <span className="footprint-count">
                    {d.count === null ? '—' : `${d.count}개비`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card settings-card">
            <div className="slider-head">
              <span className="cell-label">개수 막대</span>
              <div className="segmented record-bar-toggle" role="radiogroup" aria-label="막대 기간">
                {([7, 30] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={barDays === n}
                    className={barDays === n ? 'segment picked' : 'segment'}
                    onClick={() => setBarDays(n)}
                  >
                    {n}일
                  </button>
                ))}
              </div>
            </div>
            <CountBars days={recentDays(state, today, barDays)} />
            {average !== null && <p className="hint">기록한 날 평균 {average.toFixed(1)}개비</p>}
          </div>

          {demoCard}

          <Toggle
            icon="share"
            label="친구에게 오늘 개수 보이기"
            desc="기본 꺼짐. 시각·간격은 안 보여요."
            checked={state.settings.shareCount}
            onChange={quit.onToggleShareCount}
          />
        </>
      )}

      {!campaign && demoCard}

      <Block
        icon="package"
        label="내보내기 / 가져오기"
        desc="기록은 이 기기에만 있어요. 코드는 믿는 곳에 보관하세요."
      >
        <button
          type="button"
          className="sub-btn wide"
          onClick={async () => {
            const ok = await copyText(exportCode(state));
            quit.showToast(
              ok ? '내보내기 코드를 복사했어요.' : '복사가 안 됐어요. 다시 시도해주세요.',
            );
          }}
        >
          내보내기 코드 복사
        </button>
        <textarea
          className="text-input code-input"
          value={importText}
          rows={3}
          placeholder="MORAK2.… 코드를 붙여넣으세요 (구 코드도 돼요)"
          aria-label="가져오기 코드"
          onChange={(e) => setImportText(e.target.value)}
        />
        <button
          type="button"
          className="sub-btn wide"
          onClick={() => {
            if (quit.onImport(importText)) setImportText('');
          }}
        >
          코드로 가져오기
        </button>
      </Block>

      <Block icon="trash" label="기록 삭제" desc="날짜별 개수 기록만 지워요.">
        {!confirmDelete ? (
          <button
            type="button"
            className="sub-btn wide danger"
            onClick={() => setConfirmDelete(true)}
          >
            기록 전체 삭제
          </button>
        ) : (
          <>
            <p>날짜별 개수 기록을 모두 지울까요? 되돌릴 수 없어요. 캠페인 설정·프로필·친구는 남아요.</p>
            <div className="sub-row">
              <button type="button" className="sub-btn" onClick={() => setConfirmDelete(false)}>
                취소
              </button>
              <button
                type="button"
                className="sub-btn danger"
                onClick={() => {
                  quit.onClearRecords();
                  setConfirmDelete(false);
                }}
              >
                정말 지우기
              </button>
            </div>
          </>
        )}
      </Block>

      <p className="legal-note">19세 이상 전용 · 의료 서비스를 대신하지 않아요 · 금연상담 <span className="nowrap">1544-9030</span></p>
    </>
  );
}
