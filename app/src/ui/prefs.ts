// 무대·채팅·표시 설정과 로컬 그룹/데모 친구 데이터.
// 기존 기록(AppState, morakmorak:v1)과 분리된 키에 저장하므로
// 내보내기/가져오기 코드를 건드리지 않는다. 서버가 없어 전부 이 기기 안에서만 동작한다.

export type CharacterVariant = 'cushion' | 'tteok' | 'cloud' | 'sprout';
export type Presence = 'online' | 'away' | 'offline';
export type BubbleTheme = 'paper' | 'mint' | 'cream' | 'night' | 'rose';
export type StageTheme = 'auto' | 'cream' | 'mint' | 'sky' | 'sunset' | 'night';
export type DarkMode = 'system' | 'light' | 'dark';

export interface Prefs {
  statusMessage: string;
  statusEmoji: string;
  variant: CharacterVariant;
  presence: Presence;
  musicShare: boolean;
  musicTitle: string;
  bubbleSound: boolean;
  soundVolume: number; // 0..1
  characterScale: number; // 0.7..1.3
  showNameplate: boolean;
  bubbleDurationScale: number; // 0.5..2
  bubbleScale: number; // 0.85..1.25
  bubbleOpacity: number; // 0.55..1
  bubbleTheme: BubbleTheme;
  stagePosition: 'bottom' | 'top';
  stageOpacity: number; // 0.5..1
  awayMinutes: number; // 0 = 사용 안 함
  quietMode: boolean;
  darkMode: DarkMode;
  stageTheme: StageTheme;
  activeGroupId: string;
}

export const DEFAULT_PREFS: Prefs = {
  statusMessage: '옆자리를 지키는 중',
  statusEmoji: '🌿',
  variant: 'cushion',
  presence: 'online',
  musicShare: false,
  musicTitle: '',
  bubbleSound: true,
  soundVolume: 0.6,
  characterScale: 1,
  showNameplate: true,
  bubbleDurationScale: 1,
  bubbleScale: 1,
  bubbleOpacity: 1,
  bubbleTheme: 'paper',
  stagePosition: 'bottom',
  stageOpacity: 1,
  awayMinutes: 5,
  quietMode: false,
  darkMode: 'system',
  stageTheme: 'auto',
  activeGroupId: 'beside',
};

const PREFS_KEY = 'morakmorak:prefs:v1';
const CHAT_KEY = 'morakmorak:chat:v1';

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 저장 실패 시에도 화면은 계속 동작한다.
  }
}

export const VARIANTS: { id: CharacterVariant; label: string; desc: string }[] = [
  { id: 'cushion', label: '방석', desc: '모락모락 기본 방석' },
  { id: 'tteok', label: '떡', desc: '말랑한 인절미 떡' },
  { id: 'cloud', label: '구름', desc: '몽글몽글 구름' },
  { id: 'sprout', label: '새싹', desc: '머리에 싹이 난 친구' },
];

// 픽셀 팔레트 색. bodyColor가 몸통 주색을 이 색으로 교체한다.
export const CHARACTER_COLORS = [
  { id: 'cream', label: '크림', color: '#fdeeda' },
  { id: 'sage', label: '연두', color: '#96d09b' },
  { id: 'sky', label: '하늘', color: '#afd0ee' },
  { id: 'rose', label: '연분홍', color: '#fab9be' },
  { id: 'lavender', label: '연보라', color: '#cdbce8' },
  { id: 'peach', label: '복숭아', color: '#f9c89b' },
] as const;

export const STATUS_EMOJIS = ['🌿', '☕', '🎧', '💻', '🌙', '🍚', '🚶', '💪', '📚', '😴'];
export const STICKERS = ['🫶', '🌿', '☕', '💪', '👋', '🫧', '🍵', '✨', '🐾', '💤'];

export const PRESENCE_LABEL: Record<Presence, string> = {
  online: '온라인',
  away: '자리 비움',
  offline: '오프라인',
};

/** 데모 친구 확장 데이터. 실제 사람이 아니며 실시간 데이터가 아니다. */
export interface DemoFriend {
  name: string;
  color: string;
  variant: CharacterVariant;
  presence: Presence;
  statusMessage: string;
  statusEmoji: string;
  activity: string;
  music: string | null;
  chats: string[];
}

export const DEMO_POOL: DemoFriend[] = [
  {
    name: '서연',
    color: '#96d09b',
    variant: 'sprout',
    presence: 'online',
    statusMessage: '점심 후 한 칸 지키는 중',
    statusEmoji: '🌿',
    activity: 'Chrome 하는 중',
    music: '잔잔한 피아노 모음',
    chats: ['점심 먹고 물 먼저 마셨어요', '오늘 한 칸 지켰어요', '옆자리 비어 있어요, 앉아요'],
  },
  {
    name: '지호',
    color: '#afd0ee',
    variant: 'cloud',
    presence: 'away',
    statusMessage: '잠깐 자리 비웠어요',
    statusEmoji: '☕',
    activity: 'VS Code 하는 중',
    music: null,
    chats: ['3분만 같이 앉아 있어요', '흔들리면 여기 와요', '오늘도 돌아왔어요'],
  },
  {
    name: '민준',
    color: '#fffdf8',
    variant: 'tteok',
    presence: 'online',
    statusMessage: '메신저만 켜놨어요',
    statusEmoji: '🎧',
    activity: '음악 듣는 중',
    music: '새벽 드라이브 플레이리스트',
    chats: ['메신저만 켜놨어요', '천천히 가도 돼요', '한 땀 수놓는 중'],
  },
  {
    name: '하린',
    color: '#fab9be',
    variant: 'cushion',
    presence: 'online',
    statusMessage: '커피는 마시고, 한 개비는 미루는 중',
    statusEmoji: '☕',
    activity: '문서 작성 중',
    music: '카페 재즈',
    chats: ['커피만 먼저 마셨어요', '식후 산책 3분 어때요?', '오늘도 옆자리 지켜요'],
  },
  {
    name: '도윤',
    color: '#cdbce8',
    variant: 'cloud',
    presence: 'offline',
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

/** 로컬 데모 그룹. 실제 그룹·초대는 서버가 필요해 아직 만들 수 없다. */
export const LOCAL_GROUPS: LocalGroup[] = [
  { id: 'beside', name: '옆자리', desc: '기본 그룹 · 데모 친구 3명', memberNames: ['서연', '지호', '민준'] },
  { id: 'lunch', name: '점심 메이트', desc: '점심 후 한 칸을 같이 지키는 그룹 (데모)', memberNames: ['서연', '하린'] },
  { id: 'night', name: '밤 산책', desc: '저녁·밤에 모이는 그룹 (데모)', memberNames: ['민준', '도윤', '하린'] },
];

export function groupMembers(groupId: string): DemoFriend[] {
  const group = LOCAL_GROUPS.find((g) => g.id === groupId) ?? LOCAL_GROUPS[0];
  return group.memberNames
    .map((name) => DEMO_POOL.find((f) => f.name === name))
    .filter((f): f is DemoFriend => Boolean(f));
}

/* ── 채팅 기록 (최근 3일, 이 기기에만) ─────────────────────────────── */

export interface ChatEntry {
  id: string;
  from: string; // '나' 또는 데모 친구 이름
  mine: boolean;
  kind: 'text' | 'sticker' | 'photo';
  text: string; // photo면 축소된 dataURL
  at: number;
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

export function pruneChat(entries: ChatEntry[], now = Date.now()): ChatEntry[] {
  return entries.filter((e) => now - e.at < THREE_DAYS_MS).slice(-200);
}

export function loadChat(): ChatEntry[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatEntry[];
    if (!Array.isArray(parsed)) return [];
    return pruneChat(parsed.filter((e) => e && typeof e.at === 'number' && typeof e.text === 'string'));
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
export function playPop(volume: number, kind: 'send' | 'receive' | 'poke' | 'ball' = 'receive'): void {
  const ac = ctx();
  if (!ac || volume <= 0) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const base = kind === 'send' ? 520 : kind === 'poke' ? 340 : kind === 'ball' ? 240 : 660;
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
