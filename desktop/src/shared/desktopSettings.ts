// 데스크톱 전용 표시·상호작용 설정. 기존 기록 데이터(morakmorak-desktop:v2)와
// 모바일 연동 규격은 건드리지 않고 별도 localStorage 키에 저장한다.
// 서버가 없어 그룹·친구 상태·음악은 이 기기 안의 로컬/데모 값이다.

export type CharacterKind = 'cushion' | 'tteok' | 'sprout' | 'cloud';
export type BubbleTheme = 'cream' | 'mint' | 'sky' | 'rose' | 'ink';
export type StageEdge = 'bottom' | 'top';
export type BgTheme = 'none' | 'meadow' | 'dusk' | 'night' | 'snow';
export type ManualPresence = 'online' | 'away' | 'offline';

export const CHARACTER_KINDS: { id: CharacterKind; label: string }[] = [
  { id: 'cushion', label: '방석' },
  { id: 'tteok', label: '떡' },
  { id: 'sprout', label: '새싹' },
  { id: 'cloud', label: '구름' },
];

export const CHARACTER_COLORS = [
  '#F3E5C8', '#C9D8B6', '#BFD3DD', '#EBC7A8',
  '#DCCBE8', '#F2C9C4', '#B8C9E8', '#D9D2C4',
];

export const BUBBLE_THEMES: { id: BubbleTheme; label: string }[] = [
  { id: 'cream', label: '크림' },
  { id: 'mint', label: '민트' },
  { id: 'sky', label: '하늘' },
  { id: 'rose', label: '장미' },
  { id: 'ink', label: '먹색' },
];

export const BG_THEMES: { id: BgTheme; label: string }[] = [
  { id: 'none', label: '투명' },
  { id: 'meadow', label: '초원' },
  { id: 'dusk', label: '노을' },
  { id: 'night', label: '밤' },
  { id: 'snow', label: '눈밭' },
];

export const STATUS_EMOJIS = ['🌿', '☕', '🎧', '📚', '🌙', '🔥', '💪', '🍚', '🚶', '😴'];

export interface FriendGroup {
  id: string;
  name: string;
  /** 이 그룹 무대에 앉는 친구 id 목록(데모/등록 친구 공통, 로컬 전용) */
  memberIds: string[];
}

export interface DesktopSettings {
  statusMessage: string;
  statusEmoji: string;
  characterKind: CharacterKind;
  musicSharing: boolean;
  musicTitle: string;
  soundOn: boolean;
  /** 0~1 */
  soundVolume: number;
  /** 캐릭터 크기 배율 0.75~1.35 */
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
  /** 무대 배경 투명도 0~1 */
  stageOpacity: number;
  /** 캐릭터 투명도 0.4~1 */
  charOpacity: number;
  alwaysOnTop: boolean;
  launchAtLogin: boolean;
  /** 이 시간(분) 동안 입력이 없으면 쉬는 중으로 표시. 0이면 자동 전환 없음 */
  awayMinutes: number;
  /** 조용히 모드: 말풍선·효과음을 끄고 캐릭터를 옅게 */
  quiet: boolean;
  darkMode: boolean;
  bgTheme: BgTheme;
  manualPresence: ManualPresence;
  groups: FriendGroup[];
  activeGroupId: string;
}

export const DEFAULT_GROUPS: FriendGroup[] = [
  { id: 'group-1', name: '옆자리', memberIds: ['seoyeon', 'jiho', 'minjun'] },
  { id: 'group-2', name: '작업실', memberIds: ['jiho', 'minjun'] },
  { id: 'group-3', name: '밤 산책', memberIds: ['seoyeon'] },
];

export function defaultDesktopSettings(): DesktopSettings {
  return {
    statusMessage: '오늘도 한 칸이면 돼요',
    statusEmoji: '🌿',
    characterKind: 'cushion',
    musicSharing: false,
    musicTitle: '',
    soundOn: true,
    soundVolume: 0.5,
    charSize: 1,
    showNameplate: true,
    bubbleSeconds: 6,
    bubbleSize: 1,
    bubbleOpacity: 1,
    bubbleTheme: 'cream',
    stageEdge: 'bottom',
    stageOpacity: 0.8,
    charOpacity: 1,
    alwaysOnTop: true,
    launchAtLogin: false,
    awayMinutes: 5,
    quiet: false,
    darkMode: false,
    bgTheme: 'meadow',
    manualPresence: 'online',
    groups: DEFAULT_GROUPS.map((g) => ({ ...g, memberIds: [...g.memberIds] })),
    activeGroupId: 'group-1',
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

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function str(v: unknown, fallback: string, maxLen: number): string {
  return typeof v === 'string' ? v.slice(0, maxLen) : fallback;
}

/** 저장된 값을 검증·보정해 항상 완전한 설정을 돌려준다(구버전/깨진 값 안전). */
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

  return {
    statusMessage: str(r.statusMessage, d.statusMessage, 40),
    statusEmoji: str(r.statusEmoji, d.statusEmoji, 4) || d.statusEmoji,
    characterKind: oneOf(r.characterKind, ['cushion', 'tteok', 'sprout', 'cloud'], d.characterKind),
    musicSharing: bool(r.musicSharing, d.musicSharing),
    musicTitle: str(r.musicTitle, d.musicTitle, 60),
    soundOn: bool(r.soundOn, d.soundOn),
    soundVolume: clampNum(r.soundVolume, 0, 1, d.soundVolume),
    charSize: clampNum(r.charSize, 0.75, 1.35, d.charSize),
    showNameplate: bool(r.showNameplate, d.showNameplate),
    bubbleSeconds: clampNum(r.bubbleSeconds, 3, 12, d.bubbleSeconds),
    bubbleSize: clampNum(r.bubbleSize, 0.85, 1.3, d.bubbleSize),
    bubbleOpacity: clampNum(r.bubbleOpacity, 0.55, 1, d.bubbleOpacity),
    bubbleTheme: oneOf(r.bubbleTheme, ['cream', 'mint', 'sky', 'rose', 'ink'], d.bubbleTheme),
    stageEdge: oneOf(r.stageEdge, ['bottom', 'top'], d.stageEdge),
    stageOpacity: clampNum(r.stageOpacity, 0, 1, d.stageOpacity),
    charOpacity: clampNum(r.charOpacity, 0.4, 1, d.charOpacity),
    alwaysOnTop: bool(r.alwaysOnTop, d.alwaysOnTop),
    launchAtLogin: bool(r.launchAtLogin, d.launchAtLogin),
    awayMinutes: clampNum(r.awayMinutes, 0, 60, d.awayMinutes),
    quiet: bool(r.quiet, d.quiet),
    darkMode: bool(r.darkMode, d.darkMode),
    bgTheme: oneOf(r.bgTheme, ['none', 'meadow', 'dusk', 'night', 'snow'], d.bgTheme),
    manualPresence: oneOf(r.manualPresence, ['online', 'away', 'offline'], d.manualPresence),
    groups,
    activeGroupId,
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
