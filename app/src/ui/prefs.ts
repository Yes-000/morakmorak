// 무대·채팅·표시 설정과 로컬 그룹/상주 주민 데이터.
// 기존 기록(AppState, morakmorak:v1)과 분리된 키에 저장하므로
// 내보내기/가져오기 코드를 건드리지 않는다. 서버가 없어 전부 이 기기 안에서만 동작한다.
import type { Affinity } from '../domain/stageLife';
import { initialAffinity } from '../domain/stageLife';

export type CharacterVariant =
  | 'cushion'
  | 'tteok'
  | 'cloud'
  | 'sprout'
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
export type Presence = 'online' | 'away' | 'offline';
/** 상태 결정 방식. 기본은 자동 판정, 상태 버튼을 직접 누르면 수동 고정. */
export type PresenceMode = 'auto' | 'manual';
export type BubbleTheme = 'paper' | 'mint' | 'cream' | 'night' | 'rose';
export type StageTheme = 'auto' | 'cream' | 'mint' | 'sky' | 'sunset' | 'night';
export type DarkMode = 'system' | 'light' | 'dark';
export type StagePosition = 'bottom' | 'top' | 'left' | 'right';

export interface Prefs {
  statusMessage: string;
  statusEmoji: string;
  variant: CharacterVariant;
  /** 수동 모드에서 고정할 상태. 자동 모드에서는 판정값이 우선하고 이 값은 보존만 된다. */
  presence: Presence;
  presenceMode: PresenceMode;
  musicShare: boolean;
  musicTitle: string;
  /** 세부(곡) 링크. 비어 있으면 이름 검색 링크로 폴백한다. */
  musicUrl: string;
  bubbleSound: boolean;
  /** 던지기·맞기 소리. 기본 켜짐, 말풍선 소리(bubbleSound)가 꺼지면 함께 꺼진다. */
  throwSound: boolean;
  soundVolume: number; // 0..1
  characterScale: number; // 0.6..1.6
  showNameplate: boolean;
  /** 이름표에 그룹명 표시. 기본 꺼짐(닉네임만). */
  showGroupName: boolean;
  bubbleDurationScale: number; // 0.5..2
  bubbleScale: number; // 0.85..1.25
  bubbleOpacity: number; // 0.55..1
  bubbleTheme: BubbleTheme;
  stagePosition: StagePosition;
  /** 위치 버튼을 누를 때마다 증가. 같은 위치를 다시 눌러도 무대가 반응한다. */
  stageGatherNonce: number;
  stageOpacity: number; // 0.5..1
  awayMinutes: number; // 0 = 사용 안 함
  quietMode: boolean;
  /** 상주 주민 표시. 처음에는 내 캐릭터만 보이도록 기본 꺼짐. */
  showResidents: boolean;
  /** 앱 밖 알림: 탭이 뒤에 있을 때 채팅·파일·말랑공을 알린다(기본 꺼짐). */
  notifyOutside: boolean;
  /** 글자 크기 배율(설정·카드 화면). 1 / 1.125 / 1.25 중 하나. */
  textScale: number;
  /** 움직임 줄이기 강제 켜기. 기기 설정(prefers-reduced-motion)과 별개로 켤 수 있다. */
  reduceMotion: boolean;
  darkMode: DarkMode;
  stageTheme: StageTheme;
  activeGroupId: string;
}

export const DEFAULT_PREFS: Prefs = {
  statusMessage: '옆자리를 지키는 중',
  statusEmoji: '🌿',
  variant: 'cushion',
  presence: 'online',
  presenceMode: 'auto',
  musicShare: false,
  musicTitle: '',
  musicUrl: '',
  bubbleSound: true,
  throwSound: true,
  soundVolume: 0.6,
  characterScale: 0.6,
  showNameplate: true,
  showGroupName: false,
  bubbleDurationScale: 1,
  bubbleScale: 1,
  bubbleOpacity: 1,
  bubbleTheme: 'paper',
  stagePosition: 'bottom',
  stageGatherNonce: 0,
  stageOpacity: 1,
  awayMinutes: 5,
  quietMode: false,
  showResidents: false,
  notifyOutside: false,
  textScale: 1,
  reduceMotion: false,
  darkMode: 'light',
  stageTheme: 'auto',
  activeGroupId: 'beside',
};

export const PREFS_KEY = 'morakmorak:prefs:v1';
const CHAT_KEY = 'morakmorak:chat:v1';

/** 저장 문자열을 설정으로 읽는다. 깨졌으면 null(멀티탭 동기화용). */
export function parsePrefs(raw: string | null): Prefs | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    if (!parsed || typeof parsed !== 'object') return null;
    const merged = { ...DEFAULT_PREFS, ...parsed };
    delete (merged as Record<string, unknown>).discoveryCardDismissed;
    // presenceMode가 없는 구버전 저장은 자동이 기본이고, 기존 수동
    // presence 값은 수동 모드 값으로 그대로 보존된다.
    if (merged.presenceMode !== 'auto' && merged.presenceMode !== 'manual') {
      merged.presenceMode = 'auto';
    }
    // 알 수 없는 캐릭터 종류는 기본 방석으로 보정한다(깨진 값 방어).
    // 기존 사용자의 선택(구 4종 포함)은 그대로 유지된다.
    if (
      !['cushion', 'tteok', 'cloud', 'sprout', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy'].includes(
        merged.variant,
      )
    ) {
      merged.variant = 'cushion';
    }
    if (!['online', 'away', 'offline'].includes(merged.presence)) {
      merged.presence = 'online';
    }
    if (!['bottom', 'top', 'left', 'right'].includes(merged.stagePosition)) {
      merged.stagePosition = 'bottom';
    }
    if (![1, 1.125, 1.25].includes(merged.textScale)) merged.textScale = 1;
    // 테마 기본값은 밝게(light). 저장된 선택(어둡게/시스템 포함)은 존중하고,
    // 깨진 값만 기본값으로 되돌린다.
    if (!['system', 'light', 'dark'].includes(merged.darkMode)) {
      merged.darkMode = DEFAULT_PREFS.darkMode;
    }
    merged.notifyOutside = merged.notifyOutside === true;
    merged.showResidents = merged.showResidents === true;
    // 던지기 소리는 구버전(없음)이면 기존 소리 설정을 따라 켜짐으로 본다.
    merged.throwSound = merged.throwSound !== false;
    merged.reduceMotion = merged.reduceMotion === true;
    // 구버전/깨진 크기 값도 현재 범위(0.6~1.6)로 보정한다.
    merged.characterScale =
      typeof merged.characterScale === 'number' && Number.isFinite(merged.characterScale)
        ? Math.min(1.6, Math.max(0.4, merged.characterScale))
        : DEFAULT_PREFS.characterScale;
    return merged;
  } catch {
    return null;
  }
}

export function loadPrefs(): Prefs {
  purgeLegacyLocalData();
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY)) ?? { ...DEFAULT_PREFS };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function serializePrefs(prefs: Prefs): string {
  return JSON.stringify(prefs);
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, serializePrefs(prefs));
  } catch {
    // 저장 실패 시에도 화면은 계속 동작한다.
  }
}

export const VARIANTS: { id: CharacterVariant; label: string; desc: string }[] = [
  { id: 'cushion', label: '방석', desc: 'UnM 기본 방석' },
  { id: 'tteok', label: '떡', desc: '말랑한 인절미 떡' },
  { id: 'cloud', label: '구름', desc: '몽글몽글 구름' },
  { id: 'sprout', label: '새싹', desc: '머리에 싹이 난 친구' },
  { id: 'bun', label: '찐빵', desc: '따끈따끈한 찐빵' },
  { id: 'pudding', label: '푸딩', desc: '카라멜 얹은 푸딩' },
  { id: 'potato', label: '감자', desc: '포슬포슬한 감자' },
  { id: 'chestnut', label: '밤', desc: '모자 쓴 밤' },
  { id: 'fishbread', label: '붕어빵', desc: '꼬리까지 바삭한 붕어빵' },
  { id: 'hotteok', label: '호떡', desc: '씨앗 가득 달콤한 호떡' },
  { id: 'yakgwa', label: '약과', desc: '꽃무늬 약과' },
  { id: 'macaron', label: '마카롱', desc: '크림 끼운 마카롱' },
  { id: 'donut', label: '도넛', desc: '딸기 글레이즈 도넛' },
  { id: 'cupcake', label: '컵케이크', desc: '체리 얹은 컵케이크' },
  { id: 'jelly', label: '젤리', desc: '말랑말랑 젤리' },
  { id: 'cottoncandy', label: '솜사탕', desc: '몽글몽글 솜사탕' },
];

// 픽셀 팔레트 색. bodyColor가 몸통 주색을 이 색으로 교체한다.
export const CHARACTER_COLORS = [
  { id: 'cream', label: '크림', color: '#fdeeda' },
  { id: 'sage', label: '연두', color: '#96d09b' },
  { id: 'sky', label: '하늘', color: '#afd0ee' },
  { id: 'rose', label: '연분홍', color: '#fab9be' },
  { id: 'lavender', label: '연보라', color: '#cdbce8' },
  { id: 'peach', label: '복숭아', color: '#f9c89b' },
  { id: 'yellow', label: '노랑', color: '#fcd878' },
  { id: 'mint', label: '민트', color: '#9fd8c9' },
  { id: 'coral', label: '코랄', color: '#f6a08c' },
  { id: 'tan', label: '연갈색', color: '#d9b48f' },
] as const;

export const STATUS_EMOJIS = ['🌿', '☕', '🎧', '💻', '🌙', '🍚', '🚶', '💪', '📚', '😴'];
export const STICKERS = ['🫶', '🌿', '☕', '💪', '👋', '🫧', '🍵', '✨', '🐾', '💤'];

export const PRESENCE_LABEL: Record<Presence, string> = {
  online: '활동중',
  away: '자리비움',
  offline: '오프라인',
};

/**
 * 상주 주민. 원래 무대에 사는 캐릭터로, 실제 사람이 아니고 실시간으로
 * 연결돼 있지 않다. 채팅은 대화가 아니라 짧은 반응만 한다.
 * 이름·성격·일과를 갖고, 시간대 일과와 시그니처 행동은 stageLife가 정한다.
 */
export interface Resident {
  name: string;
  color: string;
  variant: CharacterVariant;
  presence: Presence;
  /** 성격 한 줄. */
  personality: string;
  /** 일과 한 줄. */
  routine: string;
  statusMessage: string;
  statusEmoji: string;
  activity: string;
  music: string | null;
  chats: string[];
}

export const RESIDENTS: Resident[] = [
  {
    name: '서연',
    color: '#96d09b',
    variant: 'sprout',
    presence: 'online',
    personality: '차분하게 옆자리를 지키는 새싹',
    routine: '아침 기지개, 점심 뒤 물 한 모금',
    statusMessage: '점심 먹고 옆자리 지키는 중',
    statusEmoji: '🌿',
    activity: '무대 가장자리 산책 중',
    music: '잔잔한 피아노 모음',
    chats: ['점심 먹고 물 먼저 마셨어요', '옆자리 비어 있어요, 앉아요', '천천히 가도 돼요'],
  },
  {
    name: '지호',
    color: '#afd0ee',
    variant: 'cloud',
    presence: 'away',
    personality: '조용히 졸다 깨는 구름',
    routine: '점심 졸기, 저녁에 천천히 걷기',
    statusMessage: '잠깐 자리 비웠어요',
    statusEmoji: '☕',
    activity: '가장자리 뒤에서 쉬는 중',
    music: null,
    chats: ['잠깐 같이 앉아 있어요', '오늘도 옆자리 지켜요', '천천히 걸어요'],
  },
  {
    name: '민준',
    color: '#fffdf8',
    variant: 'tteok',
    presence: 'online',
    personality: '말랑하게 한 바퀴 도는 떡',
    routine: '오후 공놀이, 밤에는 일찍 자기',
    statusMessage: '메신저만 켜놨어요',
    statusEmoji: '🎧',
    activity: '음악 듣는 중',
    music: '새벽 드라이브 플레이리스트',
    chats: ['메신저만 켜놨어요', '천천히 가도 돼요', '옆에 앉아 있어요'],
  },
  {
    name: '하린',
    color: '#fdeeda',
    variant: 'bun',
    presence: 'online',
    personality: '따끈하게 옆자리를 지키는 찐빵',
    routine: '아침 스트레칭, 오후 커피 한 모금',
    statusMessage: '커피 마시며 쉬는 중',
    statusEmoji: '☕',
    activity: '무대에서 쉬는 중',
    music: '카페 재즈',
    chats: ['커피만 먼저 마셨어요', '식후 산책 어때요?', '오늘도 옆자리 지켜요'],
  },
  {
    name: '도윤',
    color: '#d9b48f',
    variant: 'chestnut',
    presence: 'offline',
    personality: '밤 산책을 좋아하는 밤',
    routine: '저녁 산책, 밤에는 깊이 자기',
    statusMessage: '밤 산책 다녀올게요',
    statusEmoji: '🌙',
    activity: '오프라인',
    music: null,
    chats: ['밤 공기 좋네요', '천천히 걸어요', '내일 또 옆자리에서 봐요'],
  },
];

export interface LocalGroup {
  id: string;
  name: string;
  desc: string;
  memberNames: string[];
}

/** 주민 그룹. 실제 그룹·초대는 서버가 필요해 아직 만들 수 없다. */
export const LOCAL_GROUPS: LocalGroup[] = [
  { id: 'beside', name: '옆자리', desc: '기본 그룹 · 주민 3명', memberNames: ['서연', '지호', '민준'] },
  { id: 'lunch', name: '점심 메이트', desc: '점심 후 옆자리를 같이 지키는 주민들', memberNames: ['서연', '하린'] },
  { id: 'night', name: '밤 산책', desc: '저녁·밤에 모이는 주민들', memberNames: ['민준', '도윤', '하린'] },
];

export function groupMembers(groupId: string): Resident[] {
  const group = LOCAL_GROUPS.find((g) => g.id === groupId) ?? LOCAL_GROUPS[0];
  return group.memberNames
    .map((name) => RESIDENTS.find((f) => f.name === name))
    .filter((f): f is Resident => Boolean(f));
}

/* ── 채팅 기록 (최근 3일, 이 기기에만) ─────────────────────────────── */

export interface ChatAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface ChatEntry {
  id: string;
  from: string; // '나' 또는 주민 이름
  mine: boolean;
  // interaction: 옛 기록의 한 줄 표시용(새 공 상호작용은 기록을 남기지 않는다)
  // file: 서버 첨부 메타만 남기고 본문은 인증 다운로드로 받는다
  kind: 'text' | 'sticker' | 'photo' | 'interaction' | 'file';
  text: string; // photo면 축소된 dataURL, file이면 파일명
  attachment?: ChatAttachment;
  at: number;
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

/** 채팅 기록 상한(3플랫폼 통일 200개). */
export const CHAT_HISTORY_MAX = 200;

export function pruneChat(entries: ChatEntry[], now = Date.now()): ChatEntry[] {
  return entries.filter((e) => now - e.at < THREE_DAYS_MS).slice(-CHAT_HISTORY_MAX);
}

export function loadChat(): ChatEntry[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatEntry[];
    if (!Array.isArray(parsed)) return [];
    // 옛 공 상호작용 문구 기록은 더 이상 보여주지 않는다(공은 애니메이션·소리만).
    return pruneChat(
      parsed.filter(
        (e) => e && typeof e.at === 'number' && typeof e.text === 'string' && e.kind !== 'interaction',
      ),
    );
  } catch {
    return [];
  }
}

export function saveChat(entries: ChatEntry[]): ChatEntry[] {
  const pruned = pruneChat(entries);
  try {
    localStorage.setItem(CHAT_KEY, JSON.stringify(pruned));
  } catch {
    // 사진이 커서 저장에 실패하면 사진 항목만 빼고 다시 시도한다.
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(pruned.filter((e) => e.kind !== 'photo')));
    } catch {
      /* 무시 */
    }
  }
  return pruned;
}

/**
 * 기록 한 줄을 저장소(morakmorak:chat:v1)에 바로 덧붙인다.
 * 무대 밖(설정·친구 화면)의 상호작용도 같은 기록에 남기기 위한 경로다.
 */
export function appendChat(entry: Omit<ChatEntry, 'id' | 'at'>): ChatEntry[] {
  const full: ChatEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: Date.now(),
  };
  return saveChat([...loadChat(), full]);
}

/** 대화 기록을 전부 지운다. 설정과 무대 기록 팝오버가 같은 저장소를 본다. */
export function clearChat(): ChatEntry[] {
  try {
    localStorage.removeItem(CHAT_KEY);
  } catch {
    /* 저장 실패는 무시 */
  }
  return [];
}

/** 기록 시각 표기. 오늘이면 HH:MM, 아니면 M/D HH:MM. */
export function formatChatTime(at: number, now = new Date()): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return d.toDateString() === now.toDateString()
    ? `${hh}:${mm}`
    : `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

/* ── 말풍선 효과음 (WebAudio, 파일 없음) ───────────────────────────── */

let audioCtx: AudioContext | null = null;

function ctx(): AudioContext | null {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

/** 짧은 "뽁" 소리. kind별로 음높이가 다르다. */
export function playPop(volume: number, kind: 'send' | 'receive' | 'land' | 'ball' = 'receive'): void {
  const ac = ctx();
  if (!ac || volume <= 0) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const base = kind === 'send' ? 520 : kind === 'land' ? 340 : kind === 'ball' ? 240 : 660;
  osc.type = 'sine';
  osc.frequency.setValueAtTime(base, t);
  osc.frequency.exponentialRampToValueAtTime(base * (kind === 'ball' ? 0.55 : 1.45), t + 0.09);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * 0.16), t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.18);
}

/* ── 위치 버튼: 고정 해제 + 가장자리로 모이기 ─────────────────────
 * 설정 화면에서는 무대가 언마운트돼 있어, 버튼을 누른 의도를 모듈에
 * 보관했다가 무대가 다시 뜰 때 소비한다. 고정 저장값도 여기서 지운다. */
let pendingStageGather = false;
export function requestStageGather(): void {
  pendingStageGather = true;
  try {
    localStorage.removeItem('morakmorak:pins');
  } catch {
    /* 저장 실패는 무시 */
  }
}
export function consumeStageGather(): boolean {
  const v = pendingStageGather;
  pendingStageGather = false;
  return v;
}

/* ── 위치 버튼·드래그/고정 판정 (순수 함수, 테스트 대상) ──────────────
 * 무대 컴포넌트는 이 판정대로 상태 전이만 수행한다. */

/**
 * 위치 버튼 자리 배정: 현재 x 순으로 순위를 매겨 min~max에 고르게
 * 벌린 자리를 각 인덱스에 돌려준다. 서로 교차하지 않는다.
 */
export function gatherSlots(xs: readonly number[], min: number, max: number): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const slots = new Array<number>(xs.length);
  order.forEach(({ i }, rank) => {
    slots[i] =
      xs.length === 1 ? (min + max) / 2 : min + ((max - min) * rank) / (xs.length - 1);
  });
  return slots;
}

/** 길게 누르기 판정(내 캐릭터·상대 캐릭터 공통, 내 화면에서만 고정): 안 움직였으면 그 자리에서 고정 토글, 드래그 중이면 놓을 때 고정 여부 예약. */
export function longPressDecision(input: {
  moved: boolean;
  pinned: boolean;
}): 'still-hold' | 'pin-on-drop' | 'unpin-on-drop' {
  if (!input.moved) return 'still-hold';
  return input.pinned ? 'unpin-on-drop' : 'pin-on-drop';
}

/** 드래그를 놓을 때 판정: 고정 예약/고정 중이면 그 자리에 고정, 높이 들렸으면 자유 배치, 아니면 바닥 복귀. */
export function dropDecision(input: {
  pinOnDrop: boolean;
  pinned: boolean;
  laneOffset: number;
}): 'pin' | 'free' | 'floor' {
  if (input.pinOnDrop || input.pinned) return 'pin';
  return input.laneOffset > 28 ? 'free' : 'floor';
}

/* ── 숨은 친밀감 저장 (이 기기에만, 수치 비노출) ─────────────────── */

// 제거된 기능이 이 기기에 남긴 로컬 데이터 키. 서버에는 저장된 적이
// 없어(카드 코드는 링크로만 오갔다) 기기에서 지우는 것으로 끝난다.
const LEGACY_GUEST_KEY = 'morakmorak:guest:v1';
const AFFINITY_KEY = 'morakmorak:affinity:v1';

/** 구버전이 남긴 로컬 데이터를 지운다. 여러 번 불러도 안전하다. */
export function purgeLegacyLocalData(): void {
  try {
    localStorage.removeItem(LEGACY_GUEST_KEY);
  } catch {
    /* 저장소 접근 실패는 무시 */
  }
}

export function loadAffinity(todayKey: string): Affinity {
  try {
    const raw = localStorage.getItem(AFFINITY_KEY);
    if (!raw) return initialAffinity(todayKey);
    const parsed = JSON.parse(raw) as Partial<Affinity>;
    return { ...initialAffinity(todayKey), ...parsed };
  } catch {
    return initialAffinity(todayKey);
  }
}

export function saveAffinity(affinity: Affinity): void {
  try {
    localStorage.setItem(AFFINITY_KEY, JSON.stringify(affinity));
  } catch {
    /* 저장 실패는 무시 */
  }
}
