// 무대 생활 (PLAN_ADDITIONS 2-2·2-3·2-4).
// 주민 고유행동, 시간대·요일·계절 변화, 숨은 친밀감의 순수 판정.
// 원칙: 수치·게이지·레벨을 화면에 내지 않고, 부재를 벌주지 않으며,
// 개수·흡연을 한마디에 언급하지 않는다. 수집/도감/FOMO 없음 —
// 계절 소품은 자동 교체되고 놓쳐도 손해가 없다. 날짜·시각만 쓴다.
import type { CharacterVariant } from '../ui/prefs';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export function seasonOf(date: Date): Season {
  const m = date.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

/** 계절 소품·색감. 무대 가장자리에 하나만 조용히 놓인다. */
export const SEASON_DECOR: Record<Season, { prop: string; label: string; tint: string }> = {
  spring: { prop: '🌸', label: '봄꽃', tint: '#f7e3ea' },
  summer: { prop: '🌿', label: '여름 잎', tint: '#fdeed3' },
  autumn: { prop: '🍂', label: '가을 낙엽', tint: '#f3e5d3' },
  winter: { prop: '❄️', label: '겨울 눈', tint: '#e6edf4' },
};

export type DayPart = 'morning' | 'midday' | 'afternoon' | 'evening' | 'night';

export function dayPartOf(hour: number): DayPart {
  if (hour >= 5 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 14) return 'midday';
  if (hour >= 14 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

/** 주민 일과 자세. 아침 스트레칭, 점심 졸기, 밤 잠자기. */
export type RoutinePose = 'stretch' | 'doze' | 'sleep' | 'walk' | 'idle';

export function routinePose(hour: number, seedOffset = 0): RoutinePose {
  const part = dayPartOf(hour);
  if (part === 'morning') return seedOffset % 2 === 0 ? 'stretch' : 'walk';
  if (part === 'midday') return seedOffset % 3 === 0 ? 'doze' : 'idle';
  if (part === 'night') return 'sleep';
  if (part === 'evening') return seedOffset % 2 === 0 ? 'idle' : 'walk';
  return 'walk';
}

/** 캐릭터 종류별 시그니처 행동. */
export type SignatureAction = 'flop' | 'spin' | 'stretch' | 'hide';

export const SIGNATURE_BY_VARIANT: Record<CharacterVariant, SignatureAction> = {
  cushion: 'flop', // 방석: 엎드리기
  tteok: 'spin', // 떡: 한 바퀴
  cloud: 'hide', // 구름: 숨기(가장자리 빼꼼과 짝)
  sprout: 'stretch', // 새싹: 기지개
  bun: 'stretch', // 찐빵: 따끈하게 기지개
  pudding: 'flop', // 푸딩: 출렁 엎드리기
  potato: 'spin', // 감자: 데굴 한 바퀴
  chestnut: 'hide', // 밤: 모자 뒤로 숨기
  fishbread: 'spin', // 붕어빵
  hotteok: 'flop', // 호떡
  yakgwa: 'stretch', // 약과
  macaron: 'spin', // 마카롱
  donut: 'spin', // 도넛
  cupcake: 'stretch', // 컵케이크
  jelly: 'flop', // 젤리
  cottoncandy: 'hide', // 솜사탕
};

/** 날짜 seed. 같은 날은 같은 배치·한마디, 다음 날은 조용히 바뀐다. */
export function dateSeed(dateKey: string, salt = ''): number {
  let hash = 2166136261;
  const text = `${dateKey}|${salt}`;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

/** 날짜 seed로 고르는 그날의 자리 오프셋(-6..6%). */
export function dailySpotOffset(dateKey: string, name: string): number {
  return Math.round((dateSeed(dateKey, name) - 0.5) * 12);
}

const DAY_PART_LINES: Record<DayPart, string[]> = {
  morning: ['아침 공기 좋아요', '기지개 한 번 펴요', '오늘도 옆자리예요'],
  midday: ['점심 먹고 졸려요', '물 한 모금 어때요?', '햇볕이 따뜻해요'],
  afternoon: ['오후도 천천히 가요', '옆에 앉아 있어요', '어깨 한번 펴볼까요?'],
  evening: ['저녁 바람이 시원해요', '오늘 하루 수고했어요', '옆자리 지킬게요'],
  night: ['밤이 조용해요', '천천히 쉬어요', '내일 또 봐요'],
};

const WEEKDAY_LINES: Record<number, string> = {
  1: '월요일도 옆자리부터예요',
  5: '금요일이에요, 조금만 더 가요',
  6: '주말엔 천천히 걸어요',
  0: '일요일엔 느긋하게 있어요',
};

/**
 * 주민 한마디. 시간대·요일·최근 상호작용 기반, 개수·흡연 언급 없음.
 * 같은 날·같은 주민이면 같은 줄이 골라져 하루 동안 일관된다.
 */
export function residentLine(input: {
  name: string;
  date: Date;
  dateKey: string;
  recentInteraction?: 'poke' | 'ball' | 'greet' | null;
  familiar?: boolean;
}): string {
  // 공을 맞은 뒤에는 반응 문구를 만들지 않는다(애니메이션·소리만).
  if (input.recentInteraction === 'poke') return '콕, 받았어요';
  if (input.recentInteraction === 'greet') {
    return input.familiar ? '왔네요, 옆자리 비어 있어요' : '안녕하세요';
  }
  const weekday = WEEKDAY_LINES[input.date.getDay()];
  const pool = weekday
    ? [weekday, ...DAY_PART_LINES[dayPartOf(input.date.getHours())]]
    : DAY_PART_LINES[dayPartOf(input.date.getHours())];
  const idx = Math.floor(dateSeed(input.dateKey, input.name) * pool.length);
  return pool[Math.min(pool.length - 1, idx)];
}

/* ── 숨은 친밀감 ─────────────────────────────────────────────────────
 * 내부 카운터는 화면에 절대 내지 않는다. 오래 안 와도 줄지 않고
 * (부재 벌주기 금지), 시무룩한 연출도 없다. */

export interface Affinity {
  /** 처음 함께한 날(YYYY-MM-DD). 오래 함께할수록 옆 앉기가 잦아진다. */
  firstDay: string;
  throws: number;
  pokes: number;
  greets: number;
  lastInteraction: 'poke' | 'ball' | 'greet' | null;
  lastInteractionAt: number;
}

export function initialAffinity(todayKey: string): Affinity {
  return {
    firstDay: todayKey,
    throws: 0,
    pokes: 0,
    greets: 0,
    lastInteraction: null,
    lastInteractionAt: 0,
  };
}

export function recordAffinity(
  affinity: Affinity,
  kind: 'poke' | 'ball' | 'greet',
  now = Date.now(),
): Affinity {
  return {
    ...affinity,
    throws: affinity.throws + (kind === 'ball' ? 1 : 0),
    pokes: affinity.pokes + (kind === 'poke' ? 1 : 0),
    greets: affinity.greets + (kind === 'greet' ? 1 : 0),
    lastInteraction: kind,
    lastInteractionAt: now,
  };
}

/** 자주 던졌으면 주민이 공을 먼저 주워 온다. */
export function residentFetchesBall(affinity: Affinity): boolean {
  return affinity.throws >= 5;
}

/**
 * 주민이 내 옆에 앉으러 올 확률(한 번의 시도 기준). 함께한 날이
 * 길수록 조금씩 늘고 상한이 있다. 부재로 줄지 않는다.
 */
export function sitBesideChance(affinity: Affinity, todayKey: string): number {
  const days = Math.max(
    0,
    Math.round(
      (Date.parse(`${todayKey}T12:00:00`) - Date.parse(`${affinity.firstDay}T12:00:00`)) /
        86_400_000,
    ),
  );
  return Math.min(0.75, 0.3 + days * 0.03);
}

/** 인사말이 조금씩 달라진다. 수치 표시는 없다. */
export function greetingLine(affinity: Affinity): string {
  if (affinity.greets >= 10) return '옆자리, 늘 비워뒀어요 👋';
  if (affinity.greets >= 3) return '또 왔네요 👋';
  return '안녕하세요! 👋';
}

/** 친숙한 사이인지(인사말·한마디 변형용). 화면에 수치로 내지 않는다. */
export function isFamiliar(affinity: Affinity): boolean {
  return affinity.greets + affinity.pokes + affinity.throws >= 8;
}
