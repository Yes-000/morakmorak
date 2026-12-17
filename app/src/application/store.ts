import {
  AppState,
  CardPayload,
  Cell,
  InvitePayload,
  ShareMode,
  addFriendFromInvite,
  addReceivedCard,
  changeCell,
  completeOnboarding,
  declineInvite,
  foldEvening,
  grantStitchIfFirstReturn,
  initialState,
  normalizeState,
  openCard,
  receiveMorning,
  recordPlus,
  recordPostponed,
  recordUncounted,
  todayKey,
  undoPlus,
} from '../domain/model';

const KEY = 'morakmorak:v1';

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return initialState();
    const normalized = normalizeState(JSON.parse(raw));
    if (!normalized) return initialState();
    return receiveMorning(normalized, todayKey());
  } catch {
    return initialState();
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 저장 실패 시에도 화면은 계속 동작한다.
  }
}

export type Action =
  | { type: 'plus' }
  | { type: 'undoPlus' }
  | { type: 'postponed' }
  | { type: 'uncounted' }
  | { type: 'changeCell'; cell: Cell }
  | { type: 'startCraving' }
  | { type: 'fold'; tomorrowCell: Cell; line: string | null }
  | { type: 'toggleSwirl' }
  | { type: 'toggleHide' }
  | { type: 'completeOnboarding'; cell: Cell }
  | { type: 'setProfile'; name: string; cushionColor: string }
  | { type: 'addFriend'; payload: InvitePayload }
  | { type: 'declineInvite' }
  | { type: 'setShareMode'; mode: ShareMode }
  | { type: 'toggleActivityShare' }
  | { type: 'addCard'; payload: CardPayload }
  | { type: 'openCard'; cardId: string }
  | { type: 'replaceState'; state: AppState }
  | { type: 'reset' };

export interface ReduceResult {
  state: AppState;
  stitchGranted: boolean;
}

export function reduce(state: AppState, action: Action, date = todayKey()): ReduceResult {
  switch (action.type) {
    case 'plus':
      return { state: recordPlus(state, date), stitchGranted: false };
    case 'undoPlus':
      return { state: undoPlus(state, date), stitchGranted: false };
    case 'postponed':
      return { state: recordPostponed(state, date), stitchGranted: false };
    case 'uncounted':
      return { state: recordUncounted(state, date), stitchGranted: false };
    case 'changeCell':
      return { state: changeCell(state, action.cell), stitchGranted: false };
    case 'startCraving': {
      const r = grantStitchIfFirstReturn(state, date);
      return { state: r.state, stitchGranted: r.granted };
    }
    case 'fold': {
      const r = foldEvening(state, date, action.tomorrowCell, action.line);
      return { state: r.state, stitchGranted: r.granted };
    }
    case 'toggleSwirl':
      return {
        state: { ...state, settings: { ...state.settings, swirl: !state.settings.swirl } },
        stitchGranted: false,
      };
    case 'toggleHide':
      return {
        state: { ...state, settings: { ...state.settings, hide: !state.settings.hide } },
        stitchGranted: false,
      };
    case 'completeOnboarding':
      return { state: completeOnboarding(state, action.cell), stitchGranted: false };
    case 'setProfile':
      return {
        state: { ...state, profile: { name: action.name, cushionColor: action.cushionColor } },
        stitchGranted: false,
      };
    case 'addFriend': {
      const next = addFriendFromInvite(state, action.payload, date).state;
      return {
        state: {
          ...next,
          countModes: {
            ...next.countModes,
            [action.payload.id]:
              next.countModes?.[action.payload.id] ?? state.settings.shareMode,
          },
        },
        stitchGranted: false,
      };
    }
    case 'declineInvite':
      return { state: declineInvite(state, date), stitchGranted: false };
    case 'setShareMode':
      // 전역 모드를 바꾸면 친구별 모드(데스크톱 보존분)도 함께 맞춘다.
      return {
        state: {
          ...state,
          settings: { ...state.settings, shareMode: action.mode },
          countModes: Object.fromEntries(state.friends.map((f) => [f.id, action.mode])),
        },
        stitchGranted: false,
      };
    case 'toggleActivityShare':
      return {
        state: {
          ...state,
          settings: { ...state.settings, activityShare: !state.settings.activityShare },
        },
        stitchGranted: false,
      };
    case 'addCard':
      return { state: addReceivedCard(state, action.payload).state, stitchGranted: false };
    case 'openCard':
      return { state: openCard(state, action.cardId, date), stitchGranted: false };
    case 'replaceState':
      return { state: action.state, stitchGranted: false };
    case 'reset':
      return { state: initialState(), stitchGranted: false };
  }
}
