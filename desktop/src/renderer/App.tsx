import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BubbleContent, Character, Presence } from './Character';
import { PacemakerSpec, Stage, ProjectileSignal } from './Stage';
import { ChatBar } from './ChatBar';
import { LineIcon } from './LineIcon';
import { SettingsPanel } from './SettingsPanel';
import { CustomCharacterStudio } from './CustomCharacterStudio';
import { ServerGroups } from './ServerGroups';
import { playSound } from './sound';
import type { ActivitySettings, MyActivity } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import {
  LocalData,
  decodeExport,
  defaultLocalData,
  encodeExport,
  mergeImport,
  normalizeLocalData,
} from '../shared/data';
import {
  COUNTER_COOLDOWN_MS,
  QUIT_MODE_LABEL,
  QuitMode,
  addOne,
  canRemoveOne,
  computePace,
  PacePosture,
  dateKey,
  dayFraction,
  desaturateColor,
  effectiveQuitMode,
  formatElapsed,
  nextPacePosture,
  paceLine,
  pacePlacementForPosture,
  pressGate,
  pacemakerBubble,
  recentDays,
  recordedAverage,
  removeOne,
  replayFrames,
  sampleReplayDays,
  seedDays,
  shadowFootprint,
  sinceLastMs,
  todayCount,
} from '../shared/quit';
import {
  PLUS_ONE_RESIDENT_QUIET_MS,
  RESIDENTS,
  RESIDENT_ACTION_TICK_MS,
  RESIDENT_AMBIENT_MIN_MS,
  RESIDENT_AMBIENT_SPREAD_MS,
  ResidentPose,
  SIT_BESIDE_FIRST_MS,
  SIT_BESIDE_INTERVAL_MS,
  ballMissed,
  bumpIntimacy,
  canResidentAct,
  isResidentBubbleQuiet,
  residentLine,
  residentRoutine,
  seasonalColor,
  seededResidentOrder,
  shouldReturnBall,
  sitBesideChance,
} from '../shared/residents';
import { snapshotPlan } from '../shared/snapshot';
import { downloadSnapshot, drawSnapshotCard } from './snapshot';
import {
  INVITE_PRESETS,
  buildInvite,
  parseInvite,
  registerFriend,
} from '../shared/social';
import {
  ONBOARDING_COPY,
  OnboardingStep,
  shouldShowOnboarding,
} from '../shared/onboarding';
import {
  ChatEntry,
  bubbleDurationMs,
  residentReply,
  parseChatHistory,
  pruneChatHistory,
} from '../shared/chat';
import {
  CHARACTER_COLORS,
  CHARACTER_KINDS,
  CharacterKind,
  DesktopSettings,
  activeGroup,
  defaultDesktopSettings,
  normalizeDesktopSettings,
  resolveTheme,
  stageMemberIds,
} from '../shared/desktopSettings';
import { saveWithFallbacks } from '../shared/storage';
import {
  PanelTab,
  defaultPanelTab,
  panelTabFromParam,
  panelTabsForMode,
  settingsCategoryFromParam,
} from '../shared/panelTabs';
import {
  PRESENCE_LABEL,
  effectiveIdleMs,
  judgeAutoPresence,
  resolveEffectivePresence,
} from '../shared/presence';
import {
  SINGLE_CLICK_WINDOW_MS,
  characterClickAction,
  characterDoubleClickAction,
  createInteractionEvent,
  enqueueInteraction,
} from '../shared/interaction';
import { checkAttachment } from '../shared/attachment';
import {
  enqueueChat,
  flushChatQueue,
  loadChatQueue,
  newClientRequestId,
  retryFailedChat,
  saveChatQueue,
  type ChatQueueItem,
} from '../shared/chatQueue';
import { checkNickname } from '../shared/nickname';
import {
  AUTH_CHANGED_EVENT,
  SERVER_DATA_PURGED_EVENT,
  SERVER_GROUP_KEY,
  buildActivityDetail,
  validDetailUrl,
  downloadAttachment,
  fetchMyAppliedCharacter,
  initAuthToken,
  fetchServerGroups,
  isLoggedIn,
  putActivity,
  putPresetCharacter,
  putProfile,
  shouldSyncActivity,
  type ActivitySyncState,
  pollServerEvents,
  sendGroupChat,
  sendGroupFileEvent,
  sendGroupGrow,
  uploadAttachment,
  type ServerGroup,
} from './serverApi';
import type { AppliedCustomCharacter } from '../shared/customCharacter';
import { outsideNotification, shouldNotifyOutside } from '../shared/notify';
import { CoalescedRunner, createEventTransport } from './polling';

// 상주 주민은 원래 무대에 사는 캐릭터다. 실시간 상태·활동·개수를
// 흉내 내지 않고 이름·성격·일과로 짧게 반응한다(shared/residents.ts).
// 등록 친구는 주민과 함께 무대에 선다.

const FRIEND_COLORS = [
  '#C9D8B6', '#BFD3DD', '#EBC7A8', '#DCCBE8',
  '#fcd878', '#9fd8c9', '#f6a08c', '#d9b48f',
];
const FRIEND_KINDS: CharacterKind[] = [
  'sprout', 'cloud', 'tteok', 'cushion', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy',
];

const STORAGE_KEY = 'morakmorak-desktop:v2';
const LEGACY_KEY = 'morakmorak-desktop:v1';
/** 데스크톱 전용 설정·채팅 기록은 로컬 데이터와 분리된 키에 둔다 */
const UI_KEY = 'morakmorak-desktop:ui:v1';
const CHAT_KEY = 'morakmorak-desktop:chat:v1';

/** 패널 탭. 웹/Android와 같은 홈/그룹/캐릭터/기록/프로필(shared/panelTabs.ts) */
type Tab = PanelTab;

type StageRole = 'resident' | 'friend';

interface StageFriend {
  id: string;
  name: string;
  color: string;
  kind: CharacterKind;
  statusEmoji: string;
  status: string | null;
  activity: string | null;
  music: string | null;
  chatter: readonly string[];
  role: StageRole;
  /** 성격·일과(주민) */
  sub: string | null;
  signature?: ResidentPose;
}

function loadData(): LocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeLocalData(JSON.parse(raw));
    if (localStorage.getItem(LEGACY_KEY)) {
      // 구버전 사용자: 온보딩은 다시 거치지 않고 캐릭터 메신저로 시작한다
      return { ...defaultLocalData(), onboarded: true };
    }
  } catch {
    /* 무시하고 새로 시작 */
  }
  return defaultLocalData();
}

function loadUiSettings(): DesktopSettings {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (raw) return normalizeDesktopSettings(JSON.parse(raw));
  } catch {
    /* 기본값으로 시작 */
  }
  return defaultDesktopSettings();
}

function loadChatHistory(): ChatEntry[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (raw) return parseChatHistory(JSON.parse(raw), Date.now());
  } catch {
    /* 빈 기록으로 시작 */
  }
  return [];
}

/**
 * seed 장면(?seed=1). 저장하지 않는다. 기록은 지금 시각에
 * 상대적으로 만들어 언제 열어도 "요즘 이쯤 5개비 · 오늘 3개비"
 * 장면이 성립한다. 심사 가이드·시계는 웹 전용이라 여기 없다.
 */
function seedData(): LocalData {
  return {
    ...defaultLocalData(),
    days: seedDays(new Date()),
    mode: 'reduce',
    quitCampaignOn: true,
    // seed 장면도 공유 기본 OFF로 시작한다(개수 칩은 켜야 보인다).
    shareCount: false,
    myName: '은상',
    onboarded: true,
  };
}

function seedChat(): ChatEntry[] {
  const now = Date.now();
  return [
    { id: 'seed-1', fromId: 'seoyeon', fromName: '서연', kind: 'text', text: '옆에 앉아 있어요', at: now - 5 * 60_000 },
    { id: 'seed-2', fromId: 'me', fromName: '은상', kind: 'text', text: '오늘은 천천히 걸을래요', at: now - 60_000 },
    { id: 'seed-3', fromId: 'seoyeon', fromName: '서연', kind: 'text', text: '옆에서 같이 걸을게요', at: now - 30_000 },
  ];
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

let entrySeq = 0;
function newEntry(partial: Omit<ChatEntry, 'id' | 'at'>): ChatEntry {
  entrySeq += 1;
  return { ...partial, id: `${Date.now()}-${entrySeq}`, at: Date.now() };
}

/**
 * 간격 발자국: +1 시각들을 하루 시간축 위 점으로 찍는다.
 * nowMs가 있으면 마지막 점부터 지금 위치까지 벌어지는 중인 간격을 보여준다.
 */
function Footprints({
  times,
  nowMs,
  shadowFraction = null,
}: {
  times: number[];
  nowMs: number | null;
  /** 그림자 발자국 위치(미니 패널에서만). 숫자·문구 없음 */
  shadowFraction?: number | null;
}) {
  const nowFraction = nowMs === null ? null : dayFraction(nowMs);
  const lastFraction = times.length > 0 ? dayFraction(times[times.length - 1]) : null;
  return (
    <div className="footprints" aria-hidden="true">
      <span className="footprint-track" />
      {nowFraction !== null && lastFraction !== null && nowFraction > lastFraction && (
        <span
          className="footprint-gap"
          style={{ left: `${lastFraction * 100}%`, width: `${(nowFraction - lastFraction) * 100}%` }}
        />
      )}
      {shadowFraction !== null && (
        <span className="shadow-footprint" style={{ left: `${shadowFraction * 100}%` }} />
      )}
      {times.map((t, i) => (
        <span key={`${t}-${i}`} className="footprint-dot" style={{ left: `${dayFraction(t) * 100}%` }} />
      ))}
      {nowFraction !== null && (
        <span className="footprint-now" style={{ left: `${nowFraction * 100}%` }} />
      )}
    </div>
  );
}

export function App() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const isSeed = params.get('seed') === '1';
  const ephemeral = isSeed; // seed 장면은 저장하지 않는다
  const onboardingParam = params.get('onboarding');
  const forceOnboarding = onboardingParam !== null;

  const [data, setData] = useState<LocalData>(() => (ephemeral ? seedData() : loadData()));
  const [ui, setUi] = useState<DesktopSettings>(() => {
    const base = ephemeral ? defaultDesktopSettings() : loadUiSettings();
    if (params.get('dark') === '1') { base.themeMode = 'dark'; base.darkMode = true; }
    if (['top', 'bottom', 'left', 'right'].includes(params.get('edge') ?? '')) base.stageEdge = params.get('edge') as DesktopSettings['stageEdge'];
    if (params.get('conceal') === '1') base.conceal = true;
    if (ephemeral) {
      base.musicSharing = true;
      base.musicTitle = '아이유 — 밤편지';
    }
    return base;
  });
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>(() =>
    ephemeral ? seedChat() : loadChatHistory(),
  );
  // 채팅 재전송 큐: 서버 전송에 실패한 그룹 채팅을 남겨 자동 재시도한다.
  const [chatQueue, setChatQueue] = useState<ChatQueueItem[]>(() =>
    ephemeral ? [] : loadChatQueue(localStorage),
  );
  const chatQueueRef = useRef(chatQueue);
  chatQueueRef.current = chatQueue;
  const chatFlushingRef = useRef(false);
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(() => {
    if (!shouldShowOnboarding(ephemeral ? true : loadData().onboarded, forceOnboarding)) return null;
    return 'character';
  });
  const [panelOpen, setPanelOpen] = useState(
    () => params.get('panel') === '1' || onboardingStep !== null,
  );
  const [tab, setTab] = useState<Tab>(() => panelTabFromParam(params.get('tab'), 'messenger'));
  const [miniOpen, setMiniOpen] = useState(() => params.get('mini') === '1');
  const [miniPanelPos, setMiniPanelPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('morakmorak:mini-panel-pos') ?? 'null') as
        | { x: number; y: number }
        | null;
      return raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) ? raw : null;
    } catch {
      return null;
    }
  });
  const miniPanelRef = useRef<HTMLElement | null>(null);
  const miniPanelDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [clickedActivityId, setClickedActivityId] = useState<string | null>(null);
  const [pacemakerHovered, setPacemakerHovered] = useState(false);
  const [pacemakerBubbleUntil, setPacemakerBubbleUntil] = useState(0);
  // 캐릭터 위치 버튼을 누를 때마다 증가: 고정 해제 + 가장자리로 모이기 신호
  const [gatherNonce, setGatherNonce] = useState(0);
  const hoverTimer = useRef<number | null>(null);
  const [phase, setPhase] = useState(0); // 분 단위 갱신(주민 일과)
  // 자정 리셋·간격 표시·페이스 재계산을 위한 현재 시각
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [nod, setNod] = useState(false);
  const [plusCooling, setPlusCooling] = useState(false);
  const [minusCooling, setMinusCooling] = useState(false);
  const lastPlusAtRef = useRef(0);
  const lastMinusAtRef = useRef(0);
  const [introLine, setIntroLine] = useState(false);
  const [sitBeside, setSitBeside] = useState<{ friendId: string; seq: number } | null>(null);
  const [pacePosture, setPacePosture] = useState<PacePosture>('beside');
  const [poses, setPoses] = useState<Record<string, ResidentPose>>({});
  const lastResidentActionRef = useRef<Record<string, number>>({});
  const [snapshotIncludeCount, setSnapshotIncludeCount] = useState(false);
  const [snapshotIncludePacemaker, setSnapshotIncludePacemaker] = useState(false);
  const [replaySource, setReplaySource] = useState<'sample' | 'mine'>('sample');
  const [replayIndex, setReplayIndex] = useState(13);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [barsRange, setBarsRange] = useState<7 | 30>(7);
  const [deleteArmed, setDeleteArmed] = useState(false);
  // 서버 그룹(목록·채팅/파일/grow 전송 대상). 만들기·가입·나가기·삭제·
  // 표시·그룹코드는 ServerGroups가 이 창 안에서 끝낸다.
  const [serverGroups, setServerGroups] = useState<ServerGroup[]>([]);
  const [serverGroupsState, setServerGroupsState] = useState<
    'logged-out' | 'loading' | 'ready' | 'error'
  >('logged-out');
  const [serverGroupId, setServerGroupId] = useState<string>(() => {
    try {
      return localStorage.getItem(SERVER_GROUP_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [accountFocusNonce, setAccountFocusNonce] = useState(0);
  // 이 세션에서 바로 다운로드할 수 있는 로컬 첨부(entry id -> object URL).
  // 기록 저장에는 넣지 않는다.
  const [localFileUrls, setLocalFileUrls] = useState<Record<string, string>>({});

  // 말풍선 상태: 내 채팅 / 친구 답장·반응 / 입력 중 / 일상 말풍선
  const [myBubble, setMyBubble] = useState<BubbleContent | null>(() =>
    isSeed ? { kind: 'text', text: '오늘은 천천히 걸을래요' } : null,
  );
  const [friendBubble, setFriendBubble] = useState<{ id: string; content: BubbleContent } | null>(
    () => (isSeed ? { id: 'seoyeon', content: { kind: 'text', text: '옆에 앉아 있어요' } } : null),
  );
  const [ambientBubble, setAmbientBubble] = useState<{ id: string; text: string } | null>(null);
  const [growingId, setGrowingId] = useState<string | null>(null);
  const [hitId, setHitId] = useState<string | null>(null);
  const [projectile, setProjectile] = useState<ProjectileSignal | null>(null);
  const projectileSeq = useRef(0);
  const [historyOpen, setHistoryOpen] = useState(params.get('history') === '1');
  // 한마디(채팅 입력)는 평소 숨기고 내 캐릭터 클릭으로만 연다.
  const [chatOpen, setChatOpen] = useState(params.get('history') === '1');
  // 하단 메뉴는 설정 버튼 하나만 떠 있고, 누르면 5개 메뉴가 펼쳐진다(토글).
  const [dockExpanded, setDockExpanded] = useState(false);
  const [chatPopoverOpen, setChatPopoverOpen] = useState(false);
  const [chatFocused, setChatFocused] = useState(false);
  // 상태 자동 판정: 이 창 상호작용 + 시스템 전체 무입력(powerMonitor) 중 최근 활동 기준.
  const [autoPresence, setAutoPresence] = useState<Presence>('online');
  const autoPresenceRef = useRef<Presence>('online');
  const lastActiveRef = useRef(Date.now());
  const systemIdleRef = useRef<{ seconds: number; receivedAtMs: number } | null>(null);
  const awayMinutesRef = useRef(ui.awayMinutes);
  awayMinutesRef.current = ui.awayMinutes;
  const refreshAutoPresence = useCallback(() => {
    const idleMs = effectiveIdleMs({
      nowMs: Date.now(),
      lastInteractionAtMs: lastActiveRef.current,
      systemIdleSeconds: systemIdleRef.current?.seconds ?? null,
      systemIdleReceivedAtMs: systemIdleRef.current?.receivedAtMs ?? null,
    });
    const next = judgeAutoPresence(idleMs, awayMinutesRef.current);
    if (next !== autoPresenceRef.current) {
      autoPresenceRef.current = next;
      setAutoPresence(next);
    }
  }, []);
  const timersRef = useRef<number[]>([]);
  const stageFriendsRef = useRef<StageFriend[]>([]);
  const intimacyRef = useRef<Record<string, number>>({});
  const quietRef = useRef(false);
  const uiRef = useRef(ui);
  const panelOpenRef = useRef(false);
  const modeRef = useRef<QuitMode>('messenger');
  // +1 직후 주민 자율 말풍선 정적 종료 시각 (G)
  const residentQuietUntilRef = useRef(0);

  const [activity, setActivity] = useState<MyActivity>({
    label: null,
    previewLabel: null,
    settings: { ...DEFAULT_SETTINGS },
  });

  const [invitePreset, setInvitePreset] = useState(0);
  const [inviteLink, setInviteLink] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteFeedback, setInviteFeedback] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [importInput, setImportInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const today = dateKey(now);
  const count = todayCount(data.days, now);
  const todayTimes = data.days[today] ?? [];
  const pace = useMemo(() => computePace(data.days, now), [data.days, now]);
  // 기본은 캐릭터 메신저. 감연 요소는 캠페인을 켰을 때만 나타난다.
  const effectiveMode = effectiveQuitMode(data.mode, data.quitCampaignOn);
  const quitActive = data.quitCampaignOn;
  /** 가림 모드에서는 개수 행·발자국·칩을 숨긴다 */
  const showQuit = quitActive && !ui.conceal;
  // 기록이 3일 쌓이기 전에는 요즘의 나 캐릭터·이름표를 아예 표시하지 않는다.
  const pacemakerVisible =
    quitActive &&
    data.pacemakerOn &&
    pace.status === 'ready' &&
    !pace.retired &&
    (!ui.conceal || data.pacemakerInConceal);
  const shadow = useMemo(
    () => (showQuit ? shadowFootprint(data.days, now) : null),
    [showQuit, data.days, now],
  );
  // 자세 히스테리시스: 이전 자세를 기억해 경계에서 떨지 않는다
  useEffect(() => {
    if (pace.status !== 'ready') return;
    setPacePosture((prev) => nextPacePosture(prev, pace.baseline, count));
  }, [pace, count]);
  const group = activeGroup(ui);
  const hasRegistered = !ephemeral && data.friends.length > 0;

  const allFriends: StageFriend[] = useMemo(() => {
    const residents: StageFriend[] = RESIDENTS.map((r) => {
      const routine = residentRoutine(r, now);
      return {
        id: r.id,
        name: r.name,
        color: seasonalColor(r.color, now),
        kind: r.kind,
        statusEmoji: r.statusEmoji,
        status: routine.label,
        activity: null, // 주민은 실제 활동을 흉내 내지 않는다
        music: null,
        chatter: r.chatter,
        role: 'resident' as const,
        sub: `${r.personality} · ${r.routineLabel}`,
        signature: r.signature,
      };
    });
    const registered: StageFriend[] = hasRegistered
      ? data.friends.map((f, i) => ({
          id: f.id,
          name: f.name,
          color: f.cushionColor ?? FRIEND_COLORS[i % FRIEND_COLORS.length],
          kind: FRIEND_KINDS[i % FRIEND_KINDS.length],
          statusEmoji: '🌿',
          status: f.msg ?? null,
          activity: null, // 실제 친구 활동 수신은 데스크톱에 없어 표시하지 않는다
          music: null,
          chatter: [],
          role: 'friend' as const,
          sub: null,
        }))
      : [];
    return [...residents, ...registered];
    // now는 분 단위로 바뀌어 일과·계절 색이 따라간다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.friends, hasRegistered, phase]);

  const stageFriends: StageFriend[] = useMemo(() => {
    const ids = stageMemberIds(ui, allFriends.map((f) => f.id), hasRegistered);
    const members = ids
      .map((id) => allFriends.find((f) => f.id === id))
      .filter((f): f is StageFriend => Boolean(f));
    // 실제 멤버가 무대에 보이면 테스트용 상주 주민은 숨긴다.
    const visible = members.some((f) => f.role !== 'resident')
      ? members.filter((f) => f.role !== 'resident')
      : members;
    const visibleMembers = visible;
    // 날짜 seed 배치: 주민 순서만 그날 순서로 섞는다(수집 요소 아님)
    const residents = seededResidentOrder(
      visibleMembers.filter((f) => f.role === 'resident'),
      now,
    );
    let ri = 0;
    return visibleMembers.map((f) => (f.role === 'resident' ? residents[ri++] : f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui, allFriends, hasRegistered, phase]);

  const presenceOf = useCallback(
    (friend: StageFriend): Presence => {
      if (friend.role === 'resident') {
        const resident = RESIDENTS.find((r) => r.id === friend.id);
        return resident ? residentRoutine(resident, new Date()).presence : 'online';
      }
      return 'offline'; // 등록 친구 실시간 상태 수신은 데스크톱에 없어 보이지 않는다
    },
    // phase가 바뀌면 일과가 다시 판정된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase],
  );

  const myPresence: Presence = resolveEffectivePresence({
    mode: ui.presenceMode,
    manualPresence: ui.manualPresence,
    autoPresence,
  });

  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(() => {
      // 완료된 타이머는 배열에서 제거해 무한히 쌓이지 않게 한다.
      timersRef.current = timersRef.current.filter((x) => x !== t);
      fn();
    }, ms);
    timersRef.current.push(t);
  }, []);
  useEffect(() => () => timersRef.current.forEach((t) => window.clearTimeout(t)), []);

  const sound = useCallback(
    (kind: Parameters<typeof playSound>[0]) => {
      if (ui.quiet) return;
      // 던지기·맞기 소리는 따로 끌 수 있다(기본 켜짐, 말풍선 소리가 상위).
      if ((kind === 'throw' || kind === 'hit') && !ui.throwSound) return;
      playSound(kind, ui.soundOn, ui.soundVolume);
    },
    [ui.quiet, ui.soundOn, ui.soundVolume, ui.throwSound],
  );

  const bubbleMs = useCallback(
    (text: string) => Math.round(bubbleDurationMs(text) * (ui.bubbleSeconds / 6)),
    [ui.bubbleSeconds],
  );

  const appendHistory = useCallback((entry: ChatEntry) => {
    setChatHistory((prev) => pruneChatHistory([...prev, entry], Date.now()));
  }, []);

  stageFriendsRef.current = stageFriends;
  intimacyRef.current = ui.intimacy;
  quietRef.current = ui.quiet;
  uiRef.current = ui;
  panelOpenRef.current = panelOpen;
  modeRef.current = effectiveMode;

  // ---------- 저장 ----------
  // setItem 예외(용량 초과 등)가 상태 변경마다 throw되지 않게 감싼다.
  // 채팅은 사진 dataURL을 뺀 축소본, 그래도 안 되면 사진 항목을 뺀
  // 기록으로 재시도한다(웹 saveChat과 같은 방식).
  useEffect(() => {
    if (!ephemeral) saveWithFallbacks(localStorage, STORAGE_KEY, [JSON.stringify(data)]);
  }, [data, ephemeral]);
  useEffect(() => {
    if (!ephemeral) saveWithFallbacks(localStorage, UI_KEY, [JSON.stringify(ui)]);
  }, [ui, ephemeral]);
  useEffect(() => {
    if (ephemeral) return;
    saveWithFallbacks(localStorage, CHAT_KEY, [
      JSON.stringify(chatHistory),
      JSON.stringify(chatHistory.map((e) => (e.photo ? { ...e, photo: undefined } : e))),
      JSON.stringify(chatHistory.filter((e) => e.kind !== 'photo')),
    ]);
  }, [chatHistory, ephemeral]);

  // ---------- 메인 프로세스 연동 ----------
  useEffect(() => {
    // 패널·미니 패널·채팅 팝오버가 열리면 창을 위로 늘린다(투명 영역은 클릭 통과)
    window.morak?.setPanelOpen(
      panelOpen || chatPopoverOpen || miniOpen ||
        (chatOpen && (ui.stageEdge === 'left' || ui.stageEdge === 'right')),
    );
  }, [panelOpen, chatPopoverOpen, miniOpen, chatOpen, ui.stageEdge]);
  useEffect(() => {
    window.morak?.setStageEdge(ui.stageEdge);
  }, [ui.stageEdge]);
  useEffect(() => {
    window.morak?.setAlwaysOnTop(ui.alwaysOnTop);
  }, [ui.alwaysOnTop]);
  useEffect(() => {
    window.morak?.setLaunchAtLogin(ui.launchAtLogin);
  }, [ui.launchAtLogin]);

  useEffect(() => {
    const onToggle = () =>
      setPanelOpen((o) => {
        if (!o) setTab(defaultPanelTab(modeRef.current));
        return !o;
      });
    const onHistory = () => {
      setHistoryOpen((o) => {
        if (!o) setChatOpen(true);
        return !o;
      });
    };
    const onFocusChat = () => {
      setChatOpen((o) => {
        if (!o) {
          // ChatBar가 마운트된 뒤 포커스 요청을 다시 보낸다.
          window.setTimeout(
            () => window.dispatchEvent(new Event('morak:focus-chat')),
            50,
          );
        }
        return true;
      });
    };
    const onGroup = (e: Event) => {
      const index = (e as CustomEvent<number>).detail;
      setUi((prev) => {
        const target = prev.groups[index];
        return target ? { ...prev, activeGroupId: target.id } : prev;
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && ['1', '2', '3'].includes(e.key)) {
        onGroup(new CustomEvent('morak:switch-group', { detail: Number(e.key) - 1 }));
      }
      if (e.key === 'Escape') setMiniOpen(false);
    };
    window.addEventListener('morak:toggle-panel', onToggle);
    window.addEventListener('morak:toggle-history', onHistory);
    window.addEventListener('morak:focus-chat', onFocusChat);
    window.addEventListener('morak:switch-group', onGroup);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('morak:toggle-panel', onToggle);
      window.removeEventListener('morak:toggle-history', onHistory);
      window.removeEventListener('morak:focus-chat', onFocusChat);
      window.removeEventListener('morak:switch-group', onGroup);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // 미니 패널 바깥 클릭 닫힘. 투명 오버레이 밖(다른 앱) 클릭은 창에 닿지 않으므로
  // 그 경우 내 캐릭터를 다시 누르거나 Esc로 닫는다.
  useEffect(() => {
    if (!miniOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('.mini-panel, .chat-wrap, .character, .dock')) return;
      setMiniOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [miniOpen]);

  useEffect(() => {
    if (!window.morak) return;
    void window.morak.getActivity().then(setActivity);
    return window.morak.onActivity(setActivity);
  }, []);

  const fetchServerGroupsOnce = useCallback(async () => {
    if (ephemeral || !isLoggedIn()) {
      setServerGroups([]);
      setServerGroupsState('logged-out');
      return;
    }
    setServerGroupsState('loading');
    try {
      const groups = await fetchServerGroups();
      setServerGroups(groups);
      setServerGroupsState('ready');
      setServerGroupId((prev) => {
        const next = groups.some((g) => g.id === prev) ? prev : (groups[0]?.id ?? '');
        try {
          if (next) localStorage.setItem(SERVER_GROUP_KEY, next);
        } catch {
          /* 저장 실패 무시 */
        }
        return next;
      });
    } catch {
      setServerGroupsState('error');
    }
  }, [ephemeral]);
  // 그룹 재조회 합치기: 이벤트 배치·인증 변경·수동 새로고침이 겹쳐도
  // 요청은 하나로 합친다. 명시적 호출은 진행 중이면 끝나고 1회 더
  // 받아 호출 시점 이후 상태(로그인 등)를 보장한다.
  const serverGroupsRunner = useMemo(
    () => new CoalescedRunner(fetchServerGroupsOnce),
    [fetchServerGroupsOnce],
  );
  const refreshServerGroups = useCallback(
    (opts?: { trailing?: boolean }): Promise<void> =>
      serverGroupsRunner.run({ trailing: opts?.trailing }),
    [serverGroupsRunner],
  );

  useEffect(() => {
    // safeStorage 토큰을 메모리로 올리고 구버전 localStorage 평문을 옮긴다.
    void initAuthToken().then(() => {
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    });
  }, []);

  useEffect(() => {
    void refreshServerGroups();
    const onAuth = () => void refreshServerGroups();
    window.addEventListener(AUTH_CHANGED_EVENT, onAuth);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuth);
  }, [refreshServerGroups]);

  // 움직임 줄이기 설정을 문서에 반영한다(무대·캐릭터가 함께 본다).
  useEffect(() => {
    if (ui.reduceMotion) document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [ui.reduceMotion]);

  // 서버 이벤트 수신: 채팅·파일은 기록에 남기고, 패널을 보고 있지
  // 않으면 OS 알림으로 알린다(본문·파일명은 알림에 넣지 않는다).
  // 말랑공·커지기는 소리와 알림으로만 알린다(기록 문구 없음).
  // 수신 방식은 transport 뒤에 숨겨져 있다(지금은 적응형 폴링:
  // 활성 15초 → 조용하면 최대 60초, 숨김 중단·복귀 즉시. 앱 밖
  // 알림을 켠 경우에만 숨김 중에도 60초 간격으로 받아 알림이 닿는다.
  // 이 폴링이 presence heartbeat를 겸한다).
  useEffect(() => {
    if (ephemeral) return;
    let stopped = false;
    const transport = createEventTransport({
      fetchEvents: async () => (isLoggedIn() ? pollServerEvents() : []),
      shouldPollHidden: () =>
        uiRef.current.notifyOutside && !uiRef.current.quiet,
    });
    transport.start((events) => {
      let needGroupRefresh = false;
      for (const e of events) {
        if (stopped) break;
        const where = e.groupName ? ` (${e.groupName})` : '';
        if (e.type === 'chat' && e.body) {
          appendHistory({
            id: `server-${e.id}`,
            fromId: e.fromId || 'friend',
            fromName: e.fromName + where,
            kind: 'text',
            text: e.body,
            at: e.createdAt,
          });
          sound('receive');
        } else if (e.type === 'file') {
          appendHistory({
            id: `server-${e.id}`,
            fromId: e.fromId || 'friend',
            fromName: e.fromName + where,
            kind: 'system',
            text: `파일을 보냈어요${e.attachmentName ? `: ${e.attachmentName}` : ''} (본문은 웹/앱에서 확인해 주세요)`,
            at: e.createdAt,
          });
          sound('receive');
        } else if (e.type === 'ball') {
          // 공 수신: 보낸 친구가 무대에 있으면 그쪽에서 날아오고,
          // 없으면 맞은 반응(흔들림)과 소리만 낸다.
          const sender = stageFriendsRef.current.find(
            (f) => f.id === e.fromId || f.name === e.fromName,
          );
          if (sender) {
            sound('throw');
            projectileSeq.current += 1;
            setProjectile({ seq: projectileSeq.current, fromId: sender.id, toId: 'me' });
          } else {
            sound('hit');
            setHitId('me');
            later(() => setHitId((h) => (h === 'me' ? null : h)), 750);
          }
        } else if (e.type === 'grow') {
          sound('grow');
        }
        if (
          shouldNotifyOutside({
            enabled: uiRef.current.notifyOutside,
            notLooking: document.hidden || !panelOpenRef.current,
            quiet: uiRef.current.quiet,
          })
        ) {
          const notice = outsideNotification({
            type: e.type,
            fromName: e.fromName,
            groupName: e.groupName,
          });
          if (notice && typeof Notification !== 'undefined') {
            try {
              new Notification(notice.title, {
                body: notice.body,
                tag: notice.tag,
              });
            } catch {
              /* OS 알림 실패는 무시 */
            }
          }
        }
        // 그룹 이벤트면 멤버 구성이 바뀐 것일 수 있어 목록을 맞춘다.
        // 배치당 1회로 합친다(아래).
        if (e.groupId) needGroupRefresh = true;
      }
      if (needGroupRefresh && !stopped) void refreshServerGroups();
    });
    const onAuth = () => transport.wake();
    window.addEventListener(AUTH_CHANGED_EVENT, onAuth);
    return () => {
      stopped = true;
      transport.stop();
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuth);
    };
  }, [ephemeral, appendHistory, sound, refreshServerGroups]);

  // 그룹 만들기/가입/삭제 등 낙관적 업데이트 결과를 목록과 선택에 반영한다.
  const handleServerGroupsChange = useCallback((groups: ServerGroup[]) => {
    setServerGroups(groups);
    setServerGroupsState('ready');
    setServerGroupId((prev) => {
      const next = groups.some((g) => g.id === prev && !g.id.startsWith('temp-'))
        ? prev
        : (groups.find((g) => !g.id.startsWith('temp-'))?.id ?? '');
      try {
        if (next) localStorage.setItem(SERVER_GROUP_KEY, next);
        else localStorage.removeItem(SERVER_GROUP_KEY);
      } catch {
        /* 저장 실패 무시 */
      }
      return next;
    });
  }, []);
  const handleSelectServerGroup = useCallback((id: string) => {
    setServerGroupId(id);
    try {
      localStorage.setItem(SERVER_GROUP_KEY, id);
    } catch {
      /* 저장 실패 무시 */
    }
  }, []);

  // 테마: 모바일과 같은 밝게/어둡게/시스템. 기본 밝게.
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const resolvedTheme = resolveTheme(ui.themeMode, systemDark);

  // 활동 공유 서버 동기화(2단계): 상위 기본 꺼짐, 세부 눈 토글 기본
  // 켜짐. 상위를 켠 경우에만 문구를 보내고, 세부는 눈이 뜬 경우에만
  // 함께 보낸다. 끄는 순간 삭제 PUT을 한 번 보내고, 처음부터 꺼져
  // 있으면 보내지 않아 다른 기기에서 켠 공유를 지우지 않는다.
  const activitySharing = activity.settings.sharing;
  const activityLabel = activity.label;
  const activityDetailSharing = activity.settings.detailSharing;
  const activityDetail = buildActivityDetail(ui.musicSharing, ui.musicTitle);
  const activityDetailUrl = activityDetail ? validDetailUrl(ui.musicUrl) : null;
  const activitySyncedRef = useRef<ActivitySyncState | null>(null);
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    const onAuth = () => {
      // 로그인/로그아웃 뒤에는 현재 공유 상태를 다시 동기화한다.
      activitySyncedRef.current = null;
      setAuthTick((n) => n + 1);
    };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuth);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuth);
  }, []);
  useEffect(() => {
    if (ephemeral || !isLoggedIn()) return;
    const next: ActivitySyncState = {
      sharing: activitySharing,
      label: activitySharing ? activityLabel : null,
      detailSharing: activityDetailSharing,
      detail: activitySharing && activityDetailSharing ? activityDetail : null,
      detailUrl:
        activitySharing && activityDetailSharing ? activityDetailUrl : null,
    };
    if (!shouldSyncActivity(activitySyncedRef.current, next)) {
      activitySyncedRef.current = next;
      return;
    }
    const t = window.setTimeout(() => {
      activitySyncedRef.current = next;
      void putActivity(
        next.sharing, next.label, next.detailSharing, next.detail, next.detailUrl,
      ).catch(() => {
        // 실패하면 다음 문구 변화 때 다시 보낼 수 있게 되돌린다.
        if (activitySyncedRef.current === next) activitySyncedRef.current = null;
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [
    ephemeral, activitySharing, activityLabel,
    activityDetailSharing, activityDetail, activityDetailUrl, authTick,
  ]);

  const saveNickname = useCallback(
    async (raw: string): Promise<{ ok: boolean; message: string }> => {
      const check = checkNickname(raw);
      if (!check.ok) return { ok: false, message: check.message };
      setData((d) => ({ ...d, myName: check.value }));
      if (!isLoggedIn()) {
        return {
          ok: true,
          message: '닉네임을 저장했어요. 이름표에 바로 반영돼요. 로그인하면 서버와도 동기화돼요.',
        };
      }
      try {
        await putProfile(check.value);
        return { ok: true, message: '닉네임을 저장하고 서버 프로필과 동기화했어요.' };
      } catch {
        return {
          ok: true,
          message: '닉네임은 이 기기에 저장했어요. 서버 동기화는 실패해서 나중에 다시 저장해 주세요.',
        };
      }
    },
    [],
  );

  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  // 자정 리셋·페이스 재계산·간격 표시 갱신. 알림은 만들지 않는다.
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 10_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // 주민이 가끔 내 옆에 와서 잠깐 앉는다. 친밀할수록 자주.
  // 조용히·가림 모드에서는 정지하고, 알림·숫자는 없다.
  useEffect(() => {
    if (ui.conceal || ui.quiet) return;
    let seq = 0;
    const fire = () => {
      const candidates = stageFriendsRef.current.filter(
        (f) => f.role !== 'friend' && presenceOf(f) === 'online',
      );
      if (candidates.length === 0) return;
      const friend = candidates[Math.floor(Math.random() * candidates.length)];
      if (Math.random() > sitBesideChance(intimacyRef.current[friend.id] ?? 0)) return;
      seq += 1;
      setSitBeside({ friendId: friend.id, seq });
      setPoses((prev) => ({ ...prev, [friend.id]: 'sit' }));
      window.setTimeout(
        () =>
          setPoses((prev) => {
            if (prev[friend.id] !== 'sit') return prev;
            const next = { ...prev };
            delete next[friend.id];
            return next;
          }),
        7000,
      );
    };
    const first = window.setTimeout(fire, ephemeral ? 9_000 : SIT_BESIDE_FIRST_MS);
    const interval = window.setInterval(fire, SIT_BESIDE_INTERVAL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [ephemeral, ui.conceal, ui.quiet, presenceOf]);


  // 주민 고유행동·빼꼼: 빈도 상한(90초/주민, F 하향), 조용히 모드 완전 정지
  useEffect(() => {
    if (ui.quiet || ui.conceal) return;
    const timer = window.setInterval(() => {
      const candidates = stageFriendsRef.current.filter((f) => f.role === 'resident');
      if (candidates.length === 0) return;
      const friend = candidates[Math.floor(Math.random() * candidates.length)];
      const nowMsAction = Date.now();
      if (
        !canResidentAct({
          quiet: quietRef.current,
          nowMs: nowMsAction,
          lastActionAtMs: lastResidentActionRef.current[friend.id] ?? 0,
          presence: presenceOf(friend),
        })
      ) {
        return;
      }
      lastResidentActionRef.current[friend.id] = nowMsAction;
      const pose: ResidentPose =
        Math.random() < 0.3 ? 'peek' : (friend.signature ?? 'stretch');
      setPoses((prev) => ({ ...prev, [friend.id]: pose }));
      window.setTimeout(
        () =>
          setPoses((prev) => {
            if (prev[friend.id] !== pose) return prev;
            const next = { ...prev };
            delete next[friend.id];
            return next;
          }),
        2600,
      );
    }, RESIDENT_ACTION_TICK_MS);
    return () => window.clearInterval(timer);
  }, [ui.quiet, ui.conceal, presenceOf]);

  // 상태 자동 판정 갱신
  useEffect(() => {
    refreshAutoPresence();
    const t = setInterval(refreshAutoPresence, 10_000);
    return () => clearInterval(t);
  }, [refreshAutoPresence, ui.awayMinutes]);

  useEffect(() => {
    const markActive = () => {
      lastActiveRef.current = Date.now();
      if (autoPresenceRef.current !== 'online') refreshAutoPresence();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') markActive();
    };
    window.addEventListener('pointerdown', markActive, true);
    window.addEventListener('pointermove', markActive, true);
    window.addEventListener('keydown', markActive, true);
    window.addEventListener('wheel', markActive, { capture: true, passive: true });
    window.addEventListener('focus', markActive);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pointerdown', markActive, true);
      window.removeEventListener('pointermove', markActive, true);
      window.removeEventListener('keydown', markActive, true);
      window.removeEventListener('wheel', markActive, true);
      window.removeEventListener('focus', markActive);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshAutoPresence]);

  useEffect(() => {
    if (!window.morak) return;
    const apply = (seconds: number | null) => {
      if (seconds === null) return;
      systemIdleRef.current = { seconds, receivedAtMs: Date.now() };
      refreshAutoPresence();
    };
    void window.morak.getSystemIdleSeconds().then(apply).catch(() => undefined);
    return window.morak.onSystemIdleSeconds(apply);
  }, [refreshAutoPresence]);

  // 주민 일상 한마디: 시간대·요일·계절·친밀감 맥락 (조용히 모드에서는 쉬어요, F 빈도 하향)
  const bubbleBusyRef = useRef(false);
  bubbleBusyRef.current =
    friendBubble !== null || hovered !== null || ui.quiet;
  useEffect(() => {
    let clearTimer: number | undefined;
    let timer: number | undefined;
    const schedule = (delayMs: number) => {
      timer = window.setTimeout(fire, delayMs);
    };
    const fire = () => {
      // +1 직후 정적 구간(G)이면 그만큼 미뤄 다시 시도한다.
      if (isResidentBubbleQuiet(residentQuietUntilRef.current, Date.now())) {
        schedule(residentQuietUntilRef.current - Date.now() + 500);
        return;
      }
      if (bubbleBusyRef.current) return;
      const candidates = stageFriends.filter(
        (f) => f.role === 'resident' && presenceOf(f) === 'online',
      );
      if (candidates.length === 0) return;
      const friend = candidates[Math.floor(Math.random() * candidates.length)];
      const resident = RESIDENTS.find((r) => r.id === friend.id);
      const text = resident
        ? residentLine(resident, new Date(), intimacyRef.current[friend.id] ?? 0)
        : friend.chatter[0];
      setAmbientBubble({ id: friend.id, text });
      clearTimer = window.setTimeout(() => setAmbientBubble(null), bubbleMs(text));
    };
    schedule(RESIDENT_AMBIENT_MIN_MS + Math.random() * RESIDENT_AMBIENT_SPREAD_MS);
    return () => {
      if (timer) window.clearTimeout(timer);
      if (clearTimer) window.clearTimeout(clearTimer);
    };
  }, [stageFriends, phase, ambientBubble, presenceOf, bubbleMs]);

  const handleHover = useCallback((id: string, hovering: boolean) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    if (hovering) {
      hoverTimer.current = window.setTimeout(() => setHovered(id), 180);
    } else {
      setHovered((h) => (h === id ? null : h));
    }
  }, []);

  const updateActivitySettings = useCallback(async (patch: Partial<ActivitySettings>) => {
    if (window.morak) {
      setActivity(await window.morak.setSettings(patch));
    } else {
      setActivity((a) => {
        const settings = { ...a.settings, ...patch };
        return {
          settings,
          previewLabel: null,
          label: settings.sharing ? settings.manualStatus : null,
        };
      });
    }
  }, []);

  const patchUi = useCallback(
    (patch: Partial<DesktopSettings>) => {
      // 위치 버튼은 같은 가장자리를 다시 눌러도 고정을 풀고 모이게 한다.
      // 페이스메이커도 내 캐릭터를 따라 함께 이동한다.
      if (patch.stageEdge !== undefined) setGatherNonce((n) => n + 1);
      // 프리셋 종류를 고르면 도트 캐릭터 적용이 해제된다(서버도 함께).
      const presetPick =
        patch.characterKind !== undefined && patch.customCharacter === undefined;
      setUi((prev) => ({
        ...prev,
        ...patch,
        ...(presetPick ? { customCharacter: null } : {}),
      }));
      if (presetPick && !ephemeral && isLoggedIn()) {
        void putPresetCharacter(patch.characterKind!, data.cushionColor).catch(
          () => undefined,
        );
      }
    },
    [data.cushionColor, ephemeral],
  );

  // 프리셋 색을 고르면 도트 적용 해제 + 서버 프리셋 동기화.
  const choosePresetColor = useCallback(
    (color: string) => {
      setData((d) => ({ ...d, cushionColor: color }));
      setUi((prev) => ({ ...prev, customCharacter: null }));
      if (!ephemeral && isLoggedIn()) {
        void putPresetCharacter(ui.characterKind, color).catch(() => undefined);
      }
    },
    [ephemeral, ui.characterKind],
  );

  // 도트 캐릭터 적용/해제 반영(서버 PUT은 스튜디오가 이미 했다).
  const handleCustomCharacterChange = useCallback(
    (applied: AppliedCustomCharacter | null) => {
      setUi((prev) => ({ ...prev, customCharacter: applied }));
    },
    [],
  );

  // 로그인 상태에서는 서버 적용 캐릭터가 원본이다. 다른 기기에서 바꿨거나
  // 공유 캐릭터가 숨김·삭제됐으면(null) 여기서 프리셋으로 폴백한다.
  useEffect(() => {
    if (ephemeral) return;
    let alive = true;
    const sync = () => {
      if (!isLoggedIn()) return;
      void fetchMyAppliedCharacter()
        .then((applied) => {
          if (alive) {
            setUi((prev) =>
              JSON.stringify(prev.customCharacter) === JSON.stringify(applied)
                ? prev
                : { ...prev, customCharacter: applied },
            );
          }
        })
        .catch(() => undefined);
    };
    sync();
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    return () => {
      alive = false;
      window.removeEventListener(AUTH_CHANGED_EVENT, sync);
    };
  }, [ephemeral]);

  // ---------- 카운터 +1/-1 ----------
  const plusOne = useCallback(() => {
    // 캠페인 OFF에서는 기록하지 않는다. 버튼 비활성과 시각 게이트도 함께 건다.
    if (!quitActive || plusCooling || !pressGate(lastPlusAtRef.current, Date.now())) return;
    lastPlusAtRef.current = Date.now();
    setPlusCooling(true);
    later(() => setPlusCooling(false), COUNTER_COOLDOWN_MS);
    setData((d) => ({ ...d, days: addOne(d.days, new Date()) }));
    setNowMs(Date.now());
    // +1 직후 몇 초간 주민 자율 말풍선을 멈춰 거리 이동 장면을 비운다(G).
    residentQuietUntilRef.current = Date.now() + PLUS_ONE_RESIDENT_QUIET_MS;
    setAmbientBubble(null);
    // 끄덕임 + 김 흔들림 한 번. 말풍선·실망 연출은 없다. 패널은 열린 채 유지된다.
    setNod(true);
    later(() => setNod(false), 750);
  }, [plusCooling, later, quitActive]);

  const minusOne = useCallback(() => {
    if (!quitActive || minusCooling || !pressGate(lastMinusAtRef.current, Date.now())) return;
    lastMinusAtRef.current = Date.now();
    setMinusCooling(true);
    later(() => setMinusCooling(false), COUNTER_COOLDOWN_MS);
    setData((d) => ({ ...d, days: removeOne(d.days, new Date()) }));
    setNowMs(Date.now());
  }, [minusCooling, later, quitActive]);

  const counterButtons = (large = false, compact = false) => (
    <div className={`counter-buttons${large ? ' large' : ''}${compact ? ' compact' : ''}`}>
      <button
        type="button"
        className="counter-minus"
        disabled={minusCooling || !canRemoveOne(data.days, now)}
        aria-label="잘못 누른 개수 수정 (-1)"
        onClick={minusOne}
      >
        -1
      </button>
      <button
        type="button"
        className="counter-plus"
        disabled={plusCooling}
        aria-label="피웠을 때 개수 추가 (+1)"
        onClick={plusOne}
      >
        +1
      </button>
    </div>
  );

  const clampMiniPanelPos = (pos: { x: number; y: number }) => {
    const rect = miniPanelRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 460;
    const height = rect?.height ?? 220;
    return {
      x: Math.min(Math.max(8, pos.x), Math.max(8, window.innerWidth - width - 8)),
      y: Math.min(Math.max(8, pos.y), Math.max(8, window.innerHeight - height - 8)),
    };
  };
  const startMiniPanelDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = miniPanelRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    miniPanelDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
    setMiniPanelPos(clampMiniPanelPos({ x: rect.left, y: rect.top }));
  };
  const moveMiniPanelDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = miniPanelDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    setMiniPanelPos(clampMiniPanelPos({
      x: drag.originX + e.clientX - drag.startX,
      y: drag.originY + e.clientY - drag.startY,
    }));
  };
  const endMiniPanelDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = miniPanelDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clampMiniPanelPos({
      x: drag.originX + e.clientX - drag.startX,
      y: drag.originY + e.clientY - drag.startY,
    });
    miniPanelDragRef.current = null;
    setMiniPanelPos(next);
    try {
      localStorage.setItem('morakmorak:mini-panel-pos', JSON.stringify(next));
    } catch {
      /* 저장 실패는 무시 */
    }
  };

  const gapMs = sinceLastMs(data.days, now);
  const gapLabel =
    todayTimes.length === 0
      ? '오늘 아직 기록이 없어요'
      : `마지막 개비로부터 ${formatElapsed(gapMs ?? 0)}`;

  // ---------- 무대 채팅 ----------
  const showMyBubble = useCallback(
    (content: BubbleContent, textForDuration: string) => {
      setMyBubble(content);
      later(() => setMyBubble((b) => (b === content ? null : b)), bubbleMs(textForDuration));
    },
    [bubbleMs, later],
  );

  const showFriendBubble = useCallback(
    (id: string, content: BubbleContent, textForDuration: string) => {
      setFriendBubble({ id, content });
      later(
        () => setFriendBubble((b) => (b?.content === content ? null : b)),
        bubbleMs(textForDuration),
      );
    },
    [bubbleMs, later],
  );

  /** 주민 짧은 반응: 입력 중 표시 없이 잠깐 뒤 한 줄. 실시간 대화가 아니다. */
  const residentReplyFlow = useCallback(
    (message: string) => {
      if (ui.quiet) return;
      const residents = stageFriends.filter((f) => f.role === 'resident');
      if (residents.length === 0) return;
      const online = residents.filter((f) => presenceOf(f) === 'online');
      const pool = online.length > 0 ? online : residents;
      const friend = pool[Math.floor(Math.random() * pool.length)];
      later(
        () => {
          const reply = residentReply(message);
          showFriendBubble(friend.id, { kind: 'text', text: reply }, reply);
          appendHistory(
            newEntry({ fromId: friend.id, fromName: friend.name, kind: 'text', text: reply }),
          );
          sound('receive');
        },
        900 + Math.random() * 600,
      );
    },
    [stageFriends, presenceOf, later, showFriendBubble, appendHistory, sound, ui.quiet],
  );

  // 로그아웃하면 서버파생 기록·그룹·큐를 화면에서도 바로 비운다.
  useEffect(() => {
    const onPurged = () => {
      setChatHistory([]);
      setChatQueue([]);
      setServerGroups([]);
      setServerGroupId('');
      setLocalFileUrls({});
    };
    window.addEventListener(SERVER_DATA_PURGED_EVENT, onPurged);
    return () => window.removeEventListener(SERVER_DATA_PURGED_EVENT, onPurged);
  }, []);

  /** 큐에 쌓인 그룹 채팅을 서버로 보낸다. 실패하면 남아 자동 재시도된다. */
  const flushChat = useCallback(async (items: ChatQueueItem[]) => {
    if (chatFlushingRef.current || ephemeral || !isLoggedIn()) return;
    chatFlushingRef.current = true;
    try {
      const result = await flushChatQueue(items, async (item) => {
        await sendGroupChat(item.targetId, item.text, item.clientRequestId);
      });
      const unchanged =
        result.sent === 0 &&
        result.items.length === items.length &&
        result.items.every((item, index) => item === items[index]);
      if (unchanged) return;
      setChatQueue(result.items);
      saveChatQueue(localStorage, result.items);
      if (result.newlyFailed > 0) {
        setCopyFeedback('채팅을 보내지 못했어요. 채팅창 아래에서 다시 보낼 수 있어요.');
      }
    } finally {
      chatFlushingRef.current = false;
    }
  }, [ephemeral]);

  // 큐 자동 재시도: 로그인 직후·온라인 복귀·다음 재시도 시각 타이머.
  useEffect(() => {
    if (ephemeral || !isLoggedIn()) return;
    void flushChat(chatQueueRef.current);
    const onOnline = () => void flushChat(chatQueueRef.current);
    window.addEventListener('online', onOnline);
    const pending = chatQueueRef.current.filter((i) => i.status === 'pending');
    const nextAt = pending.length
      ? Math.min(...pending.map((i) => i.nextRetryAt))
      : null;
    const timer =
      nextAt !== null
        ? window.setTimeout(
            () => void flushChat(chatQueueRef.current),
            Math.max(1000, nextAt - Date.now()),
          )
        : undefined;
    return () => {
      window.removeEventListener('online', onOnline);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [ephemeral, chatQueue, flushChat]);

  const sendChat = useCallback(
    (text: string) => {
      lastActiveRef.current = Date.now();
      showMyBubble({ kind: 'text', text }, text);
      appendHistory(
        newEntry({ fromId: 'me', fromName: data.myName || '나', kind: 'text', text }),
      );
      sound('send');
      // 로그인+서버 그룹 선택 시에는 웹과 같이 그룹 채팅으로 서버 전송한다.
      // 실패하면 재전송 큐에 남는다. 그 외에는 이 기기 기록+주민 답장만.
      if (isLoggedIn() && serverGroupId) {
        const items = enqueueChat(chatQueueRef.current, {
          clientRequestId: newClientRequestId(),
          targetKind: 'group',
          targetId: serverGroupId,
          text,
        });
        setChatQueue(items);
        saveChatQueue(localStorage, items);
        void flushChat(items);
      } else {
        residentReplyFlow(text);
      }
    },
    [showMyBubble, appendHistory, data.myName, sound, residentReplyFlow, serverGroupId, flushChat],
  );

  const sendSticker = useCallback(
    (emoji: string) => {
      lastActiveRef.current = Date.now();
      showMyBubble({ kind: 'sticker', text: emoji }, emoji);
      appendHistory(
        newEntry({ fromId: 'me', fromName: data.myName || '나', kind: 'sticker', text: emoji }),
      );
      sound('send');
      residentReplyFlow('안녕');
    },
    [showMyBubble, appendHistory, data.myName, sound, residentReplyFlow],
  );

  // 파일 첨부: 사진·영상/PDF/txt 2MB 검증은 ChatBar와 여기서 함께 한다.
  // 기록에는 항상 표시하고, 로그인+서버 그룹 선택 시에만 업로드 후
  // type:'file' 이벤트를 보낸다. 받은 파일 수신은 데스크톱에 없어
  // 웹/앱에서 확인한다(기록 칩에 상태를 남긴다).
  const sendFile = useCallback(
    (file: File, caption: string, thumbDataUrl: string | null) => {
      const check = checkAttachment(file);
      if (!check.ok) return;
      lastActiveRef.current = Date.now();
      if (check.kind === 'photo' && thumbDataUrl) {
        showMyBubble(
          { kind: 'photo', photo: thumbDataUrl, text: caption || undefined },
          caption || '사진',
        );
      } else {
        showMyBubble({ kind: 'text', text: `📎 ${file.name}` }, file.name);
      }
      const canUpload = isLoggedIn() && Boolean(serverGroupId);
      const entry = newEntry({
        fromId: 'me',
        fromName: data.myName || '나',
        kind: 'file',
        text: caption,
        photo: thumbDataUrl ?? undefined,
        file: {
          name: file.name,
          size: file.size,
          mimeType: check.mimeType,
          note: canUpload ? '그룹으로 보내는 중' : '이 기기 기록에만 있어요',
        },
      });
      appendHistory(entry);
      setLocalFileUrls((prev) => ({ ...prev, [entry.id]: URL.createObjectURL(file) }));
      sound('send');
      residentReplyFlow('파일 보냈어요');
      if (!canUpload) return;
      void (async () => {
        try {
          const attachmentId = await uploadAttachment(file, check.mimeType, {
            groupId: serverGroupId,
          });
          await sendGroupFileEvent(serverGroupId, attachmentId);
          setChatHistory((prev) =>
            prev.map((e) =>
              e.id === entry.id && e.file
                ? { ...e, file: { ...e.file, attachmentId, note: '그룹으로 보냈어요' } }
                : e,
            ),
          );
        } catch {
          setChatHistory((prev) =>
            prev.map((e) =>
              e.id === entry.id && e.file
                ? { ...e, file: { ...e.file, note: '그룹 전송 실패 · 이 기기 기록에만 있어요' } }
                : e,
            ),
          );
        }
      })();
    },
    [showMyBubble, appendHistory, data.myName, sound, residentReplyFlow, serverGroupId],
  );

  const downloadFile = useCallback(
    async (entry: ChatEntry) => {
      if (!entry.file) return;
      const trigger = (href: string) => {
        const a = document.createElement('a');
        a.href = href;
        a.download = entry.file?.name ?? '첨부파일';
        a.click();
      };
      const local = localFileUrls[entry.id];
      if (local) {
        trigger(local);
        return;
      }
      if (!entry.file.attachmentId) return;
      try {
        const blob = await downloadAttachment(entry.file.attachmentId);
        const url = URL.createObjectURL(blob);
        trigger(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      } catch {
        setCopyFeedback('파일을 내려받지 못했어요. 로그인 상태와 연결을 확인해 주세요.');
      }
    },
    [localFileUrls],
  );

  // ---------- 상호작용: 말랑공 던지기 / 커졌다 작아지기 ----------
  // 버튼 없이 제스처로만 한다. 주민·로컬 친구 대상 공 이벤트는
  // 로컬 outbox에만 적재되고, 내 커졌다 작아지기는 서버 그룹이
  // 선택돼 있으면 그룹 이벤트로도 전송한다.
  const recordInteraction = useCallback((type: 'ball' | 'grow', to: string) => {
    try {
      enqueueInteraction(localStorage, createInteractionEvent(type, to, 'gesture'));
    } catch {
      /* localStorage 접근 자체가 막혀도 상호작용은 계속된다 */
    }
  }, []);
  const bumpFriendIntimacy = useCallback((friend: StageFriend | undefined) => {
    if (!friend || friend.role !== 'resident') return;
    setUi((prev) => ({ ...prev, intimacy: bumpIntimacy(prev.intimacy, friend.id) }));
  }, []);

  // 내 캐릭터 커졌다 작아지기: 인사 문구·말풍선·기록 없이 크기 변화만.
  // 상대 캐릭터는 더블클릭으로 커지지 않는다.
  const growMe = useCallback(() => {
    setGrowingId('me');
    sound('grow');
    later(() => setGrowingId((g) => (g === 'me' ? null : g)), 900);
    if (isLoggedIn() && serverGroupId) {
      void sendGroupGrow(serverGroupId).catch(() => undefined);
    }
  }, [later, sound, serverGroupId]);

  const throwBall = useCallback(
    (friend: StageFriend) => {
      recordInteraction('ball', friend.id);
      bumpFriendIntimacy(friend);
      sound('throw');
      projectileSeq.current += 1;
      setProjectile({ seq: projectileSeq.current, fromId: 'me', toId: friend.id });
    },
    [sound, bumpFriendIntimacy, recordInteraction],
  );

  const onProjectileHit = useCallback(
    (toId: string) => {
      // 공 맞았을 때 말풍선 문구는 없다. 흔들림과 소리만 있다.
      sound('hit');
      setHitId(toId);
      later(() => setHitId((h) => (h === toId ? null : h)), 750);
      if (toId === 'me') return;
      const friend = allFriends.find((f) => f.id === toId);
      // 주민이 공을 받아 되던진다(가끔 놓침, 조용히 모드 정지)
      if (friend && friend.role !== 'friend') {
        const score = intimacyRef.current[toId] ?? 0;
        if (shouldReturnBall(Math.random(), score, ui.quiet)) {
          later(() => {
            projectileSeq.current += 1;
            setProjectile({
              seq: projectileSeq.current,
              fromId: toId,
              toId: 'me',
              miss: ballMissed(Math.random(), score),
            });
          }, 750);
        }
      }
    },
    [later, sound, allFriends, ui.quiet],
  );

  const onProjectileMiss = useCallback(
    (toId: string) => {
      if (toId !== 'me') return;
      // 친밀한 주민은 공을 먼저 주워 온다(숨은 친밀감, 수치 표시 없음)
      const fetcher = stageFriends.find(
        (f) => f.role === 'resident' && (intimacyRef.current[f.id] ?? 0) >= 30,
      );
      if (fetcher && !ui.quiet) {
        showFriendBubble(fetcher.id, { kind: 'text', text: '주워 왔어요 🟠' }, '주워 왔어요');
        later(() => {
          projectileSeq.current += 1;
          setProjectile({ seq: projectileSeq.current, fromId: fetcher.id, toId: 'me' });
        }, 900);
      } else {
        showMyBubble({ kind: 'text', text: '앗, 놓쳤어요 🟠' }, '놓쳤어요');
      }
    },
    [later, showFriendBubble, showMyBubble, stageFriends, ui.quiet],
  );

  // 단일/더블 판정: 첫 클릭 후 260ms 안에 두 번째 클릭이 없으면 단일
  // 동작(친구=말랑공 던지기, 내 캐릭터=미니 패널/채팅 포커스). 더블이면
  // 단일 동작을 취소하고, 내 캐릭터만 커졌다 작아진다. 상대 더블클릭은
  // 커지지 않는다. 친구 클릭으로 패널/메뉴가 먼저 뜨지 않는다.
  const clickTimerRef = useRef<number | null>(null);
  const handleCharacterClick = useCallback(
    (id: string) => {
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = window.setTimeout(() => {
        clickTimerRef.current = null;
        // 내 캐릭터도 친구처럼 클릭하면 활동 알약이 잠깐 뜬다.
        if (id === 'me') {
          setClickedActivityId('me');
          window.setTimeout(() => setClickedActivityId(null), 3400);
        }
        if (characterClickAction(id) === 'throw-ball') {
          const friend = stageFriends.find((f) => f.id === id);
          if (friend) throwBall(friend);
          return;
        }
        if (showQuit) {
          setHistoryOpen(false);
          setMiniOpen((open) => {
            if (!open && pace.status === 'ready' && !data.pacemakerIntroSeen) {
              setIntroLine(true);
              setData((d) => ({ ...d, pacemakerIntroSeen: true }));
            }
            if (open) setIntroLine(false);
            return !open;
          });
        } else {
          // 한마디는 내 캐릭터 클릭으로 열고, 다시 클릭하면 숨긴다.
          setChatOpen((open) => {
            if (!open) {
              window.setTimeout(
                () => window.dispatchEvent(new Event('morak:focus-chat')),
                50,
              );
            } else {
              setHistoryOpen(false);
            }
            return !open;
          });
        }
      }, SINGLE_CLICK_WINDOW_MS);
    },
    [showQuit, pace.status, data.pacemakerIntroSeen, stageFriends, throwBall],
  );
  const handleCharacterDoubleClick = useCallback(
    (id: string) => {
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      if (characterDoubleClickAction(id) === 'grow') growMe();
    },
    [growMe],
  );

  /** 호버 활동 알약 문구. 활동·음악·상태는 호버 중에만 DOM에 있다. */
  const hoverTextFor = (id: string): string | null => {
    if (id === 'me') {
      const parts: string[] = [];
      if (ui.statusMessage) parts.push(`${ui.statusEmoji} ${ui.statusMessage}`);
      if (activity.label) parts.push(activity.label);
      else if (!activity.settings.sharing) parts.push('활동 비공개');
      // 곡명은 세부 활동이라 눈을 뜬 경우에만 미리보기에도 붙는다.
      if (activity.settings.detailSharing && ui.musicSharing && ui.musicTitle) {
        parts.push(`🎵 ${ui.musicTitle}`);
      }
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    const friend = stageFriends.find((f) => f.id === id);
    if (!friend) return null;
    const parts: string[] = [];
    if (friend.status) parts.push(`${friend.statusEmoji} ${friend.status}`);
    if (friend.activity) parts.push(friend.activity);
    if (friend.music) parts.push(friend.music);
    if (friend.role === 'resident') parts.push('상주 주민');
    if (friend.role === 'friend') parts.push('실시간 상태 수신은 데스크톱에 없어요');
    return parts.join(' · ');
  };

  const bubbleFor = (id: string): BubbleContent | null => {
    if (ui.quiet) return null;
    if (id === 'me' && myBubble) return myBubble;
    if (friendBubble?.id === id) return friendBubble.content;
    if (ambientBubble?.id === id) return { kind: 'text', text: ambientBubble.text };
    return null;
  };

  /** 활동 알약: 호버 중에만 이름표 위에 뜬다(항상 표시 금지). */
  const activityPillFor = (id: string): string | null =>
    (hovered === id || clickedActivityId === id) && !ui.quiet ? hoverTextFor(id) : null;

  const finishOnboarding = () => {
    // 신규 사용자는 캠페인 OFF(캐릭터 메신저)로 시작하고, 다시 보기를
    // 눌렀던 기존 사용자의 캠페인 상태·기록은 그대로 둔다.
    setOnboardingStep(null);
    setData((d) => ({ ...d, onboarded: true }));
    setTab(defaultPanelTab(effectiveMode));
    setPanelOpen(false);
  };

  const makeInvite = async () => {
    const link = buildInvite(
      data.myName,
      INVITE_PRESETS[invitePreset],
      new Date(),
      data.cushionColor,
    );
    setInviteLink(link);
    setCopyFeedback((await copyText(link)) ? '초대 링크를 복사했어요.' : '아래 링크를 선택해 복사해주세요.');
  };

  const acceptInvite = () => {
    const result = parseInvite(inviteInput, new Date());
    if (!result.ok) {
      setInviteFeedback(
        result.reason === 'expired'
          ? '만료된 초대예요(72시간). 새 링크를 받아주세요.'
          : '초대 코드를 읽지 못했어요. 링크 전체를 붙여넣어 주세요.',
      );
      return;
    }
    const { friends, friend, added } = registerFriend(data.friends, result.invite);
    setData((d) => ({ ...d, friends }));
    setUi((prev) => ({
      ...prev,
      groups: prev.groups.map((g) =>
        g.id === prev.activeGroupId && !g.memberIds.includes(friend.id)
          ? { ...g, memberIds: [...g.memberIds, friend.id] }
          : g,
      ),
    }));
    setInviteInput('');
    setInviteFeedback(
      added
        ? `${friend.name} 님이 옆자리에 앉았어요. 개수는 기본 비공개예요.`
        : `이미 등록된 친구예요: ${friend.name}`,
    );
  };

  // ---------- 스냅샷 카드 ----------
  const saveSnapshot = () => {
    const plan = snapshotPlan({
      includeCount: snapshotIncludeCount,
      includePacemaker: snapshotIncludePacemaker,
    });
    const characters = [
      ...stageFriends.map((f) => ({
        name: f.name,
        kind: f.kind,
        color: f.color,
        bubble: bubbleFor(f.id)?.text ?? null,
      })),
      {
        name: data.myName || '나',
        kind: ui.characterKind,
        color: data.cushionColor,
        bubble: bubbleFor('me')?.text ?? null,
      },
      ...(plan.includePacemaker && pacemakerVisible
        ? [
            {
              name: '요즘의 나',
              kind: ui.characterKind,
              color: desaturateColor(data.cushionColor),
              bubble: null,
              pacemaker: true,
            },
          ]
        : []),
    ];
    const countText =
      plan.includeCount && quitActive
        ? `오늘 ${count === null ? '—' : count}개비`
        : null;
    downloadSnapshot(drawSnapshotCard(characters, new Date(), countText), new Date());
    setCopyFeedback('장면 카드를 이미지로 저장했어요.');
  };

  const exportCode = useMemo(() => encodeExport(data, new Date()), [data]);

  const doImport = () => {
    const imported = decodeExport(importInput);
    if (!imported) {
      setImportFeedback(
        '코드를 읽지 못했어요. MORAK2. 로 시작하는 코드 전체를 붙여넣어 주세요. 기존 기록은 그대로예요.',
      );
      return;
    }
    const { data: merged, daysTaken, daysKept } = mergeImport(data, imported);
    setData(merged);
    setImportInput('');
    setImportFeedback(
      imported.legacy
        ? '구버전 코드에서 이름·친구만 가져왔어요. 옛 방식의 개수 기록은 시각이 없어 가져오지 않았어요.'
        : `가져왔어요. 날짜 ${daysTaken}개가 새 기록으로 채워졌고, ${daysKept}개는 기존 기록이 더 완전해서 그대로 뒀어요.`,
    );
  };

  const deleteAllRecords = () => {
    setData((d) => ({ ...d, days: {}, pacemakerIntroSeen: false }));
    setDeleteArmed(false);
    setCopyFeedback('개수 기록을 모두 지웠어요. 모드와 친구는 그대로예요.');
  };

  // 클릭 통과 토글: 캐릭터/패널/미니 패널/채팅 입력 위에서만 상호작용을 켠다.
  // 페이스메이커 몸통은 pointer-events가 없어 통과하고 이름표만 잡힌다.
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const interactiveRef = useRef(false);
  const applyInteractive = useCallback((interactive: boolean) => {
    if (interactiveRef.current === interactive) return;
    interactiveRef.current = interactive;
    window.morak?.setInteractive(interactive);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (chatFocused) {
        applyInteractive(true);
        return;
      }
      const p = lastPointerRef.current;
      if (!p) return;
      const el = document.elementFromPoint(p.x, p.y);
      applyInteractive(Boolean(el?.closest('[data-interactive]')));
    }, 200);
    return () => window.clearInterval(timer);
  }, [applyInteractive, chatFocused]);

  // 공 던지기·커졌다 작아지기·고정은 제스처로만 한다. 호버·메뉴·설정
  // 버튼은 두지 않는다.

  const pacemakerSpec: PacemakerSpec | null =
    pacemakerVisible && pace.status === 'ready'
      ? {
          color: desaturateColor(data.cushionColor),
          kind: ui.characterKind,
          custom: ui.customCharacter,
          presence: myPresence,
          bubble:
            pacemakerHovered || nowMs < pacemakerBubbleUntil
              ? {
                  kind: 'text',
                  text: pacemakerBubble(count, pace.baseline, {
                    low: pace.rangeLow,
                    high: pace.rangeHigh,
                  }),
                }
              : null,
          placement: pacePlacementForPosture(pacePosture, pace.baseline, count),
          dozing: pace.dozing,
          showNameplate: ui.showNameplate && data.pacemakerNameplate,
          posture: pacePosture,
        }
      : null;

  // 14일 재생: 샘플/내 기록 스크럽으로 기준 변화를 본다
  const replay = useMemo(
    () => replayFrames(replaySource === 'sample' ? sampleReplayDays(now) : data.days, now),
    // now는 분 단위 갱신이라 재생 프레임이 흔들리지 않게 날짜만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replaySource, data.days, today],
  );
  const replayFrame = replay[Math.min(replayIndex, replay.length - 1)];
  useEffect(() => {
    if (!replayPlaying) return;
    const t = window.setInterval(() => {
      setReplayIndex((i) => {
        if (i >= replay.length - 1) {
          setReplayPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 700);
    return () => window.clearInterval(t);
  }, [replayPlaying, replay.length]);

  const weekFootprints = recentDays(data.days, now, 7);
  const bars = recentDays(data.days, now, barsRange);
  const barMax = Math.max(1, ...bars.map((b) => b.count ?? 0));
  const average = recordedAverage(data.days, now);

  // 기록 본문: 기록 탭과 설정 기록 카테고리가 같은 화면을 쓴다(기능 중복·삭제 없음).
  const quitRecordsContent = (
    <div className="section records-content">
      {quitActive ? (
        <>
          <h2>오늘</h2>
          <div className="records-today">
            <span className="records-big">
              {count === null ? '—' : count}
              <small>개비</small>
            </span>
            {counterButtons(true)}
          </div>
          {count === null && (
            <p className="note">아직 기록이 없어요. 기록된 0개비와는 달라요.</p>
          )}

          <h2>페이스</h2>
          <p className="pace-line">
            {pace.status === 'ready'
              ? pacemakerBubble(count, pace.baseline, {
                  low: pace.rangeLow,
                  high: pace.rangeHigh,
                })
              : paceLine(count, pace)}
          </p>
          <label className="check toggle-row">
            <span className="toggle-text">
              요즘의 나 페이스메이커
              <small>
                최근 기록으로 만든 과거의 내가 무대에서 함께 걸어요. 앞뒤 거리가
                개수 차이예요
              </small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={data.pacemakerOn}
              onChange={(e) =>
                setData((d) => ({ ...d, pacemakerOn: e.target.checked }))
              }
            />
          </label>

          <h2>간격 발자국 · 최근 7일</h2>
          <ul className="footprint-days">
            {weekFootprints.map((day) => (
              <li key={day.key}>
                <span className="week-date">{day.key.slice(5)}</span>
                {day.count === null ? (
                  <span className="footprint-empty">기록 없음</span>
                ) : (
                  <Footprints
                    times={day.times}
                    nowMs={day.key === today ? nowMs : null}
                  />
                )}
                <span className="footprint-count">
                  {day.count === null ? '—' : `${day.count}개비`}
                </span>
              </li>
            ))}
          </ul>

          <h2>개수 막대</h2>
          <div className="segmented bars-range" role="group" aria-label="막대 기간">
            {([7, 30] as const).map((range) => (
              <button
                key={range}
                type="button"
                className={barsRange === range ? 'active' : ''}
                aria-pressed={barsRange === range}
                onClick={() => setBarsRange(range)}
              >
                {range}일
              </button>
            ))}
          </div>
          <div
            className="bars"
            role="img"
            aria-label={`최근 ${barsRange}일 개수 막대. 빈칸은 미기록, 바닥 점은 기록된 0개비`}
          >
            {bars.map((day) => (
              <span key={day.key} className="bar-slot" title={`${day.key} ${day.count === null ? '기록 없음' : `${day.count}개비`}`}>
                {day.count === null ? null : day.count === 0 ? (
                  <span className="bar-zero" />
                ) : (
                  <span
                    className="bar"
                    style={{ height: `${Math.max(8, (day.count / barMax) * 100)}%` }}
                  />
                )}
              </span>
            ))}
          </div>
          <p className="note">
            {average === null
              ? '기록한 날이 아직 없어요.'
              : `기록한 날 평균 ${average.toFixed(1)}개비 (미기록일은 빼고, 진행 중인 오늘도 빼요)`}
          </p>

          <h2>공유</h2>
          <label className="check toggle-row">
            <span className="toggle-text">
              친구에게 오늘 개수 보이기
              <small>
                기본 비공개. 켜면 이름표 아래 숫자 하나만 보여요. 시각·간격·페이스는
                공개되지 않고, 서버가 생기기 전에는 실친구에게 보이지 않아요
              </small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={data.shareCount}
              onChange={(e) =>
                setData((d) => ({ ...d, shareCount: e.target.checked }))
              }
            />
          </label>

          <h2>데스크톱 전용</h2>
          <h2>14일 재생</h2>
          <p className="note">
            {replaySource === 'sample'
              ? '샘플 기록으로 본 작동 방식이에요. 효능 증거가 아니에요.'
              : '내 기록으로 본 기준 변화예요.'}{' '}
            슬라이더를 움직이면 그날의 기준이 어떻게 움직였는지 보여요.
          </p>
          <div className="segmented" role="group" aria-label="재생 기록 선택">
            <button
              type="button"
              className={replaySource === 'sample' ? 'active' : ''}
              aria-pressed={replaySource === 'sample'}
              onClick={() => setReplaySource('sample')}
            >
              샘플 기록
            </button>
            <button
              type="button"
              className={replaySource === 'mine' ? 'active' : ''}
              aria-pressed={replaySource === 'mine'}
              onClick={() => setReplaySource('mine')}
            >
              내 기록
            </button>
          </div>
          {replayFrame && (
            <div className="replay-scene">
              <Character
                name="나"
                bodyColor={data.cushionColor}
                kind={ui.characterKind}
                custom={ui.customCharacter}
                presence="online"
                bubble={null}
                mini
                onHoverChange={() => undefined}
                onClick={() => undefined}
              />
              {replayFrame.baseline !== null && (
                <>
                  <span
                    className="replay-gap"
                    style={{
                      width: `${Math.max(
                        8,
                        Math.min(
                          4,
                          Math.max(0, replayFrame.baseline - (replayFrame.count ?? 0)),
                        ) * 36,
                      )}px`,
                    }}
                  />
                  <Character
                    name="요즘의 나"
                    bodyColor={desaturateColor(data.cushionColor)}
                    kind={ui.characterKind}
                    custom={ui.customCharacter}
                    presence="online"
                    bubble={null}
                    mini
                    pacemaker
                    pose={
                      (replayFrame.count ?? 0) - replayFrame.baseline >= 1
                        ? 'sit'
                        : null
                    }
                    onHoverChange={() => undefined}
                    onClick={() => undefined}
                  />
                </>
              )}
            </div>
          )}
          <p className="pace-line">
            {replayFrame
              ? `${replayFrame.key.slice(5)} · ${
                  replayFrame.baseline === null
                    ? '기록이 쌓이는 중이었어요'
                    : pacemakerBubble(replayFrame.count, replayFrame.baseline, {
                        low: replayFrame.rangeLow ?? replayFrame.baseline,
                        high: replayFrame.rangeHigh ?? replayFrame.baseline,
                      }).replace('오늘', '그날')
                }`
              : ''}
          </p>
          <div className="row replay-controls">
            <button
              type="button"
              onClick={() => {
                if (replayIndex >= replay.length - 1) setReplayIndex(0);
                setReplayPlaying((playing) => !playing);
              }}
            >
              {replayPlaying ? <><LineIcon name="pause" size={14} /> 멈추기</> : <><LineIcon name="play" size={14} /> 재생</>}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, replay.length - 1)}
              step={1}
              value={Math.min(replayIndex, replay.length - 1)}
              aria-label="14일 재생 슬라이더"
              onChange={(e) => {
                setReplayPlaying(false);
                setReplayIndex(Number(e.target.value));
              }}
            />
          </div>

        </>
      ) : null}
    </div>
  );
  const chatEntryContent = (
    <div className="section records-content">
      <h2>최근 채팅 기록</h2>
      <p className="note">
        무대 채팅은 이 기기에만 3일 보관돼요. 지금 {chatHistory.length}개가 있어요.
      </p>
      <div className="row">
        <button
          type="button"
          onClick={() => {
            setChatOpen(true);
            setHistoryOpen(true);
          }}
        >
          기록 열기
        </button>
        <button type="button" onClick={() => setChatHistory([])}>
          기록 비우기
        </button>
      </div>

    </div>
  );
  const dataRecordsContent = (
    <div className="section records-content">
      <h2>내보내기 / 가져오기</h2>
      <p className="note">
        {Object.keys(data.days).length > 0
          ? '프로필·친구와 감연 기록이 담긴 코드예요. 복사해서 다른 기기의 가져오기에 붙여넣으세요. 기록 시각은 이 코드를 받은 사람에게도 보이니 믿을 수 있는 곳에만 건네세요.'
          : '프로필·친구가 담긴 코드예요. 복사해서 다른 기기의 가져오기에 붙여넣으세요.'}
      </p>
      <textarea className="code-box" readOnly value={exportCode} rows={3} />
      <div className="row">
        <button
          type="button"
          onClick={async () =>
            setCopyFeedback(
              (await copyText(exportCode))
                ? '내보내기 코드를 복사했어요.'
                : '위 코드를 선택해 복사해주세요.',
            )
          }
        >
          내보내기 코드 복사
        </button>
        {copyFeedback && <span className="note">{copyFeedback}</span>}
      </div>

      <label className="field">
        <span>가져올 코드</span>
        <textarea
          className="code-box"
          value={importInput}
          rows={3}
          placeholder="MORAK2.… 코드를 붙여넣으세요 (구 코드도 돼요)"
          onChange={(e) => setImportInput(e.target.value)}
        />
      </label>
      <div className="row">
        <button type="button" onClick={doImport}>
          코드로 가져오기
        </button>
      </div>
      {importFeedback && <p className="note">{importFeedback}</p>}

      {(quitActive || Object.keys(data.days).length > 0) && (
        <>
        <h2>기록 삭제</h2>
        {!deleteArmed ? (
          <div className="row">
            <button
              type="button"
              className="danger-text"
              onClick={() => setDeleteArmed(true)}
            >
              기록 전체 삭제
            </button>
          </div>
        ) : (
          <>
            <p className="note">
              날짜별 감연 기록을 전부 지워요. 되돌릴 수 없어요. 캠페인 설정·친구·채팅
              기록은 그대로예요.
            </p>
            <div className="row">
              <button type="button" className="danger-text" onClick={deleteAllRecords}>
                정말 지우기
              </button>
              <button type="button" onClick={() => setDeleteArmed(false)}>
                취소
              </button>
            </div>
          </>
        )}
        </>
      )}
      <p className="note">
        19세 이상 전용 · 의료 서비스를 대신하지 않아요 · 금연상담 1544-9030
      </p>
    </div>
  );
  const recordsContent = (
    <>
      {quitRecordsContent}
      {chatEntryContent}
      {dataRecordsContent}
    </>
  );
  // 한마디를 열어 둔 채 포커스가 빠지고 팝오버·기록도 닫혀 있으면
  // 잠시 뒤 자동으로 숨긴다(다른 글쓰기를 막지 않기 위함).
  useEffect(() => {
    if (!chatOpen || chatFocused || chatPopoverOpen || historyOpen) return;
    const timer = window.setTimeout(() => setChatOpen(false), 8000);
    return () => window.clearTimeout(timer);
  }, [chatOpen, chatFocused, chatPopoverOpen, historyOpen]);

  const failedChatCount = chatQueue.filter((i) => i.status === 'failed').length;
  const chatBar = (
    <>
      {failedChatCount > 0 && (
        <div className="chat-queue-banner" role="alert" data-interactive="true">
          보내지 못한 채팅 {failedChatCount}개가 있어요.{' '}
          <button
            type="button"
            onClick={() => {
              const items = retryFailedChat(chatQueueRef.current);
              setChatQueue(items);
              saveChatQueue(localStorage, items);
              void flushChat(items);
            }}
          >
            다시 보내기
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              const items = chatQueueRef.current.filter((i) => i.status !== 'failed');
              setChatQueue(items);
              saveChatQueue(localStorage, items);
            }}
          >
            버리기
          </button>
        </div>
      )}
      <ChatBar
        residentsOnly={!hasRegistered}
        history={chatHistory}
        historyOpen={historyOpen}
        onToggleHistory={setHistoryOpen}
        onClearHistory={() => setChatHistory([])}
        onSend={sendChat}
        onSendSticker={sendSticker}
        onSendFile={sendFile}
        localFileUrls={localFileUrls}
        onDownloadFile={(entry) => void downloadFile(entry)}
        onFocusChange={setChatFocused}
        onPopoverChange={setChatPopoverOpen}
        draggable={!(miniOpen && showQuit)}
      />
    </>
  );

  return (
    <div
      className={`root bubble-theme-${ui.bubbleTheme}`}
      data-theme={resolvedTheme}
      data-edge={ui.stageEdge}
      style={
        {
          '--bubble-scale': ui.bubbleSize,
          '--bubble-opacity': ui.bubbleOpacity,
          '--ui-text-scale': ui.textScale,
        } as React.CSSProperties
      }
      onPointerMove={(e) => {
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        lastActiveRef.current = Date.now();
        if (!chatFocused) {
          const interactive = (e.target as HTMLElement).closest('[data-interactive]');
          applyInteractive(Boolean(interactive));
        }
      }}
      onPointerLeave={() => {
        lastPointerRef.current = null;
        if (!chatFocused) applyInteractive(false);
      }}
    >
      {panelOpen && (
        <section
          className={(tab === 'profile' || tab === 'characters') && !onboardingStep ? 'panel panel-wide' : 'panel'}
          data-interactive="true"
          aria-label="UnM 패널"
        >
          <header className="panel-head">
            <div>
              <p className="core-line">혼자가 아니라, 옆자리에서 함께</p>
              <h1>
                {onboardingStep
                  ? '처음 오셨네요'
                  : effectiveMode === 'messenger'
                    ? '옆자리에서 함께해요'
                    : effectiveMode === 'quit'
                      ? '끊는 중이에요'
                      : '줄이는 연습 중이에요'}
              </h1>
            </div>
            <button type="button" className="ghost" onClick={() => setPanelOpen(false)}>
              닫기
            </button>
          </header>

          {onboardingStep ? (
            <div className="onboarding">
              {onboardingStep === 'character' && (
                <>
                  <h2>{ONBOARDING_COPY.characterTitle}</h2>
                  <p>{ONBOARDING_COPY.characterBody}</p>
                  <div className="onboarding-duo" aria-hidden="true">
                    <Character
                      name="나"
                      bodyColor={data.cushionColor}
                      kind={ui.characterKind}
                      presence="online"
                      bubble={null}
                      mini
                      onHoverChange={() => undefined}
                      onClick={() => undefined}
                    />
                    <span className="onboarding-duo-gap" />
                    <Character
                      name={RESIDENTS[0].name}
                      bodyColor={RESIDENTS[0].color}
                      kind={RESIDENTS[0].kind}
                      presence="online"
                      bubble={null}
                      mini
                      onHoverChange={() => undefined}
                      onClick={() => undefined}
                    />
                  </div>
                  <div className="kind-row" role="group" aria-label="캐릭터 종류">
                    {CHARACTER_KINDS.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        className={ui.characterKind === k.id ? 'kind-card active' : 'kind-card'}
                        aria-pressed={ui.characterKind === k.id}
                        onClick={() => patchUi({ characterKind: k.id })}
                      >
                        <Character
                          name={k.label}
                          bodyColor={data.cushionColor}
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
                  <div className="field">
                    <span>캐릭터 색상</span>
                    <div className="swatch-row">
                      {CHARACTER_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={data.cushionColor === c ? 'swatch active' : 'swatch'}
                          style={{ background: c }}
                          aria-label={`색상 ${c}`}
                          aria-pressed={data.cushionColor === c}
                          onClick={() => choosePresetColor(c)}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}
              <p className="note">{ONBOARDING_COPY.campaignHint}</p>
              <p className="note">
                활동 공유는 기본으로 꺼져 있고, 가림 단축키 Ctrl+Alt+M, 채팅
                Ctrl+Alt+I, 최근 기록 Ctrl+Alt+H를 쓸 수 있어요.
              </p>
              <div className="row onboarding-actions">
                <button
                  type="button"
                  className="primary-inline"
                  onClick={finishOnboarding}
                >
                  옆자리로 가기
                </button>
              </div>
            </div>
          ) : (
            <>
              <nav className="tabs" aria-label="패널 탭">
                {panelTabsForMode(effectiveMode).map(({ id: key, label, icon }) => (
                  <button
                    key={key}
                    type="button"
                    className={tab === key ? 'tab active' : 'tab'}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    <LineIcon name={icon} size={16} />
                    {label}
                  </button>
                ))}
              </nav>

              {tab === 'home' && (
                <div className="section home">
                  <button
                    type="button"
                    className="profile-preview home-profile"
                    onClick={() => setTab('profile')}
                    aria-label="프로필 열기"
                  >
                    <Character
                      name={data.myName || '나'}
                      bodyColor={data.cushionColor}
                      kind={ui.characterKind}
                      custom={ui.customCharacter}
                      presence={myPresence}
                      bubble={null}
                      mini
                      onHoverChange={() => undefined}
                      onClick={() => undefined}
                    />
                    <span className="profile-preview-text">
                      <strong>
                        {ui.statusEmoji} {data.myName || '나'}
                      </strong>
                      <span>
                        {PRESENCE_LABEL[myPresence]} · {QUIT_MODE_LABEL[effectiveMode]}
                        {ui.statusMessage ? ` · ${ui.statusMessage}` : ''}
                      </span>
                    </span>
                    <span className="home-profile-go" aria-hidden="true"><LineIcon name="chevron-right" size={18} /></span>
                  </button>

                  {quitActive && (
                    <>
                      <h2>오늘 기록</h2>
                      {showQuit ? (
                        <div className="today-counter">
                          <p className="pace-line">{paceLine(count, pace)}</p>
                          <Footprints times={todayTimes} nowMs={nowMs} />
                          <p className="note">{gapLabel}</p>
                          {counterButtons(true)}
                        </div>
                      ) : (
                        <p className="note">
                          가림 모드라 개수와 발자국을 숨기고 있어요.
                        </p>
                      )}
                    </>
                  )}
                  <div className="today-quick">
                    <button
                      type="button"
                      aria-pressed={ui.quiet}
                      onClick={() => patchUi({ quiet: !ui.quiet })}
                    >
                      {ui.quiet ? <><LineIcon name="bell" size={15} /> 조용히 끄기</> : <><LineIcon name="bell-off" size={15} /> 조용히</>}
                    </button>
                    <button
                      type="button"
                      aria-pressed={ui.conceal}
                      onClick={() => patchUi({ conceal: !ui.conceal })}
                    >
                      {ui.conceal ? <><LineIcon name="eye" size={15} /> 가림 끄기</> : <><LineIcon name="eye-off" size={15} /> 가림</>}
                    </button>
                    <button type="button" onClick={() => setTab('records')}>
                      <LineIcon name="history" size={15} /> 기록 보기
                    </button>
                  </div>

                  <div className="home-group-head">
                    <h2>그룹 · {group.name}</h2>
                    <button type="button" className="ghost" onClick={() => setTab('groups')}>
                      그룹 보기 <LineIcon name="chevron-right" size={13} />
                    </button>
                  </div>
                  {serverGroupsState === 'ready' && serverGroups.length > 0 && (
                    <p className="note home-server-groups">
                      {serverGroups
                        .map((g) => `${g.name} ${g.memberCount}명`)
                        .join(' · ')}
                    </p>
                  )}
                  {stageFriends.length === 0 ? (
                    <p className="note">지금 무대에 앉은 멤버가 없어요.</p>
                  ) : (
                    <ul className="friend-list home-members">
                      {stageFriends.map((f) => {
                        const presence = presenceOf(f);
                        return (
                          <li key={f.id} className="friend-row">
                            <div className="friend-head">
                              <Character
                                name={f.name}
                                bodyColor={f.color}
                                kind={f.kind}
                                presence={presence}
                                bubble={null}
                                mini
                                onHoverChange={() => undefined}
                                onClick={() => undefined}
                              />
                              <div className="friend-meta">
                                <strong>
                                  {f.statusEmoji} {f.name}
                                </strong>
                                {f.role !== 'friend' && (
                                  <span className="role-tag">
                                    주민
                                  </span>
                                )}
                                <span className="friend-sub">
                                  {PRESENCE_LABEL[presence]}
                                  {f.status ? ` · ${f.status}` : ''}
                                </span>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="note">
                    친구 클릭=말랑공 · 내 캐릭터 더블클릭=커지기 · 길게 누르기=고정
                  </p>
                </div>
              )}

              {tab === 'groups' && (
                <div className="section">
                  <h2>그룹</h2>
                  <ServerGroups
                    groups={serverGroups}
                    state={serverGroupsState}
                    selectedId={serverGroupId}
                    onSelect={handleSelectServerGroup}
                    onGroupsChange={handleServerGroupsChange}
                    onRefresh={() => void refreshServerGroups()}
                    onNeedLogin={() => {
                      setTab('profile');
                      setAccountFocusNonce((n) => n + 1);
                    }}
                    myCharacter={{
                      kind: ui.characterKind,
                      color: data.cushionColor,
                      custom: ui.customCharacter,
                    }}
                  />
                  <h3>로컬 무대 그룹</h3>
                  <div className="group-tabs" role="group" aria-label="그룹 전환">
                    {ui.groups.map((g, i) => (
                      <button
                        key={g.id}
                        type="button"
                        className={g.id === ui.activeGroupId ? 'group-tab active' : 'group-tab'}
                        aria-pressed={g.id === ui.activeGroupId}
                        title={`Ctrl+Alt+${i + 1}`}
                        onClick={() => patchUi({ activeGroupId: g.id })}
                      >
                        {g.name}
                        <small>Ctrl+Alt+{i + 1}</small>
                      </button>
                    ))}
                  </div>
                  <label className="field">
                    <span>로컬 그룹 이름</span>
                    <input
                      value={group.name}
                      maxLength={12}
                      onChange={(e) =>
                        patchUi({
                          groups: ui.groups.map((g) =>
                            g.id === group.id ? { ...g, name: e.target.value } : g,
                          ),
                        })
                      }
                    />
                  </label>
                  <div className="field">
                    <span>이 그룹 무대에 앉을 친구 (이 기기에서만 쓰는 로컬 그룹이에요)</span>
                    <div className="member-row">
                      {allFriends.map((f) => {
                        const fallbackAll =
                          hasRegistered &&
                          !group.memberIds.some((id) => allFriends.some((a) => a.id === id));
                        const checked = fallbackAll || group.memberIds.includes(f.id);
                        return (
                          <label key={f.id} className="check member-chip">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                patchUi({
                                  groups: ui.groups.map((g) =>
                                    g.id === group.id
                                      ? {
                                          ...g,
                                          memberIds: e.target.checked
                                            ? [...new Set([...g.memberIds, f.id])]
                                            : (fallbackAll
                                                ? allFriends.map((a) => a.id)
                                                : g.memberIds
                                              ).filter((id) => id !== f.id),
                                        }
                                      : g,
                                  ),
                                })
                              }
                            />
                            {f.name}
                            {f.role === 'resident' ? ' (주민)' : ''}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <h2>주민·친구</h2>
                  <p className="note">
                    서연·지호·민준은 원래 무대에 사는 상주 주민이에요. 실시간 사람이
                    아니라 이름·성격·일과를 가진 주민으로 짧게 반응해요. 초대 코드를
                    받으면 등록 친구가 함께 앉아요.
                  </p>
                  <p className="note">
                    개수는 기본 비공개예요. 시각과 간격은 어떤 경우에도 공개되지 않아요.
                    친구 클릭은 말랑공 던지기, 길게 누르기는 내 화면 고정·해제예요.
                    공·커지기·고정 버튼은 없어요.
                  </p>
                  <ul className="friend-list">
                    {allFriends.map((f) => {
                      const presence = presenceOf(f);
                      return (
                        <li key={f.id} className="friend-row">
                          <div className="friend-head">
                            <Character
                              name={f.name}
                              bodyColor={f.color}
                              kind={f.kind}
                              presence={presence}
                              bubble={null}
                              mini
                              onHoverChange={() => undefined}
                              onClick={() => undefined}
                            />
                            <div className="friend-meta">
                              <strong>
                                {f.statusEmoji} {f.name}
                              </strong>
                              {f.role !== 'friend' && (
                                <span className="role-tag">주민</span>
                              )}
                              <span className="friend-sub">
                                {PRESENCE_LABEL[presence]}
                                {f.sub ? ` · ${f.sub}` : ''}
                                {f.status ? ` · ${f.status}` : ''}
                                {f.role === 'friend' ? ' · 실시간 상태 수신은 데스크톱에 없어요' : ''}
                                                              </span>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <h2>친구 초대</h2>
                  <label className="field">
                    <span>초대 문구</span>
                    <select
                      value={invitePreset}
                      onChange={(e) => setInvitePreset(Number(e.target.value))}
                    >
                      {INVITE_PRESETS.map((p, i) => (
                        <option key={p} value={i}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="row">
                    <button type="button" onClick={() => void makeInvite()}>
                      초대 링크 만들기
                    </button>
                    <span className="note">링크는 72시간 동안 유효해요.</span>
                  </div>
                  {inviteLink && (
                    <textarea className="code-box" readOnly value={inviteLink} rows={2} />
                  )}
                  {copyFeedback && <p className="note">{copyFeedback}</p>}
                  <label className="field">
                    <span>받은 초대 코드</span>
                    <input
                      value={inviteInput}
                      placeholder="#invite=… 링크를 붙여넣으세요"
                      onChange={(e) => setInviteInput(e.target.value)}
                    />
                  </label>
                  <div className="row">
                    <button type="button" onClick={acceptInvite}>
                      친구 등록
                    </button>
                  </div>
                  {inviteFeedback && <p className="note">{inviteFeedback}</p>}

                  <h2>장면 스냅샷 카드</h2>
                  <p className="note">
                    지금 무대 장면을 이미지로 저장해요.
                    {quitActive
                      ? ' 개수와 요즘의 나는 기본으로 빠지고, 아래에서 직접 켰을 때만 들어가요.'
                      : ''}
                  </p>
                  {quitActive && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={snapshotIncludeCount}
                        onChange={(e) => setSnapshotIncludeCount(e.target.checked)}
                      />
                      개수 포함
                    </label>
                  )}
                  {pacemakerVisible && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={snapshotIncludePacemaker}
                        onChange={(e) => setSnapshotIncludePacemaker(e.target.checked)}
                      />
                      요즘의 나 포함
                    </label>
                  )}
                  <div className="row">
                    <button type="button" onClick={saveSnapshot}>
                      <LineIcon name="image" size={15} /> 장면 카드 저장
                    </button>
                    {copyFeedback && <span className="note">{copyFeedback}</span>}
                  </div>

                </div>
              )}

              {tab === 'characters' && (
                <div className="section characters-section">
                  <h2>캐릭터</h2>
                  <p className="note">
                    직접 도트를 찍어 내 캐릭터로 쓰거나, 공유판에서 마음에 드는
                    캐릭터를 골라요. 크기와 투명도는 프로필 설정에서 실제
                    크기로 미리 보며 정해요.
                  </p>
                  <CustomCharacterStudio
                    applied={ui.customCharacter}
                    onAppliedChange={handleCustomCharacterChange}
                    onNeedLogin={() => {
                      setTab('profile');
                      setAccountFocusNonce((n) => n + 1);
                    }}
                  />
                </div>
              )}

              {tab === 'profile' && (
                <SettingsPanel
                  settings={ui}
                  onChange={patchUi}
                  effectivePresence={myPresence}
                  autoPresence={autoPresence}
                  systemIdleAvailable={Boolean(window.morak)}
                  myName={data.myName}
                  onSaveNickname={saveNickname}
                  focusAccountNonce={accountFocusNonce}
                  cushionColor={data.cushionColor}
                  onCushionColor={choosePresetColor}
                  activity={activity}
                  onActivitySettings={(patch) => void updateActivitySettings(patch)}
                  onReplayOnboarding={() => setOnboardingStep('character')}
                  onHide={() => {
                    setPanelOpen(false);
                    window.morak?.hideWindow();
                  }}
                  onQuit={() => window.morak?.quit()}
                  chatHistory={chatHistory}
                  onClearChatHistory={() => setChatHistory([])}
                  onSendChat={sendChat}
                  friends={stageFriends.map((f) => ({
                    id: f.id,
                    name: f.name,
                    color: f.color,
                    kind: f.kind,
                    presence: presenceOf(f),
                    tag: f.role === 'resident' ? '주민' : undefined,
                    sub: f.sub ?? undefined,
                  }))}
                  quitCampaignOn={data.quitCampaignOn}
                  onQuitCampaignOn={(on) => {
                    setData((d) => ({
                      ...d,
                      quitCampaignOn: on,
                      // 처음 켜면 줄이는 연습으로 시작하고, 껐다 켜면
                      // 이전 세부 방식과 기록을 그대로 이어간다.
                      mode: on && d.mode === 'messenger' ? 'reduce' : d.mode,
                    }));
                    if (!on) {
                      setMiniOpen(false);
                      setSnapshotIncludeCount(false);
                      setSnapshotIncludePacemaker(false);
                    }
                  }}
                  quitMode={effectiveMode}
                  onQuitMode={(mode) => {
                    if (mode !== 'messenger') setData((d) => ({ ...d, mode }));
                  }}
                  pacemakerNameplate={data.pacemakerNameplate}
                  onPacemakerNameplate={(v) =>
                    setData((d) => ({ ...d, pacemakerNameplate: v }))
                  }
                  pacemakerInConceal={data.pacemakerInConceal}
                  onPacemakerInConceal={(v) =>
                    setData((d) => ({ ...d, pacemakerInConceal: v }))
                  }
                  initialCategory={settingsCategoryFromParam(params.get('settings'))}
                  recordContent={quitRecordsContent}
                  recordDataContent={dataRecordsContent}
                  backupCode={exportCode}
                  onRestoreRecord={(code) => {
                    const imported = decodeExport(code);
                    if (!imported) return false;
                    setData((d) => mergeImport(d, imported).data);
                    return true;
                  }}
                  serverGroups={serverGroups}
                  serverGroupsState={serverGroupsState}
                  serverGroupId={serverGroupId}
                  onSelectServerGroup={handleSelectServerGroup}
                  onServerGroupsChange={handleServerGroupsChange}
                  onRefreshServerGroups={() => void refreshServerGroups()}
                  onCustomCharacterChange={handleCustomCharacterChange}
                  onOpenCharacters={() => setTab('characters')}
                  localFileUrls={localFileUrls}
                  onDownloadFile={(entry) => void downloadFile(entry)}
                />
              )}

              {tab === 'records' && recordsContent}
            </>
          )}
        </section>
      )}

      <Stage
        characters={[
          ...stageFriends.map((f, i) => ({
            id: f.id,
            name: f.name,
            color: f.color,
            kind: f.kind,
            statusEmoji: f.statusEmoji,
            presence: presenceOf(f),
            bubble: bubbleFor(f.id),
            activityPill: activityPillFor(f.id),
            pose: poses[f.id] ?? null,
            growing: growingId === f.id,
            hit: hitId === f.id,
            // 주민·등록 친구 개수 칩은 없다(가짜 개수·실시간 흉내 금지)
            countChip: null,
          })),
          {
            id: 'me',
            name: data.myName || '나',
            color: data.cushionColor,
            kind: ui.characterKind,
            custom: ui.customCharacter,
            statusEmoji: ui.statusEmoji,
            presence: myPresence,
            bubble: bubbleFor('me'),
            isMe: true,
            activityPill: activityPillFor('me'),
            growing: growingId === 'me',
            hit: hitId === 'me',
            nod,
            countChip: data.shareCount && showQuit ? `${count === null ? '—' : count}개비` : null,
          },
        ]}
        hoveredId={hovered}
        charSize={ui.charSize}
        charOpacity={ui.charOpacity}
        showNameplate={ui.showNameplate}
        showSteam={ui.showSteam}
        quiet={ui.quiet}
        projectile={projectile}
        gatherNonce={gatherNonce}
        edge={ui.stageEdge}
        pacemaker={pacemakerSpec}
        onPacemakerHover={setPacemakerHovered}
        onPacemakerClick={() => setPacemakerBubbleUntil(Date.now() + 4000)}
        sitBeside={sitBeside}
        onHoverChange={handleHover}
        onCharacterClick={handleCharacterClick}
        onCharacterDoubleClick={handleCharacterDoubleClick}
        onProjectileHit={onProjectileHit}
        onProjectileMiss={onProjectileMiss}
      />

      <nav className="dock" data-interactive="true" aria-label="패널 열기">
        {(dockExpanded || panelOpen) &&
          panelTabsForMode(effectiveMode).map(({ id: dockTab, label, icon }) => (
            <button
              key={dockTab}
              type="button"
              className={panelOpen && tab === dockTab ? 'dock-btn active' : 'dock-btn'}
              title={label}
              aria-label={`${label} 패널 ${panelOpen && tab === dockTab ? '닫기' : '열기'}`}
              aria-pressed={panelOpen && tab === dockTab}
              onClick={() => {
                if (panelOpen && tab === dockTab && !onboardingStep) {
                  setPanelOpen(false);
                } else {
                  setTab(dockTab);
                  setPanelOpen(true);
                  setMiniOpen(false);
                }
              }}
            >
              <LineIcon name={icon} size={16} />
              <span className="dock-label">{label}</span>
            </button>
          ))}
        <button
          type="button"
          className={dockExpanded || panelOpen ? 'dock-btn active' : 'dock-btn'}
          title="설정"
          aria-label={
            dockExpanded || panelOpen ? '메뉴 접기' : '설정 메뉴 펼치기'
          }
          aria-expanded={dockExpanded || panelOpen}
          onClick={() => {
            if (dockExpanded || panelOpen) {
              setDockExpanded(false);
              setPanelOpen(false);
            } else {
              setDockExpanded(true);
            }
          }}
        >
          <LineIcon name="settings" size={16} />
          <span className="dock-label">설정</span>
        </button>
      </nav>

      {miniOpen && showQuit && (
        <section
          ref={miniPanelRef}
          className={`mini-panel${miniPanelPos ? ' dragged' : ''}`}
          data-interactive="true"
          aria-label="오늘 개수"
          style={miniPanelPos ? { left: miniPanelPos.x, top: miniPanelPos.y } : undefined}
        >
          <div
            className="mini-panel-handle"
            role="button"
            aria-label="패널 위치 옮기기"
            title="끌어서 패널 위치 옮기기"
            onPointerDown={startMiniPanelDrag}
            onPointerMove={moveMiniPanelDrag}
            onPointerUp={endMiniPanelDrag}
            onPointerCancel={endMiniPanelDrag}
          >
            <LineIcon name="grip" size={16} />
          </div>
          <p className="pace-line">{paceLine(count, pace)}</p>
          {introLine && (
            <p className="note">요즘의 나가 같이 걸어요. 이름표를 누르면 페이스를 볼 수 있어요.</p>
          )}
          <Footprints
            times={todayTimes}
            nowMs={nowMs}
            shadowFraction={shadow?.fraction ?? null}
          />
          <p className="note">{gapLabel}</p>
          {counterButtons(false, true)}
          {chatBar}
        </section>
      )}

      {!(miniOpen && showQuit) && chatOpen && chatBar}
    </div>
  );
}
