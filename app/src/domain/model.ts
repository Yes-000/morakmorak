// 모락모락 도메인 모델.
// 기획 기준: MASTER_PLAN — 오늘의 한 칸, 한 땀(돌아온 것에 보상),
// 저녁 맡기기/아침 받기, 초대(돌아온 날 3일째 제안·거절 시 14일 침묵),
// 개수 공유 3종(비공개/봉인/공개)과 봉인 카드(다음 날 열람·열람 무알림),
// 주간 패턴 피드백(미룬 횟수 먼저), 누적 한 땀 기준 시즌 무늬.
//
// 서버·계정이 없으므로 초대와 봉인 카드는 링크(URL 해시 페이로드)로 전달한다.
// 페이로드는 암호화가 아니다 — 링크를 가진 사람은 내용을 풀어볼 수 있다.
// 봉인은 "다음 날까지 열지 않기로 한 약속"을 화면으로 지키는 장치다.

export interface Cell {
  trigger: string;
  action: string;
}

export interface DayRecord {
  date: string; // YYYY-MM-DD (로컬)
  count: number | null; // null = 아직 기록 없음 (0개비와 다르다)
  postponed: number; // 미뤘어요 횟수 — 항상 개수보다 먼저 보여준다
  uncounted: number; // 세지 않을래(쉼표 기록) — 개수 집계에서 제외
  stitchGranted: boolean; // 오늘 한 땀을 받았는지 (데스크톱 규격의 stitch와 같은 뜻)
  folded: boolean; // 저녁 접기 완료
  slot?: string; // 데스크톱에서 온 이날의 한 칸 문장 (있으면 보존만 한다)
  updatedAt: number; // 마지막 수정 시각(ms) — 가져오기 병합 기준
}

/** 개수 공유 모드. 기본은 비공개(never). */
export type ShareMode = 'never' | 'sealed' | 'open';

export interface Settings {
  swirl: boolean; // 머리 위 김 한 줄 표시 (기본 켜짐)
  hide: boolean; // 가림 모드
  shareMode: ShareMode; // 개수 공유 (기본 비공개)
  activityShare: boolean; // 활동 공유 (기본 꺼짐 — 허락한 친구에게만, 눌렀을 때만)
}

export interface Profile {
  name: string; // 초대 링크에 실리는 이름
  cushionColor: string; // 방석 색 (캐릭터)
}

export interface Friend {
  id: string;
  name: string;
  cushionColor: string;
  message: string | null; // 초대 메시지로 받은 한 줄
  addedAt: string; // YYYY-MM-DD
}

export interface ReceivedCard {
  id: string;
  fromName: string;
  cushionColor: string;
  date: string; // 맡긴 날 YYYY-MM-DD
  count: number | null; // null = 기록이 없는 날 (0개비와 다르다)
  openAfter: string; // 이 날짜부터 열 수 있다 (봉인: 맡긴 날 다음 날)
  openAt?: string; // 데스크톱 규격의 열람 시각 ISO (있으면 보존한다)
  opened: boolean; // 열람 여부는 boolean만. 시각 저장 금지, 보낸 사람에게 알리지 않는다.
}

export interface InvitePrompt {
  lastDeclinedAt: string | null; // 마지막 거절 날짜
  declineCount: number; // 재노출 최대 2회
}

export interface AppState {
  cell: Cell; // 오늘의 한 칸
  tomorrowCell: Cell | null;
  entrustedLine: string | null; // 어제 맡긴 한 줄 (오늘 아침 받는 것)
  pendingLine: string | null; // 오늘 저녁 맡긴 한 줄 (내일 아침 받는 것)
  days: Record<string, DayRecord>;
  totalStitches: number;
  settings: Settings;
  onboardingDone: boolean;
  profile: Profile;
  friends: Friend[]; // 초대 링크로 등록한 실제 친구 (데모 친구와 분리)
  // 데스크톱의 친구별 개수 모드(countModes)를 보존한다. 모바일 화면은 전역
  // settings.shareMode만 보여주지만, 가져온 친구별 모드를 잃지 않기 위한 자리다.
  countModes?: Record<string, ShareMode>;
  receivedCards: ReceivedCard[]; // 받은 카드 보관함
  invitePrompt: InvitePrompt;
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

/** 방석 색 3택 (온보딩·초대 캐릭터). */
export const CUSHION_COLORS = [
  { id: 'cream', label: '크림', color: '#F3E5C8' },
  { id: 'sage', label: '연두', color: '#E4EBE2' },
  { id: 'sky', label: '하늘', color: '#DCE7EF' },
] as const;

/** 초대 메시지 프리셋 2종 (MASTER_PLAN §3.7). 개수는 어떤 경로로도 실리지 않는다. */
export const INVITE_MESSAGE_PRESETS = [
  '요즘 점심 후 습관 하나 바꾸는 중인데, 가끔 옆자리 응원만 해줄래? 가입도 답장도 안 해도 돼.',
  '나 요즘 점심 후 한 개비 미루는 연습 중이야. 개수는 안 보이고, 가끔 방석만 눌러주면 돼.',
] as const;

/**
 * 데모 친구. 실제 사람이 아니며, 등록된 친구와 구분해 표시한다.
 * 활동·개수는 실시간 데이터가 아니라 데모 표시다.
 */
export const DEMO_FRIENDS: { name: string; cushionColor: string; modeText: string }[] = [
  { name: '서연', cushionColor: '#E4EBE2', modeText: '기록한 만큼, 늦게 공개 (데모)' },
  { name: '지호', cushionColor: '#DCE7EF', modeText: '금연 유지 중 (데모)' },
  { name: '민준', cushionColor: '#F3E5C8', modeText: '메신저만 써요 (데모)' },
];

export function cellSentence(cell: Cell): string {
  return `${cell.trigger}, ${cell.action}로 했어요.`;
}

export function emptyDay(date: string): DayRecord {
  return {
    date,
    count: null,
    postponed: 0,
    uncounted: 0,
    stitchGranted: false,
    folded: false,
    updatedAt: 0,
  };
}

export function initialState(): AppState {
  return {
    cell: DEFAULT_CELL,
    tomorrowCell: null,
    entrustedLine: null,
    pendingLine: null,
    days: {},
    totalStitches: 0,
    settings: { swirl: true, hide: false, shareMode: 'never', activityShare: false },
    onboardingDone: false,
    profile: { name: '', cushionColor: CUSHION_COLORS[0].color },
    friends: [],
    receivedCards: [],
    invitePrompt: { lastDeclinedAt: null, declineCount: 0 },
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

function withDay(
  state: AppState,
  date: string,
  patch: Partial<DayRecord>,
  now = Date.now(),
): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return {
    ...state,
    days: { ...state.days, [date]: { ...day, ...patch, updatedAt: now } },
  };
}

/**
 * 하루 첫 돌아옴에 한 땀을 지급한다 (하루 최대 1개, 피워도 회수 없음).
 * 자리 지키기 시작 또는 저녁 접기 완료 중 먼저 일어난 쪽에서 지급된다.
 */
export function grantStitchIfFirstReturn(
  state: AppState,
  date: string,
  now = Date.now(),
): { state: AppState; granted: boolean } {
  const day = state.days[date] ?? emptyDay(date);
  if (day.stitchGranted) return { state, granted: false };
  const next = withDay(state, date, { stitchGranted: true }, now);
  return { state: { ...next, totalStitches: state.totalStitches + 1 }, granted: true };
}

/** +1 기록. 배경 숫자만 갱신한다. 소용돌이·활동 표시는 바뀌지 않는다. */
export function recordPlus(state: AppState, date: string, now = Date.now()): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { count: (day.count ?? 0) + 1 }, now);
}

export function undoPlus(state: AppState, date: string, now = Date.now()): AppState {
  const day = state.days[date];
  if (!day || day.count === null || day.count <= 0) return state;
  return withDay(state, date, { count: day.count - 1 }, now);
}

/** 미뤘어요. 세는 대상을 흡연에서 저항으로 옮긴다. */
export function recordPostponed(state: AppState, date: string, now = Date.now()): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { postponed: day.postponed + 1 }, now);
}

/** 이건 세지 않을래. 쉼표 기록으로 남기되 개수 집계에서는 제외한다. */
export function recordUncounted(state: AppState, date: string, now = Date.now()): AppState {
  const day = state.days[date] ?? emptyDay(date);
  return withDay(state, date, { uncounted: day.uncounted + 1 }, now);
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
  now = Date.now(),
): { state: AppState; granted: boolean } {
  const { state: grantedState, granted } = grantStitchIfFirstReturn(state, date, now);
  const folded = withDay(grantedState, date, { folded: true }, now);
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

// ---------------------------------------------------------------- 온보딩

/** 온보딩 완료: 고른 첫 한 칸을 오늘의 한 칸으로 확정하고 완료 상태를 저장한다. */
export function completeOnboarding(state: AppState, cell: Cell): AppState {
  return { ...state, cell, onboardingDone: true };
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

/**
 * 전체 URL·#해시·페이로드만 있는 문자열에서 페이로드를 꺼낸다.
 * 모바일 표준 해시는 #seal=이지만 구 모바일 #card=와 데스크톱 #seal=를 모두 읽는다.
 */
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

export function isShareMode(v: unknown): v is ShareMode {
  return v === 'never' || v === 'sealed' || v === 'open';
}

/**
 * 친구별 모드(데스크톱)를 전역 모드(모바일) 하나로 접을 때 쓰는 규칙.
 * 섞여 있으면 가장 제한적인 쪽(비공개 > 봉인 > 공개)을 골라, 의도보다
 * 더 많이 공개되는 일이 없게 한다.
 */
export function mostRestrictiveMode(modes: ShareMode[]): ShareMode {
  if (modes.includes('never')) return 'never';
  if (modes.includes('sealed')) return 'sealed';
  return modes.includes('open') ? 'open' : 'never';
}

/** 데스크톱 한 칸 문장("점심 후 한 개비, 물 먼저…")을 모바일 Cell로 나눈다. */
export function parseCellString(text: string): Cell {
  const idx = text.indexOf(', ');
  if (idx < 0) return { trigger: text.trim(), action: '' };
  return { trigger: text.slice(0, idx).trim(), action: text.slice(idx + 2).trim() };
}

export function cellToString(cell: Cell): string {
  return cell.action ? `${cell.trigger}, ${cell.action}` : cell.trigger;
}

function makeId(prefix: string, now: number): string {
  return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------- 친구 초대

export interface InvitePayload {
  v: 1;
  kind: 'invite';
  id: string;
  name: string;
  cushionColor: string;
  message: string;
  expiresAt: number; // ms. 링크 만료 72시간 (MASTER_PLAN §3.7)
  // 데스크톱 규격 별칭. 표준 페이로드는 양쪽 필드를 함께 실어 어느 쪽이든 읽는다.
  msg: string;
  exp: string; // expiresAt의 ISO 문자열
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

/**
 * 초대 페이로드를 읽는다. 표준 형식과 데스크톱 구형식
 * ({name, msg, exp} — id·색 없음)을 모두 수용하고 표준 모양으로 정규화한다.
 * 전체 URL, #invite= 해시, 페이로드만 있는 문자열을 모두 받는다.
 */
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
    // id가 없는 데스크톱 초대는 데스크톱과 같은 결정적 id를 만들어 중복 등록을 막는다.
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

/**
 * 초대 링크를 연 사람을 친구로 등록한다. 등록은 이 기기에만 남고,
 * 초대한 사람에게 읽음·등록 여부는 알려지지 않는다(서버가 없다).
 * 같은 초대 id는 중복 등록하지 않는다.
 */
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

/** 돌아온 날 수 = 한 땀을 받은 날 수. */
export function returnedDayCount(state: AppState): number {
  return Object.values(state.days).filter((d) => d.stitchGranted).length;
}

/**
 * 초대 제안 시점 규칙 (MASTER_PLAN §3.7):
 * 돌아온 날 3일째부터 제안하고, 거절하면 14일 침묵, 재노출은 최대 2회.
 * 이미 친구가 있으면 제안하지 않는다.
 */
export function shouldSuggestInvite(state: AppState, today: string): boolean {
  if (state.friends.length > 0) return false;
  if (returnedDayCount(state) < 3) return false;
  const { lastDeclinedAt, declineCount } = state.invitePrompt;
  if (declineCount >= 2) return false;
  if (lastDeclinedAt && daysBetween(lastDeclinedAt, today) < 14) return false;
  return true;
}

export function declineInvite(state: AppState, today: string): AppState {
  return {
    ...state,
    invitePrompt: {
      lastDeclinedAt: today,
      declineCount: state.invitePrompt.declineCount + 1,
    },
  };
}

// ---------------------------------------------------------------- 봉인 카드

export interface CardPayload {
  v: 1;
  kind: 'card';
  id: string;
  fromName: string;
  cushionColor: string;
  date: string; // 맡긴 날
  count: number | null;
  openAfter: string; // 이 날짜부터 열 수 있다
  // 데스크톱 규격 별칭. 표준 페이로드는 양쪽 필드를 함께 싣는다.
  from: string;
  openAt: string; // 열 수 있는 시각 ISO
}

/**
 * 오늘 개수를 카드로 맡긴다.
 * 봉인 모드: 다음 날부터 열 수 있다. 공개 모드: 바로 열 수 있다.
 * 비공개 모드에서는 카드를 만들지 않는다(null).
 */
export function makeCardPayload(
  state: AppState,
  date: string,
  now = Date.now(),
): CardPayload | null {
  const mode = state.settings.shareMode;
  if (mode === 'never') return null;
  const day = state.days[date] ?? emptyDay(date);
  const fromName = state.profile.name.trim() || '옆자리 친구';
  const openAfter = mode === 'sealed' ? addDays(date, 1) : date;
  return {
    v: 1,
    kind: 'card',
    id: makeId('card', now),
    fromName,
    cushionColor: state.profile.cushionColor,
    date,
    count: day.count,
    openAfter,
    from: fromName,
    // 봉인은 openAfter 자정(로컬)부터, 공개는 지금부터 열 수 있다.
    openAt:
      mode === 'sealed'
        ? new Date(`${openAfter}T00:00:00`).toISOString()
        : new Date(now).toISOString(),
  };
}

/**
 * 봉인 카드 페이로드를 읽는다. 표준 #seal=, 구 모바일 #card= 해시를 모두 받고,
 * 데스크톱 구형식({from, date, count, openAt} — id·색 없음)도 수용한다.
 */
export function parseCardPayload(input: string): CardPayload | null {
  const p = decodePayload<Record<string, unknown>>(
    extractHashPayload(input, ['seal', 'card']),
  );
  if (!p || typeof p !== 'object') return null;
  if (p.v !== undefined && p.v !== 1) return null;
  if (p.kind !== undefined && p.kind !== 'card' && p.kind !== 'seal') return null;
  const fromName =
    typeof p.fromName === 'string' && p.fromName.trim()
      ? p.fromName
      : typeof p.from === 'string' && p.from.trim()
        ? p.from
        : '';
  const date = typeof p.date === 'string' ? p.date : '';
  const count = p.count === null || typeof p.count === 'number' ? p.count : undefined;
  const openAtMs =
    typeof p.openAt === 'string'
      ? Date.parse(p.openAt)
      : typeof p.openAt === 'number'
        ? p.openAt
        : NaN;
  const openAfter =
    typeof p.openAfter === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.openAfter)
      ? p.openAfter
      : Number.isFinite(openAtMs)
        ? todayKey(new Date(openAtMs))
        : '';
  if (!fromName || !/^\d{4}-\d{2}-\d{2}$/.test(date) || count === undefined || !openAfter) {
    return null;
  }
  const openAt = Number.isFinite(openAtMs)
    ? new Date(openAtMs).toISOString()
    : new Date(`${openAfter}T00:00:00`).toISOString();
  return {
    v: 1,
    kind: 'card',
    id:
      typeof p.id === 'string' && p.id
        ? p.id
        : `card-${base64UrlText(`${fromName}|${date}|${count}|${openAt}`).slice(0, 16)}`,
    fromName,
    cushionColor:
      typeof p.cushionColor === 'string' && p.cushionColor
        ? p.cushionColor
        : typeof p.color === 'string' && p.color
          ? p.color
          : CUSHION_COLORS[0].color,
    date,
    count,
    openAfter,
    from: fromName,
    openAt,
  };
}

/** 받은 카드를 보관함에 넣는다. 같은 카드 id는 중복 보관하지 않는다. */
export function addReceivedCard(
  state: AppState,
  payload: CardPayload,
): { state: AppState; added: boolean } {
  if (state.receivedCards.some((c) => c.id === payload.id)) {
    return { state, added: false };
  }
  const card: ReceivedCard = {
    id: payload.id,
    fromName: payload.fromName,
    cushionColor: payload.cushionColor,
    date: payload.date,
    count: payload.count,
    openAfter: payload.openAfter,
    openAt: payload.openAt,
    opened: false,
  };
  return { state: { ...state, receivedCards: [card, ...state.receivedCards] }, added: true };
}

/** 봉인 카드는 openAfter 날짜가 되기 전에는 열 수 없다. */
export function canOpenCard(card: ReceivedCard, today: string): boolean {
  return today >= card.openAfter;
}

/**
 * 카드를 연다. 열 수 없는 날이면 아무 일도 일어나지 않는다.
 * 열람 여부는 보낸 사람에게 통지되지 않는다(통지 경로 자체가 없다).
 */
export function openCard(state: AppState, cardId: string, today: string): AppState {
  const card = state.receivedCards.find((c) => c.id === cardId);
  if (!card || card.opened || !canOpenCard(card, today)) return state;
  return {
    ...state,
    receivedCards: state.receivedCards.map((c) =>
      c.id === cardId ? { ...c, opened: true } : c,
    ),
  };
}

// ---------------------------------------------------------------- 주간 패턴

export interface WeeklyDay {
  date: string;
  weekday: string; // '월' 등
  hasRecord: boolean; // 기록이 있는 날 (개수 기록 또는 미룸·쉼표·접기 중 하나라도)
  countRecorded: boolean; // 개수가 기록된 날 (count !== null)
  postponed: number;
  count: number | null;
  stitchGranted: boolean;
}

export interface WeeklySummary {
  days: WeeklyDay[]; // 오래된 날 → 오늘
  postponedTotal: number;
  recordedDays: number; // 개수 기록이 있는 날 수
  noRecordDays: number; // 기록 없는 날 수 (0개비와 구분)
  countTotal: number; // 기록한 날들의 개수 합
  stitchDays: number;
  lines: string[]; // 미룬 횟수 먼저, 개수는 뒤. 실패·결핍 문구 없음.
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export function weeklySummary(state: AppState, today: string): WeeklySummary {
  const days: WeeklyDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const [y, m, d] = date.split('-').map(Number);
    const rec = state.days[date];
    days.push({
      date,
      weekday: WEEKDAYS[new Date(y, m - 1, d, 12).getDay()],
      hasRecord: !!rec && (rec.count !== null || rec.postponed > 0 || rec.uncounted > 0 || rec.folded),
      countRecorded: !!rec && rec.count !== null,
      postponed: rec?.postponed ?? 0,
      count: rec?.count ?? null,
      stitchGranted: rec?.stitchGranted ?? false,
    });
  }

  const postponedTotal = days.reduce((sum, d) => sum + d.postponed, 0);
  const recordedDays = days.filter((d) => d.countRecorded).length;
  const noRecordDays = days.filter((d) => !d.hasRecord).length;
  const countTotal = days.reduce((sum, d) => sum + (d.count ?? 0), 0);
  const stitchDays = days.filter((d) => d.stitchGranted).length;

  const lines: string[] = [];
  // 미룬 횟수가 먼저. 0이면 그 문장 자체를 만들지 않는다(결핍 문구 금지).
  if (postponedTotal > 0) {
    lines.push(`이번 주 ${postponedTotal}번 미뤘어요.`);
    const best = [...days].sort((a, b) => b.postponed - a.postponed)[0];
    if (best.postponed > 0 && postponedTotal > best.postponed) {
      lines.push(`${best.weekday}요일에 가장 많이 미뤘어요.`);
    }
  }
  if (stitchDays > 0) {
    lines.push(`${stitchDays}일 돌아와서 한 땀이 쌓였어요.`);
  }
  // 개수는 뒤에, 사실만.
  if (recordedDays > 0) {
    lines.push(`개수를 기록한 날은 ${recordedDays}일, 그날들은 모두 ${countTotal}개비였어요.`);
  }
  if (noRecordDays > 0) {
    lines.push(`기록 없는 날은 ${noRecordDays}일이에요. 0개비와는 달라요.`);
  }
  if (lines.length === 0) {
    lines.push('이번 주는 조용했어요. 방석은 그대로 있어요.');
  }
  lines.push('다음 주도 같은 한 칸이면 충분해요.');

  return { days, postponedTotal, recordedDays, noRecordDays, countTotal, stitchDays, lines };
}

// ---------------------------------------------------------------- 시즌 무늬

export interface SeasonStage {
  stage: number; // 0~3
  name: string;
  threshold: number; // 이 단계가 시작되는 누적 한 땀
}

/** 시즌은 날짜가 아니라 누적 한 땀 기준이다. 마감·빈칸·남은 수 표시는 만들지 않는다. */
export const SEASON_STAGES: SeasonStage[] = [
  { stage: 0, name: '민무늬 방석', threshold: 0 },
  { stage: 1, name: '첫 줄무늬 방석', threshold: 7 },
  { stage: 2, name: '겹무늬 방석', threshold: 21 },
  { stage: 3, name: '꽃무늬 방석', threshold: 50 },
];

export function seasonStage(totalStitches: number): SeasonStage {
  let current = SEASON_STAGES[0];
  for (const s of SEASON_STAGES) {
    if (totalStitches >= s.threshold) current = s;
  }
  return current;
}

// ---------------------------------------------------------------- 내보내기 / 가져오기
//
// 모바일·데스크톱 공통 표준 (2026-12-17 통일):
//   내보내기 코드: MORAK1. + base64url(JSON)
//   초대 해시: #invite=…  /  봉인 해시: #seal=… (구 모바일 #card=도 읽는다)
// 표준 JSON은 양쪽 필드를 함께 싣는 상위집합이다. 그래서 어느 쪽 파서든
// 이름·한 칸·개수 모드를 자기 모양으로 읽을 수 있고, 상대 전용 필드도
// 보존되어 되돌아간다. 구형식(MORAK1.+모바일 상태 그대로,
// morakmorak:v1:+데스크톱 페이로드)도 양쪽 모두 읽는다.
//
// 필드 대응:
//   한 칸   cell{trigger,action}        <-> settings.cell 문자열
//   이름    profile.name                <-> settings.myName
//   방석 색 profile.cushionColor        <-> settings.cushionColor
//   개수모드 settings.shareMode(전역)    <-> settings.countModes(친구별)
//   한 땀   totalStitches               <-> stitches
//   날짜기록 stitchGranted/updatedAt(ms) <-> stitch/updatedAt(ISO)
//   친구    message                     <-> msg

export const EXPORT_PREFIX = 'MORAK1.';
export const LEGACY_EXPORT_PREFIX = 'morakmorak:v1:';
const EXPORT_PREFIXES = [EXPORT_PREFIX, LEGACY_EXPORT_PREFIX] as const;

function effectiveCountModes(state: AppState): Record<string, ShareMode> {
  if (state.countModes && Object.keys(state.countModes).length > 0) {
    return { ...state.countModes };
  }
  const modes: Record<string, ShareMode> = {};
  for (const f of state.friends) modes[f.id] = state.settings.shareMode;
  return modes;
}

/** 전체 상태를 공통 표준 코드(MORAK1.…)로 내보낸다. */
export function exportCode(state: AppState, now = Date.now()): string {
  const countModes = effectiveCountModes(state);
  const friends = state.friends.map((f) => ({ ...f, msg: f.message ?? undefined }));
  const days: Record<string, unknown> = {};
  for (const [date, rec] of Object.entries(state.days)) {
    days[date] = {
      ...rec,
      stitch: rec.stitchGranted,
      updatedAt: new Date(rec.updatedAt || 0).toISOString(),
    };
  }
  const payload = {
    v: 1,
    version: 1,
    exportedAt: new Date(now).toISOString(),
    cell: state.cell,
    tomorrowCell: state.tomorrowCell,
    entrustedLine: state.entrustedLine,
    pendingLine: state.pendingLine,
    days,
    totalStitches: state.totalStitches,
    stitches: state.totalStitches,
    settings: {
      ...state.settings,
      cell: cellToString(state.cell),
      myName: state.profile.name,
      cushionColor: state.profile.cushionColor,
      countModes,
      friends,
    },
    profile: state.profile,
    friends,
    countModes,
    receivedCards: state.receivedCards.map((c) => ({
      ...c,
      from: c.fromName,
      openAt: c.openAt ?? new Date(`${c.openAfter}T00:00:00`).toISOString(),
    })),
    invitePrompt: state.invitePrompt,
    onboardingDone: state.onboardingDone,
    onboarded: state.onboardingDone,
  };
  return EXPORT_PREFIX + encodePayload(payload);
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

function normalizeCell(v: unknown): Cell | null {
  if (typeof v === 'string' && v.trim()) return parseCellString(v);
  const r = asRecord(v);
  if (typeof r.trigger === 'string' && r.trigger.trim()) {
    return { trigger: r.trigger, action: typeof r.action === 'string' ? r.action : '' };
  }
  return null;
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

function normalizeReceivedCard(v: unknown): ReceivedCard | null {
  const r = asRecord(v);
  const fromName =
    typeof r.fromName === 'string' && r.fromName
      ? r.fromName
      : typeof r.from === 'string'
        ? r.from
        : '';
  const date = typeof r.date === 'string' ? r.date : '';
  const count = r.count === null || typeof r.count === 'number' ? r.count : undefined;
  const openAtMs =
    typeof r.openAt === 'string' ? Date.parse(r.openAt) : typeof r.openAt === 'number' ? r.openAt : NaN;
  const openAfter =
    typeof r.openAfter === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.openAfter)
      ? r.openAfter
      : Number.isFinite(openAtMs)
        ? todayKey(new Date(openAtMs))
        : '';
  if (!fromName || !/^\d{4}-\d{2}-\d{2}$/.test(date) || count === undefined || !openAfter) {
    return null;
  }
  const openAt = Number.isFinite(openAtMs)
    ? new Date(openAtMs).toISOString()
    : new Date(`${openAfter}T00:00:00`).toISOString();
  return {
    id:
      typeof r.id === 'string' && r.id
        ? r.id
        : `card-${base64UrlText(`${fromName}|${date}|${count}|${openAt}`).slice(0, 16)}`,
    fromName,
    cushionColor:
      typeof r.cushionColor === 'string' && r.cushionColor
        ? r.cushionColor
        : typeof r.color === 'string' && r.color
          ? r.color
          : CUSHION_COLORS[0].color,
    date,
    count,
    openAfter,
    openAt,
    opened: r.opened === true,
  };
}

function sanitizeCountModes(v: unknown): Record<string, ShareMode> {
  const modes: Record<string, ShareMode> = {};
  for (const [k, mode] of Object.entries(asRecord(v))) {
    if (isShareMode(mode)) modes[k] = mode;
  }
  return modes;
}

/**
 * 저장된/가져온 원본 객체를 현재 스키마로 정규화한다.
 * 모바일 상태, 데스크톱 구형식 페이로드, 공통 표준 페이로드를 모두 수용한다.
 * 기록이 이미 있는 구버전 사용자에게 온보딩을 다시 띄우지 않는다.
 */
export function normalizeState(raw: unknown): AppState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if ((r.v !== undefined && r.v !== 1) || (r.version !== undefined && r.version !== 1)) {
    return null;
  }
  if (!r.days || typeof r.days !== 'object') return null;
  const base = initialState();
  const settingsRaw = asRecord(r.settings);
  const profileRaw = asRecord(r.profile);

  const days: Record<string, DayRecord> = {};
  for (const [date, value] of Object.entries(r.days as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const rec = asRecord(value);
    const count = rec.count === null || typeof rec.count === 'number' ? rec.count : undefined;
    if (count === undefined) return null;
    const updatedAt =
      typeof rec.updatedAt === 'number'
        ? rec.updatedAt
        : typeof rec.updatedAt === 'string'
          ? Date.parse(rec.updatedAt) || 0
          : 0;
    days[date] = {
      date,
      count,
      postponed: typeof rec.postponed === 'number' ? rec.postponed : 0,
      uncounted: typeof rec.uncounted === 'number' ? rec.uncounted : 0,
      stitchGranted: rec.stitchGranted === true || rec.stitch === true,
      folded: rec.folded === true,
      ...(typeof rec.slot === 'string' ? { slot: rec.slot } : {}),
      updatedAt,
    };
  }

  const totalStitches =
    typeof r.totalStitches === 'number'
      ? r.totalStitches
      : typeof r.stitches === 'number'
        ? r.stitches
        : 0;
  const hasRecords = Object.keys(days).length > 0 || totalStitches > 0;

  const friendsSource = Array.isArray(r.friends)
    ? r.friends
    : Array.isArray(settingsRaw.friends)
      ? settingsRaw.friends
      : [];
  const friends = friendsSource
    .map(normalizeFriend)
    .filter((f): f is Friend => f !== null);

  const countModes = {
    ...sanitizeCountModes(settingsRaw.countModes),
    ...sanitizeCountModes(r.countModes),
  };
  const shareMode = isShareMode(settingsRaw.shareMode)
    ? settingsRaw.shareMode
    : Object.keys(countModes).length > 0
      ? mostRestrictiveMode(Object.values(countModes))
      : base.settings.shareMode;
  // 친구별 모드가 비어 있으면 전역 모드를 친구들에게 펼쳐 보존한다.
  if (Object.keys(countModes).length === 0) {
    for (const f of friends) countModes[f.id] = shareMode;
  }

  const cell =
    normalizeCell(r.cell) ?? normalizeCell(settingsRaw.cell) ?? base.cell;
  const invitePromptRaw = asRecord(r.invitePrompt);

  return {
    cell,
    tomorrowCell: normalizeCell(r.tomorrowCell),
    entrustedLine: typeof r.entrustedLine === 'string' ? r.entrustedLine : null,
    pendingLine: typeof r.pendingLine === 'string' ? r.pendingLine : null,
    days,
    totalStitches: Math.max(0, Math.floor(totalStitches)),
    settings: {
      swirl: typeof settingsRaw.swirl === 'boolean' ? settingsRaw.swirl : base.settings.swirl,
      hide: typeof settingsRaw.hide === 'boolean' ? settingsRaw.hide : base.settings.hide,
      shareMode,
      activityShare:
        typeof settingsRaw.activityShare === 'boolean'
          ? settingsRaw.activityShare
          : base.settings.activityShare,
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
    countModes,
    receivedCards: (Array.isArray(r.receivedCards) ? r.receivedCards : [])
      .map(normalizeReceivedCard)
      .filter((c): c is ReceivedCard => c !== null),
    invitePrompt: {
      lastDeclinedAt:
        typeof invitePromptRaw.lastDeclinedAt === 'string'
          ? invitePromptRaw.lastDeclinedAt
          : null,
      declineCount:
        typeof invitePromptRaw.declineCount === 'number' ? invitePromptRaw.declineCount : 0,
    },
  };
}

/**
 * 가져오기 병합 규칙:
 * - 날짜별 기록: 더 최근에 수정된 쪽(updatedAt 큰 쪽) 우선. 같으면 가져온 쪽.
 * - 한 땀 누적: 큰 값 우선 (회수 없음 원칙).
 * - 설정·프로필·한 칸·맡긴 말: 가져온 값 우선.
 * - 친구·받은 카드·친구별 개수 모드: id 기준 합집합(가져온 쪽 우선).
 *   카드 열람 여부는 어느 한쪽이라도 열었으면 열림으로 남는다.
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

  const cardsById = new Map(current.receivedCards.map((c) => [c.id, c]));
  for (const c of imported.receivedCards) {
    const existing = cardsById.get(c.id);
    cardsById.set(c.id, existing ? { ...c, opened: c.opened || existing.opened } : c);
  }

  return {
    ...imported,
    days,
    totalStitches: Math.max(current.totalStitches, imported.totalStitches),
    settings: imported.settings,
    friends: [...friendsById.values()],
    // 가져온 쪽에 친구별 모드가 없으면 전역 모드를 모든 친구에게 적용한다.
    countModes:
      imported.countModes && Object.keys(imported.countModes).length > 0
        ? { ...current.countModes, ...imported.countModes }
        : Object.fromEntries(
            [...friendsById.keys()].map((id) => [id, imported.settings.shareMode]),
          ),
    receivedCards: [...cardsById.values()],
    onboardingDone: current.onboardingDone || imported.onboardingDone,
  };
}

/**
 * 코드 문자열을 해석해 현재 상태와 병합한다. 잘못된 코드면 null.
 * 표준 접두사(MORAK1.)와 데스크톱 구 접두사(morakmorak:v1:)를 모두 읽는다.
 */
export function importCode(current: AppState, code: string): AppState | null {
  const trimmed = code.trim();
  const prefix = EXPORT_PREFIXES.find((p) => trimmed.startsWith(p));
  if (!prefix) return null;
  const decoded = decodePayload<unknown>(trimmed.slice(prefix.length));
  const imported = normalizeState(decoded);
  if (!imported) return null;
  return mergeStates(current, imported);
}
