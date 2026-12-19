// 상주 주민: 원래 무대에 사는 캐릭터들. 사람인 척하지 않는다 —
// 실시간 상태·활동·개수를 흉내 내지 않고, 이름·성격·일과를 가진
// 주민으로 짧게 반응한다. 한마디에 개수·흡연 언급은 없고, 부재를
// 벌주는 연출(시무룩·기다렸어요·배고픔)도 없다.

import type { CharacterKind } from './desktopSettings';
import { dateKey } from './quit';

export type ResidentPose =
  | 'sit'
  | 'lie'
  | 'spin'
  | 'stretch'
  | 'hide'
  | 'peek'
  | 'jump';

export interface Resident {
  id: string;
  name: string;
  kind: CharacterKind;
  color: string;
  statusEmoji: string;
  /** 성격 한 줄(친구·그룹 목록에 표시) */
  personality: string;
  /** 일과 한 줄 */
  routineLabel: string;
  /** 종류별 시그니처 행동 */
  signature: ResidentPose;
  /** 일과 시작 시각 오프셋(시간) — 주민마다 생활 리듬이 다르다 */
  dayShiftHours: number;
  chatter: readonly string[];
}

export const RESIDENTS: Resident[] = [
  {
    id: 'seoyeon',
    name: '서연',
    kind: 'sprout',
    color: '#C9D8B6',
    statusEmoji: '🌿',
    personality: '차분하게 옆자리를 지키는 주민',
    routineLabel: '아침 기지개 · 점심 졸기 · 밤 잠자기',
    signature: 'stretch',
    dayShiftHours: 0,
    chatter: ['옆자리 지킬게요', '물 한 모금 어때요?', '천천히 가도 돼요'],
  },
  {
    id: 'jiho',
    name: '지호',
    kind: 'cloud',
    color: '#BFD3DD',
    statusEmoji: '📚',
    personality: '조용히 구석을 좋아하는 주민',
    routineLabel: '늦은 아침 · 오후 집중 · 밤 잠자기',
    signature: 'hide',
    dayShiftHours: 1,
    chatter: ['조금만 더 하면 돼요', '어깨 한번 펴볼까요?', '오늘도 옆에 있어요'],
  },
  {
    id: 'minjun',
    name: '민준',
    kind: 'tteok',
    color: '#EBC7A8',
    statusEmoji: '🎧',
    personality: '느긋하게 리듬 타는 주민',
    routineLabel: '느린 아침 · 점심 산책 · 밤 졸기',
    signature: 'spin',
    dayShiftHours: 2,
    chatter: ['노래 한 곡 같이 들을까요?', '리듬 타는 중이에요', '쉬엄쉬엄 가요'],
  },
];

/** 캐릭터 종류별 시그니처 행동 16종 */
export const SIGNATURE_BY_KIND: Record<CharacterKind, ResidentPose> = {
  cushion: 'lie', // 엎드리기
  tteok: 'spin', // 한 바퀴
  sprout: 'stretch', // 기지개
  cloud: 'hide', // 숨기
  bun: 'jump', // 통통 뛰기
  pudding: 'lie', // 말랑하게 엎드리기
  potato: 'sit', // 묵직하게 앉기
  chestnut: 'peek', // 빼꼼
  fishbread: 'spin', // 붕어빵
  hotteok: 'lie', // 호떡
  yakgwa: 'stretch', // 약과
  macaron: 'jump', // 마카롱
  donut: 'spin', // 도넛
  cupcake: 'jump', // 컵케이크
  jelly: 'lie', // 젤리
  cottoncandy: 'peek', // 솜사탕
};

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export function seasonOf(now: Date): Season {
  const m = now.getMonth() + 1;
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

export const SEASON_LABEL: Record<Season, string> = {
  spring: '봄',
  summer: '여름',
  autumn: '가을',
  winter: '겨울',
};

/** 계절 색감: 주민 색을 계절 틴트 쪽으로 살짝 섞는다(수집·교체 아님, 자동) */
const SEASON_TINT: Record<Season, string> = {
  spring: '#F6D9E2',
  summer: '#BFE3D8',
  autumn: '#EBC7A8',
  winter: '#D7E2EE',
};

export function seasonalColor(hex: string, now: Date, amount = 0.18): string {
  const parse = (h: string) => {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(h.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff] as const;
  };
  const base = parse(hex);
  const tint = parse(SEASON_TINT[seasonOf(now)]);
  if (!base || !tint) return hex;
  const mix = base.map((c, i) => Math.round(c + (tint[i] - c) * amount));
  return `#${mix.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** 날짜 seed 해시(결정적). 같은 날 같은 배치·한마디, 수집 요소 아님 */
export function dateSeed(now: Date, salt = ''): number {
  const text = `${dateKey(now)}|${salt}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 날짜 seed로 주민 배치 순서를 정한다(그날의 배치) */
export function seededResidentOrder<T extends { id: string }>(items: T[], now: Date): T[] {
  return [...items].sort((a, b) => dateSeed(now, a.id) - dateSeed(now, b.id));
}

export interface ResidentRoutine {
  presence: 'online' | 'away' | 'offline';
  /** 일과 문구(호버에만) */
  label: string;
  /** 지금 자세 힌트(기지개/졸기/잠자기) */
  pose: ResidentPose | null;
}

/**
 * 주민 일과: 아침 스트레칭, 점심 졸기, 밤 잠자기. 주말은 한 시간
 * 늦게 시작한다. 권한 없이 날짜·시각만 쓴다.
 */
export function residentRoutine(resident: Resident, now: Date): ResidentRoutine {
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  const hour = now.getHours() - resident.dayShiftHours - (weekend ? 1 : 0);
  if (hour >= 6 && hour < 9) return { presence: 'online', label: '아침 기지개 중', pose: 'stretch' };
  if (hour >= 12 && hour < 14) return { presence: 'away', label: '점심 먹고 졸고 있어요', pose: 'sit' };
  if (hour >= 23 || hour < 6) return { presence: 'offline', label: '자고 있어요', pose: null };
  if (hour >= 21) return { presence: 'away', label: '밤이라 졸고 있어요', pose: 'sit' };
  return { presence: 'online', label: weekend ? '주말이라 느긋해요' : '옆자리 지키는 중', pose: null };
}

// ---------- 숨은 친밀감 (수치 표시 없음) ----------

/** 내부 점수만 쌓이고 화면에 게이지·레벨은 없다. 부재로 줄지 않는다 */
export function bumpIntimacy(
  intimacy: Record<string, number>,
  id: string,
  amount = 1,
): Record<string, number> {
  const next = Math.min(999, Math.max(0, (intimacy[id] ?? 0) + amount));
  return { ...intimacy, [id]: next };
}

export type IntimacyTier = 'new' | 'familiar' | 'close';

export function intimacyTier(score: number): IntimacyTier {
  if (score >= 30) return 'close';
  if (score >= 10) return 'familiar';
  return 'new';
}

/** 친밀할수록 인사말이 조금 달라진다. 개수·흡연 언급 없음 */
export function residentGreeting(resident: Resident, now: Date, score: number): string {
  const tier = intimacyTier(score);
  const hour = now.getHours();
  if (tier === 'close') return hour < 12 ? '왔네요, 옆자리 비워뒀어요' : '오늘도 옆에 앉을게요';
  if (tier === 'familiar') return '안녕하세요, 옆자리 비어 있어요';
  return resident.chatter[dateSeed(now, resident.id) % resident.chatter.length];
}

const SEASON_LINES: Record<Season, string[]> = {
  spring: ['봄바람이 살랑해요', '새싹이 올라오는 계절이에요'],
  summer: ['그늘에서 쉬엄쉬엄 가요', '물 한 모금 어때요?'],
  autumn: ['바람이 선선해졌어요', '낙엽 밟는 소리가 좋아요'],
  winter: ['따뜻하게 입고 다녀요', '김 모락모락 나는 계절이에요'],
};

const TIME_LINES: { until: number; lines: string[] }[] = [
  { until: 9, lines: ['아침이에요, 기지개 한번 해요', '천천히 시작해요'] },
  { until: 12, lines: ['오전도 옆에 있어요', '어깨 한번 펴볼까요?'] },
  { until: 14, lines: ['점심 먹고 졸려요', '쉬엄쉬엄 가요'] },
  { until: 18, lines: ['오후도 옆자리 지킬게요', '천천히 가도 돼요'] },
  { until: 22, lines: ['저녁 바람이 좋아요', '오늘도 수고했어요'] },
  { until: 24, lines: ['밤이에요, 조용히 옆에 있을게요', '쉬는 시간이에요'] },
];

/** 시간대·요일·계절·친밀감 맥락 한마디(날짜 seed로 그날 고정) */
export function residentLine(resident: Resident, now: Date, score = 0): string {
  const seed = dateSeed(now, `${resident.id}|${now.getHours()}`);
  const pool: string[] = [];
  pool.push(...SEASON_LINES[seasonOf(now)]);
  const time = TIME_LINES.find((t) => now.getHours() < t.until);
  if (time) pool.push(...time.lines);
  if (now.getDay() === 0 || now.getDay() === 6) pool.push('주말이라 느긋해요');
  if (intimacyTier(score) !== 'new') pool.push(residentGreeting(resident, now, score));
  pool.push(...resident.chatter);
  return pool[seed % pool.length];
}

// ---------- 고유행동·상호작용 결정 (빈도 상한, 조용히 모드 정지) ----------
// PLAN_MAIN_FEEL F: 요즘의 나를 시끄럽게 만드는 대신 주민 자율 말풍선·
// 고유행동 빈도를 낮춰 무대 시선이 나+요즘의 나 쌍으로 모이게 한다.

/** 주민 한 명의 고유행동 최소 간격 */
export const RESIDENT_ACTION_MIN_INTERVAL_MS = 90_000;
/** 고유행동 점검 주기 */
export const RESIDENT_ACTION_TICK_MS = 35_000;
/** 주민 자율 한마디가 뜨기까지의 최소·추가 무작위 지연 */
export const RESIDENT_AMBIENT_MIN_MS = 45_000;
export const RESIDENT_AMBIENT_SPREAD_MS = 35_000;
/** 옆에 앉기 첫 시도·반복 주기 */
export const SIT_BESIDE_FIRST_MS = 75_000;
export const SIT_BESIDE_INTERVAL_MS = 150_000;
/**
 * +1 직후 주민 자율 말풍선을 멈추는 시간 (PLAN_MAIN_FEEL G).
 * 장면의 주인공 순간(거리 좁혀짐)을 비운다. 내 채팅에 대한 반응은 멈추지 않는다.
 */
export const PLUS_ONE_RESIDENT_QUIET_MS = 4_000;

/** +1 직후 정적 구간인지. quietUntilMs는 마지막 +1 시각 + PLUS_ONE_RESIDENT_QUIET_MS. */
export function isResidentBubbleQuiet(quietUntilMs: number, nowMs: number): boolean {
  return nowMs < quietUntilMs;
}

export interface ActionGateInput {
  quiet: boolean;
  nowMs: number;
  lastActionAtMs: number;
  presence: 'online' | 'away' | 'offline';
}

/** 고유행동·빼꼼 등 자발 행동 게이트: 조용히 모드·잠자기·빈도 상한에서 정지 */
export function canResidentAct(input: ActionGateInput): boolean {
  if (input.quiet) return false;
  if (input.presence === 'offline') return false;
  return input.nowMs - input.lastActionAtMs >= RESIDENT_ACTION_MIN_INTERVAL_MS;
}

/** 공 되던지기 확률. 친밀할수록 잘 받아 되던지고, 가끔 놓친다 */
export function ballReturnChance(score: number): number {
  const tier = intimacyTier(score);
  return tier === 'close' ? 0.9 : tier === 'familiar' ? 0.75 : 0.6;
}

export function shouldReturnBall(random: number, score: number, quiet: boolean): boolean {
  if (quiet) return false;
  return random < ballReturnChance(score);
}

/** 되던질 때 가끔 놓치는지(친밀하면 공을 주워 온다) */
export function ballMissed(random: number, score: number): boolean {
  return random < (intimacyTier(score) === 'close' ? 0.08 : 0.18);
}

/** 점프 늦게 따라 하기 지연(ms). 주민마다 조금씩 다르다 */
export function followJumpDelayMs(resident: Resident, index: number): number {
  return 350 + index * 220 + resident.dayShiftHours * 60;
}

/** 옆에 앉기 빈도: 친밀할수록 자주. 부재 벌주기 없음 (F: 전체 빈도 하향) */
export function sitBesideChance(score: number): number {
  const tier = intimacyTier(score);
  return tier === 'close' ? 0.5 : tier === 'familiar' ? 0.3 : 0.15;
}
