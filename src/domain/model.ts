// 모락모락 레이어 1 도메인 모델.
// 기획 기준: MASTER_PLAN 솔로 루프 — 오늘의 한 칸, 한 땀(돌아온 것에 보상),
// 저녁 맡기기/아침 받기. 초대·봉인·도크·자동 감지는 수요 증거 후로 미룬다.

export interface Cell {
  trigger: string;
  action: string;
}

export interface DayRecord {
  date: string; // YYYY-MM-DD (로컬)
  count: number | null; // null = 아직 기록 없음 (0개비와 다르다)
  postponed: number; // 미뤘어요 횟수 — 항상 개수보다 먼저 보여준다
  uncounted: number; // 세지 않을래(쉼표 기록) — 개수 집계에서 제외
  stitchGranted: boolean; // 오늘 한 땀을 받았는지
  folded: boolean; // 저녁 접기 완료
}

export interface Settings {
  swirl: boolean; // 머리 위 김 한 줄 표시 (기본 켜짐)
  hide: boolean; // 가림 모드
}

export interface AppState {
  cell: Cell; // 오늘의 한 칸
  tomorrowCell: Cell | null;
  entrustedLine: string | null; // 어제 맡긴 한 줄 (오늘 아침 받는 것)
  pendingLine: string | null; // 오늘 저녁 맡긴 한 줄 (내일 아침 받는 것)
  days: Record<string, DayRecord>;
  totalStitches: number;
  settings: Settings;
}

export const DEFAULT_CELL: Cell = {
  trigger: '점심 후 한 개비',
  action: '물 먼저 마시고 3분 앉아 있기',
};

export const CELL_PRESETS: Cell[] = [
  DEFAULT_CELL,
  { trigger: '출근길 첫 한 개비', action: '물 한 모금 마시고 3분 걷기' },
  { trigger: '커피와 함께 피우는 한 개비', action: '커피만 먼저 마시고 3분 앉아 있기' },
  { trigger: '퇴근 후 한 개비', action: '샤워 먼저 하고 3분 앉아 있기' },
];

export const ENTRUST_PRESETS = [
  '오늘도 한 칸이면 돼요.',
  '흔들리면 3분만 앉아 있어요.',
  '피워도 괜찮아요. 돌아오기만 해요.',
] as const;

export function cellSentence(cell: Cell): string {
  return `${cell.trigger}, ${cell.action}로 했어요.`;
}

export function emptyDay(date: string): DayRecord {
  return { date, count: null, postponed: 0, uncounted: 0, stitchGranted: false, folded: false };
}

export function initialState(): AppState {
  return {
    cell: DEFAULT_CELL,
    tomorrowCell: null,
    entrustedLine: null,
    pendingLine: null,
    days: {},
    totalStitches: 0,
    settings: { swirl: true, hide: false },
  };
}

export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function withDay(state: AppState, date: string, patch: Partial<DayRecord>): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return { ...state, days: { ...state.days, [date]: { ...day, ...patch } } };
}

/**
 * 하루 첫 돌아옴에 한 땀을 지급한다 (하루 최대 1개, 피워도 회수 없음).
 * 자리 지키기 시작 또는 저녁 접기 완료 중 먼저 일어난 쪽에서 지급된다.
 */
export function grantStitchIfFirstReturn(
  state: AppState,
  date: string,
): { state: AppState; granted: boolean } {
  const day = state.days[date] ?? emptyDay(date);
  if (day.stitchGranted) return { state, granted: false };
  const next = withDay(state, date, { stitchGranted: true });
  return { state: { ...next, totalStitches: state.totalStitches + 1 }, granted: true };
}

/** +1 기록. 배경 숫자만 갱신한다. 소용돌이·활동 표시는 바뀌지 않는다. */
export function recordPlus(state: AppState, date: string): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { count: (day.count ?? 0) + 1 });
}

export function undoPlus(state: AppState, date: string): AppState {
  const day = state.days[date];
  if (!day || day.count === null || day.count <= 0) return state;
  return withDay(state, date, { count: day.count - 1 });
}

/** 미뤘어요. 세는 대상을 흡연에서 저항으로 옮긴다. */
export function recordPostponed(state: AppState, date: string): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { postponed: day.postponed + 1 });
}

/** 이건 세지 않을래. 쉼표 기록으로 남기되 개수 집계에서는 제외한다. */
export function recordUncounted(state: AppState, date: string): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { uncounted: day.uncounted + 1 });
}

export function changeCell(state: AppState, cell: Cell): AppState {
  return { ...state, cell };
}

/**
 * 저녁 접기: 오늘을 사실만으로 접고, 내일 한 칸과 내일의 나에게 한 줄을 맡긴다.
 * 한 줄을 건너뛰면 어제 문장을 이월한다(빈손인 아침 없음).
 * 오늘 첫 돌아옴이면 한 땀을 지급한다.
 */
export function foldEvening(
  state: AppState,
  date: string,
  tomorrowCell: Cell,
  line: string | null,
): { state: AppState; granted: boolean } {
  const { state: grantedState, granted } = grantStitchIfFirstReturn(state, date);
  const folded = withDay(grantedState, date, { folded: true });
  return {
    state: {
      ...folded,
      tomorrowCell,
      pendingLine: line ?? state.entrustedLine ?? ENTRUST_PRESETS[0],
    },
    granted,
  };
}

/**
 * 아침 받기: 날짜가 바뀌었으면 어제 맡긴 한 줄과 내일 한 칸을 오늘로 가져온다.
 * 아침은 의무가 아니라 수신이다 — 완료 표시나 카운트를 붙이지 않는다.
 */
export function receiveMorning(state: AppState, date: string): AppState {
  const lastDate = Object.keys(state.days).sort().at(-1);
  if (!lastDate || lastDate >= date) return state;
  if (!state.pendingLine && !state.tomorrowCell) return state;
  return {
    ...state,
    entrustedLine: state.pendingLine ?? state.entrustedLine,
    pendingLine: null,
    cell: state.tomorrowCell ?? state.cell,
    tomorrowCell: null,
  };
}
