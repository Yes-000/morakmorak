import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEMO_REPLAY_DAYS,
  computePace,
  demoClock,
  demoReplayFrame,
  demoSeedState,
  importCode,
  paceLine,
  pacemakerBubble,
  parseInvitePayload,
  shadowFootprintAt,
  sinceLastMs,
  todayCount,
  todayTimes,
  type AppState,
  type DemoVariant,
  type InvitePayload,
  type PacePosture,
} from '../domain/model';
import {
  isDemoMode,
  loadState,
  parseStoredState,
  reduce,
  saveState,
  serializeState,
  shouldApplyStorageEvent,
  type Action,
} from '../application/store';
import { Stage, type GuideSignal, type QuitStageProps } from './Stage';
import type { SettingsTab } from './Settings';
// 설정·캐릭터 스튜디오는 첫 화면에 필요 없어 지연 로딩한다(초기 번들 축소).
const Settings = lazy(() =>
  import('./Settings').then((m) => ({ default: m.Settings })),
);
import {
  LOCAL_GROUPS,
  PREFS_KEY,
  VARIANTS,
  appendChat,
  groupMembers,
  loadPrefs,
  parsePrefs,
  savePrefs,
  serializePrefs,
  type Prefs,
} from './prefs';
import { Friends } from './Friends';
import {
  loadDismissedNoticeId,
  saveDismissedNoticeId,
  shouldShowNotice,
  type AppConfigNotice,
} from '../application/appConfig';
import { useEffectivePresence } from './presence';
import {
  AUTH_CHANGED_EVENT,
  ApiError,
  api,
  clearAuth,
  errorMessage,
  handleAuthCallback,
  loadToken,
  loadUser,
  socialStartUrl,
  updateStoredUserCharacter,
  type AttachmentMeta,
  type AuthUser,
  type ServerFriend,
  type ServerGroup,
} from '../application/api';
import { validateNickname } from './stageRules';
import {
  enqueueChat,
  flushChatQueue,
  loadChatQueue,
  newClientRequestId,
  retryFailedChat,
  saveChatQueue,
  type ChatQueueItem,
} from '../application/chatQueue';
import {
  mergeServerGroups,
  visibleGroups,
  selectedChatGroup,
  visibleRealMembers,
  type IncomingStageEvent,
  type RealStageMember,
} from './groupLogic';
import type { Presence } from './prefs';
import {
  buildActivityDetail,
  buildActivityText,
  validDetailUrl,
  isActivityTextPatch,
  shouldPushActivity,
  type ActivityDirty,
} from './activitySync';
import { Onboarding } from './Onboarding';
import { TabBar } from './TabBar';
import { LineIcon } from './LineIcon';
import { HomeCards } from './HomeCards';
import { shouldNotifyOutside, showOutsideNotification } from './notify';
import { Profile } from './Profile';
import { activeMainTab, type MainTab } from './mainTabs';
import { InviteReceive, LegacyCardNotice } from './Receive';
import type { CharacterStudioTab } from './CharacterStudio';
const CharacterStudio = lazy(() =>
  import('./CharacterStudio').then((m) => ({ default: m.CharacterStudio })),
);
import {
  normalizeAppliedCustomCharacter,
  type AppliedCustomCharacter,
} from '../domain/customCharacter';
import { loadLocalApplied, saveLocalApplied } from './customCharacterLocal';
import {
  AdaptivePoller,
  CoalescedRunner,
  POLLING_CONFIG,
  createEventTransport,
} from '../application/polling';

type Screen = 'home' | 'friends' | 'characters' | 'settings' | 'profile';

type PendingLink =
  | { kind: 'invite'; payload: InvitePayload }
  | { kind: 'legacy-card' }
  | null;

function parsePendingLink(): PendingLink {
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  const invite = params.get('invite');
  if (invite) {
    const payload = parseInvitePayload(invite);
    if (payload) return { kind: 'invite', payload };
  }
  // 더 이상 쓰지 않는 카드 링크는 안내만 보여주고 내용은 열지 않는다.
  if (params.get('seal') || params.get('card') || params.get('guest')) {
    return { kind: 'legacy-card' };
  }
  return null;
}

/** 30초마다 갱신되는 현재 시각. 자정 리셋·페이스 재계산·간격 표시에 쓴다. */
function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  // 내 상태 유효값: 기본 자동 판정, 수동 고정 시 그 값. 무대·설정·친구 공유.
  const effectivePresence = useEffectivePresence(prefs);
  const [screen, setScreen] = useState<Screen>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  const [accountAuthMode, setAccountAuthMode] = useState<'login' | 'register' | undefined>(undefined);
  const [accountAuthModeNonce, setAccountAuthModeNonce] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  // 채팅 재전송 큐: 전송 실패한 그룹 채팅을 남겨 자동 재시도한다.
  const [chatQueue, setChatQueue] = useState<ChatQueueItem[]>(() =>
    loadChatQueue(localStorage),
  );
  const chatQueueRef = useRef(chatQueue);
  chatQueueRef.current = chatQueue;
  const chatFlushingRef = useRef(false);
  const [notice, setNotice] = useState<AppConfigNotice | null>(null);
  const [maintenance, setMaintenance] = useState(false);
  const [pendingLink, setPendingLink] = useState<PendingLink>(parsePendingLink);
  const [reviewingOnboarding, setReviewingOnboarding] = useState(false);
  // 첫 화면에서 이메일 로그인을 고른 경우: 온보딩을 끝내지 않고 계정 탭만 연다.
  const [loginFlow, setLoginFlow] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);
  const realNow = useNow();
  const demo = useMemo(() => isDemoMode(), []);
  // 심사 데모: 시계는 15:00 고정·표시, 상태 변형과 14일 재생을 오간다.
  const [demoVariant, setDemoVariant] = useState<DemoVariant>('behind');
  const [replayDay, setReplayDay] = useState<number | null>(null);
  const [guideSignal, setGuideSignal] = useState<GuideSignal | null>(null);
  // 데모 가이드: 상태 변형·14일 재생은 아래로 접어 첫인상을 장면으로 둔다(J).
  const [demoToolsOpen, setDemoToolsOpen] = useState(false);
  const demoPressOffsetRef = useRef(0);
  const now = demo
    ? replayDay !== null
      ? demoReplayFrame(realNow, replayDay).at
      : demoClock(realNow)
    : realNow;
  // 실제 친구 그룹: 로그인 상태와 그룹 목록은 App이 들고 친구 화면·무대가 공유한다.
  const [authUser, setAuthUser] = useState<AuthUser | null>(() =>
    loadToken() ? loadUser() : null,
  );
  // 적용 중인 자체 도트 캐릭터. 이 기기에만 적용한 선택이 있으면 그걸
  // 우선하고, 없으면 서버 적용값을 쓴다. 없으면 프리셋 렌더링이다.
  const [appliedCustom, setAppliedCustom] = useState<AppliedCustomCharacter | null>(
    () =>
      loadLocalApplied() ??
      normalizeAppliedCustomCharacter(
        loadToken() ? loadUser()?.customCharacter : null,
      ),
  );
  const [charactersTab, setCharactersTab] = useState<CharacterStudioTab>('share');
  const [charactersNonce, setCharactersNonce] = useState(0);
  const [groups, setGroups] = useState<ServerGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [incomingEvents, setIncomingEvents] = useState<IncomingStageEvent[]>([]);
  // 1:1 친구(수락됨). 표시 그룹이 없을 때 커지기/파일 전송 대상이 된다.
  const [acceptedFriends, setAcceptedFriends] = useState<ServerFriend[]>([]);
  // 친구 화면 그룹 섹션으로 스크롤/강조하라는 신호(진입점 클릭).
  const [groupsFocusNonce, setGroupsFocusNonce] = useState(0);
  const groupsRef = useRef<ServerGroup[]>([]);
  groupsRef.current = groups;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const characterSyncedRef = useRef<string | null>(null);

  // 멀티탭 동기화: 다른 탭의 저장을 storage 이벤트로 받아 적용한다.
  // 내가 저장/적용한 직렬화 값을 기억해 자기 저장의 메아리로 다시
  // 저장하는 핑퐁을 막고, 옛 탭 상태가 새 기록을 덮지 않게 한다.
  const lastStateSerializedRef = useRef<string | null>(null);
  const lastPrefsSerializedRef = useRef<string | null>(null);
  useEffect(() => {
    const serialized = serializeState(state);
    if (serialized === lastStateSerializedRef.current) return;
    lastStateSerializedRef.current = serialized;
    saveState(state);
  }, [state]);
  useEffect(() => {
    const serialized = serializePrefs(prefs);
    if (serialized === lastPrefsSerializedRef.current) return;
    lastPrefsSerializedRef.current = serialized;
    savePrefs(prefs);
  }, [prefs]);
  useEffect(() => {
    if (demo) return;
    const onStorage = (e: StorageEvent) => {
      if (
        shouldApplyStorageEvent({
          key: e.key,
          newValue: e.newValue,
          lastSerialized: lastStateSerializedRef.current,
          demo,
        })
      ) {
        const incoming = parseStoredState(e.newValue);
        if (incoming) {
          lastStateSerializedRef.current = serializeState(incoming);
          setState(incoming);
        }
        return;
      }
      if (e.key === PREFS_KEY && e.newValue && e.newValue !== lastPrefsSerializedRef.current) {
        const incoming = parsePrefs(e.newValue);
        if (incoming) {
          lastPrefsSerializedRef.current = serializePrefs(incoming);
          setPrefs(incoming);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [demo]);

  // 다크 모드: 시스템/라이트/다크를 문서 테마로 반영한다.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = prefs.darkMode === 'dark' || (prefs.darkMode === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs.darkMode]);

  // 글자 크기·움직임 줄이기: 문서 변수/속성으로 반영해 CSS가 함께 쓴다.
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--ui-text-scale',
      String(prefs.textScale),
    );
    if (prefs.reduceMotion) {
      document.documentElement.dataset.motion = 'reduce';
    } else {
      delete document.documentElement.dataset.motion;
    }
  }, [prefs.textScale, prefs.reduceMotion]);

  // 활동 공유를 웹에서 직접 건드렸는지. 로그인만으로 PUT을 보내면
  // 다른 기기(앱·데스크톱) 자동 감지 공유/문구를 덮어쓰므로, 토글을
  // 바꾸거나 상태·음악 문구를 고친 경우에만 서버로 보낸다.
  const activityDirtyRef = useRef<ActivityDirty>(null);
  const [serverActivity, setServerActivity] = useState<string | null>(null);
  const [serverActivityDetail, setServerActivityDetail] = useState<string | null>(null);
  const [serverActivityDetailUrl, setServerActivityDetailUrl] =
    useState<string | null>(null);

  function patchPrefs(patch: Partial<Prefs>) {
    if (isActivityTextPatch(patch) && activityDirtyRef.current !== 'toggle') {
      activityDirtyRef.current = 'text';
    }
    setPrefs((prev) => ({ ...prev, ...patch }));
  }

  function dispatch(action: Action) {
    setState((prev) => reduce(prev, action));
  }

  /**
   * 적용 캐릭터 변경을 화면·로컬·저장된 로그인 사용자에 함께 반영한다.
   * local 적용은 이 기기 선택으로 남기고, 서버 적용/해제는 저장된
   * 사용자 정보도 맞춰 새로고침 뒤 무대가 어긋나지 않게 한다.
   */
  const handleAppliedChange = useCallback(
    (applied: AppliedCustomCharacter | null) => {
      setAppliedCustom(applied);
      if (applied?.source === 'local') {
        saveLocalApplied(applied);
      } else {
        saveLocalApplied(null);
        if (loadToken()) updateStoredUserCharacter(applied);
      }
    },
    [],
  );

  /** 프리셋 종류/색을 고르면 커스텀 적용을 해제한다(서버도 함께). */
  function handlePickPreset() {
    if (!appliedCustom) return;
    const wasServer = appliedCustom.source !== 'local';
    handleAppliedChange(null);
    if (wasServer && authUser) {
      api.clearCustomCharacter().catch(() => {
        /* 프리셋 동기화 PUT이 서버 커스텀도 해제한다 */
      });
    }
  }

  function openCharacters(tab: CharacterStudioTab = 'share') {
    setCharactersTab(tab);
    setCharactersNonce((n) => n + 1);
    setScreen('characters');
  }

  const fetchGroupsOnce = useCallback(async (): Promise<boolean> => {
    if (!loadToken()) {
      setGroups([]);
      setGroupsError(null);
      return false;
    }
    try {
      const r = await api.groups();
      setGroups((prev) => mergeServerGroups(r.groups ?? [], prev));
      setGroupsError(null);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'unauthorized') {
        clearAuth();
        setAuthUser(null);
        setGroups([]);
      }
      setGroupsError(errorMessage(e));
      return false;
    }
  }, []);
  // 그룹 재조회 합치기: 폴링·이벤트·수동 새로고침이 겹쳐도 요청은
  // 하나로 합친다. 명시적 호출은 진행 중이면 끝나고 1회 더 받아
  // 호출 시점 이후 상태를 보장하고, 주기 폴링(trailing:false)은 합류만 한다.
  const groupsRunner = useMemo(
    () => new CoalescedRunner(fetchGroupsOnce),
    [fetchGroupsOnce],
  );
  // silent: 낙관적 업데이트 뒤 백그라운드 재조회·폴링용. 로딩 표시를
  // 켜지 않아 화면이 깜빡이지 않고, 생성 중인 임시 카드는 남긴다.
  const refreshGroups = useCallback(
    (opts?: { silent?: boolean; trailing?: boolean }): Promise<boolean> => {
      if (!opts?.silent) setGroupsLoading(true);
      const promise = groupsRunner.run({ trailing: opts?.trailing });
      if (!opts?.silent) {
        void promise.then(
          () => setGroupsLoading(false),
          () => setGroupsLoading(false),
        );
      }
      return promise;
    },
    [groupsRunner],
  );

  // 계정 탭에서 로그인/로그아웃하면 화면 전환을 기다리지 않고 다시 읽는다.
  // 예전 2초 주기 동기화 대신 이벤트로 받는다: 같은 탭은
  // AUTH_CHANGED_EVENT, 다른 탭은 storage, 복귀는 focus/visibility.
  useEffect(() => {
    const sync = () => {
      const u = loadToken() ? loadUser() : null;
      setAuthUser((prev) =>
        prev?.id === u?.id &&
        prev?.authProvider === u?.authProvider &&
        prev?.name === u?.name &&
        prev?.email === u?.email
          ? prev
          : u,
      );
    };
    sync();
    const onVisible = () => {
      if (!document.hidden) sync();
    };
    window.addEventListener(AUTH_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [screen]);

  // 소셜 로그인 복귀 처리.
  useEffect(() => {
    if (demo) return;
    api.appConfig().then((cfg) => {
      setMaintenance(cfg.maintenance === true);
      if (shouldShowNotice(cfg, loadDismissedNoticeId(localStorage))) {
        setNotice(cfg.notice);
      }
    }).catch(() => {});
    // 오류 수집(window_error/unhandledrejection/render_error)은 main.tsx가 맡는다.
    handleAuthCallback().then(({ user: u, resetPending, emailVerified }) => {
      if (u) setAuthUser(u);
      if (resetPending) {
        // 재설정 메일 링크: 홈에 떨어뜨리지 말고 새 비밀번호 입력 화면으로 바로 간다.
        // 온보딩 전이어도 계정 화면이 열리도록 loginFlow를 함께 켠다.
        setLoginFlow(true);
        openSettings('account');
        showToast('메일 링크로 들어왔어요. 새 비밀번호를 정해 주세요.');
      } else if (emailVerified !== undefined) {
        showToast(emailVerified
          ? '이메일 인증이 완료됐어요.'
          : '이메일 인증 링크가 만료됐거나 이미 사용됐어요.');
      } else if (u) {
        showToast(`${u.name} 님, 로그인했어요.`);
      }
    }).catch((e) => showToast(e instanceof Error ? e.message : '소셜 로그인에 실패했어요.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  // 로그인하면 서버에 적용해 둔 커스텀 캐릭터를 받아온다.
  // 이 기기에만 적용한 선택이 있으면 그걸 존중한다.
  const appliedAdoptedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (demo || !authUser) {
      appliedAdoptedForRef.current = null;
      return;
    }
    if (appliedAdoptedForRef.current === authUser.id) return;
    appliedAdoptedForRef.current = authUser.id;
    const adopt = (raw: unknown) => {
      const serverApplied = normalizeAppliedCustomCharacter(raw);
      if (serverApplied && !loadLocalApplied()) {
        handleAppliedChange(serverApplied);
      }
    };
    adopt(authUser.customCharacter);
    let cancelled = false;
    api
      .me()
      .then((r) => {
        if (!cancelled && r.user?.id === authUser.id) adopt(r.user.customCharacter);
      })
      .catch(() => {
        /* 오프라인이면 현재 적용 상태를 유지한다 */
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, authUser?.id]);

  // 수락된 친구 목록을 맞춘다(커지기/파일의 1:1 전송 대상).
  // 그룹과 마찬가지로 겹치는 요청은 하나로 합친다.
  const fetchFriendsOnce = useCallback(async (): Promise<boolean> => {
    if (!loadToken()) {
      setAcceptedFriends([]);
      return false;
    }
    try {
      const r = await api.friends();
      setAcceptedFriends((r.friends ?? []).filter((f) => f.status === 'accepted'));
      return true;
    } catch {
      return false; /* 오프라인이면 다음 주기에 재시도 */
    }
  }, []);
  const friendsRunner = useMemo(
    () => new CoalescedRunner(fetchFriendsOnce),
    [fetchFriendsOnce],
  );
  const refreshFriends = useCallback(
    (opts?: { trailing?: boolean }): Promise<boolean> =>
      friendsRunner.run({ trailing: opts?.trailing }),
    [friendsRunner],
  );

  // 로그인하면 그룹·친구를 불러오고, 멤버·presence 변화를 적응형
  // 간격으로 맞춘다(활성 30초 → 조용하면 최대 120초, 숨김 중단·복귀
  // 즉시). 두 동기화는 한 폴러 틱으로 합치고, 이 요청들이 presence
  // heartbeat를 겸한다(간격 상한 << 서버 online 창 15분).
  useEffect(() => {
    if (demo || !authUser) {
      setGroups([]);
      setAcceptedFriends([]);
      setIncomingEvents([]);
      characterSyncedRef.current = null;
      return;
    }
    void refreshGroups();
    void refreshFriends();
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.sync,
      task: async () => {
        // 시작 직후 틱은 위 초기 조회에 합류해 중복 요청이 없다.
        const [groupsOk] = await Promise.all([
          refreshGroups({ silent: true, trailing: false }),
          refreshFriends({ trailing: false }),
        ]);
        if (!groupsOk) throw new Error('sync_failed');
        return false;
      },
    });
    poller.start();
    return () => poller.stop();
  }, [demo, authUser, refreshGroups, refreshFriends]);

  // 내 캐릭터 종류/색을 서버에 동기화해 그룹 멤버 화면에 그대로 보이게 한다.
  // 커스텀 캐릭터 적용 중에는 프리셋 PUT을 보내지 않는다(서버 적용이
  // 풀려 그룹에서 프리셋으로 돌아가 버리기 때문). 프리셋을 다시 고르면
  // handlePickPreset이 적용을 해제하고 이 동기화가 이어받는다.
  useEffect(() => {
    if (demo || !authUser || appliedCustom) return;
    const key = `${authUser.id}:${prefs.variant}:${state.profile.cushionColor}`;
    if (characterSyncedRef.current === key) return;
    const timer = window.setTimeout(() => {
      api
        .setMyCharacter(prefs.variant, state.profile.cushionColor)
        .then(() => {
          characterSyncedRef.current = key;
        })
        .catch(() => {
          /* 다음 변경/화면 전환 때 다시 시도한다 */
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [demo, authUser, prefs.variant, state.profile.cushionColor, screen, appliedCustom]);

  // 내 현재 활동(2단계): 상위는 상태 메시지, 세부는 곡명이다. 세부
  // 문구는 눈을 뜬 경우에만 서버로 보낸다. 기본 꺼짐/숨김이고, 웹에서
  // 직접 토글/문구를 바꾼 경우에만 서버로 보낸다(자동 감지 문구 보호).
  const myActivityText = buildActivityText(prefs);
  const myActivityDetail = buildActivityDetail(prefs);
  const myActivityDetailUrl = myActivityDetail
    ? validDetailUrl(prefs.musicUrl)
    : null;
  const activitySyncedRef = useRef<string | null>(null);
  const activityKeyRef = useRef<string | null>(null);

  // 로그인하면 서버 원본을 로컬 토글에 맞춘다. 앱·데스크톱 자동 감지가
  // 켜 둔 공유를 웹 기본값(꺼짐)으로 되돌리지 않기 위해서다. 사용자가
  // 이미 웹에서 토글을 바꿨으면 그 선택을 우선한다.
  const activityAdoptedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (demo || !authUser) {
      activityAdoptedForRef.current = null;
      setServerActivity(null);
      setServerActivityDetail(null);
      setServerActivityDetailUrl(null);
      return;
    }
    if (activityAdoptedForRef.current === authUser.id) return;
    activityAdoptedForRef.current = authUser.id;
    const adopt = (
      share: boolean | undefined,
      activity: string | null | undefined,
      detailShare: boolean | undefined,
      detail: string | null | undefined,
      detailUrl: string | null | undefined,
    ) => {
      if (activityDirtyRef.current === 'toggle') return;
      if (typeof share === 'boolean') {
        dispatch({ type: 'setActivityShare', share });
        setServerActivity(share ? (activity ?? null) : null);
      }
      if (typeof detailShare === 'boolean') {
        dispatch({ type: 'setActivityDetailShare', share: detailShare });
        setServerActivityDetail(detailShare ? (detail ?? null) : null);
        setServerActivityDetailUrl(detailShare ? (detailUrl ?? null) : null);
      }
    };
    // 로그인 응답에 실린 값으로 먼저 맞추고, 저장된 세션이면 /me로 새로 읽는다.
    adopt(
      authUser.activityShare, authUser.activity,
      authUser.activityDetailShare, authUser.activityDetail,
      authUser.activityDetailUrl,
    );
    let cancelled = false;
    api
      .me()
      .then((r) => {
        if (!cancelled && r.user?.id === authUser.id) {
          adopt(
            r.user.activityShare, r.user.activity,
            r.user.activityDetailShare, r.user.activityDetail,
            r.user.activityDetailUrl,
          );
        }
      })
      .catch(() => {
        /* 오프라인이면 로컬 토글을 그대로 두고 PUT도 보내지 않는다 */
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, authUser?.id]);

  useEffect(() => {
    if (demo || !authUser) {
      activitySyncedRef.current = null;
      return;
    }
    const share = state.settings.activityShare;
    const detailShare = state.settings.activityDetailShare;
    if (!shouldPushActivity(activityDirtyRef.current, share)) {
      // 공유 꺼진 상태의 문구·눈 수정은 보낼 것이 없으니 표시만 지운다.
      // (눈 선호는 로컬에 남아 상위를 켤 때 함께 동기화된다.)
      if (activityDirtyRef.current === 'text' && !share) {
        activityDirtyRef.current = null;
      }
      return;
    }
    const detail = share && detailShare ? myActivityDetail : null;
    const detailUrl = detail ? myActivityDetailUrl : null;
    const key = `${authUser.id}:${share ? myActivityText : 'off'}:` +
      `${detailShare ? 'eye-open' : 'eye-closed'}:${detail ?? ''}:${detailUrl ?? ''}`;
    activityKeyRef.current = key;
    if (activitySyncedRef.current === key) {
      activityDirtyRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .setActivity(
          share, share ? myActivityText : undefined, detailShare, detail, detailUrl,
        )
        .then((r) => {
          activitySyncedRef.current = key;
          setServerActivity(r.activityShare ? r.activity : null);
          setServerActivityDetail(
            r.activityShare && r.activityDetailShare ? r.activityDetail : null,
          );
          setServerActivityDetailUrl(
            r.activityShare && r.activityDetailShare ? r.activityDetailUrl : null,
          );
          if (activityKeyRef.current === key) activityDirtyRef.current = null;
        })
        .catch(() => {
          /* dirty를 남겨 다음 변경 때 다시 시도한다 */
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    demo, authUser, state.settings.activityShare,
    state.settings.activityDetailShare, myActivityText, myActivityDetail,
    myActivityDetailUrl,
  ]);

  // 닉네임 동기화: 비로그인 때 바꾼 로컬 이름은 로그인 시 서버에 반영하고,
  // 로컬 이름이 비어 있으면 서버 이름을 이름표에 가져온다.
  const nicknameSyncedRef = useRef<string | null>(null);
  useEffect(() => {
    if (demo || !authUser) {
      nicknameSyncedRef.current = null;
      return;
    }
    const local = validateNickname(state.profile.name);
    if (!local.ok) {
      if (authUser.name && state.profile.name.trim() === '') {
        dispatch({ type: 'setProfile', name: authUser.name, cushionColor: state.profile.cushionColor });
      }
      return;
    }
    if (local.value === authUser.name) {
      nicknameSyncedRef.current = `${authUser.id}:${local.value}`;
      return;
    }
    const key = `${authUser.id}:${local.value}`;
    if (nicknameSyncedRef.current === key) return;
    nicknameSyncedRef.current = key;
    api
      .updateProfile(local.value)
      .then((name) => {
        setAuthUser((prev) => (prev ? { ...prev, name } : prev));
        void refreshGroups();
      })
      .catch(() => {
        nicknameSyncedRef.current = null;
      });
    // dispatch/state.profile.cushionColor는 이름 동기화 판정에만 쓴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, authUser, state.profile.name, refreshGroups]);

  // 실제 친구 이벤트 수신(로그인 시에만). 표시 그룹 멤버의 이벤트는
  // 토스트로 끝내지 않고 무대 말풍선/공/커지기로 재생할 큐에 넣는다.
  // 수신 방식은 transport 뒤에 숨겨져 있다(지금은 적응형 폴링:
  // 활성 15초 → 조용하면 최대 60초, 숨김 중단·복귀 즉시. 앱 밖
  // 알림을 켠 경우에만 숨김 중에도 60초 간격으로 받아 알림이 닿는다).
  useEffect(() => {
    if (demo || !authUser) return;
    let stopped = false;
    const transport = createEventTransport({
      fetchEvents: () => api.pollEvents(),
      shouldPollHidden: () =>
        prefsRef.current.notifyOutside &&
        !prefsRef.current.quietMode &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted',
    });
    transport.start((events) => {
      let needGroupRefresh = false;
      for (const e of events) {
        if (stopped) break;
        // 탭이 뒤에 있으면 앱 밖 알림으로 알린다(켠 경우에만).
        // 본문·파일명은 알림에 넣지 않는다(notify.ts).
        if (
          shouldNotifyOutside({
            enabled: prefsRef.current.notifyOutside,
            permission:
              typeof Notification === 'undefined'
                ? 'unsupported'
                : Notification.permission,
            hidden: document.hidden,
            quiet: prefsRef.current.quietMode,
          })
        ) {
          void showOutsideNotification({
            type: e.type,
            fromName: e.from_name,
            groupName: e.group_name ?? null,
          });
        }
        const visibleMembers = visibleRealMembers(groupsRef.current, authUser.id);
        const onStage = visibleMembers.some((m) => m.id === e.from_id);
        if (onStage) {
          setIncomingEvents((prev) =>
            prev.some((queued) => queued.id === e.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: e.id,
                    fromId: e.from_id,
                    fromName: e.from_name,
                    type: e.type,
                    body: e.body,
                    groupId: e.group_id ?? null,
                    groupName: e.group_name ?? null,
                    attachment: e.attachment ?? null,
                  },
                ].slice(-30),
          );
        } else {
          const where = e.group_name ? ` (${e.group_name})` : '';
          if (e.type === 'ball') {
            // 공 수신은 문구 없이 조용히 지나간다(토스트/기록 없음).
          } else if (e.type === 'grow') {
            showToast(`${e.from_name} 님이${where} 커졌다 작아졌어요.`);
          } else if (e.type === 'file' && e.attachment) {
            showToast(`${e.from_name} 님이${where} 파일을 보냈어요: ${e.attachment.fileName}`);
            appendChat({
              from: e.from_name,
              mine: false,
              kind: 'file',
              text: e.attachment.fileName,
              attachment: e.attachment,
            });
          } else if (e.type === 'chat' && e.body) {
            showToast(`${e.from_name}${where}: ${e.body}`);
          }
          // 모르는 그룹 이벤트면 멤버 구성이 바뀐 것일 수 있어 목록을 맞춘다.
          // 배치당 1회로 합친다(아래).
          if (e.group_id) needGroupRefresh = true;
        }
      }
      if (needGroupRefresh && !stopped) void refreshGroups({ silent: true });
    });
    return () => {
      stopped = true;
      transport.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, authUser, refreshGroups]);

  function showToast(msg: string) {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }

  function clearPendingLink() {
    setPendingLink(null);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function openSettings(tab?: SettingsTab) {
    setSettingsTab(tab);
    setScreen('settings');
  }

  /** 계정 탭을 로그인/회원가입 모드로 연다(프로필·그룹 버튼). */
  function openAccount(mode?: 'login' | 'register') {
    if (mode) {
      setAccountAuthMode(mode);
      setAccountAuthModeNonce((n) => n + 1);
    }
    openSettings('account');
  }

  // 표시 켠 그룹 멤버(본인 제외·중복 제거)가 무대 실제 캐릭터가 된다.
  const realMembers = useMemo(
    () => visibleRealMembers(groups, authUser?.id),
    [groups, authUser],
  );
  const shownGroups = useMemo(() => visibleGroups(groups), [groups]);
  // 채팅 보낼 그룹 하나만 고른다(표시 2개여도 둘 다에게 가지 않는다).
  const [selectedChatGroupId, setSelectedChatGroupId] = useState<string | null>(
    () => localStorage.getItem('morakmorak:selectedChatGroup'),
  );
  const chatTargetGroup = selectedChatGroup(groups, selectedChatGroupId);
  const chatTargetRef = useRef<ServerGroup | null>(null);
  chatTargetRef.current = chatTargetGroup;
  const selectChatGroup = (groupId: string) => {
    setSelectedChatGroupId(groupId);
    localStorage.setItem('morakmorak:selectedChatGroup', groupId);
  };

  function handleRealInteract(member: RealStageMember, type: 'ball') {
    if (!member.groupId) return;
    api.sendGroupEvent(member.groupId, type).catch((e) => {
      showToast(`${member.name}님에게 보내지 못했어요. ${errorMessage(e)}`);
    });
  }

  /**
   * 내 캐릭터 더블탭 커지기 전송: 표시 그룹이 있으면 그 그룹들에,
   * 없으면 수락된 친구들에게 grow 이벤트를 보낸다(중복 전송 방지).
   * 비로그인이면 로컬 연출만 한다.
   */
  function handleMyGrow() {
    if (!authUser) return;
    const targets = visibleGroups(groupsRef.current);
    const sends =
      targets.length > 0
        ? targets.map((group) => api.sendGroupEvent(group.id, 'grow'))
        : acceptedFriends.map((friend) => api.sendEvent(friend.id, 'grow'));
    if (sends.length === 0) return;
    void Promise.allSettled(sends).then((results) => {
      if (results.every((r) => r.status === 'rejected')) {
        showToast('커지기를 친구에게 알리지 못했어요. 연결을 확인해 주세요.');
      }
    });
  }

  /**
   * 파일 첨부 전송: 표시 그룹마다 업로드(x-group-id)+file 이벤트,
   * 표시 그룹이 없으면 수락된 친구마다 업로드(x-recipient-id)+file 이벤트.
   */
  async function handleSendFile(file: File, mimeType: string): Promise<AttachmentMeta> {
    const group = selectedChatGroup(groupsRef.current, selectedChatGroupId);
    if (group) {
      const meta = await api.uploadAttachment(file, mimeType, { groupId: group.id });
      await api.sendGroupEvent(group.id, 'file', undefined, meta.id);
      return meta;
    }
    if (acceptedFriends.length > 0) {
      let first: AttachmentMeta | null = null;
      for (const friend of acceptedFriends) {
        const meta = await api.uploadAttachment(file, mimeType, { recipientId: friend.id });
        await api.sendEvent(friend.id, 'file', undefined, meta.id);
        first ??= meta;
      }
      return first!;
    }
    throw new Error('파일을 보낼 대상이 없어요. 그룹 표시를 켜거나 친구를 먼저 연결해 주세요.');
  }

  /**
   * 닉네임 저장: 로컬 이름표에 바로 반영하고, 로그인 중이면 서버에도
   * 동기화해 그룹 목록/채팅 이름까지 맞춘다. 비로그인이면 로컬만 바꾸고
   * 로그인할 때 서버에 반영된다.
   */
  async function handleSaveNickname(name: string): Promise<string> {
    const checked = validateNickname(name);
    if (!checked.ok) throw new Error(checked.reason);
    dispatch({ type: 'setProfile', name: checked.value, cushionColor: state.profile.cushionColor });
    if (!authUser) return '닉네임을 바꿨어요. 로그인하면 그룹·채팅 이름에도 반영돼요.';
    const saved = await api.updateProfile(checked.value);
    nicknameSyncedRef.current = `${authUser.id}:${saved}`;
    setAuthUser((prev) => (prev ? { ...prev, name: saved } : prev));
    void refreshGroups();
    return '닉네임을 바꿨어요. 이름표·그룹 목록·채팅에 반영돼요.';
  }

  /** 그룹 진입점: 친구 화면으로 이동해 실제 친구 그룹 섹션을 연다. */
  function openGroups() {
    setScreen('friends');
    setGroupsFocusNonce((n) => n + 1);
  }

  /** 하단 탭 전환. 기록은 설정 record 탭, 프로필은 전용 화면이다. */
  function selectTab(tab: MainTab) {
    if (tab === 'home') setScreen('home');
    else if (tab === 'group') openGroups();
    else if (tab === 'characters') openCharacters('share');
    else if (tab === 'record') openSettings('record');
    else setScreen('profile');
  }

  /** 프로필 로그아웃: 서버 세션을 끊고 로컬 로그인 상태를 비운다. */
  async function handleLogout() {
    await api.logout();
    setChatQueue([]);
    setAuthUser(null);
    setGroups([]);
    setAcceptedFriends([]);
    // 적용 중이던 캐릭터 모습은 이 기기에 남긴다(그룹 동기화만 끊긴다).
    if (appliedCustom && appliedCustom.source !== 'local') {
      handleAppliedChange({ ...appliedCustom, source: 'local' });
    }
    showToast('로그아웃했어요.');
  }

  // 기록 탭에서 보낸 말풍선. 무대(홈)로 돌아오면 내 캐릭터 위에 띄운다.
  const [pendingBubble, setPendingBubble] = useState<{ text: string; at: number } | null>(null);

  /** 기록 탭 채팅: 기록에 바로 쌓고, 그룹이 표시 중이면 그룹으로도 보낸다. */
  function handleRecordChat(text: string) {
    const entries = appendChat({ from: '나', mine: true, kind: 'text', text });
    if (visibleGroups(groupsRef.current).length > 0) handleGroupChat(text);
    setPendingBubble({ text, at: Date.now() });
    return entries;
  }

  /** 큐에 쌓인 채팅을 보낸다. 실패하면 큐에 남아 자동 재시도된다. */
  async function flushChat(items: ChatQueueItem[]) {
    if (chatFlushingRef.current || demo || !loadToken()) return;
    chatFlushingRef.current = true;
    try {
      const result = await flushChatQueue(items, async (item) => {
        if (item.targetKind === 'group') {
          await api.sendGroupEvent(item.targetId, 'chat', item.text, undefined, item.clientRequestId);
        } else {
          await api.sendEvent(item.targetId, 'chat', item.text, undefined, item.clientRequestId);
        }
      });
      // 보낸 것도, 상태가 바뀐 것도 없으면 상태를 건드리지 않는다(재실행 루프 방지).
      const unchanged =
        result.sent === 0 &&
        result.items.length === items.length &&
        result.items.every((item, index) => item === items[index]);
      if (unchanged) return;
      setChatQueue(result.items);
      saveChatQueue(localStorage, result.items);
      if (result.newlyFailed > 0) {
        showToast('채팅을 보내지 못했어요. 아래에서 다시 보낼 수 있어요.');
      }
    } finally {
      chatFlushingRef.current = false;
    }
  }

  function handleGroupChat(text: string) {
    const group = chatTargetRef.current;
    if (!group) return;
    const items = enqueueChat(chatQueueRef.current, {
      clientRequestId: newClientRequestId(),
      targetKind: 'group',
      targetId: group.id,
      text,
    });
    setChatQueue(items);
    saveChatQueue(localStorage, items);
    void flushChat(items);
  }

  // 큐 자동 재시도: 로그인 직후·온라인 복귀·다음 재시도 시각에 맞춘 타이머.
  useEffect(() => {
    if (demo || !authUser) return;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, authUser, chatQueue]);

  const showOnboarding = !pendingLink && !loginFlow && (!state.onboardingDone || reviewingOnboarding);
  const isHome = !pendingLink && !showOnboarding && screen === 'home';
  const showChrome = !pendingLink && !showOnboarding;

  const postureRef = useRef<PacePosture | null>(null);
  const pace = computePace(state, now, postureRef.current);
  postureRef.current = pace.posture;
  const quitStage: QuitStageProps = {
    quitCampaign: state.settings.quitCampaign,
    hide: state.settings.hide,
    shareCount: state.settings.shareCount,
    todayCount: todayCount(state, now),
    pace,
    paceLineText: paceLine(state, now),
    pacemakerBubbleText: pacemakerBubble(state, now),
    times: todayTimes(state, now),
    sinceLastMs: sinceLastMs(state, now.getTime()),
    nowMs: now.getTime(),
    pacemakerVisible:
      state.settings.quitCampaign &&
      state.settings.pacemaker &&
      pace.status === 'active' &&
      (!state.settings.hide || state.settings.pacemakerInHide),
    pacemakerNameplate: state.settings.pacemakerNameplate,
    demo,
    shadowAtMs:
      state.settings.quitCampaign && !state.settings.hide
        ? shadowFootprintAt(state, now)
        : null,
    onPlus: () =>
      dispatch({
        type: 'plus',
        // 데모 시계가 고정돼 있어도 +1 시각이 겹치지 않게 1분씩 민다.
        nowMs: demo ? now.getTime() + ++demoPressOffsetRef.current * 60_000 : undefined,
      }),
    onMinus: () => dispatch({ type: 'minus', nowMs: demo ? now.getTime() : undefined }),
  };

  function switchDemoVariant(variant: DemoVariant) {
    setDemoVariant(variant);
    setReplayDay(null);
    demoPressOffsetRef.current = 0;
    dispatch({ type: 'replaceState', state: demoSeedState(realNow, variant) });
  }
  function scrubReplay(day: number) {
    setReplayDay(day);
    demoPressOffsetRef.current = 0;
    dispatch({
      type: 'replaceState',
      state: demoReplayFrame(realNow, day).state,
    });
  }

  return (
    <main className={isHome ? 'app app-home' : 'app'}>
      {showChrome &&
        (isHome ? (
          <div className="corner-bar">
            {demo && (
              <span className="demo-badge demo-corner">
                심사 데모 · 샘플 기록 · 데모 시계 15:00
              </span>
            )}
            <span className="corner-spacer" />
            <button
              type="button"
              className={`corner-btn${state.settings.hide ? ' corner-btn-on' : ''}`}
              aria-label={state.settings.hide ? '가림 모드 끄기' : '가림 모드 켜기'}
              aria-pressed={state.settings.hide}
              title="가림 모드"
              onClick={() => dispatch({ type: 'setHide', hide: !state.settings.hide })}
            >
              <LineIcon name={state.settings.hide ? 'eyeOff' : 'eye'} size={20} />
            </button>
          </div>
        ) : screen === 'settings' && (loginFlow || settingsTab !== 'record') ? (
          <header className="header">
            <button
              type="button"
              className="back-btn"
              aria-label={loginFlow ? '처음 화면으로 돌아가기' : '프로필로 돌아가기'}
              onClick={() => {
                if (loginFlow && !state.onboardingDone) {
                  setLoginFlow(false);
                  setScreen('home');
                } else {
                  setScreen('profile');
                }
              }}
            >
              <LineIcon name="chevronLeft" size={19} />
              {loginFlow ? '옆자리' : '프로필'}
            </button>
          </header>
        ) : null)}

      {pendingLink?.kind === 'invite' && (
        <InviteReceive
          payload={pendingLink.payload}
          swirl={state.settings.swirl}
          alreadyFriend={state.friends.some((f) => f.id === pendingLink.payload.id)}
          onRegister={() => {
            dispatch({ type: 'addFriend', payload: pendingLink.payload });
            clearPendingLink();
            setScreen('friends');
            showToast('친구로 등록했어요. 이 기기에만 남아요.');
          }}
          onDismiss={clearPendingLink}
        />
      )}


      {pendingLink?.kind === 'legacy-card' && (
        <LegacyCardNotice onDismiss={clearPendingLink} />
      )}

      {showOnboarding && (
        <Onboarding
          variant={prefs.variant}
          cushionColor={state.profile.cushionColor}
          swirl={state.settings.swirl}
          reviewing={reviewingOnboarding}
          onComplete={({ variant, cushionColor, mode }) => {
            handlePickPreset();
            patchPrefs({ variant });
            dispatch({
              type: 'setProfile',
              name: state.profile.name,
              cushionColor,
            });
            dispatch({ type: 'completeOnboarding', mode });
            setReviewingOnboarding(false);
          }}
          onClose={() => setReviewingOnboarding(false)}
          loggedIn={Boolean(authUser)}
          onSocialLogin={(provider, consentAgreed) => {
            window.location.href = socialStartUrl(provider, consentAgreed);
          }}
          onEmailLogin={() => { setLoginFlow(true); openSettings('account'); }}
        />
      )}

      {demo && isHome && (
        <p className="demo-declaration">
          요즘의 나보다 조금 뒤에서 걷는 것만으로 줄입니다
        </p>
      )}

      {!pendingLink && !showOnboarding && screen === 'home' && (
        <Home
          prefs={prefs}
          state={state}
          effectivePresence={effectivePresence}
          quit={quitStage}
          guideMode={demo}
          guideSignal={guideSignal}
          realMembers={realMembers}
          shownGroupNames={shownGroups.map((g) => g.name)}
          chatGroups={shownGroups.map((g) => ({ id: g.id, name: g.name }))}
          selectedChatGroupId={chatTargetGroup?.id ?? null}
          onSelectChatGroup={selectChatGroup}
          onRealInteract={handleRealInteract}
          onMyGrow={handleMyGrow}
          onSendFile={handleSendFile}
          fileTarget={
            shownGroups.length > 0 ? 'group' : acceptedFriends.length > 0 ? 'friend' : null
          }
          loggedIn={Boolean(authUser)}
          onNotice={showToast}
          onGroupChat={handleGroupChat}
          pendingBubble={pendingBubble}
          onPendingBubbleConsumed={() => setPendingBubble(null)}
          incomingEvents={incomingEvents}
          onIncomingEventConsumed={(id) =>
            setIncomingEvents((prev) => prev.filter((e) => e.id !== id))
          }
          onOpenProfile={() => setScreen('profile')}
          onOpenRecord={() => openSettings('record')}
          onOpenGroups={openGroups}
          myCustom={appliedCustom}
          serverActivity={serverActivity}
          serverActivityDetail={serverActivityDetail}
          serverActivityDetailUrl={serverActivityDetailUrl}
        />
      )}

      {!pendingLink && !showOnboarding && screen === 'characters' && (
        <Suspense fallback={null}>
        <CharacterStudio
          key={charactersNonce}
          initialTab={charactersTab}
          loggedIn={Boolean(authUser) && !demo}
          authUser={demo ? null : authUser}
          appliedCustom={appliedCustom}
          onAppliedChange={handleAppliedChange}
          onOpenAccount={openAccount}
          onNotice={showToast}
          presetLabel={
            VARIANTS.find((v) => v.id === prefs.variant)?.label ?? prefs.variant
          }
        />
        </Suspense>
      )}

      {demo && isHome && (
        <div className="demo-guide" aria-label="심사 데모 안내">
          <div className="demo-guide-row">
            <span className="demo-guide-label">심사 데모 안내</span>
            <button
              type="button"
              onClick={() =>
                setGuideSignal({ action: 'pace', nonce: Date.now() })
              }
            >
              요즘의 나 보기
            </button>
            <button
              type="button"
              onClick={() =>
                setGuideSignal({ action: 'plus', nonce: Date.now() })
              }
            >
              내 캐릭터에서 +1 해보기
            </button>
            <button type="button" onClick={() => openSettings('record')}>
              기록 보기
            </button>
            <button
              type="button"
              aria-expanded={demoToolsOpen}
              onClick={() => setDemoToolsOpen((v) => !v)}
            >
              상태 변형·14일 재생 {demoToolsOpen ? '접기' : '펼치기'}
            </button>
          </div>
          {demoToolsOpen && (
            <>
          <div className="demo-guide-row" role="group" aria-label="상태 변형">
            {(
              [
                ['behind', '뒤처진 날'],
                ['beside', '나란한 날'],
                ['insufficient', '기록 3일 전'],
              ] as [DemoVariant, string][]
            ).map(([variant, label]) => (
              <button
                key={variant}
                type="button"
                aria-pressed={replayDay === null && demoVariant === variant}
                className={
                  replayDay === null && demoVariant === variant ? 'picked' : ''
                }
                onClick={() => switchDemoVariant(variant)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="demo-replay">
            <label htmlFor="demo-replay-slider">
              14일 재생 · 샘플 기록으로 본 작동 방식
              {replayDay !== null && ` · ${replayDay + 1}일째`}
            </label>
            <input
              id="demo-replay-slider"
              type="range"
              min={0}
              max={DEMO_REPLAY_DAYS - 1}
              step={1}
              value={replayDay ?? 0}
              onChange={(e) => scrubReplay(Number(e.target.value))}
            />
            <p>
              기준이 6→5→4로 내려가며 요즘의 나가 가까워지는 장면이에요.
              샘플 기록의 재생이라 효능을 보여주는 자료가 아니에요.
            </p>
          </div>
            </>
          )}
        </div>
      )}

      {!pendingLink && !showOnboarding && screen === 'friends' && (
        <Friends
          state={state}
          prefs={prefs}
          effectivePresence={effectivePresence}
          onPrefs={patchPrefs}
          onSetProfile={(name, cushionColor) =>
            dispatch({ type: 'setProfile', name, cushionColor })
          }
          showToast={showToast}
          authUser={demo ? null : authUser}
          groups={demo ? [] : groups}
          groupsLoading={groupsLoading}
          groupsError={groupsError}
          onRefreshGroups={refreshGroups}
          onGroupsChange={setGroups}
          onOpenAccount={openAccount}
          groupsFocusNonce={groupsFocusNonce}
          onSaveNickname={handleSaveNickname}
        />
      )}

      {!pendingLink && !showOnboarding && (screen === 'settings' || loginFlow) && (
        <Suspense fallback={null}>
        <Settings
          prefs={prefs}
          initialTab={settingsTab}
          accountAuthMode={accountAuthMode}
          accountAuthModeNonce={accountAuthModeNonce}
          onLogout={handleLogout}
          effectivePresence={effectivePresence}
          onPrefs={patchPrefs}
          profileName={state.profile.name}
          cushionColor={state.profile.cushionColor}
          myCustom={appliedCustom}
          onOpenCharacters={() => openCharacters('editor')}
          onPickPreset={handlePickPreset}
          onSetProfile={(name, cushionColor) =>
            dispatch({ type: 'setProfile', name, cushionColor })
          }
          swirl={state.settings.swirl}
          onToggleSwirl={() => dispatch({ type: 'toggleSwirl' })}
          activityShare={state.settings.activityShare}
          activityDetailShare={state.settings.activityDetailShare}
          serverActivity={serverActivity}
          serverActivityDetail={serverActivityDetail}
          serverActivityDetailUrl={serverActivityDetailUrl}
          onToggleActivityShare={() => {
            activityDirtyRef.current = 'toggle';
            dispatch({ type: 'toggleActivityShare' });
          }}
          onToggleActivityDetailShare={() => {
            // 눈 토글은 문구 변경과 같은 취급: 상위가 켜진 경우에만
            // 서버로 보내고, 꺼져 있으면 로컬 선호만 바꾼다.
            if (activityDirtyRef.current !== 'toggle') {
              activityDirtyRef.current = 'text';
            }
            dispatch({ type: 'toggleActivityDetailShare' });
          }}
          loggedIn={Boolean(authUser)}
          onSaveNickname={handleSaveNickname}
          authUser={demo ? null : authUser}
          groups={demo ? [] : groups}
          groupsLoading={groupsLoading}
          groupsError={groupsError}
          onRefreshGroups={refreshGroups}
          onGroupsChange={setGroups}
          onNotice={showToast}
          onTabChange={setSettingsTab}
          hide={state.settings.hide}
          onToggleHide={() =>
            dispatch({ type: 'setHide', hide: !state.settings.hide })
          }
          onReviewOnboarding={() => setReviewingOnboarding(true)}
          onSendChat={handleRecordChat}
          groupChatEnabled={shownGroups.length > 0}
          chatGroups={shownGroups.map((g) => ({ id: g.id, name: g.name }))}
          selectedChatGroupId={chatTargetGroup?.id ?? null}
          onSelectChatGroup={selectChatGroup}
          quit={{
            state,
            now,
            demo,
            onPlus: quitStage.onPlus,
            onMinus: quitStage.onMinus,
            onSetMode: (mode) => dispatch({ type: 'setMode', mode }),
            onToggleQuitCampaign: (on) =>
              dispatch({ type: 'setQuitCampaign', on }),
            onToggleShareCount: () => dispatch({ type: 'toggleShareCount' }),
            onTogglePacemaker: () => dispatch({ type: 'togglePacemaker' }),
            onTogglePacemakerNameplate: () =>
              dispatch({ type: 'togglePacemakerNameplate' }),
            onTogglePacemakerInHide: () =>
              dispatch({ type: 'togglePacemakerInHide' }),
            onClearRecords: () => {
              dispatch({ type: 'clearRecords' });
              showToast('기록을 모두 지웠어요.');
            },
            onImport: (code) => {
              const merged = importCode(state, code);
              if (!merged) {
                showToast(
                  '코드를 읽지 못했어요. MORAK2. 로 시작하는 코드 전체를 붙여넣었는지 확인해주세요. 기존 기록은 그대로예요.',
                );
                return false;
              }
              dispatch({ type: 'replaceState', state: merged });
              showToast('가져왔어요. 날짜별 기록은 최근 수정이 남았어요.');
              return true;
            },
            showToast,
          }}
        />
        </Suspense>
      )}

      {!pendingLink && !showOnboarding && screen === 'profile' && (
        <Profile
          prefs={prefs}
          onPrefs={patchPrefs}
          effectivePresence={effectivePresence}
          profileName={state.profile.name}
          cushionColor={state.profile.cushionColor}
          myCustom={appliedCustom}
          swirl={state.settings.swirl}
          quitCampaign={state.settings.quitCampaign}
          mode={state.settings.mode}
          hide={state.settings.hide}
          todayCount={todayCount(state, now)}
          lastRecordAt={todayTimes(state, now).at(-1) ?? null}
          authUser={demo ? null : authUser}
          onSaveNickname={handleSaveNickname}
          onOpenCharacters={() => openCharacters('mine')}
          onOpenSettings={() => openSettings('profile')}
          onOpenAccount={openAccount}
          onOpenRecord={() => openSettings('record')}
          onLogout={handleLogout}
          onNotice={showToast}
        />
      )}

      {showChrome && !loginFlow && (
        <TabBar active={activeMainTab(screen, settingsTab)} onSelect={selectTab} />
      )}

      {(notice || maintenance) && (
        <div className="toast" role="status">
          <LineIcon name="megaphone" size={16} />{' '}
          {notice
            ? `${notice.title} — ${notice.body}`
            : '점검 중이에요. 잠시 뒤 다시 시도해 주세요. 로컬 기록은 그대로 쓸 수 있어요.'}{' '}
          <button
            type="button"
            onClick={() => {
              if (notice && !maintenance) {
                saveDismissedNoticeId(localStorage, notice.id);
              }
              setNotice(null);
              setMaintenance(false);
            }}
          >
            닫기
          </button>
        </div>
      )}
      {chatQueue.some((i) => i.status === 'failed') && (
        <div className="toast chat-queue-toast" role="alert">
          보내지 못한 채팅 {chatQueue.filter((i) => i.status === 'failed').length}개가 있어요.{' '}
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
      {chatQueue.some((i) => i.status === 'pending' && i.attempts > 0) &&
        !chatQueue.some((i) => i.status === 'failed') && (
          <div className="toast" role="status">
            채팅을 다시 보내는 중이에요…
          </div>
        )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

// 첫 화면 = 프로필/그룹/기록 카드 줄 + 무대. 카드는 무대 밖에 있어
// 캐릭터 걷기·제스처를 가리지 않고, 내 캐릭터를 누르면 미니 패널이 열린다.
function Home(props: {
  prefs: Prefs;
  state: AppState;
  effectivePresence: Presence;
  quit: QuitStageProps;
  guideMode: boolean;
  guideSignal: GuideSignal | null;
  realMembers: RealStageMember[];
  shownGroupNames: string[];
  chatGroups: { id: string; name: string }[];
  selectedChatGroupId: string | null;
  onSelectChatGroup: (groupId: string) => void;
  onRealInteract: (member: RealStageMember, type: 'ball') => void;
  onMyGrow: () => void;
  onSendFile: (file: File, mimeType: string) => Promise<AttachmentMeta>;
  fileTarget: 'group' | 'friend' | null;
  loggedIn: boolean;
  onNotice: (msg: string) => void;
  onGroupChat: (text: string) => void;
  pendingBubble?: { text: string; at: number } | null;
  onPendingBubbleConsumed?: () => void;
  incomingEvents: IncomingStageEvent[];
  onIncomingEventConsumed: (id: number) => void;
  onOpenProfile: () => void;
  onOpenRecord: () => void;
  onOpenGroups: () => void;
  myCustom: AppliedCustomCharacter | null;
  serverActivity: string | null;
  serverActivityDetail: string | null;
  serverActivityDetailUrl: string | null;
}) {
  const { state, prefs } = props;
  const group = LOCAL_GROUPS.find((g) => g.id === prefs.activeGroupId) ?? LOCAL_GROUPS[0];
  return (
    <section className="screen home-screen">
      <HomeCards
        prefs={prefs}
        myName={state.profile.name.trim() || '나'}
        myColor={state.profile.cushionColor}
        myCustom={props.myCustom}
        swirl={state.settings.swirl}
        effectivePresence={props.effectivePresence}
        quitCampaign={state.settings.quitCampaign}
        hide={state.settings.hide}
        todayCount={props.quit.todayCount}
        lastRecordAt={props.quit.times.at(-1) ?? null}
        loggedIn={props.loggedIn}
        shownGroupNames={props.shownGroupNames}
        realMembers={props.realMembers}
        onOpenProfile={props.onOpenProfile}
        onOpenRecord={props.onOpenRecord}
        onOpenGroups={props.onOpenGroups}
      />
      <Stage
        // 실제 멤버 명단이 바뀌면 actor 런타임을 새 명단으로 다시 만든다
        // (위치는 Stage의 lastPosCache/고정 저장값으로 이어진다).
        key={`${group.id}:${props.realMembers.map((m) => m.id).join(',')}`}
        prefs={prefs}
        effectivePresence={props.effectivePresence}
        swirl={state.settings.swirl}
        activityShare={state.settings.activityShare}
        activityDetailShare={state.settings.activityDetailShare}
        serverActivity={props.serverActivity}
        serverActivityDetail={props.serverActivityDetail}
        serverActivityDetailUrl={props.serverActivityDetailUrl}
        myLabel={state.profile.name.trim() || '나'}
        myColor={state.profile.cushionColor}
        myCustom={props.myCustom}
        members={prefs.showResidents ? groupMembers(group.id) : []}
        realMembers={props.realMembers}
        onRealInteract={props.onRealInteract}
        onMyGrow={props.onMyGrow}
        onSendFile={props.onSendFile}
        fileTarget={props.fileTarget}
        loggedIn={props.loggedIn}
        onNotice={props.onNotice}
        groupChatEnabled={props.shownGroupNames.length > 0}
        chatGroups={props.chatGroups}
        selectedChatGroupId={props.selectedChatGroupId}
        onSelectChatGroup={props.onSelectChatGroup}
        onGroupChat={props.onGroupChat}
        pendingBubble={props.pendingBubble}
        onPendingBubbleConsumed={props.onPendingBubbleConsumed}
        incomingEvents={props.incomingEvents}
        onIncomingEventConsumed={props.onIncomingEventConsumed}
        groupName={
          props.shownGroupNames.length > 0
            ? `${group.name} · ${props.shownGroupNames.join(' · ')}`
            : group.name
        }
        quit={props.quit}
        guideMode={props.guideMode}
        guideSignal={props.guideSignal}
      />
    </section>
  );
}
