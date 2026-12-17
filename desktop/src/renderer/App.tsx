import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BubbleContent, Character, Presence } from './Character';
import { Stage, ProjectileSignal } from './Stage';
import { ChatBar } from './ChatBar';
import { SettingsPanel } from './SettingsPanel';
import { playSound } from './sound';
import type { ActivitySettings, MyActivity } from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import {
  CountMode,
  DayRecord,
  LocalData,
  dateKey,
  decodeExport,
  defaultSettings,
  emptyDay,
  encodeExport,
  grantStitch,
  mergeImport,
  weeklySummary,
} from '../shared/data';
import {
  COUNT_MODE_HELP,
  COUNT_MODE_LABEL,
  INVITE_PRESETS,
  SealPayload,
  buildInvite,
  buildSeal,
  isSealOpenable,
  parseInvite,
  parseSeal,
  registerFriend,
  sealOpenAt,
} from '../shared/social';
import { seasonPattern } from '../shared/season';
import {
  ONBOARDING_COPY,
  OnboardingStep,
  nextOnboardingStep,
  shouldShowOnboarding,
} from '../shared/onboarding';
import {
  ChatEntry,
  bubbleDurationMs,
  demoReply,
  parseChatHistory,
  pruneChatHistory,
} from '../shared/chat';
import {
  CharacterKind,
  DesktopSettings,
  activeGroup,
  defaultDesktopSettings,
  normalizeDesktopSettings,
  stageMemberIds,
} from '../shared/desktopSettings';

// 데모 친구 활동·음악·상태는 스크립트 시드다. 실제 앱/웹사이트를 감지하지 않는다(§5.8).
const DEMO_FRIENDS = [
  {
    id: 'seoyeon', name: '서연', color: '#C9D8B6', kind: 'sprout' as CharacterKind,
    statusEmoji: '🌿', status: '천천히 가는 중', activity: 'Chrome 하는 중',
    music: '🎵 잔나비 — 주저하는 연인들을 위해',
    chatter: ['옆자리 지킬게요', '물 한 모금 어때요?', '천천히 가도 돼요'],
  },
  {
    id: 'jiho', name: '지호', color: '#BFD3DD', kind: 'cloud' as CharacterKind,
    statusEmoji: '📚', status: '마감 전 집중', activity: '문서 작업 중',
    music: '🎵 로파이 플레이리스트',
    chatter: ['조금만 더 하면 돼요', '어깨 한번 펴볼까요?', '오늘도 옆에 있어요'],
  },
  {
    id: 'minjun', name: '민준', color: '#EBC7A8', kind: 'tteok' as CharacterKind,
    statusEmoji: '🎧', status: '노래 듣는 중', activity: '음악 듣는 중',
    music: '🎵 아이유 — 밤편지',
    chatter: ['노래 한 곡 같이 들을까요?', '리듬 타는 중이에요', '쉬엄쉬엄 가요'],
  },
] as const;

const FRIEND_COLORS = ['#C9D8B6', '#BFD3DD', '#EBC7A8', '#DCCBE8'];
const FRIEND_KINDS: CharacterKind[] = ['sprout', 'cloud', 'tteok', 'cushion'];
const CELL_PRESETS = [
  '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기',
  '출근길 첫 한 개비, 물 한 모금 마시고 3분 걷기',
  '커피와 함께 피우는 한 개비, 커피만 먼저 마시고 3분 앉아 있기',
  '퇴근 후 한 개비, 샤워 먼저 하고 3분 앉아 있기',
];

const STORAGE_KEY = 'morakmorak-desktop:v2';
const LEGACY_KEY = 'morakmorak-desktop:v1';
/** 데스크톱 전용 설정·채팅 기록은 기존 데이터/연동 규격과 분리된 키에 둔다 */
const UI_KEY = 'morakmorak-desktop:ui:v1';
const CHAT_KEY = 'morakmorak-desktop:chat:v1';

type Tab = 'today' | 'friends' | 'records' | 'settings';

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
  demo: boolean;
}

function loadData(): LocalData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalData;
      return {
        days: parsed.days ?? {},
        stitches: parsed.stitches ?? 0,
        settings: { ...defaultSettings(), ...parsed.settings },
        onboarded: parsed.onboarded ?? false,
        tomorrowCell: parsed.tomorrowCell ?? null,
        entrustedLine: parsed.entrustedLine ?? null,
        pendingLine: parsed.pendingLine ?? null,
        receivedCards: parsed.receivedCards ?? [],
        invitePrompt: parsed.invitePrompt,
      };
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const old = JSON.parse(legacy) as {
        date: string;
        cell: string;
        count: number | null;
        postponed: number;
      };
      const settings = defaultSettings();
      if (old.cell) settings.cell = old.cell;
      return {
        days: {
          [old.date]: {
            count: old.count,
            postponed: old.postponed ?? 0,
            uncounted: 0,
            stitch: false,
            slot: old.cell,
            updatedAt: new Date().toISOString(),
          },
        },
        stitches: 0,
        settings,
        onboarded: true,
      };
    }
  } catch {
    /* 무시하고 새로 시작 */
  }
  return { days: {}, stitches: 0, settings: defaultSettings(), onboarded: false };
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

/** 스크린샷·개발 확인용 시드(?seed=1). 저장하지 않는다. */
function seedData(): LocalData {
  const now = new Date();
  const days: Record<string, DayRecord> = {};
  const sample: [number, number | null, number][] = [
    [6, 7, 1], [5, 6, 2], [4, null, 0], [3, 5, 3], [2, 6, 2], [1, 4, 3], [0, 2, 2],
  ];
  for (const [ago, count, postponed] of sample) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
    days[dateKey(d)] = {
      count,
      postponed,
      uncounted: ago === 1 ? 1 : 0,
      stitch: true,
      slot: CELL_PRESETS[0],
      updatedAt: d.toISOString(),
    };
  }
  return {
    days,
    stitches: 11,
    settings: {
      cell: CELL_PRESETS[0],
      myName: '은상',
      countModes: { 'seed-jiho': 'sealed' },
      friends: [{ id: 'seed-jiho', name: '지호', msg: INVITE_PRESETS[1] }],
      cushionColor: '#F3E5C8',
    },
    onboarded: true,
  };
}

function seedChat(): ChatEntry[] {
  const now = Date.now();
  return [
    { id: 'seed-1', fromId: 'seoyeon', fromName: '서연', kind: 'text', text: '옆에 앉아 있어요', at: now - 5 * 60_000 },
    { id: 'seed-2', fromId: 'me', fromName: '은상', kind: 'text', text: '지금 흔들려요, 3분만 같이 앉아줄래요?', at: now - 60_000 },
    { id: 'seed-3', fromId: 'seoyeon', fromName: '서연', kind: 'text', text: '3분만 같이 앉아 있어요', at: now - 30_000 },
  ];
}

/** 데모 친구 상태는 1분마다 돌아가며 걷기/졸기/잠자기를 모두 보여준다(데모 연출). */
function friendPresence(index: number, phase: number): Presence {
  const order: Presence[] = ['online', 'away', 'offline'];
  return order[(index + phase) % 3];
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

const DOCK_TABS: { tab: Tab; label: string; paths: string[] }[] = [
  { tab: 'today', label: '오늘', paths: ['M3 11.5 12 4l9 7.5', 'M5.5 10v9.5h13V10', 'M9.5 19.5v-5h5v5'] },
  {
    tab: 'friends',
    label: '친구·그룹',
    paths: [
      'M15.5 20v-1.6a3.9 3.9 0 0 0-3.9-3.9H6.4a3.9 3.9 0 0 0-3.9 3.9V20',
      'M9 11a3.6 3.6 0 1 0 0-7.2A3.6 3.6 0 0 0 9 11z',
      'M21.5 20v-1.6a3.9 3.9 0 0 0-2.9-3.8',
      'M15.6 4.1a3.6 3.6 0 0 1 0 6.8',
    ],
  },
  { tab: 'records', label: '기록·데이터', paths: ['M8.5 6.5H20', 'M8.5 12H20', 'M8.5 17.5H20', 'M4 6.5h.01', 'M4 12h.01', 'M4 17.5h.01'] },
  {
    tab: 'settings',
    label: '설정',
    paths: ['M4 7.5h9', 'M17.5 7.5H20', 'M4 16.5h3', 'M11.5 16.5H20', 'M15.2 5.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z', 'M9.2 14.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z'],
  },
];

function DockIcon({ paths }: { paths: string[] }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function App() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const isSeed = params.get('seed') === '1';
  const isDemo = params.get('demo') === '1';
  const ephemeral = isSeed || isDemo; // 스크린샷 시드는 저장하지 않는다
  const onboardingParam = params.get('onboarding');
  const forceOnboarding = onboardingParam !== null;

  const [data, setData] = useState<LocalData>(() => (isSeed ? seedData() : loadData()));
  const [ui, setUi] = useState<DesktopSettings>(() => {
    const base = ephemeral ? defaultDesktopSettings() : loadUiSettings();
    if (params.get('dark') === '1') base.darkMode = true;
    if (params.get('edge') === 'top') base.stageEdge = 'top';
    if (isSeed) {
      base.musicSharing = true;
      base.musicTitle = '아이유 — 밤편지';
    }
    return base;
  });
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>(() =>
    ephemeral ? seedChat() : loadChatHistory(),
  );
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(() => {
    if (!shouldShowOnboarding(ephemeral ? true : loadData().onboarded, forceOnboarding)) return null;
    return onboardingParam === 'hover' || onboardingParam === 'sharing' ? onboardingParam : 'cell';
  });
  const [panelOpen, setPanelOpen] = useState(
    () => params.get('panel') === '1' || onboardingStep !== null,
  );
  const [tab, setTab] = useState<Tab>(() => {
    const t = params.get('tab');
    return t === 'friends' || t === 'records' || t === 'settings' ? t : 'today';
  });
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const [phase, setPhase] = useState(0);

  // 말풍선 상태: 내 채팅 / 친구 답장·반응 / 입력 중 / 일상 말풍선
  const [myBubble, setMyBubble] = useState<BubbleContent | null>(() =>
    isDemo ? { kind: 'text', text: '지금 흔들려요, 3분만 같이 앉아줄래요?' } : null,
  );
  const [friendBubble, setFriendBubble] = useState<{ id: string; content: BubbleContent } | null>(
    () => (isDemo ? { id: 'seoyeon', content: { kind: 'text', text: '3분만 같이 앉아 있어요' } } : null),
  );
  const [typingId, setTypingId] = useState<string | null>(null);
  const [ambientBubble, setAmbientBubble] = useState<{ id: string; text: string } | null>(null);
  const [greetingId, setGreetingId] = useState<string | null>(null);
  const [hitId, setHitId] = useState<string | null>(null);
  const [projectile, setProjectile] = useState<ProjectileSignal | null>(null);
  const projectileSeq = useRef(0);
  const [historyOpen, setHistoryOpen] = useState(params.get('history') === '1');
  const [chatPopoverOpen, setChatPopoverOpen] = useState(false);
  const [chatFocused, setChatFocused] = useState(false);
  const [idleAway, setIdleAway] = useState(false);
  const lastActiveRef = useRef(Date.now());
  const timersRef = useRef<number[]>([]);

  const [timerLeft, setTimerLeft] = useState<number | null>(null);
  const [stitchNote, setStitchNote] = useState<string | null>(null);
  const [activity, setActivity] = useState<MyActivity>({
    label: null,
    previewCategory: null,
    settings: { ...DEFAULT_SETTINGS },
  });

  const [invitePreset, setInvitePreset] = useState(0);
  const [inviteLink, setInviteLink] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [inviteFeedback, setInviteFeedback] = useState<string | null>(null);
  const [sealLink, setSealLink] = useState<{ friendName: string; link: string } | null>(null);
  const [sealInput, setSealInput] = useState('');
  const [receivedSeal, setReceivedSeal] = useState<SealPayload | null>(null);
  const [sealOpened, setSealOpened] = useState(false);
  const [sealFeedback, setSealFeedback] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [importInput, setImportInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const today = dateKey(new Date());
  const todayRecord: DayRecord = data.days[today] ?? emptyDay(new Date());
  const weekly = useMemo(
    () => weeklySummary(data.days, today, data.settings.cell),
    [data.days, today, data.settings.cell],
  );
  const pattern = seasonPattern(data.stitches);
  const group = activeGroup(ui);
  const hasRegistered = !isDemo && data.settings.friends.length > 0;

  const allFriends: StageFriend[] = useMemo(() => {
    if (hasRegistered) {
      return data.settings.friends.map((f, i) => ({
        id: f.id,
        name: f.name,
        color: f.cushionColor ?? FRIEND_COLORS[i % FRIEND_COLORS.length],
        kind: FRIEND_KINDS[i % FRIEND_KINDS.length],
        statusEmoji: '🌿',
        status: f.msg ?? null,
        activity: null, // 실제 친구 활동은 서버가 없어 표시하지 않는다
        music: null,
        chatter: [],
        demo: false,
      }));
    }
    return DEMO_FRIENDS.map((f) => ({ ...f, demo: true }));
  }, [data.settings.friends, hasRegistered]);

  const stageFriends: StageFriend[] = useMemo(() => {
    const ids = stageMemberIds(ui, allFriends.map((f) => f.id), hasRegistered);
    return ids
      .map((id) => allFriends.find((f) => f.id === id))
      .filter((f): f is StageFriend => Boolean(f));
  }, [ui, allFriends, hasRegistered]);

  const presenceOf = useCallback(
    (friend: StageFriend, index: number): Presence =>
      friend.demo ? friendPresence(index, phase) : 'offline',
    [phase],
  );

  const myPresence: Presence =
    ui.manualPresence === 'online' && idleAway ? 'away' : ui.manualPresence;

  const later = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(fn, ms);
    timersRef.current.push(t);
  }, []);
  useEffect(() => () => timersRef.current.forEach((t) => window.clearTimeout(t)), []);

  const sound = useCallback(
    (kind: Parameters<typeof playSound>[0]) => {
      if (!ui.quiet) playSound(kind, ui.soundOn, ui.soundVolume);
    },
    [ui.quiet, ui.soundOn, ui.soundVolume],
  );

  const bubbleMs = useCallback(
    (text: string) =>
      Math.round(bubbleDurationMs(text) * (ui.bubbleSeconds / 6)),
    [ui.bubbleSeconds],
  );

  const appendHistory = useCallback((entry: ChatEntry) => {
    setChatHistory((prev) => pruneChatHistory([...prev, entry], Date.now()));
  }, []);

  // ---------- 저장 ----------
  useEffect(() => {
    if (!ephemeral) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data, ephemeral]);
  useEffect(() => {
    if (!ephemeral) localStorage.setItem(UI_KEY, JSON.stringify(ui));
  }, [ui, ephemeral]);
  useEffect(() => {
    if (!ephemeral) localStorage.setItem(CHAT_KEY, JSON.stringify(chatHistory));
  }, [chatHistory, ephemeral]);

  // ---------- 메인 프로세스 연동 ----------
  useEffect(() => {
    // 패널이나 채팅 팝오버(기록/이모지)가 열리면 창을 위로 늘린다
    window.morak?.setPanelOpen(panelOpen || chatPopoverOpen);
  }, [panelOpen, chatPopoverOpen]);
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
    const onToggle = () => setPanelOpen((o) => !o);
    const onHistory = () => setHistoryOpen((o) => !o);
    const onGroup = (e: Event) => {
      const index = (e as CustomEvent<number>).detail;
      setUi((prev) => {
        const target = prev.groups[index];
        return target ? { ...prev, activeGroupId: target.id } : prev;
      });
    };
    const onKey = (e: KeyboardEvent) => {
      // 전역 단축키가 충돌로 등록되지 않은 환경에서도 창 포커스 시 동작하게
      if (e.ctrlKey && e.altKey && ['1', '2', '3'].includes(e.key)) {
        onGroup(new CustomEvent('morak:switch-group', { detail: Number(e.key) - 1 }));
      }
    };
    window.addEventListener('morak:toggle-panel', onToggle);
    window.addEventListener('morak:toggle-history', onHistory);
    window.addEventListener('morak:switch-group', onGroup);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('morak:toggle-panel', onToggle);
      window.removeEventListener('morak:toggle-history', onHistory);
      window.removeEventListener('morak:switch-group', onGroup);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (!window.morak) return;
    void window.morak.getActivity().then(setActivity);
    return window.morak.onActivity(setActivity);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  // 자리 비움 자동 전환: 입력이 없으면 쉬는 중으로
  useEffect(() => {
    const t = setInterval(() => {
      setIdleAway(
        ui.awayMinutes > 0 && Date.now() - lastActiveRef.current > ui.awayMinutes * 60_000,
      );
    }, 15_000);
    return () => clearInterval(t);
  }, [ui.awayMinutes]);

  useEffect(() => {
    if (timerLeft === null || timerLeft <= 0) return;
    const t = setTimeout(() => setTimerLeft(timerLeft - 1), 1000);
    return () => clearTimeout(t);
  }, [timerLeft]);

  // 데모 친구 일상 말풍선 (조용히 모드에서는 쉬어요)
  const bubbleBusyRef = useRef(false);
  bubbleBusyRef.current =
    friendBubble !== null || typingId !== null || hovered !== null || ui.quiet;
  useEffect(() => {
    let clearTimer: number | undefined;
    const timer = window.setTimeout(
      () => {
        if (bubbleBusyRef.current) return;
        const candidates = stageFriends.filter(
          (f, i) => f.demo && f.chatter.length > 0 && presenceOf(f, i) === 'online',
        );
        if (candidates.length === 0) return;
        const friend = candidates[Math.floor(Math.random() * candidates.length)];
        const text = friend.chatter[Math.floor(Math.random() * friend.chatter.length)];
        setAmbientBubble({ id: friend.id, text });
        clearTimer = window.setTimeout(() => setAmbientBubble(null), bubbleMs(text));
      },
      16_000 + Math.random() * 14_000,
    );
    return () => {
      window.clearTimeout(timer);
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
          previewCategory: null,
          label: settings.sharing ? settings.manualStatus : null,
        };
      });
    }
  }, []);

  const patchUi = useCallback((patch: Partial<DesktopSettings>) => {
    setUi((prev) => ({ ...prev, ...patch }));
  }, []);

  const patchToday = useCallback(
    (patch: Partial<DayRecord>) => {
      setData((d) => {
        const day = d.days[today] ?? emptyDay(new Date());
        return {
          ...d,
          days: {
            ...d.days,
            [today]: { ...day, ...patch, slot: d.settings.cell, updatedAt: new Date().toISOString() },
          },
        };
      });
    },
    [today],
  );

  const startTimer = () => {
    if (timerLeft !== null && timerLeft > 0) {
      setTimerLeft(null);
      return;
    }
    setTimerLeft(180);
    setData((d) => {
      const result = grantStitch(d, today, new Date());
      setStitchNote(
        result.granted
          ? '오늘 한 땀이 방석에 수놓아졌어요. 피워도 사라지지 않아요.'
          : '오늘 한 땀은 여기까지 쌓였어요.',
      );
      return result.data;
    });
  };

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

  /** 데모 친구 답장 연출: 입력 중 표시 뒤 문맥 답장. 실제 친구에게는 보내지지 않는다. */
  const demoReplyFlow = useCallback(
    (message: string) => {
      const demoFriends = stageFriends.filter((f) => f.demo);
      if (demoFriends.length === 0) return;
      const online = demoFriends.filter(
        (f) => presenceOf(f, stageFriends.indexOf(f)) === 'online',
      );
      const friend = (online.length > 0 ? online : demoFriends)[
        Math.floor(Math.random() * (online.length > 0 ? online.length : demoFriends.length))
      ];
      later(() => setTypingId(friend.id), 750);
      later(
        () => {
          setTypingId(null);
          const reply = demoReply(message);
          showFriendBubble(friend.id, { kind: 'text', text: reply }, reply);
          appendHistory(
            newEntry({ fromId: friend.id, fromName: friend.name, kind: 'text', text: reply }),
          );
          sound('receive');
        },
        2100 + Math.random() * 700,
      );
    },
    [stageFriends, presenceOf, later, showFriendBubble, appendHistory, sound],
  );

  const sendChat = useCallback(
    (text: string) => {
      lastActiveRef.current = Date.now();
      showMyBubble({ kind: 'text', text }, text);
      appendHistory(
        newEntry({ fromId: 'me', fromName: data.settings.myName || '나', kind: 'text', text }),
      );
      sound('send');
      demoReplyFlow(text);
    },
    [showMyBubble, appendHistory, data.settings.myName, sound, demoReplyFlow],
  );

  const sendSticker = useCallback(
    (emoji: string) => {
      lastActiveRef.current = Date.now();
      showMyBubble({ kind: 'sticker', text: emoji }, emoji);
      appendHistory(
        newEntry({ fromId: 'me', fromName: data.settings.myName || '나', kind: 'sticker', text: emoji }),
      );
      sound('send');
      demoReplyFlow('안녕');
    },
    [showMyBubble, appendHistory, data.settings.myName, sound, demoReplyFlow],
  );

  const sendPhoto = useCallback(
    (dataUrl: string, caption: string) => {
      lastActiveRef.current = Date.now();
      showMyBubble({ kind: 'photo', photo: dataUrl, text: caption || undefined }, caption || '사진');
      appendHistory(
        newEntry({
          fromId: 'me',
          fromName: data.settings.myName || '나',
          kind: 'photo',
          text: caption,
          photo: dataUrl,
        }),
      );
      sound('send');
      demoReplyFlow('사진 보냈어요');
    },
    [showMyBubble, appendHistory, data.settings.myName, sound, demoReplyFlow],
  );

  // ---------- 상호작용: 콕 찌르기 / 말랑공 / 크게 인사 ----------
  const greet = useCallback(
    (id: string) => {
      setGreetingId(id);
      sound('greet');
      if (id === 'me') {
        showMyBubble({ kind: 'text', text: '안녕하세요! 👋' }, '안녕하세요!');
      } else {
        showFriendBubble(id, { kind: 'text', text: '안녕하세요! 👋' }, '안녕하세요!');
      }
      later(() => setGreetingId((g) => (g === id ? null : g)), 1700);
    },
    [later, showFriendBubble, showMyBubble, sound],
  );

  const poke = useCallback(
    (friend: StageFriend) => {
      sound('poke');
      setHitId(friend.id);
      later(() => setHitId((h) => (h === friend.id ? null : h)), 650);
      showFriendBubble(friend.id, { kind: 'text', text: '앗, 콕 찔렸어요 👀' }, '앗, 콕 찔렸어요');
      if (friend.demo && friend.chatter.length > 0) {
        later(() => {
          const text = friend.chatter[Math.floor(Math.random() * friend.chatter.length)];
          showFriendBubble(friend.id, { kind: 'text', text }, text);
        }, 1900);
      }
    },
    [later, showFriendBubble, sound],
  );

  const throwBall = useCallback(
    (friend: StageFriend) => {
      sound('throw');
      projectileSeq.current += 1;
      setProjectile({ seq: projectileSeq.current, fromId: 'me', toId: friend.id });
    },
    [sound],
  );

  const onProjectileHit = useCallback(
    (toId: string) => {
      sound('hit');
      setHitId(toId);
      later(() => setHitId((h) => (h === toId ? null : h)), 750);
      showFriendBubble(toId, { kind: 'text', text: '말랑공 맞았어요 🟠' }, '말랑공 맞았어요');
    },
    [later, showFriendBubble, sound],
  );

  // 클릭(패널 열기)과 더블클릭(크게 인사) 구분
  const clickTimerRef = useRef<number | null>(null);
  const handleCharacterClick = useCallback(() => {
    if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => setPanelOpen(true), 240);
  }, []);
  const handleCharacterDoubleClick = useCallback(
    (id: string) => {
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      greet(id);
    },
    [greet],
  );

  /** 호버 말풍선 문구. 활동·음악·상태는 호버 중에만 DOM에 있다(§5.1). */
  const hoverTextFor = (id: string): string | null => {
    if (id === 'me') {
      const parts: string[] = [];
      if (ui.statusMessage) parts.push(`${ui.statusEmoji} ${ui.statusMessage}`);
      if (activity.label) parts.push(activity.label);
      if (ui.musicSharing && ui.musicTitle) parts.push(`🎵 ${ui.musicTitle}`);
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    const friend = stageFriends.find((f) => f.id === id);
    if (!friend) return null;
    const parts: string[] = [];
    if (friend.status) parts.push(`${friend.statusEmoji} ${friend.status}`);
    if (friend.activity) parts.push(friend.activity);
    if (friend.music) parts.push(friend.music);
    if (!friend.demo) parts.push('서버가 없어 실시간 상태는 보이지 않아요');
    return parts.join(' · ');
  };

  const bubbleFor = (id: string): BubbleContent | null => {
    if (ui.quiet) return null;
    if (id === 'me' && myBubble) return myBubble;
    if (friendBubble?.id === id) return friendBubble.content;
    if (typingId === id) return { kind: 'typing' };
    if (hovered === id) {
      const text = hoverTextFor(id);
      if (text) return { kind: 'text', text };
    }
    if (ambientBubble?.id === id) return { kind: 'text', text: ambientBubble.text };
    return null;
  };

  const finishOnboarding = () => {
    setOnboardingStep(null);
    setData((d) => ({ ...d, onboarded: true }));
    setTab('today');
  };

  const makeInvite = async () => {
    const link = buildInvite(
      data.settings.myName,
      INVITE_PRESETS[invitePreset],
      new Date(),
      data.settings.cushionColor,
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
    const { friends, friend, added } = registerFriend(data.settings.friends, result.invite);
    setData((d) => ({ ...d, settings: { ...d.settings, friends } }));
    // 새 친구가 무대에서 사라지지 않게 활성 그룹에 바로 앉힌다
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

  const setCountMode = (friendId: string, mode: CountMode) => {
    setData((d) => {
      const countModes = { ...d.settings.countModes, [friendId]: mode };
      const modes = d.settings.friends.map((f) => countModes[f.id] ?? 'never');
      const shareMode: CountMode = modes.includes('never')
        ? 'never'
        : modes.includes('sealed')
          ? 'sealed'
          : modes.includes('open')
            ? 'open'
            : mode;
      return { ...d, settings: { ...d.settings, countModes, shareMode } };
    });
  };

  const makeSeal = async (friend: StageFriend) => {
    const mode = data.settings.countModes[friend.id] ?? data.settings.shareMode ?? 'never';
    const openAt = sealOpenAt(mode, new Date());
    if (!openAt) return;
    const link = buildSeal({
      from: data.settings.myName,
      cushionColor: data.settings.cushionColor,
      date: today,
      count: todayRecord.count,
      openAt,
    });
    setSealLink({ friendName: friend.name, link });
    setCopyFeedback(
      (await copyText(link))
        ? `${friend.name} 님에게 보낼 봉인 카드를 복사했어요.`
        : '아래 카드 링크를 선택해 복사해주세요.',
    );
  };

  const loadSeal = () => {
    const seal = parseSeal(sealInput);
    if (!seal) {
      setReceivedSeal(null);
      setSealFeedback('봉인 카드를 읽지 못했어요. 링크 전체를 붙여넣어 주세요.');
      return;
    }
    setReceivedSeal(seal);
    setSealOpened(false);
    setSealFeedback(null);
  };

  const exportCode = useMemo(() => encodeExport(data, new Date()), [data]);

  const doImport = () => {
    const imported = decodeExport(importInput);
    if (!imported) {
      setImportFeedback('코드를 읽지 못했어요. MORAK1. 로 시작하는 코드 전체를 붙여넣어 주세요.');
      return;
    }
    const { data: merged, daysTaken, daysKept } = mergeImport(data, imported);
    setData(merged);
    setImportInput('');
    setImportFeedback(
      `가져왔어요. 날짜 ${daysTaken}개가 새 기록으로 바뀌었고, ${daysKept}개는 기존 기록이 더 최근이라 그대로 뒀어요. 설정은 가져온 값으로 맞췄어요.`,
    );
  };

  const timerLabel =
    timerLeft === null
      ? '지금 흔들려 · 3분 같이 앉기'
      : timerLeft > 0
        ? `옆에 앉아 있어요 · ${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, '0')}`
        : '3분 지났어요. 버텨도 피워도 한 땀은 남아요';

  // 클릭 통과 토글: 캐릭터/패널/채팅 입력 위에서만 상호작용을 켠다.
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

  const friendActions = (friend: StageFriend) => [
    { label: '👉', title: '콕 찌르기', onAction: () => poke(friend) },
    { label: '🟠', title: '말랑공 던지기', onAction: () => throwBall(friend) },
    { label: '👋', title: '크게 인사', onAction: () => greet(friend.id) },
  ];

  return (
    <div
      className={`root bubble-theme-${ui.bubbleTheme}`}
      data-theme={ui.darkMode ? 'dark' : 'light'}
      data-edge={ui.stageEdge}
      style={
        {
          '--bubble-scale': ui.bubbleSize,
          '--bubble-opacity': ui.bubbleOpacity,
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
        <section className="panel" data-interactive="true" aria-label="모락모락 패널">
          <header className="panel-head">
            <div>
              <p className="core-line">결정은 미루고, 옆자리는 지킨다.</p>
              <h1>{onboardingStep ? '처음 오셨네요' : '오늘 지킬 건 한 칸이면 돼요'}</h1>
            </div>
            <button type="button" className="ghost" onClick={() => setPanelOpen(false)}>
              닫기
            </button>
          </header>

          {onboardingStep ? (
            <div className="onboarding">
              {onboardingStep === 'cell' && (
                <>
                  <h2>{ONBOARDING_COPY.cellTitle}</h2>
                  <p>{ONBOARDING_COPY.cellBody}</p>
                  <label className="field">
                    <span>첫 한 칸 제안</span>
                    <select
                      value={data.settings.cell}
                      onChange={(e) =>
                        setData((d) => ({ ...d, settings: { ...d.settings, cell: e.target.value } }))
                      }
                    >
                      {CELL_PRESETS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {onboardingStep === 'hover' && (
                <>
                  <h2>{ONBOARDING_COPY.hoverTitle}</h2>
                  <p>{ONBOARDING_COPY.hoverBody}</p>
                  <div className="rehearsal">
                    <Character
                      name="샘플"
                      bodyColor="#BFD3DD"
                      kind="cloud"
                      presence="online"
                      bubble={
                        hovered === 'rehearsal'
                          ? { kind: 'text', text: ONBOARDING_COPY.hoverSample }
                          : null
                      }
                      demo
                      onHoverChange={(h) => handleHover('rehearsal', h)}
                      onClick={() => undefined}
                    />
                  </div>
                  <p className="note">
                    아래 입력창에서 짧은 한마디를 보내면 내 캐릭터 위에 말풍선이 떠요.
                    친구를 더블클릭하면 크게 인사하고, 끌어서 자리를 옮길 수 있어요.
                  </p>
                </>
              )}
              {onboardingStep === 'sharing' && (
                <>
                  <h2>{ONBOARDING_COPY.sharingTitle}</h2>
                  <p>{ONBOARDING_COPY.sharingBody}</p>
                  <p className="note">
                    가림 단축키 Ctrl+Alt+M, 채팅 Ctrl+Alt+I, 최근 기록 Ctrl+Alt+H,
                    그룹 전환 Ctrl+Alt+1~3. 전체 화면 앱이 앞에 오면 자동으로 숨고,
                    끝나면 돌아와요.
                  </p>
                </>
              )}
              <div className="row onboarding-actions">
                <button type="button" onClick={finishOnboarding}>
                  건너뛰기
                </button>
                {onboardingStep === 'sharing' ? (
                  <button type="button" className="primary-inline" onClick={finishOnboarding}>
                    시작하기
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary-inline"
                    onClick={() => setOnboardingStep(nextOnboardingStep(onboardingStep))}
                  >
                    다음
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <nav className="tabs" aria-label="패널 탭">
                {(
                  [
                    ['today', '오늘'],
                    ['friends', '친구·그룹'],
                    ['records', '기록·데이터'],
                    ['settings', '설정'],
                  ] as [Tab, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={tab === key ? 'tab active' : 'tab'}
                    aria-pressed={tab === key}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              {tab === 'today' && (
                <>
                  <label className="field">
                    <span>오늘의 한 칸</span>
                    <select
                      value={data.settings.cell}
                      onChange={(e) =>
                        setData((d) => ({ ...d, settings: { ...d.settings, cell: e.target.value } }))
                      }
                    >
                      {CELL_PRESETS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button type="button" className="primary" onClick={startTimer}>
                    {timerLabel}
                  </button>
                  {stitchNote && <p className="note">{stitchNote}</p>}

                  <div className="row">
                    <button
                      type="button"
                      onClick={() => patchToday({ count: (todayRecord.count ?? 0) + 1 })}
                    >
                      +1 기록
                    </button>
                    <button
                      type="button"
                      onClick={() => patchToday({ postponed: todayRecord.postponed + 1 })}
                    >
                      미뤘어요
                    </button>
                    <button
                      type="button"
                      onClick={() => patchToday({ uncounted: todayRecord.uncounted + 1 })}
                    >
                      이건 세지 않을래
                    </button>
                    <span className="background-info">
                      오늘 미룬 횟수 {todayRecord.postponed}번
                      {todayRecord.count !== null && ` · ${todayRecord.count}개비`}
                    </span>
                  </div>

                  <div className="today-quick">
                    <button type="button" onClick={() => greet('me')}>
                      👋 크게 인사하기
                    </button>
                    <button
                      type="button"
                      aria-pressed={ui.quiet}
                      onClick={() => patchUi({ quiet: !ui.quiet })}
                    >
                      {ui.quiet ? '🔔 조용히 모드 끄기' : '🤫 조용히 모드'}
                    </button>
                    <button type="button" onClick={() => setHistoryOpen(true)}>
                      🕘 최근 기록
                    </button>
                  </div>
                  <p className="note">
                    짧은 한마디는 아래 입력 알약에서 보내요. 내 캐릭터 위에 말풍선이 뜨고
                    {hasRegistered
                      ? ' 서버가 없어 이 기기에서만 보여요. 친구에게는 초대·봉인 링크로 건네주세요.'
                      : ' 데모 친구가 입력 중 표시 뒤 답해요. 서버로 가지 않아요.'}
                  </p>
                  <p className="note">내 방석: {pattern.label}</p>
                </>
              )}

              {tab === 'friends' && (
                <div className="section">
                  <h2>그룹</h2>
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
                    <span>그룹 이름</span>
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
                    <span>이 그룹 무대에 앉을 친구 (로컬 그룹이에요)</span>
                    <div className="member-row">
                      {allFriends.map((f) => {
                        // 등록 친구가 그룹에 없으면 무대 폴백(전체 표시)과 체크 표시를 맞춘다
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
                            {f.demo ? ' (데모)' : ''}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <h2>친구 상태</h2>
                  {!hasRegistered && (
                    <p className="note">
                      아직 등록한 친구가 없어 데모 친구를 보여줘요. 초대 코드를 받으면 그
                      친구가 무대에 앉아요. 데모 친구의 상태·활동·음악은 연출용 시드예요.
                    </p>
                  )}
                  <ul className="friend-list">
                    {allFriends.map((f, i) => {
                      const mode =
                        data.settings.countModes[f.id] ?? data.settings.shareMode ?? 'never';
                      const presence = presenceOf(f, stageFriends.indexOf(f) >= 0 ? stageFriends.indexOf(f) : i);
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
                              {f.demo && <span className="demo-tag">데모</span>}
                              <span className="friend-sub">
                                {presence === 'online'
                                  ? '활동 중'
                                  : presence === 'away'
                                    ? '쉬는 중'
                                    : '자리 비움'}
                                {f.status ? ` · ${f.status}` : ''}
                                {f.activity ? ` · ${f.activity}` : ''}
                                {f.music ? ` · ${f.music}` : ''}
                                {!f.demo ? ' · 서버가 없어 실시간 상태는 보이지 않아요' : ''}
                              </span>
                            </div>
                          </div>
                          <div className="row friend-actions">
                            <button type="button" onClick={() => poke(f)}>
                              👉 콕 찌르기
                            </button>
                            <button type="button" onClick={() => throwBall(f)}>
                              🟠 말랑공
                            </button>
                            <button type="button" onClick={() => greet(f.id)}>
                              👋 인사
                            </button>
                            <select
                              aria-label={`${f.name} 개수 모드`}
                              value={mode}
                              onChange={(e) => setCountMode(f.id, e.target.value as CountMode)}
                            >
                              {(Object.keys(COUNT_MODE_LABEL) as CountMode[]).map((m) => (
                                <option key={m} value={m}>
                                  {COUNT_MODE_LABEL[m]}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={mode === 'never'}
                              onClick={() => void makeSeal(f)}
                            >
                              봉인 카드
                            </button>
                          </div>
                          <p className="note">{COUNT_MODE_HELP[mode]}</p>
                        </li>
                      );
                    })}
                  </ul>
                  {sealLink && (
                    <>
                      <p className="note">
                        {sealLink.friendName} 님에게 보낼 카드예요. 겉면에는 개수가 보이지 않아요.
                      </p>
                      <textarea className="code-box" readOnly value={sealLink.link} rows={2} />
                    </>
                  )}
                  {copyFeedback && <p className="note">{copyFeedback}</p>}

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

                  <h2>받은 봉인 카드</h2>
                  <label className="field">
                    <span>카드 링크</span>
                    <input
                      value={sealInput}
                      placeholder="#seal=… 링크를 붙여넣으세요 (모바일 #card=…도 돼요)"
                      onChange={(e) => setSealInput(e.target.value)}
                    />
                  </label>
                  <div className="row">
                    <button type="button" onClick={loadSeal}>
                      카드 확인
                    </button>
                  </div>
                  {sealFeedback && <p className="note">{sealFeedback}</p>}
                  {receivedSeal && !isSealOpenable(receivedSeal, new Date()) && (
                    <div className="seal-card locked">
                      <p>봉인된 카드가 도착해 있어요.</p>
                      <p className="note">
                        {new Date(receivedSeal.openAt).toLocaleDateString('ko-KR')}부터 열 수
                        있어요. 그전에는 개수와 보낸 사람이 보이지 않아요.
                      </p>
                    </div>
                  )}
                  {receivedSeal && isSealOpenable(receivedSeal, new Date()) && !sealOpened && (
                    <div className="seal-card">
                      <p>봉인된 카드가 도착해 있어요.</p>
                      <div className="row">
                        <button type="button" onClick={() => setSealOpened(true)}>
                          열어보기
                        </button>
                        <button type="button" onClick={() => setReceivedSeal(null)}>
                          그대로 두기
                        </button>
                      </div>
                      <p className="note">열어봐도 보낸 사람에게는 알려지지 않아요.</p>
                    </div>
                  )}
                  {receivedSeal && sealOpened && (
                    <div className="seal-card opened">
                      <p>
                        {receivedSeal.from} 님의 {receivedSeal.date} 기록이에요.
                      </p>
                      <p>
                        {receivedSeal.count === null
                          ? '그날은 기록이 없었어요. 0개비와는 달라요.'
                          : `기록한 만큼 ${receivedSeal.count}개비예요.`}
                      </p>
                      <p className="note">열어본 사실은 보낸 사람에게 알려지지 않아요.</p>
                    </div>
                  )}
                </div>
              )}

              {tab === 'records' && (
                <div className="section">
                  <h2>최근 7일</h2>
                  <p className="weekly-line">{weekly.line}</p>
                  <ul className="week-list">
                    {weekly.keys.map((key) => {
                      const day = data.days[key];
                      return (
                        <li key={key}>
                          <span className="week-date">{key.slice(5)}</span>
                          <span>
                            {day
                              ? `미룬 ${day.postponed}번${day.count !== null ? ` · ${day.count}개비` : ' · 기록 없음'}`
                              : '기록 없음'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="note">{weekly.suggestion}</p>

                  <h2>최근 채팅 기록</h2>
                  <p className="note">
                    무대 채팅은 이 기기에만 3일 보관돼요. 지금 {chatHistory.length}개가 있어요.
                  </p>
                  <div className="row">
                    <button type="button" onClick={() => setHistoryOpen(true)}>
                      기록 열기
                    </button>
                    <button type="button" onClick={() => setChatHistory([])}>
                      기록 비우기
                    </button>
                  </div>

                  <h2>데이터 내보내기</h2>
                  <p className="note">
                    모바일 앱과 같은 표준 코드(MORAK1.…)예요. 복사해서 다른 기기의 가져오기에
                    붙여넣으세요.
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
                      코드 복사
                    </button>
                    {copyFeedback && <span className="note">{copyFeedback}</span>}
                  </div>

                  <h2>데이터 가져오기</h2>
                  <label className="field">
                    <span>가져올 코드</span>
                    <textarea
                      className="code-box"
                      value={importInput}
                      rows={3}
                      placeholder="MORAK1.… 코드를 붙여넣으세요"
                      onChange={(e) => setImportInput(e.target.value)}
                    />
                  </label>
                  <div className="row">
                    <button type="button" onClick={doImport}>
                      가져오기
                    </button>
                  </div>
                  <p className="note">
                    날짜마다 더 최근 기록이 남고, 한 땀은 큰 쪽, 설정은 가져온 값으로 맞춰요.
                  </p>
                  {importFeedback && <p className="note">{importFeedback}</p>}
                </div>
              )}

              {tab === 'settings' && (
                <SettingsPanel
                  settings={ui}
                  onChange={patchUi}
                  myName={data.settings.myName}
                  onMyName={(name) =>
                    setData((d) => ({ ...d, settings: { ...d.settings, myName: name } }))
                  }
                  cushionColor={data.settings.cushionColor ?? '#F3E5C8'}
                  onCushionColor={(color) =>
                    setData((d) => ({ ...d, settings: { ...d.settings, cushionColor: color } }))
                  }
                  activity={activity}
                  onActivitySettings={(patch) => void updateActivitySettings(patch)}
                  onReplayOnboarding={() => setOnboardingStep('cell')}
                  onHide={() => {
                    setPanelOpen(false);
                    window.morak?.hideWindow();
                  }}
                  onQuit={() => window.morak?.quit()}
                />
              )}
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
            presence: presenceOf(f, i),
            bubble: bubbleFor(f.id),
            demo: f.demo,
            greeting: greetingId === f.id,
            hit: hitId === f.id,
            actions: friendActions(f),
          })),
          {
            id: 'me',
            name: data.settings.myName || '나',
            color: data.settings.cushionColor ?? '#F3E5C8',
            kind: ui.characterKind,
            statusEmoji: ui.statusEmoji,
            presence: myPresence,
            bubble: bubbleFor('me'),
            stitches: data.stitches,
            greeting: greetingId === 'me',
            hit: hitId === 'me',
          },
        ]}
        hoveredId={hovered}
        charSize={ui.charSize}
        charOpacity={ui.charOpacity}
        showNameplate={ui.showNameplate}
        quiet={ui.quiet}
        projectile={projectile}
        onHoverChange={handleHover}
        onCharacterClick={handleCharacterClick}
        onCharacterDoubleClick={handleCharacterDoubleClick}
        onProjectileHit={onProjectileHit}
      />

      <nav className="dock" data-interactive="true" aria-label="패널 열기">
        {DOCK_TABS.map(({ tab: dockTab, label, paths }) => (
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
              }
            }}
          >
            <DockIcon paths={paths} />
          </button>
        ))}
      </nav>

      <ChatBar
        groupName={group.name}
        demoOnly={!hasRegistered}
        history={chatHistory}
        historyOpen={historyOpen}
        onToggleHistory={setHistoryOpen}
        onSend={sendChat}
        onSendSticker={sendSticker}
        onSendPhoto={sendPhoto}
        onFocusChange={setChatFocused}
        onPopoverChange={setChatPopoverOpen}
      />
    </div>
  );
}
