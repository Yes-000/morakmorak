import {
  AppState,
  Cell,
  changeCell,
  foldEvening,
  grantStitchIfFirstReturn,
  initialState,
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
    const parsed = JSON.parse(raw) as AppState;
    const base = initialState();
    return receiveMorning(
      { ...base, ...parsed, settings: { ...base.settings, ...parsed.settings } },
      todayKey(),
    );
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
    case 'reset':
      return { state: initialState(), stitchGranted: false };
  }
}
