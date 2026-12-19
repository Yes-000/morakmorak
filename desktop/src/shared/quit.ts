// 감연 도메인 (QUIT_PLAN.md 확정 규칙).
//
// 조작은 +1(피웠을 때)/-1(잘못 누른 수정)뿐이다. 흔들려/미뤘어요/
// 세지 않을래/한 칸/한 땀/저녁 접기/봉인 같은 옛 동선은 여기에 없다.
//
// 저장 모델: 날짜별 +1 시각 목록(epoch ms). 개수는 목록 길이에서 파생한다.
// - 키가 없는 날 = 미기록("—"). 0으로 채우지 않는다.
// - 빈 배열인 날 = 기록된 0개비(+1 후 -1로 되돌린 날 등). 미기록과 다르다.
// 시각은 개수보다 민감하므로 이 모듈 밖(서버·친구·로그)으로 나가지 않는다.

export type QuitMode = 'reduce' | 'quit' | 'messenger';

export const QUIT_MODE_LABEL: Record<QuitMode, string> = {
  reduce: '줄이는 연습 중',
  quit: '끊는 중',
  messenger: '캐릭터 메신저',
};

/**
 * 감연 캠페인은 기본 꺼짐인 선택 기능이다. mode는 캠페인을 켰을 때의
 * 세부 방식(줄이는 연습/끊는 중)을 기억하고, 꺼져 있으면 실제 화면은
 * 언제나 캐릭터 메신저다. 캠페인 플래그가 없던 기존 저장값은
 * reduce/quit였으면 켜진 것으로 마이그레이션한다(기록·상태 보존).
 */
export function campaignOnForMode(mode: QuitMode): boolean {
  return mode !== 'messenger';
}

export function effectiveQuitMode(mode: QuitMode, campaignOn: boolean): QuitMode {
  if (!campaignOn) return 'messenger';
  return mode === 'messenger' ? 'reduce' : mode;
}

/** 날짜 키(YYYY-MM-DD, 로컬) -> 그날의 +1 시각 목록(오름차순). 키 없음 = 미기록 */
export type QuitDays = Record<string, number[]>;

export function isQuitMode(v: unknown): v is QuitMode {
  return v === 'reduce' || v === 'quit' || v === 'messenger';
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function parseDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dateKey(d) === key ? d : null;
}

export function addDaysKey(key: string, delta: number): string {
  const d = parseDateKey(key) ?? new Date();
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta));
}

/** 그날 자정(로컬) epoch ms */
function startOfDayMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

// ---------- 카운터 ----------

/** 오늘 개수. 미기록이면 null("—"), 기록된 0이면 0 */
export function todayCount(days: QuitDays, now: Date): number | null {
  const times = days[dateKey(now)];
  return times === undefined ? null : times.length;
}

/**
 * +1: 지금 시각으로만 찍는다. 소급 입력은 없다. 상한도 없다.
 * 자정이 지나면 새 날짜 키에 쌓이므로 어제는 자동으로 확정된다.
 */
export function addOne(days: QuitDays, now: Date): QuitDays {
  const key = dateKey(now);
  const times = [...(days[key] ?? []), now.getTime()].sort((a, b) => a - b);
  return { ...days, [key]: times };
}

/**
 * -1: 오늘의 가장 최근 +1 시각을 지운다. 0 아래로는 내려가지 않고,
 * 미기록인 날은 미기록 그대로 둔다(기록된 0으로 바꾸지 않는다).
 * 어제 이전은 수정할 수 없다.
 */
export function removeOne(days: QuitDays, now: Date): QuitDays {
  const key = dateKey(now);
  const times = days[key];
  if (!times || times.length === 0) return days;
  return { ...days, [key]: times.slice(0, -1) };
}

export function canRemoveOne(days: QuitDays, now: Date): boolean {
  const times = days[dateKey(now)];
  return Boolean(times && times.length > 0);
}

/** 연타 방지: 같은 버튼은 누른 뒤 이 시간 동안 비활성. 길게 눌러도 연속 증가 없음 */
export const COUNTER_COOLDOWN_MS = 800;

/** 같은 버튼을 누른 뒤 0.8초 안에는 다시 누를 수 없다(웹 pressGate와 같은 식). */
export function pressGate(lastPressAt: number, now: number): boolean {
  return now - lastPressAt >= COUNTER_COOLDOWN_MS;
}

// ---------- 간격 발자국 ----------

/** 마지막 +1로부터 지난 시간(ms). 오늘 기록이 없으면 null */
export function sinceLastMs(days: QuitDays, now: Date): number | null {
  const times = days[dateKey(now)];
  if (!times || times.length === 0) return null;
  return Math.max(0, now.getTime() - times[times.length - 1]);
}

/** "1시간 20분" / "45분" / "1분 미만" */
export function formatElapsed(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMinutes < 1) return '1분 미만';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  return minutes === 0 ? `${hours}시간` : `${hours}시간 ${minutes}분`;
}

/** 하루 안에서의 위치 0~1 (발자국 점·지금 표시용) */
export function dayFraction(atMs: number): number {
  const d = new Date(atMs);
  const start = startOfDayMs(d);
  const end = startOfDayMs(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  if (end <= start) return 0;
  return Math.min(1, Math.max(0, (atMs - start) / (end - start)));
}

// ---------- 그림자 발자국 (시간 축 참조점) ----------

export interface ShadowFootprint {
  /** 요즘 간격(ms). 숫자·카운트다운으로는 표시하지 않는다 */
  gapMs: number;
  /** 마지막 점 + 요즘 간격 위치(epoch ms) */
  atMs: number;
  /** 하루 축 위 위치 0~1 (자정을 넘으면 끝으로 압축) */
  fraction: number;
  /** recent: 최근 14일 기록일 기반, today: 기록 3일 전 임시(오늘 간격 중앙값) */
  source: 'recent' | 'today';
}

function intervalsOf(times: number[]): number[] {
  const sorted=[...times].sort((a,b)=>a-b); const out:number[]=[];
  for(let i=1;i<sorted.length;i++){ const d=sorted[i]-sorted[i-1]; if(d>0) out.push(d); }
  return out;
}

/**
 * 요즘 간격 = 최근 14일(오늘 제외) 기록일의 일별 중앙 간격(하루 안
 * 간격만)의 중앙값. 기록일이 3일 미만이면 오늘 간격이 2개 이상일 때
 * 오늘 간격 중앙값을 임시로 쓴다. 오늘 +1이 없으면 마지막 점이 없어
 * 그림자도 없다. 목표 시간·실패 판정이 아니다 — 미니 패널 안에서만
 * 흐릿한 발자국으로 보이고 숫자·문구는 붙지 않는다.
 */
export function shadowFootprint(days: QuitDays, now: Date): ShadowFootprint | null {
  const today=dateKey(now); const todayTimes=days[today]??[];
  if(todayTimes.length===0) return null;
  const last=Math.max(...todayTimes);
  let recordedDays=0; const dailyMedians:number[]=[];
  for(let ago=1;ago<=PACE_WINDOW_DAYS;ago++){
    const times=days[addDaysKey(today,-ago)];
    if(times===undefined) continue;
    recordedDays+=1;
    const iv=intervalsOf(times);
    if(iv.length>0) dailyMedians.push(median(iv));
  }
  let gapMs:number|null=null; let source:'recent'|'today'='recent';
  if(recordedDays>=PACE_MIN_RECORDED_DAYS && dailyMedians.length>0){
    gapMs=median(dailyMedians);
  } else {
    const todayIv=intervalsOf(todayTimes);
    if(todayIv.length>=2){ gapMs=median(todayIv); source='today'; }
  }
  if(gapMs===null || !(gapMs>0)) return null;
  const atMs=last+gapMs;
  return { gapMs, atMs, fraction: dayFraction(Math.min(atMs, startOfDayMs(now)+24*60*60_000-1)), source };
}

// ---------- 페이스메이커 "요즘의 나" ----------

/** 기준 계산 창: 오늘을 뺀 최근 14일 */
export const PACE_WINDOW_DAYS = 14;
/** 기록일이 이만큼 쌓이기 전에는 페이스메이커가 나타나지 않는다 */
export const PACE_MIN_RECORDED_DAYS = 3;
/** 앞뒤 거리 상한(캐릭터 너비 단위) */
export const PACE_MAX_OFFSET_UNITS = 4;
/** 기준 0 상태가 이만큼 이어지면 페이스메이커가 조용히 퇴장한다 */
export const PACE_RETIRE_ZERO_DAYS = 7;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values: number[], q: number): number {
  const sorted=[...values].sort((a,b)=>a-b);
  if(sorted.length===0) return 0;
  if(sorted.length===1) return sorted[0];
  const pos=(sorted.length-1)*q; const lo=Math.floor(pos); const hi=Math.ceil(pos);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(pos-lo);
}

function isWeekendKey(key: string): boolean {
  const d = parseDateKey(key);
  if (!d) return false;
  const day = d.getDay();
  return day === 0 || day === 6;
}

interface PaceSample {
  /** 기준 계산에 쓴 기록일 수(평일+주말 전체) */
  sampleDays: number;
  /** 같은 종류(평일/주말) 기록일 수 */
  sameKindDays: number;
  /** 다른 종류 기록일 수 */
  otherKindDays: number;
  /** 표본 수 가중 블렌딩한 기준(0.5 단위 아님, 연속값) */
  baseline: number;
  /** 사분위 범위(블렌딩) 하한/상한 — 말풍선 범위 표시용 */
  rangeLow: number;
  rangeHigh: number;
}

/**
 * 기준일(dayKey) 전날까지 최근 14일 기록일로 기준을 계산한다.
 * - 미기록일은 제외하고, 기록된 0은 포함한다.
 * - 평일/주말 하드 스위치 대신 표본 수 가중 블렌딩: 같은 종류
 *   중앙값과 다른 종류 중앙값을 각 표본 수로 가중 평균한다.
 *   경계에서 기준이 점프하지 않는다. 한쪽 표본이 없으면 다른 쪽만.
 * - 사분위(25/75%)도 같은 가중으로 블렌딩해 범위 말풍선에 쓴다.
 * - 누적은 기준 시각(now의 하루 중 위치)까지 센다.
 * 기록일이 3일 미만이면 null.
 */
function paceSample(days: QuitDays, dayKey: string, now: Date): PaceSample | null {
  const recorded: string[] = [];
  for (let ago = 1; ago <= PACE_WINDOW_DAYS; ago++) {
    const key = addDaysKey(dayKey, -ago);
    if (days[key] !== undefined) recorded.push(key);
  }
  if (recorded.length < PACE_MIN_RECORDED_DAYS) return null;

  const nowOffsetMs = now.getTime() - startOfDayMs(now);
  const cumulativeOf = (key: string): number => {
    const dayStart = startOfDayMs(parseDateKey(key)!);
    return days[key].filter((t) => t - dayStart <= nowOffsetMs).length;
  };
  const same = recorded.filter((key) => isWeekendKey(key) === isWeekendKey(dayKey)).map(cumulativeOf);
  const other = recorded.filter((key) => isWeekendKey(key) !== isWeekendKey(dayKey)).map(cumulativeOf);
  const blend = (fn: (v: number[]) => number): number => {
    if (same.length === 0) return fn(other);
    if (other.length === 0) return fn(same);
    return (same.length * fn(same) + other.length * fn(other)) / (same.length + other.length);
  };
  return {
    sampleDays: recorded.length,
    sameKindDays: same.length,
    otherKindDays: other.length,
    baseline: blend(median),
    rangeLow: blend((v) => percentile(v, 0.25)),
    rangeHigh: blend((v) => percentile(v, 0.75)),
  };
}

export type Pace =
  | { status: 'insufficient'; recordedDays: number }
  | {
      status: 'ready';
      /** 요즘 이쯤 개수(블렌딩 중앙값). 표시는 반올림 */
      baseline: number;
      /** 사분위 범위 하한/상한(말풍선 "4~6개비"용) */
      rangeLow: number;
      rangeHigh: number;
      sampleDays: number;
      sameKindDays: number;
      otherKindDays: number;
      /** 기준(같은 시각 중앙값) 0이 7일 이어져 퇴장한 상태 */
      retired: boolean;
      /** 기준(같은 시각 중앙값)이 0이라 옆에 앉아 조는 상태 */
      dozing: boolean;
    };

/**
 * 오늘의 페이스. 자정이 지나면 호출 쪽이 now를 갱신해 다시 계산한다.
 * 졸기·퇴장 판정(QUIT_PLAN §2.4, 3플랫폼 통일): 기준 중앙값(같은
 * 시각)이 0이면 옆에 앉아 졸고, 그 상태가 오늘 포함 7일 이어지면
 * (최근 7일 각각의 같은 시각 기준이 모두 0이면) 조용히 퇴장한다.
 */
export function computePace(days: QuitDays, now: Date): Pace {
  const today = dateKey(now);
  const sample = paceSample(days, today, now);
  if (!sample) {
    let recordedDays = 0;
    for (let ago = 1; ago <= PACE_WINDOW_DAYS; ago++) {
      if (days[addDaysKey(today, -ago)] !== undefined) recordedDays += 1;
    }
    return { status: 'insufficient', recordedDays };
  }

  let retired = sample.baseline === 0;
  if (retired) {
    for (let ago = 1; ago < PACE_RETIRE_ZERO_DAYS; ago++) {
      const pastKey = addDaysKey(today, -ago);
      const past = paceSample(days, pastKey, now);
      if (!past || past.baseline !== 0) {
        retired = false;
        break;
      }
    }
  }

  return {
    status: 'ready',
    baseline: sample.baseline,
    rangeLow: sample.rangeLow,
    rangeHigh: sample.rangeHigh,
    sampleDays: sample.sampleDays,
    sameKindDays: sample.sameKindDays,
    otherKindDays: sample.otherKindDays,
    retired,
    dozing: sample.baseline === 0,
  };
}

export interface PacePlacement {
  /** 진행 방향 앞 거리(너비 단위). 차이>0일 때만 양수, 상한 4. */
  aheadUnits: number;
  /**
   * 화면 안쪽 옆 거리(너비 단위). 동률·앞섬이면 1(완전히 옆),
   * 차이 0.5면 sqrt(1-0.5²)만큼 비켜 몸통 겹침을 피하고,
   * 차이 1 이상이면 0(같은 줄에서 앞)이다.
   */
  sideUnits: number;
}

/**
 * 거리 매핑(3플랫폼 통일, Android 방식): 동률·앞섬 = 옆(side 1, 앞 0),
 * 차이>0일 때만 진행 방향으로 차이만큼 앞(1개비=1너비, 상한 4).
 * 차이 0~1 구간은 원호를 따라 옆에서 앞으로 옮겨 가므로 앞 거리는
 * 단조 증가하고, 중심 거리가 1너비 아래로 줄지 않아 +0.5에서도
 * 몸통이 겹치지 않는다.
 */
export function pacePlacement(baseline: number, today: number | null): PacePlacement {
  const diff = baseline - (today ?? 0);
  if (diff <= 0) return { aheadUnits: 0, sideUnits: 1 };
  return {
    aheadUnits: Math.min(PACE_MAX_OFFSET_UNITS, diff),
    sideUnits: diff >= 1 ? 0 : Math.sqrt(Math.max(0, 1 - diff * diff)),
  };
}

/** 진행 방향 앞 거리만(너비 단위). 동률·앞섬이면 0(옆에 앉는다). */
export function paceOffsetUnits(baseline: number, today: number | null): number {
  return pacePlacement(baseline, today).aheadUnits;
}

/** 요즘의 나 자세: 뒤(페이스메이커 앞섬 걷기)/동률 나란히/앞섬 옆 앉기 */
export type PacePosture = 'ahead' | 'beside' | 'sit';
export const PACE_POSTURE_HYSTERESIS = 0.25;

/**
 * 자세 판정(히스테리시스 0.25). 차이 = 오늘 - 기준.
 * - 차이 >= 1: 앞섬 — 옆에서 앉는다(뒤로 물러나지 않고 색·표정 변화 없음).
 *   앉은 상태는 차이가 0.75 아래로 내려갈 때만 풀린다.
 * - 차이 <= -0.25: 뒤 — 기존 거리 규칙대로 앞서 걷는다.
 * - 그 사이: 동률로 보고 나란히 걷는다. 앞서 걷던 중에는 차이가
 *   0을 넘을 때 나란히로 돌아온다(경계 떨림 방지).
 */
export function nextPacePosture(prev: PacePosture | null, baseline: number, today: number | null): PacePosture {
  const diff = (today ?? 0) - baseline;
  if (prev === 'sit' && diff >= 1 - PACE_POSTURE_HYSTERESIS) return 'sit';
  if (diff >= 1) return 'sit';
  if (prev === 'ahead' && diff < 0) return 'ahead';
  if (diff <= -PACE_POSTURE_HYSTERESIS) return 'ahead';
  return 'beside';
}

/** 자세까지 반영한 배치. 앉기·나란히는 옆(side 1), 뒤일 때만 앞 거리 */
export function pacePlacementForPosture(posture: PacePosture, baseline: number, today: number | null): PacePlacement {
  if (posture !== 'ahead') return { aheadUnits: 0, sideUnits: 1 };
  return pacePlacement(baseline, today);
}

/**
 * 페이스 한 줄: "오늘 3개비 · 요즘 이쯤 5개비" (미기록은 "오늘 —").
 * 기록 3일 전 공백기에는 무대에 아무것도 띄우지 않는 대신(윤곽 부활 금지)
 * 이 한 줄을 주인공 예고로 쓴다: "요즘의 나까지 기록 N일" (N=남은 기록일).
 */
export function paceLine(today: number | null, pace: Pace): string {
  const todayText = today === null ? '오늘 —' : `오늘 ${today}개비`;
  if (pace.status === 'insufficient') {
    const remaining = Math.max(1, PACE_MIN_RECORDED_DAYS - pace.recordedDays);
    return `${todayText} · 요즘의 나까지 기록 ${remaining}일`;
  }
  return `${todayText} · 요즘 이쯤 ${Math.round(pace.baseline)}개비`;
}

/**
 * 페이스메이커 말풍선(호버/탭). 범위가 있으면 사분위 범위로 보여
 * 거짓 정밀도를 피한다: "요즘 이쯤 4~6개비였어요 · 오늘 3개비".
 * 범위가 한 값으로 접히면 "5개비"로 보여준다.
 */
export function pacemakerBubble(
  today: number | null,
  baseline: number,
  range?: { low: number; high: number },
): string {
  const todayText = today === null ? '오늘은 아직 기록이 없어요' : `오늘 ${today}개비`;
  if (range) {
    const lo = Math.max(0, Math.round(Math.min(range.low, range.high)));
    const hi = Math.max(lo, Math.round(Math.max(range.low, range.high)));
    const rangeText = lo === hi ? `${lo}개비` : `${lo}~${hi}개비`;
    return `요즘 이쯤 ${rangeText}였어요 · ${todayText}`;
  }
  return `요즘 이쯤 ${Math.round(baseline)}개비였어요 · ${todayText}`;
}

// ---------- 오늘 기록 탭 집계 ----------

export interface DayBar {
  key: string;
  /** null이면 미기록(빈칸), 0이면 기록된 0(바닥 점) */
  count: number | null;
  times: number[];
}

/** 오늘 포함 최근 n일(오래된 순) */
export function recentDays(days: QuitDays, now: Date, n: number): DayBar[] {
  const today = dateKey(now);
  return Array.from({ length: n }, (_, i) => {
    const key = addDaysKey(today, i - (n - 1));
    const times = days[key];
    return { key, count: times === undefined ? null : times.length, times: times ?? [] };
  });
}

/**
 * 평소 평균(QUIT_PLAN §5.4, 3플랫폼 통일): 기록한 날만으로 낸다.
 * 미기록일은 빼고, 진행 중인 오늘도 빼며(지난 기록일이 없으면 오늘
 * 기록으로 대신한다), 기간 상한은 두지 않는다. 기록이 없으면 null.
 */
export function recordedAverage(days: QuitDays, now: Date): number | null {
  const today = dateKey(now);
  const past = Object.entries(days)
    .filter(([key]) => key < today)
    .map(([, times]) => times.length);
  const pool = past.length > 0 ? past : days[today] !== undefined ? [days[today].length] : [];
  if (pool.length === 0) return null;
  return pool.reduce((a, b) => a + b, 0) / pool.length;
}

// ---------- seed 장면 (심사 시각 상대 생성) ----------

/**
 * seed 장면. 심사자가 아침에 열든 밤에 열든
 * "요즘 이쯤 5개비 · 오늘 3개비" 장면이 성립하도록 지금 시각에
 * 상대적으로 만든다. 고정 시각 seed는 시간대에 따라 거짓말이 된다.
 */
export function seedDays(now: Date): QuitDays {
  const days: QuitDays = {};
  const todayStart = startOfDayMs(now);
  const elapsed = Math.max(60_000, now.getTime() - todayStart);

  const spread = (dayStart: number, spanMs: number, fractions: number[]): number[] =>
    fractions.map((f) => Math.round(dayStart + spanMs * f));

  // 지난 7일: 지금 시각까지 누적 5개비(중앙값 5), 이후 1~2개비 더.
  for (let ago = 1; ago <= 7; ago++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
    const dayStart = startOfDayMs(day);
    const dayEnd = startOfDayMs(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1));
    // 날짜마다 조금씩 다르게 흩되 지금 시각까지 누적은 5로 맞춘다
    const jitter = ((ago * 37) % 11 - 5) / 100;
    const times = spread(
      dayStart,
      elapsed,
      [0.12, 0.32, 0.52, 0.72, 0.92].map((f) => Math.min(0.97, Math.max(0.03, f + jitter))),
    );
    const remaining = dayEnd - (dayStart + elapsed);
    if (remaining > 2 * 60 * 60_000) {
      times.push(
        ...spread(dayStart + elapsed, remaining, ago % 3 === 0 ? [0.45] : [0.35, 0.7]),
      );
    } else if (remaining > 45 * 60_000) {
      times.push(...spread(dayStart + elapsed, remaining, [0.5]));
    }
    days[dateKey(day)] = times.sort((a, b) => a - b);
  }
  // 오늘: 3개비. 마지막은 조금 전이라 간격이 벌어지는 중이다.
  days[dateKey(now)] = spread(todayStart, elapsed, [0.18, 0.48, 0.82]);
  return days;
}

/** 14일 재생용 샘플 기록(28일, 기준이 서서히 내려가는 모양). 효능 증거가 아니다 */
export function sampleReplayDays(now: Date): QuitDays {
  const days: QuitDays = {};
  for (let ago = 27; ago >= 0; ago--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
    const dayStart = startOfDayMs(day);
    // 오래될수록 많고 최근일수록 적게: 9개비 -> 4개비로 서서히
    const count = Math.max(3, Math.round(9 - (27 - ago) * (5 / 27)) + ((ago * 7) % 3) - 1);
    const times: number[] = [];
    for (let i = 0; i < count; i++) {
      times.push(Math.round(dayStart + (8 + i * (11 / Math.max(1, count))) * 60 * 60_000));
    }
    days[dateKey(day)] = times;
  }
  return days;
}

export interface ReplayFrame {
  key: string;
  /** 그날 같은 시각까지의 개수. 미기록이면 null */
  count: number | null;
  /** 그날 기준(전날까지 14일 블렌딩). 기록 3일 전이면 null */
  baseline: number | null;
  rangeLow: number | null;
  rangeHigh: number | null;
}

/**
 * 14일 재생 프레임(오래된 순). 각 날짜를 그날 같은 시각 기준으로
 * 다시 계산해 기준이 움직이는 모습을 스크럽으로 본다.
 */
export function replayFrames(days: QuitDays, now: Date, frameCount = 14): ReplayFrame[] {
  const frames: ReplayFrame[] = [];
  for (let ago = frameCount - 1; ago >= 0; ago--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, now.getHours(), now.getMinutes());
    const key = dateKey(day);
    const times = days[key];
    const dayStart = startOfDayMs(day);
    const offset = day.getTime() - dayStart;
    const count = times === undefined ? null : times.filter((t) => t - dayStart <= offset).length;
    const sample = paceSample(days, key, day);
    frames.push({
      key,
      count,
      baseline: sample?.baseline ?? null,
      rangeLow: sample?.rangeLow ?? null,
      rangeHigh: sample?.rangeHigh ?? null,
    });
  }
  return frames;
}

// ---------- 색 ----------

/** 채도를 낮춘 색(페이스메이커 구분). 투명도는 건드리지 않는다 */
export function desaturateColor(hex: string, amount = 0.55): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff;
  const g = (n >> 8) & 0xff;
  const b = n & 0xff;
  const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const mix = (c: number) => Math.round(c + (gray - c) * Math.min(1, Math.max(0, amount)));
  const toHex = (c: number) => c.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}
