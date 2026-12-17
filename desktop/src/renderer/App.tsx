import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Character, Presence } from './Character';
import { Stage } from './Stage';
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

// 데모 친구 활동은 스크립트 시드다. 실제 앱/웹사이트를 감지하지 않는다(§5.8).
const DEMO_FRIENDS = [
  {
    id: 'seoyeon', name: '서연', color: '#C9D8B6', activity: 'Chrome 하는 중', reply: '옆에 앉아 있어요',
    chatter: ['옆자리 지킬게요', '물 한 모금 어때요?', '천천히 가도 돼요'],
  },
  {
    id: 'jiho', name: '지호', color: '#BFD3DD', activity: '문서 작업 중', reply: '마무리 잘해요',
    chatter: ['조금만 더 하면 돼요', '어깨 한번 펴볼까요?', '오늘도 옆에 있어요'],
  },
  {
    id: 'minjun', name: '민준', color: '#EBC7A8', activity: '음악 듣는 중', reply: '노래 한 곡 같이 들을까요?',
    chatter: ['노래 한 곡 같이 들을까요?', '리듬 타는 중이에요', '쉬엄쉬엄 가요'],
  },
] as const;

const FRIEND_COLORS = ['#C9D8B6', '#BFD3DD', '#EBC7A8', '#DCCBE8'];
const MANUAL_PRESETS = ['음악 듣는 중', '문서 작업 중', '쉬는 중', '커피 마시는 중', '산책 중'];
const CELL_PRESETS = [
  '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기',
  '출근길 첫 한 개비, 물 한 모금 마시고 3분 걷기',
  '커피와 함께 피우는 한 개비, 커피만 먼저 마시고 3분 앉아 있기',
  '퇴근 후 한 개비, 샤워 먼저 하고 3분 앉아 있기',
];

const STORAGE_KEY = 'morakmorak-desktop:v2';
const LEGACY_KEY = 'morakmorak-desktop:v1';

type Tab = 'today' | 'friends' | 'records' | 'settings';

interface StageFriend {
  id: string;
  name: string;
  color: string;
  activity: string | null;
  reply: string | null;
  /** 가끔 뜨는 일상 말풍선. 데모 친구 전용(실제 친구 말을 지어내지 않는다) */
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
        // 모바일에서 가져온 보존 필드도 재실행 후 잃지 않는다.
        tomorrowCell: parsed.tomorrowCell ?? null,
        entrustedLine: parsed.entrustedLine ?? null,
        pendingLine: parsed.pendingLine ?? null,
        receivedCards: parsed.receivedCards ?? [],
        invitePrompt: parsed.invitePrompt,
      };
    }
    // 구버전(하루치 기록만 저장) 마이그레이션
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
        onboarded: true, // 이미 쓰던 사용자에게 온보딩을 다시 띄우지 않는다
      };
    }
  } catch {
    /* 무시하고 새로 시작 */
  }
  return { days: {}, stitches: 0, settings: defaultSettings(), onboarded: false };
}

/** 스크린샷·개발 확인용 시드(?seed=1). 저장하지 않는다. */
function seedData(): LocalData {
  const now = new Date();
  const days: Record<string, DayRecord> = {};
  const sample: [number, number | null, number][] = [
    [6, 7, 1],
    [5, 6, 2],
    [4, null, 0],
    [3, 5, 3],
    [2, 6, 2],
    [1, 4, 3],
    [0, 2, 2],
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
    },
    onboarded: true,
  };
}

/** 친구 상태는 1분마다 한 칸씩 돌아가며 걷기/졸기/잠자기를 모두 보여준다(데모 연출). */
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

export function App() {
  const params = useMemo(() => new URLSearchParams(location.search), []);
  const isSeed = params.get('seed') === '1';
  // ?demo=1: 스크린샷·개발 확인용으로 데모 친구 3명+나 무대를 강제한다(저장 안 함)
  const isDemo = params.get('demo') === '1';
  const onboardingParam = params.get('onboarding');
  const forceOnboarding = onboardingParam !== null;

  const [data, setData] = useState<LocalData>(() => (isSeed ? seedData() : loadData()));
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(() => {
    if (!shouldShowOnboarding(isSeed || isDemo ? true : loadData().onboarded, forceOnboarding)) return null;
    // ?onboarding=hover 처럼 단계를 지정하면 그 단계부터 (스크린샷/개발 확인용)
    return onboardingParam === 'hover' || onboardingParam === 'sharing'
      ? onboardingParam
      : 'cell';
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
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<string>('');
  const [friendBubble, setFriendBubble] = useState<{ id: string; text: string } | null>(null);
  // 데모 친구가 가끔 건네는 일상 말풍선. 호버 활동 말풍선보다 우선순위가 낮다.
  const [ambientBubble, setAmbientBubble] = useState<{ id: string; text: string } | null>(() =>
    isDemo ? { id: 'seoyeon', text: '옆에 앉아 있어요' } : null,
  );
  const [timerLeft, setTimerLeft] = useState<number | null>(null);
  const [stitchNote, setStitchNote] = useState<string | null>(null);
  const [activity, setActivity] = useState<MyActivity>({
    label: null,
    previewCategory: null,
    settings: { ...DEFAULT_SETTINGS },
  });

  // 친구·봉인 탭 상태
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

  // 기록·데이터 탭 상태
  const [importInput, setImportInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const today = dateKey(new Date());
  const todayRecord: DayRecord = data.days[today] ?? emptyDay(new Date());
  const weekly = useMemo(
    () => weeklySummary(data.days, today, data.settings.cell),
    [data.days, today, data.settings.cell],
  );
  const pattern = seasonPattern(data.stitches);

  const stageFriends: StageFriend[] = useMemo(() => {
    if (!isDemo && data.settings.friends.length > 0) {
      return data.settings.friends.slice(0, 4).map((f, i) => ({
        id: f.id,
        name: f.name,
        color: f.cushionColor ?? FRIEND_COLORS[i % FRIEND_COLORS.length],
        activity: null, // 실제 친구 활동은 서버가 없어 표시하지 않는다
        reply: null,
        chatter: [],
        demo: false,
      }));
    }
    return DEMO_FRIENDS.map((f) => ({ ...f, demo: true }));
  }, [data.settings.friends, isDemo]);

  useEffect(() => {
    if (!isSeed) localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data, isSeed]);

  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  // 가끔 데모 친구 한 명이 짧은 말풍선을 건넨다. 활동 말풍선(호버)과 달리 평소 대화 연출이다.
  const bubbleBusyRef = useRef(false);
  bubbleBusyRef.current = friendBubble !== null || hovered !== null;
  useEffect(() => {
    let clearTimer: number | undefined;
    const timer = window.setTimeout(
      () => {
        if (bubbleBusyRef.current) return;
        const candidates = stageFriends.filter(
          (f, i) => f.demo && f.chatter.length > 0 && friendPresence(i, phase) === 'online',
        );
        if (candidates.length === 0) return;
        const friend = candidates[Math.floor(Math.random() * candidates.length)];
        const text = friend.chatter[Math.floor(Math.random() * friend.chatter.length)];
        setAmbientBubble({ id: friend.id, text });
        clearTimer = window.setTimeout(() => setAmbientBubble(null), 4500);
      },
      16_000 + Math.random() * 14_000,
    );
    return () => {
      window.clearTimeout(timer);
      if (clearTimer) window.clearTimeout(clearTimer);
    };
  }, [stageFriends, phase, ambientBubble]);

  useEffect(() => {
    window.morak?.setPanelOpen(panelOpen);
  }, [panelOpen]);

  useEffect(() => {
    const onToggle = () => setPanelOpen((o) => !o);
    window.addEventListener('morak:toggle-panel', onToggle);
    return () => window.removeEventListener('morak:toggle-panel', onToggle);
  }, []);

  useEffect(() => {
    if (!window.morak) return;
    void window.morak.getActivity().then(setActivity);
    return window.morak.onActivity(setActivity);
  }, []);

  useEffect(() => {
    if (timerLeft === null || timerLeft <= 0) return;
    const t = setTimeout(() => setTimerLeft(timerLeft - 1), 1000);
    return () => clearTimeout(t);
  }, [timerLeft]);

  useEffect(() => {
    if (!target && stageFriends.length > 0) setTarget(stageFriends[0].id);
  }, [stageFriends, target]);

  const handleHover = useCallback((id: string, hovering: boolean) => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    if (hovering) {
      // 데스크톱 호버 180ms 지연 후 말풍선 (§5.1)
      hoverTimer.current = window.setTimeout(() => setHovered(id), 180);
    } else {
      setHovered((h) => (h === id ? null : h));
    }
  }, []);

  const updateSettings = useCallback(async (patch: Partial<ActivitySettings>) => {
    if (window.morak) {
      setActivity(await window.morak.setSettings(patch));
    } else {
      // 브라우저 개발 모드 폴백: 감지 없이 수동 상태만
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
    // 하루 첫 돌아옴(자리 지키기 시작)에 한 땀 지급. 결과와 무관하게 회수 없음.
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

  const sendMessage = () => {
    const text = message.trim();
    if (!text) return;
    setMessage('');
    const friend = stageFriends.find((f) => f.id === target) ?? stageFriends[0];
    if (!friend) return;
    setFriendBubble({ id: friend.id, text });
    if (friend.reply) {
      window.setTimeout(() => setFriendBubble({ id: friend.id, text: friend.reply! }), 2200);
    }
    window.setTimeout(() => setFriendBubble(null), 5200);
  };

  const bubbleFor = (id: string, activityText: string | null): string | null => {
    if (friendBubble?.id === id) return friendBubble.text;
    if (hovered === id) return activityText;
    if (ambientBubble?.id === id) return ambientBubble.text;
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
      // 전역 모드(모바일 shareMode)도 함께 맞춘다. 섞이면 가장 제한적인 쪽.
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

  const panelFriends: StageFriend[] =
    data.settings.friends.length > 0
      ? stageFriends
      : DEMO_FRIENDS.map((f) => ({ ...f, demo: true }));

  // 클릭 통과 토글. 캐릭터가 걸어 다니므로, 마우스가 멈춰 있어도 주기적으로
  // 커서 아래에 캐릭터/패널이 있는지 다시 확인한다(빈 띠가 클릭을 막지 않게).
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const interactiveRef = useRef(false);
  const applyInteractive = useCallback((interactive: boolean) => {
    if (interactiveRef.current === interactive) return;
    interactiveRef.current = interactive;
    window.morak?.setInteractive(interactive);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const p = lastPointerRef.current;
      if (!p) return;
      const el = document.elementFromPoint(p.x, p.y);
      applyInteractive(Boolean(el?.closest('[data-interactive]')));
    }, 200);
    return () => window.clearInterval(timer);
  }, [applyInteractive]);

  return (
    <div
      className="root"
      onPointerMove={(e) => {
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        const interactive = (e.target as HTMLElement).closest('[data-interactive]');
        applyInteractive(Boolean(interactive));
      }}
      onPointerLeave={() => {
        lastPointerRef.current = null;
        applyInteractive(false);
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
                      presence="online"
                      bubble={hovered === 'rehearsal' ? ONBOARDING_COPY.hoverSample : null}
                      demo
                      onHoverChange={(h) => handleHover('rehearsal', h)}
                      onClick={() => undefined}
                    />
                  </div>
                </>
              )}
              {onboardingStep === 'sharing' && (
                <>
                  <h2>{ONBOARDING_COPY.sharingTitle}</h2>
                  <p>{ONBOARDING_COPY.sharingBody}</p>
                  <p className="note">
                    가림 단축키 Ctrl+Alt+M 으로 언제든 캐릭터를 숨길 수 있어요. 전체 화면 앱이
                    앞에 오면 자동으로 숨고, 끝나면 돌아와요.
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
                    ['friends', '친구·봉인'],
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

                  <div className="row message-row">
                    <select
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      aria-label="받을 친구"
                    >
                      {stageFriends.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={message}
                      maxLength={40}
                      placeholder="짧은 한마디 (이 기기에서만 보여요)"
                      onChange={(e) => setMessage(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                    />
                    <button type="button" onClick={sendMessage}>
                      보내기
                    </button>
                  </div>
                  <p className="note">
                    {data.settings.friends.length > 0
                      ? '서버가 없어 메시지는 이 화면에서만 보여요. 친구에게는 초대·봉인 링크로 건네주세요.'
                      : '데모 친구예요. 메시지는 서버로 가지 않고 이 화면에서만 보여요.'}
                  </p>
                  <p className="note">내 방석: {pattern.label}</p>
                </>
              )}

              {tab === 'friends' && (
                <div className="section">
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

                  <h2>친구와 개수 모드</h2>
                  {data.settings.friends.length === 0 && (
                    <p className="note">
                      아직 등록한 친구가 없어 데모 친구를 보여줘요. 초대 코드를 받으면 그 친구가
                      무대에 앉아요.
                    </p>
                  )}
                  <ul className="friend-list">
                    {panelFriends.map((f) => {
                      const mode =
                        data.settings.countModes[f.id] ?? data.settings.shareMode ?? 'never';
                      return (
                        <li key={f.id} className="friend-row">
                          <div className="friend-head">
                            <strong>{f.name}</strong>
                            {f.demo && <span className="demo-tag">데모</span>}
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
                              봉인 카드 만들기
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
                <div className="section">
                  <label className="field">
                    <span>내 이름 (초대·봉인 카드에 표시)</span>
                    <input
                      value={data.settings.myName}
                      maxLength={20}
                      onChange={(e) =>
                        setData((d) => ({
                          ...d,
                          settings: { ...d.settings, myName: e.target.value },
                        }))
                      }
                    />
                  </label>

                  <fieldset className="activity-settings">
                    <legend>내 활동 표시</legend>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={activity.settings.sharing}
                        onChange={(e) => void updateSettings({ sharing: e.target.checked })}
                      />
                      활동 공유 켜기 (기본 꺼짐)
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={activity.settings.allowAppName}
                        disabled={!activity.settings.sharing}
                        onChange={(e) => void updateSettings({ allowAppName: e.target.checked })}
                      />
                      앱 이름까지 표시 (허용 목록에 있는 앱만, 기본은 카테고리만)
                    </label>
                    <label className="field">
                      <span>수동 상태 (감지가 안 될 때)</span>
                      <select
                        value={activity.settings.manualStatus ?? ''}
                        onChange={(e) =>
                          void updateSettings({ manualStatus: e.target.value || null })
                        }
                      >
                        <option value="">표시 안 함</option>
                        {MANUAL_PRESETS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="note">
                      미리보기 — 설정 화면에서만 계속 보여요:{' '}
                      {activity.label ?? activity.previewCategory ?? '말풍선 없음'}
                    </p>
                    <p className="note">
                      프로세스 이름만 읽고 창 제목은 읽지 않아요. 활동 기록은 저장하지 않아요.
                    </p>
                  </fieldset>

                  <h2>가림</h2>
                  <p className="note">
                    전역 단축키 Ctrl+Alt+M 으로 캐릭터를 숨기거나 다시 보여요. 트레이 메뉴에서도
                    같은 일을 할 수 있어요. 전체 화면 앱이 앞에 오면 자동으로 숨고 끝나면
                    돌아오지만, 단축키로 숨긴 경우는 직접 다시 보여줘야 해요.
                  </p>
                  <p className="note">
                    무대는 화면 전체 너비 하단 띠예요. 모니터가 여러 개면 트레이 메뉴의
                    &lsquo;무대 모니터&rsquo;에서 어느 화면에 둘지 고를 수 있고, 고른 화면은
                    다음 실행에도 유지돼요.
                  </p>
                  <div className="row">
                    <button type="button" onClick={() => setOnboardingStep('cell')}>
                      처음 안내 다시 보기
                    </button>
                  </div>
                </div>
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
            presence: friendPresence(i, phase),
            bubble: bubbleFor(f.id, f.activity),
            demo: f.demo,
          })),
          {
            id: 'me',
            name: '나',
            color: '#F3E5C8',
            presence: 'online' as Presence,
            bubble: bubbleFor('me', activity.label),
            stitches: data.stitches,
          },
        ]}
        hoveredId={hovered}
        onHoverChange={handleHover}
        onCharacterClick={() => setPanelOpen(true)}
      />
    </div>
  );
}
