// UnM 도메인 모델.
// 기본은 친구·회사 동료·연인·가족 캐릭터 메신저다. 감연은 선택 기능인
// "감연 캠페인"으로, 설정에서 켰을 때만 +1(피웠을 때)/-1(잘못 누른 수정)
// 카운터와 "요즘의 나" 페이스메이커(최근 14일 기록일의 같은 시각 누적
// 중앙값과 오늘 개수의 차이가 무대 위 앞뒤 거리)가 나타난다.
// 한 칸·한 땀·흔들려·미뤘어요·세지 않을래·저녁 접기·봉인 카드는
// 폐기되어 이 파일에 없다.
//
// 저장 항목(로컬 전용): 날짜별 +1 시각 목록, 모드, 공유·페이스메이커 토글.
// 개수는 시각 목록에서 파생한다. 기록이 없는 날은 days에 항목 자체가 없고
// (미기록 "—"), 기록된 0개비는 times가 빈 배열인 항목으로 구분한다.

export type QuitMode = 'reduce' | 'quit' | 'messenger';

export interface DayRecord {
  date: string; // YYYY-MM-DD (로컬)
  /** 그날 +1을 누른 시각(ms epoch) 목록. 빈 배열 = 기록된 0개비. */
  times: number[];
  /**
   * 구버전(개수만 저장하던 시절)에서 옮겨온 개수. 시각을 모르므로
   * 개수·막대·평균에는 들어가지만 페이스 기준과 발자국에는 들어가지 않는다.
   */
  legacyCount?: number;
  updatedAt: number; // 마지막 수정 시각(ms) — 가져오기 병합 기준
}

export interface Settings {
  swirl: boolean; // 머리 위 김 한 줄 표시 (기본 켜짐, 페이스메이커는 항상 없음)
  hide: boolean; // 가림 모드: 개수 행·발자국·칩 숨김, 페이스메이커 기본 숨김
  activityShare: boolean; // 상위 활동 공유 (기본 켜짐)
  activityShareDefaultV2: boolean;
  activityDetailShare: boolean; // 세부 활동 보이기 눈 토글 (기본 켜짐=눈 뜸)
  /** 세부 기본값 켜짐 마이그레이션 완료 표시. 없으면 옛 기본(숨김)에서 한 번 켜짐으로 옮긴다. */
  activityDetailDefaultV2: boolean;
  /**
   * 감연 캠페인 온/오프. 기본 OFF(신규). 켰을 때만 카운터·페이스메이커·
   * 기록 탭 감연 요소가 보인다. 꺼도 기록은 그대로 보존된다.
   * 마이그레이션: 이 필드가 없는 기존 저장은 mode로 판정한다
   * (reduce/quit=켜짐 유지, messenger=꺼짐).
   */
  quitCampaign: boolean;
  /** 캠페인을 켰을 때의 방식 선호(줄이는 연습/끊는 중). 꺼져 있어도 기억한다. */
  mode: QuitMode;
  shareCount: boolean; // 친구에게 오늘 개수 보이기 (기본 OFF)
  pacemaker: boolean; // 요즘의 나 표시 (기본 ON, 감연/금연에서만 의미 있음)
  pacemakerNameplate: boolean; // 요즘의 나 이름표 표시 (기본 ON)
  pacemakerInHide: boolean; // 가림 모드에서도 페이스메이커 보이기 (기본 OFF)
}

export interface Profile {
  name: string;
  cushionColor: string;
}

export interface Friend {
  id: string;
  name: string;
  cushionColor: string;
  message: string | null;
  addedAt: string; // YYYY-MM-DD
}

export interface AppState {
  days: Record<string, DayRecord>;
  settings: Settings;
  onboardingDone: boolean;
  profile: Profile;
  friends: Friend[]; // 초대 링크로 등록한 실제 친구 (주민과 분리)
}

export const CUSHION_COLORS = [
  { id: 'cream', label: '크림', color: '#F3E5C8' },
  { id: 'sage', label: '연두', color: '#E4EBE2' },
  { id: 'sky', label: '하늘', color: '#DCE7EF' },
] as const;

/** 초대 메시지 프리셋. 개수는 어떤 경로로도 실리지 않는다. */
export const INVITE_MESSAGE_PRESETS = [
  '옆자리에서 가끔 응원만 해줄래? 가입도 답장도 안 해도 돼.',
  '캐릭터 메신저 같이 켜둘래? 화면 가장자리에서 가끔 얘기해요.',
] as const;

export const MODE_LABEL: Record<QuitMode, string> = {
  reduce: '줄이는 연습 중이에요',
  quit: '끊는 중이에요',
  messenger: '캐릭터 메신저',
};

/** 지금 실제로 보이는 모드. 캠페인이 꺼져 있으면 메신저다. */
export function effectiveMode(settings: Settings): QuitMode {
  if (!settings.quitCampaign) return 'messenger';
  return settings.mode === 'messenger' ? 'reduce' : settings.mode;
}

export function initialState(): AppState {
  return {
    days: {},
    settings: {
      swirl: true,
      hide: false,
      activityShare: true,
      activityShareDefaultV2: true,
      activityDetailShare: true,
      activityDetailDefaultV2: true,
      quitCampaign: false, // 신규 기본 OFF — 메신저가 기본이다
      mode: 'reduce',
      shareCount: false,
      pacemaker: true,
      pacemakerNameplate: true,
      pacemakerInHide: false,
    },
    onboardingDone: false,
    profile: { name: '', cushionColor: CUSHION_COLORS[0].color },
    friends: [],
  };
}

export function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** YYYY-MM-DD에 일수를 더한다 (로컬 날짜 기준, DST 안전하게 정오로 계산). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  dt.setDate(dt.getDate() + days);
  return todayKey(dt);
}

/** b - a 일수. */
export function daysBetween(a: string, b: string): number {
  const parse = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12).getTime();
  };
  return Math.round((parse(b) - parse(a)) / 86_400_000);
}

/** 주말(토·일)인지. 평일/주말 페이스 분리용. */
export function isWeekend(date: string): boolean {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d, 12).getDay();
  return day === 0 || day === 6;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
export function weekdayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(y, m - 1, d, 12).getDay()];
}

// ---------------------------------------------------------------- 카운터
// 규칙(QUIT_PLAN §5.5): -1 하한 0, 오늘만 수정, -1은 가장 최근 +1 시각
// 삭제, 소급 입력 없음, 로컬 자정 리셋, 미기록과 0 구분, 상한 없음.
// 연타 방지(0.8초)는 UI가 pressGate로 막는다. 길게 눌러도 연속 증가 없음.

export const PRESS_COOLDOWN_MS = 800;

/** 같은 버튼을 누른 뒤 0.8초 안에는 다시 누를 수 없다. */
export function pressGate(lastPressAt: number, now: number): boolean {
  return now - lastPressAt >= PRESS_COOLDOWN_MS;
}

/** 그날 개수. 기록이 없으면 null(미기록), 기록된 0이면 0. */
export function countOfDay(state: AppState, date: string): number | null {
  const rec = state.days[date];
  if (!rec) return null;
  return rec.times.length + (rec.legacyCount ?? 0);
}

export function todayCount(state: AppState, now = new Date()): number | null {
  return countOfDay(state, todayKey(now));
}

/** +1. 지금 시각으로만 찍힌다(소급 없음). 자정이 지나면 새 날짜에 쌓인다. */
export function recordPlus(state: AppState, nowMs = Date.now()): AppState {
  const date = todayKey(new Date(nowMs));
  const rec = state.days[date] ?? { date, times: [], updatedAt: 0 };
  return {
    ...state,
    days: {
      ...state.days,
      [date]: { ...rec, times: [...rec.times, nowMs], updatedAt: nowMs },
    },
  };
}

/**
 * -1. 잘못 누른 개수 수정용. 오늘 것만, 0 아래로는 내려가지 않고,
 * 가장 최근 +1 시각이 함께 지워진다. 미기록인 오늘은 그대로 미기록이다.
 */
export function recordMinus(state: AppState, nowMs = Date.now()): AppState {
  const date = todayKey(new Date(nowMs));
  const rec = state.days[date];
  if (!rec) return state;
  if (rec.times.length > 0) {
    return {
      ...state,
      days: {
        ...state.days,
        [date]: { ...rec, times: rec.times.slice(0, -1), updatedAt: nowMs },
      },
    };
  }
  if ((rec.legacyCount ?? 0) > 0) {
    return {
      ...state,
      days: {
        ...state.days,
        [date]: { ...rec, legacyCount: (rec.legacyCount ?? 0) - 1, updatedAt: nowMs },
      },
    };
  }
  return state; // 기록된 0에서 -1은 무반응
}

/** 오늘 +1 시각 목록(발자국용). 미기록이면 빈 배열. */
export function todayTimes(state: AppState, now = new Date()): number[] {
  return state.days[todayKey(now)]?.times ?? [];
}

/** 마지막 개비로부터 지난 시간(ms). 오늘 기록이 없으면 null. */
export function sinceLastMs(state: AppState, nowMs = Date.now()): number | null {
  const times = todayTimes(state, new Date(nowMs));
  if (times.length === 0) return null;
  return Math.max(0, nowMs - times[times.length - 1]);
}

/** "1시간 20분" / "20분" / "방금" 표기. */
export function formatSince(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '방금';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

// ---------------------------------------------------------------- 페이스
// 기준 곡선: 최근 14일(오늘 제외) 기록일들의 "같은 시각까지의 누적 개수".
// 평일/주말 하드 스위치는 없앴다(PLAN_ADDITIONS 1-3): 같은 종류 표본
// 수로 가중한 블렌딩(blendBaseline)으로, 같은 종류가 3일째 되는 날에도
// 기준이 점프하지 않는다. 기록일 3일 미만이면
// 기준이 없고 요즘의 나는 무대에 등장하지 않는다(기록 3일 쌓이면 등장).
// 미기록일 제외, 기록된 0 포함. 기준 0이면 옆에서 졸고, 7일 이어지면 퇴장.

export type PaceStatus = 'insufficient' | 'active' | 'retired';

/**
 * 요즘의 나 자세(PLAN_ADDITIONS 1-2). diff = 기준 - 오늘.
 * - 'ahead': diff >= 1, 내 앞에서 걷는다(기존 거리 규칙).
 * - 'beside': -1 < diff < 1, 나란히 걷는다.
 * - 'sit': diff <= -1(내가 앞섬), 옆에서 앉아 쉰다. 뒤로 물러나거나
 *   색·표정이 바뀌지 않는다.
 */
export type PacePosture = 'ahead' | 'beside' | 'sit';

/** 자세 경계 히스테리시스 폭. 경계 근처에서 앉았다 일어났다 하지 않는다. */
export const PACE_POSTURE_HYSTERESIS = 0.25;

/**
 * 자세 판정. prev를 주면 경계에 0.25 히스테리시스를 적용한다:
 * 앉기는 diff <= -1에서 들어가고 diff > -0.75에서야 풀리며,
 * 앞서 걷기는 diff >= 1에서 들어가고 diff < 0.75에서야 풀린다.
 */
export function pacePosture(diff: number, prev?: PacePosture | null): PacePosture {
  const h = PACE_POSTURE_HYSTERESIS;
  if (prev === 'sit' && diff <= -1 + h) return 'sit';
  if (prev === 'ahead' && diff >= 1 - h) return 'ahead';
  if (diff <= -1) return 'sit';
  if (diff >= 1) return 'ahead';
  return 'beside';
}

/** 기준 범위 표기(사분위 기반). 거짓 정밀도를 피하려고 범위로만 말한다. */
export interface PaceRange {
  low: number;
  high: number;
}

export interface Pace {
  status: PaceStatus;
  /** 요즘 이쯤 기준 개수(블렌딩값, 소수 가능). 미등장/퇴장이면 null. */
  baseline: number | null;
  /** 기준의 범위 표기. baseline이 null이면 null. */
  range: PaceRange | null;
  /** 최근 14일 중 페이스 계산에 쓸 수 있는 기록일 수. */
  recordedDays: number;
  /** 블렌딩에 쓴 날 수(기록일 전부). */
  usedDays: number;
  /** 오늘 개수(미기록이면 0으로 본다). */
  todayCount: number;
  /**
   * 진행 방향 앞 거리(캐릭터 너비 단위). 개수 차가 양수일 때만 그만큼
   * 앞(1개비 = 너비 1, 상한 4너비)이고, 동률·앞섬이면 0이다.
   * placement.aheadWidths와 같다.
   */
  gapWidths: number;
  /** 기준이 0이라 옆에 앉아 조는 상태. */
  dozing: boolean;
  /** 자세(앉기/나란히/앞서 걷기). 기준이 없으면 'sit'(무대 미등장). */
  posture: PacePosture;
  /** 무대 배치: 앞 거리와 안쪽 옆 거리(너비 단위). pacePlacement 참조. */
  placement: PacePlacement;
}

export interface PacePlacement {
  /** 진행 방향 앞 거리(너비 단위). 차이>0일 때만 양수, 상한 4. */
  aheadWidths: number;
  /**
   * 화면 안쪽 옆 거리(너비 단위). 동률·앞섬이면 1(완전히 옆),
   * 차이 0.5면 sqrt(1-0.5²)만큼 비켜 몸통 겹침을 피하고,
   * 차이 1 이상이면 0(같은 줄에서 앞)이다.
   */
  sideWidths: number;
}

/**
 * 거리 매핑(3플랫폼 통일): 동률·앞섬 = 옆(side 1, 앞 0),
 * 차이>0일 때만 진행 방향으로 차이만큼 앞(1개비=1너비, 상한 4).
 * 차이 0~1 구간은 원호를 따라 옆에서 앞으로 옮겨 가므로 앞 거리는
 * 단조 증가하고, 중심 거리가 1너비 아래로 줄지 않아 몸통이 겹치지 않는다.
 */
export function pacePlacement(baseline: number, today: number | null): PacePlacement {
  const diff = baseline - (today ?? 0);
  if (diff <= 0) return { aheadWidths: 0, sideWidths: 1 };
  return {
    aheadWidths: Math.min(PACE_MAX_GAP_WIDTHS, diff),
    sideWidths: diff >= 1 ? 0 : Math.sqrt(Math.max(0, 1 - diff * diff)),
  };
}

export const PACE_WINDOW_DAYS = 14;
export const PACE_MIN_DAYS = 3;
export const PACE_MAX_GAP_WIDTHS = 4;
export const PACE_RETIRE_ZERO_DAYS = 7;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 선형 보간 분위수(q=0..1). */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * 기준 범위: 기록일 누적값 분포의 1·3사분위를 정수 범위로 넓히고,
 * 기준 ±1의 최소 폭을 보장한다(예: 기준 5 → 4~6). 하한은 0 아래로
 * 내려가지 않는다.
 */
export function paceRange(baseline: number, cumulativeValues: number[]): PaceRange {
  const q1 = cumulativeValues.length ? quantile(cumulativeValues, 0.25) : baseline;
  const q3 = cumulativeValues.length ? quantile(cumulativeValues, 0.75) : baseline;
  const low = Math.max(0, Math.floor(Math.min(q1, baseline - 1)));
  let high = Math.ceil(Math.max(q3, baseline + 1));
  if (high - low < 1) high = low + 1;
  return { low, high };
}

/**
 * 평일/주말 표본 수 가중 블렌딩. 같은 종류(오늘과 같은 평일/주말) 표본이
 * 쌓일수록 그쪽 중앙값의 비중이 커진다: alpha = n_same / (n_same + 1).
 * 표본 1일이면 절반, 3일이면 3/4, 9일이면 9/10을 같은 종류에서 가져온다.
 * 하드 스위치가 없어 같은 종류가 3일째 되는 날에도 기준이 점프하지 않고,
 * 다른 종류 표본이 많다는 이유만으로 오늘 종류의 패턴이 묻히지 않는다.
 * 한쪽 표본이 없으면 있는 쪽 중앙값 그대로다.
 */
export function blendBaseline(sameKind: number[], otherKind: number[]): number {
  if (sameKind.length === 0) return median(otherKind);
  if (otherKind.length === 0) return median(sameKind);
  const alpha = sameKind.length / (sameKind.length + 1);
  return alpha * median(sameKind) + (1 - alpha) * median(otherKind);
}

/** 자정부터 지난 ms. 같은 시각 누적 비교용. */
function msOfDay(d: Date): number {
  return (
    ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 +
    d.getMilliseconds()
  );
}

/**
 * 페이스 계산에 쓸 수 있는 날인가.
 * 기록이 있고, 시각을 모르는 구버전 개수(legacyCount)가 섞이지 않은 날만.
 * 기록된 0개비(times 빈 배열)는 포함한다.
 */
function paceEligible(rec: DayRecord | undefined): rec is DayRecord {
  return !!rec && !(rec.legacyCount && rec.legacyCount > 0);
}

/** 특정 날짜·시각 기준(블렌딩). 기록일 부족이면 baseline null. */
function baselineAt(
  days: Record<string, DayRecord>,
  date: string,
  atMsOfDay: number,
): {
  baseline: number | null;
  range: PaceRange | null;
  recordedDays: number;
  usedDays: number;
} {
  const eligible: { date: string; cumulative: number }[] = [];
  for (let i = 1; i <= PACE_WINDOW_DAYS; i++) {
    const d = addDays(date, -i);
    const rec = days[d];
    if (!paceEligible(rec)) continue;
    const cumulative = rec.times.filter((t) => msOfDay(new Date(t)) <= atMsOfDay).length;
    eligible.push({ date: d, cumulative });
  }
  if (eligible.length < PACE_MIN_DAYS) {
    return { baseline: null, range: null, recordedDays: eligible.length, usedDays: 0 };
  }
  const weekend = isWeekend(date);
  const sameKind = eligible.filter((e) => isWeekend(e.date) === weekend).map((e) => e.cumulative);
  const otherKind = eligible.filter((e) => isWeekend(e.date) !== weekend).map((e) => e.cumulative);
  const baseline = blendBaseline(sameKind, otherKind);
  return {
    baseline,
    range: paceRange(baseline, eligible.map((e) => e.cumulative)),
    recordedDays: eligible.length,
    usedDays: eligible.length,
  };
}

/**
 * 지금 시각의 페이스. prevPosture를 넘기면 자세 경계 히스테리시스가
 * 적용된다(호출 쪽이 직전 자세를 보관한다).
 */
export function computePace(
  state: AppState,
  now = new Date(),
  prevPosture?: PacePosture | null,
): Pace {
  const today = todayKey(now);
  const count = countOfDay(state, today) ?? 0;
  const at = msOfDay(now);
  const { baseline, range, recordedDays, usedDays } = baselineAt(state.days, today, at);
  if (baseline === null) {
    return {
      status: 'insufficient',
      baseline: null,
      range: null,
      recordedDays,
      usedDays,
      todayCount: count,
      gapWidths: 0,
      dozing: false,
      posture: 'sit',
      placement: { aheadWidths: 0, sideWidths: 1 },
    };
  }
  // 졸기·퇴장 판정(QUIT_PLAN §2.4): 기준이 0이면 옆에 앉아 졸고,
  // 그 상태가 오늘 포함 7일 이어지면 조용히 퇴장한다.
  if (baseline === 0) {
    let zeroStreak = true;
    for (let i = 1; i < PACE_RETIRE_ZERO_DAYS; i++) {
      const past = baselineAt(state.days, addDays(today, -i), at);
      if (past.baseline !== 0) {
        zeroStreak = false;
        break;
      }
    }
    if (zeroStreak) {
      return {
        status: 'retired',
        baseline: null,
        range: null,
        recordedDays,
        usedDays,
        todayCount: count,
        gapWidths: 0,
        dozing: false,
        posture: 'sit',
        placement: { aheadWidths: 0, sideWidths: 1 },
      };
    }
  }
  const placement = pacePlacement(baseline, count);
  return {
    status: 'active',
    baseline,
    range,
    recordedDays,
    usedDays,
    todayCount: count,
    gapWidths: placement.aheadWidths,
    dozing: baseline === 0,
    posture: baseline === 0 ? 'sit' : pacePosture(baseline - count, prevPosture),
    placement,
  };
}

/** 범위 표기 조각. 예: "4~6개비". */
function rangeText(pace: Pace): string {
  if (!pace.range) return `${Math.round(pace.baseline ?? 0)}개비`;
  return `${pace.range.low}~${pace.range.high}개비`;
}

/** 페이스 한 줄. 예: "오늘 3개비 · 요즘 이쯤 4~6개비". */
export function paceLine(state: AppState, now = new Date()): string {
  const pace = computePace(state, now);
  const today = countOfDay(state, todayKey(now));
  const todayText = today === null ? '오늘 —' : `오늘 ${today}개비`;
  if (pace.status === 'insufficient') {
    // 공백기(기록 3일 전)에도 주인공 예고로 읽히게 남은 기록일 수를 말한다
    // (PLAN_MAIN_FEEL I). 무대에는 아무것도 띄우지 않는다(윤곽 부활 금지).
    const remaining = Math.max(1, PACE_MIN_DAYS - pace.recordedDays);
    return `요즘의 나까지 기록 ${remaining}일`;
  }
  if (pace.status === 'retired' || pace.baseline === null) {
    return todayText;
  }
  return `${todayText} · 요즘 이쯤 ${rangeText(pace)}`;
}

/**
 * 페이스메이커 말풍선 한 줄. 예: "요즘 이쯤 4~6개비였어요 · 오늘 3개비".
 * 범위로만 말해 거짓 정밀도를 만들지 않는다.
 */
export function pacemakerBubble(state: AppState, now = new Date()): string {
  const pace = computePace(state, now);
  const today = countOfDay(state, todayKey(now));
  const todayText = today === null ? '오늘 아직 기록이 없어요' : `오늘 ${today}개비`;
  if (pace.baseline === null) return todayText;
  return `요즘 이쯤 ${rangeText(pace)}였어요 · ${todayText}`;
}

// ---------------------------------------------------------------- 그림자 발자국
// 시간 축 참조점(PLAN_ADDITIONS 1-1). 미니 패널 간격 줄에서 마지막 점
// 뒤 "요즘 간격"만큼 떨어진 곳에 흐릿한 발자국 하나를 찍는다.
// 숫자·카운트다운·문구·축하·실패 표시는 없다. 패널 안에서만 보인다.

/** 하루 안 간격 목록(ms). 자정을 넘는 간격은 세지 않는다. */
function dayIntervals(times: number[]): number[] {
  const sorted = [...times].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 1; i < sorted.length; i++) out.push(sorted[i] - sorted[i - 1]);
  return out;
}

/**
 * 요즘 간격(ms). 최근 14일 기록일(오늘 제외)의 일별 중앙 간격들의
 * 중앙값이다. 기록일이 3일 미만이면 오늘 간격이 2개 이상일 때만
 * 오늘 간격 중앙값으로 임시 표시한다. 재료가 없으면 null.
 */
export function shadowIntervalMs(state: AppState, now = new Date()): number | null {
  const today = todayKey(now);
  const dailyMedians: number[] = [];
  let recordedDays = 0;
  for (let i = 1; i <= PACE_WINDOW_DAYS; i++) {
    const rec = state.days[addDays(today, -i)];
    if (!paceEligible(rec)) continue;
    recordedDays += 1;
    const intervals = dayIntervals(rec.times);
    if (intervals.length > 0) dailyMedians.push(median(intervals));
  }
  if (recordedDays >= PACE_MIN_DAYS && dailyMedians.length > 0) {
    return median(dailyMedians);
  }
  if (recordedDays < PACE_MIN_DAYS) {
    const todayIntervals = dayIntervals(todayTimes(state, now));
    if (todayIntervals.length >= 2) return median(todayIntervals);
    return null;
  }
  // 기록일은 충분하지만 간격 재료가 없는 경우(하루 1개 이하)도 오늘로 임시.
  const todayIntervals = dayIntervals(todayTimes(state, now));
  return todayIntervals.length >= 2 ? median(todayIntervals) : null;
}

/** 그림자 발자국이 찍힐 시각(ms). 마지막 기록 + 요즘 간격. 없으면 null. */
export function shadowFootprintAt(state: AppState, now = new Date()): number | null {
  const times = todayTimes(state, now);
  if (times.length === 0) return null;
  const interval = shadowIntervalMs(state, now);
  if (interval === null) return null;
  return times[times.length - 1] + interval;
}

// ---------------------------------------------------------------- 기록 요약

export interface DaySummary {
  date: string;
  weekday: string;
  count: number | null; // null = 미기록
  times: number[];
}

/** 최근 n일(오늘 포함) 요약. 오래된 날 → 오늘. */
export function recentDays(state: AppState, today: string, n: number): DaySummary[] {
  const out: DaySummary[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    out.push({
      date,
      weekday: weekdayLabel(date),
      count: countOfDay(state, date),
      times: state.days[date]?.times ?? [],
    });
  }
  return out;
}

/**
 * 평소 평균(QUIT_PLAN §5.4, 3플랫폼 통일): 기록한 날만으로 낸 하루
 * 평균. 미기록일은 빼고, 진행 중인 오늘도 빼며(지난 기록일이 없으면
 * 오늘 기록으로 대신한다), 기간 상한은 두지 않는다. 기록이 전혀
 * 없으면 null.
 */
export function recordedAverage(state: AppState, today: string): number | null {
  const past = Object.keys(state.days)
    .filter((date) => date < today)
    .map((date) => countOfDay(state, date))
    .filter((c): c is number => c !== null);
  const todayCountValue = countOfDay(state, today);
  const pool = past.length > 0 ? past : todayCountValue !== null ? [todayCountValue] : [];
  if (pool.length === 0) return null;
  return pool.reduce((a, b) => a + b, 0) / pool.length;
}

// ---------------------------------------------------------------- 온보딩·모드

export function completeOnboarding(state: AppState, mode: QuitMode): AppState {
  return {
    ...state,
    onboardingDone: true,
    settings: {
      ...state.settings,
      // 메신저로 시작하면 캠페인은 꺼진 채로, 감연 방식을 골랐을 때만 켠다.
      quitCampaign: mode !== 'messenger',
      mode: mode === 'messenger' ? state.settings.mode : mode,
    },
  };
}

/** 캠페인 방식 선택. reduce/quit를 고르면 캠페인이 켜지고, messenger는 끈다. */
export function setMode(state: AppState, mode: QuitMode): AppState {
  return {
    ...state,
    settings: {
      ...state.settings,
      quitCampaign: mode !== 'messenger',
      mode: mode === 'messenger' ? state.settings.mode : mode,
    },
  };
}

/** 감연 캠페인 토글. 방식 선호와 기록은 그대로 남는다. */
export function setQuitCampaign(state: AppState, on: boolean): AppState {
  if (state.settings.quitCampaign === on) return state;
  return { ...state, settings: { ...state.settings, quitCampaign: on } };
}

/** 기록 전체 삭제. 모드·프로필·친구는 남는다(메신저 전환과 구분). */
export function clearRecords(state: AppState): AppState {
  return { ...state, days: {} };
}

// ---------------------------------------------------------------- 링크 페이로드

/** UTF-8 JSON을 URL 해시에 안전한 base64url 문자열로 인코딩한다. 암호화가 아니다. */
export function encodePayload(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePayload<T>(encoded: string): T | null {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

function base64UrlText(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function extractHashPayload(input: string, keys: string[]): string {
  const text = input.trim();
  for (const key of keys) {
    const marker = `${key}=`;
    const idx = text.indexOf(marker);
    if (idx >= 0) {
      const rest = text.slice(idx + marker.length);
      const end = rest.search(/[\s&#]/);
      return end >= 0 ? rest.slice(0, end) : rest;
    }
  }
  return text.replace(/^#/, '');
}

function makeId(prefix: string, now: number): string {
  return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------- 친구 초대
// 초대 링크는 그대로 둔다(이름·색·메시지만). 개수 공유는 기록 탭 토글
// 하나로 바뀌었고, 실친구 칩은 서버 이후에만 동작한다.

export interface InvitePayload {
  v: 1;
  kind: 'invite';
  id: string;
  name: string;
  cushionColor: string;
  message: string;
  expiresAt: number; // ms. 링크 만료 72시간
  msg: string; // 데스크톱 구형식 별칭
  exp: string;
}

export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

export function makeInvitePayload(
  state: AppState,
  message: string,
  now = Date.now(),
): InvitePayload {
  const expiresAt = now + INVITE_TTL_MS;
  return {
    v: 1,
    kind: 'invite',
    id: makeId('invite', now),
    name: state.profile.name.trim() || '옆자리 친구',
    cushionColor: state.profile.cushionColor,
    message,
    expiresAt,
    msg: message,
    exp: new Date(expiresAt).toISOString(),
  };
}

export function parseInvitePayload(input: string): InvitePayload | null {
  const p = decodePayload<Record<string, unknown>>(extractHashPayload(input, ['invite']));
  if (!p || typeof p !== 'object') return null;
  if (p.v !== undefined && p.v !== 1) return null;
  if (p.kind !== undefined && p.kind !== 'invite') return null;
  const name = typeof p.name === 'string' ? p.name.trim() : '';
  const message =
    typeof p.message === 'string' ? p.message : typeof p.msg === 'string' ? p.msg : null;
  const expiresAt =
    typeof p.expiresAt === 'number'
      ? p.expiresAt
      : typeof p.expiresAt === 'string'
        ? Date.parse(p.expiresAt)
        : typeof p.exp === 'string'
          ? Date.parse(p.exp)
          : typeof p.exp === 'number'
            ? p.exp
            : NaN;
  if (!name || message === null || !Number.isFinite(expiresAt)) return null;
  const exp = new Date(expiresAt).toISOString();
  return {
    v: 1,
    kind: 'invite',
    id:
      typeof p.id === 'string' && p.id
        ? p.id
        : `friend-${base64UrlText(`${name}|${exp}`).slice(0, 16)}`,
    name,
    cushionColor:
      typeof p.cushionColor === 'string' && p.cushionColor
        ? p.cushionColor
        : typeof p.color === 'string' && p.color
          ? p.color
          : CUSHION_COLORS[0].color,
    message,
    expiresAt,
    msg: message,
    exp,
  };
}

export function isInviteExpired(payload: InvitePayload, now = Date.now()): boolean {
  return now > payload.expiresAt;
}

export function addFriendFromInvite(
  state: AppState,
  payload: InvitePayload,
  date: string,
): { state: AppState; added: boolean } {
  if (state.friends.some((f) => f.id === payload.id)) return { state, added: false };
  const friend: Friend = {
    id: payload.id,
    name: payload.name,
    cushionColor: payload.cushionColor,
    message: payload.message || null,
    addedAt: date,
  };
  return { state: { ...state, friends: [...state.friends, friend] }, added: true };
}

// ---------------------------------------------------------------- 심사 데모 seed
// 심사 데모 모드(?demo=1/#demo) 전용 샘플 기록. 실제 기록을 건드리지 않는다.
// 데모 시계는 15:00으로 고정·표시되므로(PLAN_ADDITIONS 3-3), seed도
// 그날 15:00 기준으로 만든다 — 새벽에 열어도 같은 장면이 성립한다.
// 상태 변형 3종: 뒤처진 날(기준 5·오늘 3) / 나란한 날(기준 5·오늘 5) /
// 기록 3일 전(기록일 1일, 요즘의 나 미등장). 14일 재생은 기준이 6→5→4로
// 내려가며 페이스메이커가 가까워지는 래칫 장면이다.

export type DemoVariant = 'behind' | 'beside' | 'insufficient';

/** 데모 시계 고정 시각(15:00)의 Date. */
export function demoClock(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 15, 0, 0, 0);
}

function seedDay(date: string, hours: number[]): DayRecord {
  const [y, m, d] = date.split('-').map(Number);
  const times = hours
    .map((h) => new Date(y, m - 1, d, Math.floor(h), Math.round((h % 1) * 60)).getTime())
    .sort((a, b) => a - b);
  return { date, times, updatedAt: times[times.length - 1] ?? 0 };
}

/** 15시까지 count개가 쌓이는 시각 배치(8시~14.5시 고르게) + 저녁 extra개. */
function seedHours(countBy15: number, eveningExtra = 0): number[] {
  const hours: number[] = [];
  for (let k = 0; k < countBy15; k++) {
    hours.push(countBy15 === 1 ? 11 : 8 + (6.5 * k) / (countBy15 - 1));
  }
  for (let k = 0; k < eveningExtra; k++) hours.push(17 + k * 1.7);
  return hours;
}

export function demoSeedState(now = new Date(), variant: DemoVariant = 'behind'): AppState {
  const base = initialState();
  const at = demoClock(now);
  const today = todayKey(at);
  const days: Record<string, DayRecord> = {};

  if (variant === 'insufficient') {
    // 기록일 1일 + 오늘 2개: 요즘의 나는 아직 등장하지 않는다.
    days[addDays(today, -1)] = seedDay(addDays(today, -1), seedHours(4, 2));
    days[today] = seedDay(today, [9.5, 13]);
  } else {
    // 지난 7일 모두 15시까지 5개(하루 총 7~9개). 평일/주말 블렌딩 어느
    // 쪽으로 섞여도 기준 5, 범위는 4~6이 된다.
    const totals = [8, 7, 9, 8, 7, 8, 9];
    for (let i = 1; i <= 7; i++) {
      const date = addDays(today, -i);
      days[date] = seedDay(date, seedHours(5, totals[i - 1] - 5));
    }
    days[today] =
      variant === 'beside'
        ? seedDay(today, seedHours(5))
        : seedDay(today, [9, 11.5, 14]);
  }

  return {
    ...base,
    days,
    onboardingDone: true,
    profile: { name: '나', cushionColor: base.profile.cushionColor },
    settings: { ...base.settings, quitCampaign: true, mode: 'reduce' },
  };
}

/** 14일 재생 슬라이더의 하루치 장면. */
export interface DemoReplayFrame {
  /** 0..13 (재생 몇째 날인지, 0부터) */
  dayIndex: number;
  /** 그날 15:00으로 고정한 시각 */
  at: Date;
  state: AppState;
  pace: Pace;
}

export const DEMO_REPLAY_DAYS = 14;

/**
 * 14일 재생 seed. 슬라이더를 스크럽하면 기준이 6→5→4로 내려가며
 * 페이스메이커가 가까워지는 래칫 장면이 재생된다. 각 프레임은 그날
 * 기준이 목표값이 되도록 지난 14일 샘플 기록을 구성한 것이다(저녁
 * 개수는 날마다 달라 기록 탭 막대는 자연스럽게 흔들린다). 오늘 개수는
 * 매일 3개로 두어 거리 변화만 보이게 한다.
 * 효능 증거가 아니라 작동 방식 샘플이다(화면 라벨로 명시한다).
 */
export function demoReplayFrame(now = new Date(), dayIndex = 0): DemoReplayFrame {
  const base = initialState();
  const today = todayKey(demoClock(now));
  const start = addDays(today, -(DEMO_REPLAY_DAYS - 1));
  const clamped = Math.min(DEMO_REPLAY_DAYS - 1, Math.max(0, Math.floor(dayIndex)));
  const frameDate = addDays(start, clamped);
  // 프레임별 기준 목표: 6 → 5 → 4.
  const targetBaseline = [6, 6, 6, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4][clamped];
  const days: Record<string, DayRecord> = {};
  for (let i = 1; i <= PACE_WINDOW_DAYS; i++) {
    const date = addDays(frameDate, -i);
    // 15시 누적은 목표값, 저녁 개수는 날마다 다르게.
    days[date] = seedDay(date, seedHours(targetBaseline, 1 + (i % 3)));
  }
  days[frameDate] = seedDay(frameDate, [9, 11.5, 14]); // 오늘 3개
  const [y, m, d] = frameDate.split('-').map(Number);
  const at = new Date(y, m - 1, d, 15, 0, 0, 0);
  const state: AppState = {
    ...base,
    days,
    onboardingDone: true,
    profile: { name: '나', cushionColor: base.profile.cushionColor },
    settings: { ...base.settings, quitCampaign: true, mode: 'reduce' },
  };
  return { dayIndex: clamped, at, state, pace: computePace(state, at) };
}

// ---------------------------------------------------------------- 내보내기 / 가져오기
// 공통 스키마(3플랫폼 통일): MORAK2. + base64url(JSON)
//   { v: 2, exportedAt, quit: { mode, shareCount, paceVisible,
//     records: { 날짜: [시각ms] } }, profile: { name, cushionColor, ... } }
// profile의 추가 필드(friends·onboardingDone·이름표/가림 토글 등)는
// 플랫폼별 선택 필드다. 없는 필드는 가져올 때 지금 값을 유지한다.
// 구 형식도 읽는다: 웹 구형식(최상위 days/settings), 데스크톱 구형식
// ({v:2, data:{...}}), MORAK1./morakmorak:v1:(개수만 있던 시절 —
// legacyCount로 보존, 모드는 메신저 전용·공유 OFF로 되돌린다).
// 검증에 실패하면 null을 돌려준다. 기본값으로 조용히 초기화한 뒤
// 성공으로 표시하는 경로는 없다.

export const EXPORT_PREFIX = 'MORAK2.';
const LEGACY_EXPORT_PREFIXES = ['MORAK1.', 'morakmorak:v1:'] as const;
const EXPORT_PREFIXES = [EXPORT_PREFIX, ...LEGACY_EXPORT_PREFIXES] as const;

export function exportCode(state: AppState, now = Date.now()): string {
  const records: Record<string, number[]> = {};
  const legacyCounts: Record<string, number> = {};
  for (const [date, rec] of Object.entries(state.days)) {
    records[date] = [...rec.times].sort((a, b) => a - b);
    if (rec.legacyCount && rec.legacyCount > 0) legacyCounts[date] = rec.legacyCount;
  }
  const payload = {
    v: 2,
    exportedAt: new Date(now).toISOString(),
    quit: {
      // 다른 플랫폼은 mode만 읽으므로 지금 보이는 모드를 싣는다.
      mode: effectiveMode(state.settings),
      shareCount: state.settings.shareCount,
      paceVisible: state.settings.pacemaker,
      records,
      // 시각을 모르는 구버전 개수. 공통 스키마 밖 선택 필드라 다른
      // 플랫폼은 무시하고, 웹끼리는 개수가 보존된다.
      ...(Object.keys(legacyCounts).length > 0 ? { legacyCounts } : {}),
    },
    profile: {
      name: state.profile.name,
      cushionColor: state.profile.cushionColor,
      friends: state.friends,
      onboardingDone: state.onboardingDone,
      pacemakerNameplate: state.settings.pacemakerNameplate,
      pacemakerInHide: state.settings.pacemakerInHide,
      hide: state.settings.hide,
      quitCampaign: state.settings.quitCampaign,
      quitModePref: state.settings.mode,
      swirl: state.settings.swirl,
      activityShare: state.settings.activityShare,
      activityDetailShare: state.settings.activityDetailShare,
    },
  };
  return EXPORT_PREFIX + encodePayload(payload);
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function isRecordValue(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** YYYY-MM-DD이면서 실제로 존재하는 날짜인가. */
export function isValidDateKey(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return todayKey(dt) === date;
}

function normalizeFriend(v: unknown): Friend | null {
  const r = asRecord(v);
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name) return null;
  const message =
    typeof r.message === 'string' ? r.message : typeof r.msg === 'string' ? r.msg : null;
  return {
    id: r.id,
    name: r.name,
    cushionColor:
      typeof r.cushionColor === 'string' && r.cushionColor
        ? r.cushionColor
        : typeof r.color === 'string' && r.color
          ? r.color
          : CUSHION_COLORS[0].color,
    message,
    addedAt: typeof r.addedAt === 'string' ? r.addedAt : '',
  };
}

function normalizeDay(date: string, value: unknown): DayRecord | null {
  const rec = asRecord(value);
  const updatedAt =
    typeof rec.updatedAt === 'number'
      ? rec.updatedAt
      : typeof rec.updatedAt === 'string'
        ? Date.parse(rec.updatedAt) || 0
        : 0;
  if (Array.isArray(rec.times)) {
    const times = rec.times
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
      .sort((a, b) => a - b);
    const legacyCount =
      typeof rec.legacyCount === 'number' && rec.legacyCount > 0
        ? Math.floor(rec.legacyCount)
        : undefined;
    return { date, times, ...(legacyCount ? { legacyCount } : {}), updatedAt };
  }
  // 구버전: count만 있다. null이면 미기록이라 항목을 만들지 않는다.
  if (rec.count === null) return null;
  if (typeof rec.count === 'number') {
    const count = Math.max(0, Math.floor(rec.count));
    return {
      date,
      times: [],
      ...(count > 0 ? { legacyCount: count } : {}),
      updatedAt,
    };
  }
  return null;
}

function isQuitMode(v: unknown): v is QuitMode {
  return v === 'reduce' || v === 'quit' || v === 'messenger';
}

/**
 * 저장된 원본 객체를 현재 스키마로 정규화한다. 항목별로 건너뛴다:
 * 날짜 키 하나가 깨져도 그 항목만 버리고 나머지 기록·설정은 살린다
 * (전체 거부 후 빈 상태로 덮어쓰는 사고 방지). 객체 자체가 아니면 null.
 * 구버전 상태(한 칸·한 땀·봉인 시절)도 수용한다: 기록 개수는
 * legacyCount로 보존하고, 모드는 메신저 전용으로 시작한다(업데이트로
 * 감연 층이 갑자기 켜지지 않게).
 */
export function normalizeState(raw: unknown): AppState | null {
  if (!isRecordValue(raw)) return null;
  const r = raw;
  const base = initialState();
  const settingsRaw = asRecord(r.settings);
  const profileRaw = asRecord(r.profile);

  const days: Record<string, DayRecord> = {};
  if (isRecordValue(r.days)) {
    for (const [date, value] of Object.entries(r.days)) {
      if (!isValidDateKey(date)) continue; // 깨진 항목만 건너뛴다
      const day = normalizeDay(date, value);
      if (day) days[date] = day;
    }
  }

  const friendsSource = Array.isArray(r.friends)
    ? r.friends
    : Array.isArray(settingsRaw.friends)
      ? settingsRaw.friends
      : [];
  const friends = friendsSource
    .map(normalizeFriend)
    .filter((f): f is Friend => f !== null);

  const hasRecords = Object.keys(days).length > 0;
  const bool = (v: unknown, fallback: boolean) =>
    typeof v === 'boolean' ? v : fallback;

  // 마이그레이션: quitCampaign이 없는 기존 저장은 mode로 판정한다.
  // 감연/금연이던 사용자는 켜진 상태 유지, 메신저 전용은 꺼짐.
  const legacyMode = isQuitMode(settingsRaw.mode) ? settingsRaw.mode : null;
  const quitCampaign =
    typeof settingsRaw.quitCampaign === 'boolean'
      ? settingsRaw.quitCampaign
      : legacyMode === 'reduce' || legacyMode === 'quit';
  return {
    days,
    settings: {
      swirl: bool(settingsRaw.swirl, base.settings.swirl),
      hide: bool(settingsRaw.hide, base.settings.hide),
      activityShare: settingsRaw.activityShareDefaultV2 === true ? bool(settingsRaw.activityShare, true) : true,
      activityShareDefaultV2: true,
      // 세부 기본값이 숨김→켜짐으로 바뀌었다. 표시가 없는 기존 저장은
      // 옛 기본값으로 남아 있을 수 있어 한 번 켜짐으로 옮기고, 이후
      // 사용자가 직접 끈 선택은 표시가 있어 그대로 존중한다.
      activityDetailShare:
        settingsRaw.activityDetailDefaultV2 === true
          ? bool(settingsRaw.activityDetailShare, true)
          : true,
      activityDetailDefaultV2: true,
      quitCampaign,
      mode:
        legacyMode === 'reduce' || legacyMode === 'quit'
          ? legacyMode
          : base.settings.mode,
      shareCount: bool(settingsRaw.shareCount, false),
      pacemaker: bool(settingsRaw.pacemaker, true),
      pacemakerNameplate: bool(settingsRaw.pacemakerNameplate, true),
      pacemakerInHide: bool(settingsRaw.pacemakerInHide, false),
    },
    onboardingDone:
      typeof r.onboardingDone === 'boolean'
        ? r.onboardingDone
        : typeof r.onboarded === 'boolean'
          ? r.onboarded
          : hasRecords,
    profile: {
      name:
        typeof profileRaw.name === 'string'
          ? profileRaw.name
          : typeof settingsRaw.myName === 'string'
            ? settingsRaw.myName
            : base.profile.name,
      cushionColor:
        typeof profileRaw.cushionColor === 'string' && profileRaw.cushionColor
          ? profileRaw.cushionColor
          : typeof settingsRaw.cushionColor === 'string' && settingsRaw.cushionColor
            ? settingsRaw.cushionColor
            : base.profile.cushionColor,
    },
    friends,
  };
}

/**
 * 가져오기 병합 규칙:
 * - 날짜별 기록: 더 최근에 수정된 쪽(updatedAt 큰 쪽) 우선. 같으면 가져온 쪽.
 * - 설정·프로필: 가져온 값 우선.
 * - 친구: id 기준 합집합(가져온 쪽 우선).
 * - 온보딩 완료: 어느 한쪽이라도 완료면 완료.
 */
export function mergeStates(current: AppState, imported: AppState): AppState {
  const days: Record<string, DayRecord> = { ...current.days };
  for (const [date, rec] of Object.entries(imported.days)) {
    const existing = days[date];
    if (!existing || rec.updatedAt >= existing.updatedAt) {
      days[date] = rec;
    }
  }
  const friendsById = new Map(current.friends.map((f) => [f.id, f]));
  for (const f of imported.friends) friendsById.set(f.id, f);
  return {
    ...imported,
    days,
    friends: [...friendsById.values()],
    onboardingDone: current.onboardingDone || imported.onboardingDone,
  };
}

// ---- 가져오기 엄격 검증 ----
// 저장값 정규화(normalizeState)와 달리, 가져오기 코드는 구조가 어긋나면
// 전체를 거부한다. 깨진 코드를 기본값 상태로 바꿔 성공 표시하지 않는다.

function isValidTimes(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.every((t) => typeof t === 'number' && Number.isFinite(t) && t >= 0)
  );
}

function parseExportedAt(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/** profile 선택 필드 검증. present에 실제로 있던 필드명을 모은다. */
function parseProfileExtras(
  profile: Record<string, unknown>,
): { friends: Friend[]; booleans: Record<string, boolean>; onboardingDone?: boolean } | null {
  const booleans: Record<string, boolean> = {};
  for (const key of [
    'quitCampaign',
    'pacemakerNameplate',
    'pacemakerInHide',
    'pacemakerInConceal',
    'hide',
    'swirl',
    'activityShare',
    'activityDetailShare',
  ]) {
    if (key in profile) {
      if (typeof profile[key] !== 'boolean') return null;
      booleans[key] = profile[key] as boolean;
    }
  }
  if ('quitModePref' in profile && !isQuitMode(profile.quitModePref)) return null;
  let onboardingDone: boolean | undefined;
  if ('onboardingDone' in profile) {
    if (typeof profile.onboardingDone !== 'boolean') return null;
    onboardingDone = profile.onboardingDone;
  } else if ('onboarded' in profile) {
    if (typeof profile.onboarded !== 'boolean') return null;
    onboardingDone = profile.onboarded;
  }
  const friends: Friend[] = [];
  if ('friends' in profile) {
    if (!Array.isArray(profile.friends)) return null;
    for (const item of profile.friends) {
      const friend = normalizeFriend(item);
      if (!friend) return null;
      friends.push(friend);
    }
  }
  return { friends, booleans, onboardingDone };
}

/** 공통 스키마({v:2, quit, profile})를 엄격히 검증해 상태로 만든다. */
function parseCommonSchema(
  r: Record<string, unknown>,
  current: AppState,
): AppState | null {
  if (r.v !== 2) return null;
  const exportedAt = parseExportedAt(r.exportedAt);
  if (exportedAt === null) return null;
  if (!isRecordValue(r.quit) || !isRecordValue(r.profile)) return null;
  const quit = r.quit;
  const profile = r.profile;
  if (!isQuitMode(quit.mode)) return null;
  if (typeof quit.shareCount !== 'boolean') return null;
  if (typeof quit.paceVisible !== 'boolean') return null;
  if (!isRecordValue(quit.records)) return null;
  if (typeof profile.name !== 'string') return null;
  if ('cushionColor' in profile && typeof profile.cushionColor !== 'string') return null;

  const days: Record<string, DayRecord> = {};
  for (const [date, times] of Object.entries(quit.records)) {
    if (!isValidDateKey(date) || !isValidTimes(times)) return null;
    days[date] = {
      date,
      times: [...times].sort((a, b) => a - b),
      updatedAt: exportedAt,
    };
  }
  if ('legacyCounts' in quit) {
    if (!isRecordValue(quit.legacyCounts)) return null;
    for (const [date, count] of Object.entries(quit.legacyCounts)) {
      if (!isValidDateKey(date)) return null;
      if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return null;
      const existing = days[date] ?? { date, times: [], updatedAt: exportedAt };
      days[date] = { ...existing, legacyCount: count };
    }
  }
  const extras = parseProfileExtras(profile);
  if (!extras) return null;
  const b = extras.booleans;
  return {
    days,
    settings: {
      // 코드에 없는 플랫폼별 토글은 지금 값을 유지한다.
      swirl: b.swirl ?? current.settings.swirl,
      hide: b.hide ?? current.settings.hide,
      activityShare: b.activityShare ?? current.settings.activityShare,
      activityShareDefaultV2: true,
      activityDetailShare:
        b.activityDetailShare ?? current.settings.activityDetailShare,
      activityDetailDefaultV2: true,
      // 캠페인 토글은 선택 필드. 없으면 가져온 mode로 판정한다
      // (다른 플랫폼 코드: reduce/quit=켜짐, messenger=꺼짐).
      quitCampaign: b.quitCampaign ?? quit.mode !== 'messenger',
      mode:
        quit.mode === 'reduce' || quit.mode === 'quit'
          ? quit.mode
          : isQuitMode(profile.quitModePref) && profile.quitModePref !== 'messenger'
            ? profile.quitModePref
            : current.settings.mode,
      shareCount: quit.shareCount,
      pacemaker: quit.paceVisible,
      pacemakerNameplate: b.pacemakerNameplate ?? current.settings.pacemakerNameplate,
      pacemakerInHide:
        b.pacemakerInHide ?? b.pacemakerInConceal ?? current.settings.pacemakerInHide,
    },
    onboardingDone: extras.onboardingDone ?? current.onboardingDone,
    profile: {
      name: profile.name || current.profile.name,
      cushionColor:
        typeof profile.cushionColor === 'string' && profile.cushionColor
          ? profile.cushionColor
          : current.profile.cushionColor,
    },
    friends: extras.friends,
  };
}

/** 데스크톱 구형식({v:2, data:{days:{날짜:[ms]}, mode, ...}}) 검증·변환. */
function parseDesktopLegacy(
  r: Record<string, unknown>,
  current: AppState,
): AppState | null {
  if (r.v !== 2 || !isRecordValue(r.data)) return null;
  const exportedAt = parseExportedAt(r.exportedAt) ?? 0;
  const data = r.data;
  if (!isQuitMode(data.mode) || !isRecordValue(data.days)) return null;
  for (const key of [
    'shareCount',
    'pacemakerOn',
    'pacemakerNameplate',
    'pacemakerInConceal',
    'onboarded',
  ]) {
    if (key in data && typeof data[key] !== 'boolean') return null;
  }
  const days: Record<string, DayRecord> = {};
  for (const [date, times] of Object.entries(data.days)) {
    if (!isValidDateKey(date) || !isValidTimes(times)) return null;
    days[date] = { date, times: [...times].sort((a, b) => a - b), updatedAt: exportedAt };
  }
  const friends: Friend[] = [];
  if ('friends' in data) {
    if (!Array.isArray(data.friends)) return null;
    for (const item of data.friends) {
      const friend = normalizeFriend(item);
      if (!friend) return null;
      friends.push(friend);
    }
  }
  const boolOr = (v: unknown, fallback: boolean) =>
    typeof v === 'boolean' ? v : fallback;
  return {
    days,
    settings: {
      ...current.settings,
      quitCampaign: data.mode !== 'messenger',
      mode: data.mode === 'messenger' ? current.settings.mode : data.mode,
      shareCount: boolOr(data.shareCount, false),
      pacemaker: boolOr(data.pacemakerOn, true),
      pacemakerNameplate: boolOr(
        data.pacemakerNameplate,
        current.settings.pacemakerNameplate,
      ),
      pacemakerInHide: boolOr(data.pacemakerInConceal, current.settings.pacemakerInHide),
    },
    onboardingDone: boolOr(data.onboarded, current.onboardingDone),
    profile: {
      name:
        typeof data.myName === 'string' && data.myName
          ? data.myName
          : current.profile.name,
      cushionColor:
        typeof data.cushionColor === 'string' && data.cushionColor
          ? data.cushionColor
          : current.profile.cushionColor,
    },
    friends,
  };
}

/**
 * 웹 구형식(최상위 days/settings/profile)과 MORAK1 계열의 구조 검증.
 * 날짜 항목이 깨졌으면 거부한다(저장값 정규화와 달리 조용히 버리지 않음).
 */
function parseWebLegacy(r: Record<string, unknown>): AppState | null {
  if (!isRecordValue(r.days)) return null;
  for (const [date, value] of Object.entries(r.days)) {
    if (!isValidDateKey(date) || !isRecordValue(value)) return null;
    if ('times' in value) {
      if (!isValidTimes(value.times)) return null;
    } else if ('count' in value) {
      if (value.count !== null && typeof value.count !== 'number') return null;
    } else {
      return null;
    }
  }
  if ('settings' in r && !isRecordValue(r.settings)) return null;
  const settings = asRecord(r.settings);
  if ('mode' in settings && !isQuitMode(settings.mode)) return null;
  if ('quitCampaign' in settings && typeof settings.quitCampaign !== 'boolean') return null;
  return normalizeState(r);
}

export function importCode(current: AppState, code: string): AppState | null {
  const trimmed = code.trim();
  const prefix = EXPORT_PREFIXES.find((p) => trimmed.startsWith(p));
  if (!prefix) return null;
  const decoded = decodePayload<unknown>(trimmed.slice(prefix.length));
  if (!isRecordValue(decoded)) return null;
  let imported: AppState | null;
  if (prefix === EXPORT_PREFIX) {
    if ('quit' in decoded) imported = parseCommonSchema(decoded, current);
    else if ('data' in decoded) imported = parseDesktopLegacy(decoded, current);
    else if ('days' in decoded) imported = parseWebLegacy(decoded);
    else return null;
  } else {
    imported = parseWebLegacy(decoded);
  }
  if (!imported) return null;
  return mergeStates(current, imported);
}
