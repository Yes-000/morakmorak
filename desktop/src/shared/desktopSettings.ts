// 데스크톱 전용 표시·상호작용 설정. 기존 기록 데이터(morakmorak-desktop:v2)와
// 모바일 연동 규격은 건드리지 않고 별도 localStorage 키에 저장한다.
// 로컬 무대 그룹·주민 상태·음악은 이 기기 안의 로컬 값이다. 서버 그룹은
// 별도로 불러와 표시하고 파일·grow 전송 대상으로만 고른다.

import type { PresenceMode, PresenceState } from './presence';
import {
  normalizeAppliedCustomCharacter,
  type AppliedCustomCharacter,
} from './customCharacter';

export type { AppliedCustomCharacter };

export type { PresenceMode };
export type CharacterKind =
  | 'cushion'
  | 'tteok'
  | 'sprout'
  | 'cloud'
  | 'bun'
  | 'pudding'
  | 'potato'
  | 'chestnut'
  | 'fishbread'
  | 'hotteok'
  | 'yakgwa'
  | 'macaron'
  | 'donut'
  | 'cupcake'
  | 'jelly'
  | 'cottoncandy';
export type BubbleTheme = 'cream' | 'mint' | 'sky' | 'rose' | 'ink';
/** 패널 테마. 모바일과 같은 밝게/어둡게/시스템. 기본은 밝게(light) */
export type ThemeMode = 'light' | 'dark' | 'system';
export type StageEdge = 'bottom' | 'top' | 'left' | 'right';
/** 수동으로 고른 상태 값. 유효 상태 결정은 shared/presence.ts 참고 */
export type ManualPresence = PresenceState;

export const CHARACTER_KINDS: { id: CharacterKind; label: string }[] = [
  { id: 'cushion', label: '방석' },
  { id: 'tteok', label: '떡' },
  { id: 'cloud', label: '구름' },
  { id: 'sprout', label: '새싹' },
  { id: 'bun', label: '찐빵' },
  { id: 'pudding', label: '푸딩' },
  { id: 'potato', label: '감자' },
  { id: 'chestnut', label: '밤' },
  { id: 'fishbread', label: '붕어빵' },
  { id: 'hotteok', label: '호떡' },
  { id: 'yakgwa', label: '약과' },
  { id: 'macaron', label: '마카롱' },
  { id: 'donut', label: '도넛' },
  { id: 'cupcake', label: '컵케이크' },
  { id: 'jelly', label: '젤리' },
  { id: 'cottoncandy', label: '솜사탕' },
];

export const CHARACTER_COLORS = [
  '#fdeeda', '#96d09b', '#afd0ee', '#fab9be', '#cdbce8',
  '#f9c89b', '#fcd878', '#9fd8c9', '#f6a08c', '#d9b48f',
];

export const BUBBLE_THEMES: { id: BubbleTheme; label: string }[] = [
  { id: 'cream', label: '크림' },
  { id: 'mint', label: '민트' },
  { id: 'sky', label: '하늘' },
  { id: 'rose', label: '장미' },
  { id: 'ink', label: '먹색' },
];

export const STATUS_EMOJIS = ['🌿', '☕', '🎧', '💻', '🌙', '🍚', '🚶', '💪', '📚', '😴'];

export interface FriendGroup {
  id: string;
  name: string;
  /** 이 그룹 무대에 앉는 캐릭터 id 목록(주민/등록 친구 공통, 로컬 전용) */
  memberIds: string[];
}

export interface DesktopSettings {
  statusMessage: string;
  statusEmoji: string;
  characterKind: CharacterKind;
  /** 적용 중인 도트 캐릭터(공유/내 복사본). null이면 프리셋 종류·색을 쓴다 */
  customCharacter: AppliedCustomCharacter | null;
  musicSharing: boolean;
  musicTitle: string;
  /** 세부(곡) 링크. 비어 있으면 이름 검색 링크로 폴백한다. */
  musicUrl: string;
  soundOn: boolean;
  /** 던지기·맞기 소리. 기본 켜짐, 말풍선 소리(soundOn)가 꺼지면 함께 꺼진다. */
  throwSound: boolean;
  /** 앱 밖 알림: 패널을 보고 있지 않을 때 채팅·파일·말랑공을 OS 알림으로 알린다. */
  notifyOutside: boolean;
  /** 글자 크기 배율(패널·도크). 1 / 1.125 / 1.25 중 하나. */
  textScale: number;
  /** 움직임 줄이기 강제 켜기. 기기 설정과 별개로 켤 수 있다. */
  reduceMotion: boolean;
  /** 0~1 */
  soundVolume: number;
  /** 캐릭터 크기 배율. 모바일과 같은 0.6~1.6(60~160%), 기본 1(100%) */
  charSize: number;
  showNameplate: boolean;
  /** 말풍선 기본 표시 시간(초) 3~12. 실제 시간은 글자 수에 비례해 늘어난다 */
  bubbleSeconds: number;
  /** 말풍선 글자 크기 배율 0.85~1.3 */
  bubbleSize: number;
  /** 말풍선 투명도 0.55~1 */
  bubbleOpacity: number;
  bubbleTheme: BubbleTheme;
  stageEdge: StageEdge;
  /** 캐릭터 불투명도 0.5~1(모바일과 같은 50~100%) */
  charOpacity: number;
  alwaysOnTop: boolean;
  launchAtLogin: boolean;
  /** 자동 판정: 이 시간(분) 동안 입력이 없으면 자리비움. 0이면 자리비움 전환 없음(1시간 오프라인은 유지) */
  awayMinutes: number;
  /** 조용히 모드: 말풍선·효과음을 끄고 캐릭터를 옅게 */
  quiet: boolean;
  /** 가림 모드: 개수 행·발자국·개수 칩을 숨기고 페이스메이커도 기본으로 숨긴다 */
  conceal: boolean;
  /** 테마 선택(밝게/어둡게/시스템). 기본은 밝게다 */
  themeMode: ThemeMode;
  /** 구버전 호환용 파생값(themeMode==='dark'). 새 코드는 themeMode를 쓴다 */
  darkMode: boolean;
  /** 머리 위 김 표시. 전원 동일하고 개수·상태와 무관하다 */
  showSteam: boolean;
  /** 상태 결정 방식. 기본 'auto'(자동 판정), 'manual'이면 manualPresence를 유지 */
  presenceMode: PresenceMode;
  /** 수동으로 고른 상태. 자동 모드에서도 보존돼 수동으로 돌아오면 그대로 쓴다 */
  manualPresence: ManualPresence;
  groups: FriendGroup[];
  activeGroupId: string;
  /** 숨은 친밀감 내부 점수(주민 id별). 화면에 수치 표시 없음, 부재로 줄지 않음 */
  intimacy: Record<string, number>;
}

export const DEFAULT_GROUPS: FriendGroup[] = [
  { id: 'group-1', name: '옆자리', memberIds: ['seoyeon', 'jiho', 'minjun'] },
  { id: 'group-2', name: '작업실', memberIds: ['jiho', 'minjun'] },
  { id: 'group-3', name: '밤 산책', memberIds: ['seoyeon'] },
];

export function defaultDesktopSettings(): DesktopSettings {
  return {
    statusMessage: '옆자리를 지키는 중',
    statusEmoji: '🌿',
    characterKind: 'cushion',
    customCharacter: null,
    musicSharing: false,
    musicTitle: '',
    musicUrl: '',
    soundOn: true,
    throwSound: true,
    notifyOutside: false,
    textScale: 1,
    reduceMotion: false,
    soundVolume: 0.6,
    charSize: 1,
    showNameplate: true,
    bubbleSeconds: 6,
    bubbleSize: 1,
    bubbleOpacity: 1,
    bubbleTheme: 'cream',
    stageEdge: 'bottom',
    charOpacity: 1,
    alwaysOnTop: true,
    launchAtLogin: false,
    awayMinutes: 5,
    quiet: false,
    conceal: false,
    themeMode: 'light',
    darkMode: false,
    showSteam: true,
    presenceMode: 'auto',
    manualPresence: 'online',
    groups: DEFAULT_GROUPS.map((g) => ({ ...g, memberIds: [...g.memberIds] })),
    activeGroupId: 'group-1',
    intimacy: {},
  };
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : fallback;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
    ? (v as T)
    : fallback;
}

/** 자동 자리비움은 모바일과 같은 안 함/1/3/5/10분만 쓴다(구버전 값은 가까운 값으로) */
function snapAwayMinutes(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const options = [0, 1, 3, 5, 10];
  return options.reduce((best, o) =>
    Math.abs(o - v) < Math.abs(best - v) ? o : best,
  );
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function str(v: unknown, fallback: string, maxLen: number): string {
  return typeof v === 'string' ? v.slice(0, maxLen) : fallback;
}

/** 저장된 값을 검증·보정해 항상 완전한 설정을 돌려준다(구버전/깨진 값 안전).
 * 구버전의 배경 테마(bgTheme/stageOpacity)는 무대가 투명해져 무시한다. */
function normalizeIntimacy(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(v as Record<string, unknown>).slice(0, 24)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key.slice(0, 40)] = Math.min(999, Math.max(0, Math.floor(value)));
    }
  }
  return out;
}

export function normalizeDesktopSettings(raw: unknown): DesktopSettings {
  const d = defaultDesktopSettings();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;

  let groups = d.groups;
  if (Array.isArray(r.groups)) {
    const parsed = r.groups
      .filter((g): g is Record<string, unknown> => Boolean(g) && typeof g === 'object')
      .slice(0, 3)
      .map((g, i) => ({
        id: typeof g.id === 'string' && g.id ? g.id : `group-${i + 1}`,
        name: str(g.name, DEFAULT_GROUPS[i]?.name ?? `그룹 ${i + 1}`, 12) || `그룹 ${i + 1}`,
        memberIds: Array.isArray(g.memberIds)
          ? g.memberIds.filter((m): m is string => typeof m === 'string').slice(0, 12)
          : [],
      }));
    if (parsed.length > 0) groups = parsed;
  }
  const activeGroupId =
    typeof r.activeGroupId === 'string' && groups.some((g) => g.id === r.activeGroupId)
      ? r.activeGroupId
      : groups[0].id;
  // 모바일과 같은 밝게/어둡게/시스템. themeMode가 없는 구버전 값은
  // 기존 darkMode 선택을 이어받는다.
  const themeMode = oneOf(
    r.themeMode,
    ['light', 'dark', 'system'],
    bool(r.darkMode, false) ? 'dark' : 'light',
  );

  return {
    statusMessage: str(r.statusMessage, d.statusMessage, 30),
    statusEmoji: str(r.statusEmoji, d.statusEmoji, 4) || d.statusEmoji,
    characterKind: oneOf(
      r.characterKind,
      ['cushion', 'tteok', 'sprout', 'cloud', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy'],
      d.characterKind,
    ),
    customCharacter: normalizeAppliedCustomCharacter(r.customCharacter),
    musicSharing: bool(r.musicSharing, d.musicSharing),
    musicTitle: str(r.musicTitle, d.musicTitle, 40),
    musicUrl: str(r.musicUrl, d.musicUrl, 500),
    soundOn: bool(r.soundOn, d.soundOn),
    throwSound: bool(r.throwSound, d.throwSound),
    notifyOutside: bool(r.notifyOutside, d.notifyOutside),
    textScale: [1, 1.125, 1.25].includes(r.textScale as number)
      ? (r.textScale as number)
      : 1,
    reduceMotion: bool(r.reduceMotion, d.reduceMotion),
    soundVolume: clampNum(r.soundVolume, 0, 1, d.soundVolume),
    charSize: clampNum(r.charSize, 0.6, 1.6, d.charSize),
    showNameplate: bool(r.showNameplate, d.showNameplate),
    bubbleSeconds: clampNum(r.bubbleSeconds, 3, 12, d.bubbleSeconds),
    bubbleSize: clampNum(r.bubbleSize, 0.85, 1.25, d.bubbleSize),
    bubbleOpacity: clampNum(r.bubbleOpacity, 0.55, 1, d.bubbleOpacity),
    bubbleTheme: oneOf(r.bubbleTheme, ['cream', 'mint', 'sky', 'rose', 'ink'], d.bubbleTheme),
    stageEdge: oneOf(r.stageEdge, ['bottom', 'top', 'left', 'right'], d.stageEdge),
    charOpacity: clampNum(r.charOpacity, 0.5, 1, d.charOpacity),
    alwaysOnTop: bool(r.alwaysOnTop, d.alwaysOnTop),
    launchAtLogin: bool(r.launchAtLogin, d.launchAtLogin),
    awayMinutes: snapAwayMinutes(r.awayMinutes, d.awayMinutes),
    quiet: bool(r.quiet, d.quiet),
    conceal: bool(r.conceal, d.conceal),
    themeMode,
    darkMode: themeMode === 'dark',
    showSteam: bool(r.showSteam, d.showSteam),
    // presenceMode가 없는 구버전 설정은 자동이 기본이고, 기존 manualPresence는
    // 수동 값으로 그대로 보존한다(수동으로 바꾸면 그 값이 적용된다).
    presenceMode: oneOf(r.presenceMode, ['auto', 'manual'], d.presenceMode),
    manualPresence: oneOf(r.manualPresence, ['online', 'away', 'offline'], d.manualPresence),
    groups,
    activeGroupId,
    // 구버전 저장값의 discoveryCardSeen(설정 발견 카드)은 읽지 않고 버린다.
    // 구버전이 저장한 제거된 기능의 필드는 읽지 않고 버린다(다음 저장에서 사라진다).
    intimacy: normalizeIntimacy(r.intimacy),
  };
}

/** 활성 그룹. 없으면 첫 그룹. */
export function activeGroup(settings: DesktopSettings): FriendGroup {
  return settings.groups.find((g) => g.id === settings.activeGroupId) ?? settings.groups[0];
}

/**
 * 무대에 앉을 친구 id를 그룹 순서대로 고른다.
 * 등록 친구가 그룹에 하나도 없으면(처음 등록 직후 등) 등록 친구 전체를 보여줘
 * 친구가 사라진 것처럼 보이지 않게 한다.
 */
export function stageMemberIds(
  settings: DesktopSettings,
  allFriendIds: string[],
  hasRegisteredFriends: boolean,
): string[] {
  const group = activeGroup(settings);
  const members = group.memberIds.filter((id) => allFriendIds.includes(id));
  if (members.length === 0 && hasRegisteredFriends) return allFriendIds.slice(0, 6);
  return members.slice(0, 6);
}

/** 실제 적용 테마. 시스템이면 OS 설정을 따른다(모바일과 같다). */
export function resolveTheme(
  mode: ThemeMode,
  systemDark = false,
): 'light' | 'dark' {
  if (mode === 'system') return systemDark ? 'dark' : 'light';
  return mode;
}
