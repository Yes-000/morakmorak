import {
  AppState,
  InvitePayload,
  QuitMode,
  addFriendFromInvite,
  clearRecords,
  completeOnboarding,
  demoSeedState,
  initialState,
  normalizeState,
  recordMinus,
  recordPlus,
  setMode,
  setQuitCampaign,
  todayKey,
} from '../domain/model';

export const STATE_KEY = 'morakmorak:v1';
const KEY = STATE_KEY;

/**
 * 심사 데모 모드(?demo=1 또는 #demo): 데모 시계 15:00 고정 seed로 시작하고
 * 실제 기록(localStorage)을 읽지도 쓰지도 않는다. 새로고침하면
 * seed로 돌아간다.
 */
export function isDemoMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1') return true;
    return /(^|[#&])demo(=1)?(&|$)/.test(window.location.hash);
  } catch {
    return false;
  }
}

export function serializeState(state: AppState): string {
  return JSON.stringify(state);
}

/** 저장 문자열을 상태로 읽는다. 깨졌으면 null(호출 쪽이 기존 상태를 유지). */
export function parseStoredState(raw: string | null): AppState | null {
  if (!raw) return null;
  try {
    return normalizeState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * 멀티탭 storage 이벤트를 적용할지 판정한다. 같은 키의 새 값이 있고,
 * 내가 방금 저장/적용한 값과 다를 때만 적용한다(자기 저장의 메아리와
 * 무한 핑퐁 방지). 데모 모드에서는 실제 기록을 건드리지 않는다.
 */
export function shouldApplyStorageEvent(input: {
  key: string | null;
  newValue: string | null;
  lastSerialized: string | null;
  demo: boolean;
}): boolean {
  if (input.demo) return false;
  if (input.key !== STATE_KEY) return false;
  if (!input.newValue) return false;
  return input.newValue !== input.lastSerialized;
}

export function loadState(): AppState {
  if (isDemoMode()) return demoSeedState();
  try {
    return parseStoredState(localStorage.getItem(KEY)) ?? initialState();
  } catch {
    return initialState();
  }
}

export function saveState(state: AppState): void {
  if (isDemoMode()) return; // 데모 기록은 실제 기록을 덮지 않는다
  try {
    localStorage.setItem(KEY, serializeState(state));
  } catch {
    // 저장 실패 시에도 화면은 계속 동작한다.
  }
}

export type Action =
  | { type: 'plus'; nowMs?: number }
  | { type: 'minus'; nowMs?: number }
  | { type: 'toggleSwirl' }
  | { type: 'setHide'; hide: boolean }
  | { type: 'completeOnboarding'; mode: QuitMode }
  | { type: 'setMode'; mode: QuitMode }
  | { type: 'setQuitCampaign'; on: boolean }
  | { type: 'setProfile'; name: string; cushionColor: string }
  | { type: 'addFriend'; payload: InvitePayload }
  | { type: 'toggleActivityShare' }
  | { type: 'setActivityShare'; share: boolean }
  | { type: 'toggleActivityDetailShare' }
  | { type: 'setActivityDetailShare'; share: boolean }
  | { type: 'toggleShareCount' }
  | { type: 'togglePacemaker' }
  | { type: 'togglePacemakerNameplate' }
  | { type: 'togglePacemakerInHide' }
  | { type: 'clearRecords' }
  | { type: 'replaceState'; state: AppState }
  | { type: 'reset' };

export function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'plus':
      return recordPlus(state, action.nowMs ?? Date.now());
    case 'minus':
      return recordMinus(state, action.nowMs ?? Date.now());
    case 'toggleSwirl':
      return { ...state, settings: { ...state.settings, swirl: !state.settings.swirl } };
    case 'setHide':
      return { ...state, settings: { ...state.settings, hide: action.hide } };
    case 'completeOnboarding':
      return completeOnboarding(state, action.mode);
    case 'setMode':
      return setMode(state, action.mode);
    case 'setQuitCampaign':
      return setQuitCampaign(state, action.on);
    case 'setProfile':
      return {
        ...state,
        profile: { name: action.name, cushionColor: action.cushionColor },
      };
    case 'addFriend':
      return addFriendFromInvite(state, action.payload, todayKey()).state;
    case 'toggleActivityShare':
      return {
        ...state,
        settings: {
          ...state.settings,
          activityShare: !state.settings.activityShare,
        },
      };
    case 'setActivityShare':
      // 로그인 시 서버 원본(다른 기기 자동 감지 포함)을 로컬 토글에 맞춘다.
      return state.settings.activityShare === action.share
        ? state
        : {
            ...state,
            settings: { ...state.settings, activityShare: action.share },
          };
    case 'toggleActivityDetailShare':
      // 눈 토글: 세부(곡명·영상 제목)만 보이고/숨긴다. 상위는 그대로다.
      return {
        ...state,
        settings: {
          ...state.settings,
          activityDetailShare: !state.settings.activityDetailShare,
        },
      };
    case 'setActivityDetailShare':
      return state.settings.activityDetailShare === action.share
        ? state
        : {
            ...state,
            settings: { ...state.settings, activityDetailShare: action.share },
          };
    case 'toggleShareCount':
      return {
        ...state,
        settings: { ...state.settings, shareCount: !state.settings.shareCount },
      };
    case 'togglePacemaker':
      return {
        ...state,
        settings: { ...state.settings, pacemaker: !state.settings.pacemaker },
      };
    case 'togglePacemakerNameplate':
      return {
        ...state,
        settings: {
          ...state.settings,
          pacemakerNameplate: !state.settings.pacemakerNameplate,
        },
      };
    case 'togglePacemakerInHide':
      return {
        ...state,
        settings: {
          ...state.settings,
          pacemakerInHide: !state.settings.pacemakerInHide,
        },
      };
    case 'clearRecords':
      return clearRecords(state);
    case 'replaceState':
      return action.state;
    case 'reset':
      return initialState();
  }
}
