// 모바일 앱과 공통인 데이터 내보내기/가져오기 규격과 날짜별 기록 모델.
//
// 공통 표준 (2026-12-17 통일, 모바일 app/src/domain/model.ts와 같은 규격):
//   내보내기 코드: "MORAK1." + base64url(JSON)
//   초대 해시: #invite=…  /  봉인 해시: #seal=… (구 모바일 #card=도 읽는다)
// 표준 JSON은 양쪽 필드를 함께 싣는 상위집합이다. 구형식
// (morakmorak:v1:+데스크톱 페이로드, MORAK1.+모바일 상태 그대로)도 모두 읽는다.
//
// 필드 대응:
//   한 칸   settings.cell 문자열         <-> cell{trigger,action}
//   이름    settings.myName              <-> profile.name
//   방석 색 settings.cushionColor        <-> profile.cushionColor
//   개수모드 settings.countModes(친구별)  <-> settings.shareMode(전역)
//   한 땀   stitches                     <-> totalStitches
//   날짜기록 stitch/updatedAt(ISO)       <-> stitchGranted/updatedAt(ms)
//   친구    msg                          <-> message
// 충돌 규칙: 날짜별 더 최근 updatedAt 우선, stitches는 큰 값, 설정은 가져온 값 우선.

export const EXPORT_PREFIX = 'MORAK1.';
export const LEGACY_EXPORT_PREFIX = 'morakmorak:v1:';
const EXPORT_PREFIXES = [EXPORT_PREFIX, LEGACY_EXPORT_PREFIX] as const;

export interface DayRecord {
  /** 기록한 개수. null이면 "기록 없음"이며 0과 다르다 */
  count: number | null;
  /** 미룬 횟수 */
  postponed: number;
  /** 세지 않기로 한 횟수(쉼표 기록). 개수 집계·봉인 카드에서 제외 */
  uncounted: number;
  /** 이날 한 땀을 받았는지 (모바일 규격의 stitchGranted와 같은 뜻) */
  stitch: boolean;
  /** 이날의 한 칸 문장(선택) */
  slot?: string;
  /** 마지막 수정 시각 ISO */
  updatedAt: string;
  // 모바일 규격 별칭/보존 필드
  date?: string;
  stitchGranted?: boolean;
  folded?: boolean;
}

export type CountMode = 'never' | 'sealed' | 'open';

export interface FriendRecord {
  id: string;
  name: string;
  /** 초대 코드에 담겨 있던 한마디(선택, 모바일 규격의 message와 같은 뜻) */
  msg?: string;
  message?: string | null;
  cushionColor?: string;
  addedAt?: string;
}

export interface AppSettings {
  /** 오늘의 한 칸 문장 */
  cell: string;
  /** 내 이름(초대·봉인 카드 발신 표기) */
  myName: string;
  /** 친구별 개수 모드. 기본 비공개(never) */
  countModes: Record<string, CountMode>;
  /** 초대 코드로 등록한 친구 */
  friends: FriendRecord[];
  // 모바일 전역 개수 모드. 친구별 모드가 없을 때의 기본값으로 쓰고,
  // 모바일에서 가져온 모드를 잃지 않기 위해 보존한다.
  shareMode?: CountMode;
  /** 내 방석 색 (모바일 profile.cushionColor) */
  cushionColor?: string;
  // 모바일 전용 설정 보존분 (데스크톱 화면에서는 쓰지 않는다)
  swirl?: boolean;
  hide?: boolean;
  activityShare?: boolean;
}

export interface CellRecord {
  trigger: string;
  action: string;
}

export interface ReceivedCardRecord {
  id: string;
  fromName: string;
  from: string;
  cushionColor: string;
  date: string;
  count: number | null;
  openAfter: string;
  openAt: string;
  opened: boolean;
}

export interface InvitePromptRecord {
  lastDeclinedAt: string | null;
  declineCount: number;
}

export interface ExportPayload {
  version: 1;
  v?: 1;
  exportedAt: string;
  days: Record<string, DayRecord>;
  stitches: number;
  settings: AppSettings;
  // 모바일 규격 별칭/보존 필드 (표준 페이로드는 함께 싣는다)
  cell?: CellRecord;
  tomorrowCell?: CellRecord | null;
  entrustedLine?: string | null;
  pendingLine?: string | null;
  totalStitches?: number;
  profile?: { name: string; cushionColor: string };
  friends?: FriendRecord[];
  countModes?: Record<string, CountMode>;
  receivedCards?: ReceivedCardRecord[];
  invitePrompt?: InvitePromptRecord;
  onboardingDone?: boolean;
  onboarded?: boolean;
}

export interface LocalData {
  days: Record<string, DayRecord>;
  stitches: number;
  settings: AppSettings;
  onboarded: boolean;
  // 모바일에서 가져온 전용 필드 보존분. 데스크톱 화면은 쓰지 않지만
  // 다시 내보낼 때 그대로 실어 모바일로 되돌아갈 수 있게 한다.
  tomorrowCell?: CellRecord | null;
  entrustedLine?: string | null;
  pendingLine?: string | null;
  receivedCards?: ReceivedCardRecord[];
  invitePrompt?: InvitePromptRecord;
}

export const DEFAULT_CELL = '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기';
export const DEFAULT_CUSHION_COLOR = '#F3E5C8';

export function defaultSettings(): AppSettings {
  return {
    cell: DEFAULT_CELL,
    myName: '나',
    countModes: {},
    friends: [],
    shareMode: 'never',
    cushionColor: DEFAULT_CUSHION_COLOR,
  };
}

export function emptyDay(now: Date): DayRecord {
  return {
    count: null,
    postponed: 0,
    uncounted: 0,
    stitch: false,
    updatedAt: now.toISOString(),
  };
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function addDaysKey(key: string, delta: number): string {
  const [y, m, day] = key.split('-').map(Number);
  const d = new Date(y, m - 1, day + delta);
  return dateKey(d);
}

/** 한 칸 문장("점심 후 한 개비, 물 먼저…")을 모바일 Cell 모양으로 나눈다. */
export function parseCellString(text: string): CellRecord {
  const idx = text.indexOf(', ');
  if (idx < 0) return { trigger: text.trim(), action: '' };
  return { trigger: text.slice(0, idx).trim(), action: text.slice(idx + 2).trim() };
}

export function cellToString(cell: CellRecord): string {
  return cell.action ? `${cell.trigger}, ${cell.action}` : cell.trigger;
}

export function isCountMode(v: unknown): v is CountMode {
  return v === 'never' || v === 'sealed' || v === 'open';
}

/**
 * 친구별 모드를 전역 모드(모바일 shareMode) 하나로 접는 규칙.
 * 섞여 있으면 가장 제한적인 쪽(비공개 > 봉인 > 공개)을 골라, 의도보다
 * 더 많이 공개되는 일이 없게 한다.
 */
export function mostRestrictiveMode(modes: CountMode[]): CountMode {
  if (modes.includes('never')) return 'never';
  if (modes.includes('sealed')) return 'sealed';
  return modes.includes('open') ? 'open' : 'never';
}

function deriveShareMode(settings: AppSettings): CountMode {
  const modes = Object.values(settings.countModes);
  if (modes.length > 0) return mostRestrictiveMode(modes);
  return settings.shareMode ?? 'never';
}

// ---------- base64url (UTF-8 안전, Buffer 비의존) ----------

export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(encoded: string): string {
  const normalized = encoded.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// ---------- 내보내기 / 가져오기 ----------

function expandFriend(f: FriendRecord): FriendRecord {
  const message = f.message ?? f.msg ?? null;
  return {
    ...f,
    msg: message ?? undefined,
    message,
    cushionColor: f.cushionColor ?? DEFAULT_CUSHION_COLOR,
    addedAt: f.addedAt ?? '',
  };
}

export function buildExport(data: LocalData, now: Date): ExportPayload {
  const shareMode = deriveShareMode(data.settings);
  const friends = data.settings.friends.map(expandFriend);
  const days: Record<string, DayRecord> = {};
  for (const [date, rec] of Object.entries(data.days)) {
    days[date] = { ...rec, date, stitchGranted: rec.stitch, folded: rec.folded ?? false };
  }
  const settings: AppSettings = {
    ...data.settings,
    friends,
    shareMode,
    cushionColor: data.settings.cushionColor ?? DEFAULT_CUSHION_COLOR,
  };
  return {
    version: 1,
    v: 1,
    exportedAt: now.toISOString(),
    days,
    stitches: data.stitches,
    settings,
    cell: parseCellString(data.settings.cell),
    tomorrowCell: data.tomorrowCell ?? null,
    entrustedLine: data.entrustedLine ?? null,
    pendingLine: data.pendingLine ?? null,
    totalStitches: data.stitches,
    profile: { name: data.settings.myName, cushionColor: settings.cushionColor! },
    friends,
    countModes: { ...data.settings.countModes },
    receivedCards: (data.receivedCards ?? []).map((c) => ({ ...c, from: c.fromName })),
    invitePrompt: data.invitePrompt ?? { lastDeclinedAt: null, declineCount: 0 },
    onboardingDone: data.onboarded,
    onboarded: data.onboarded,
  };
}

export function encodeExport(data: LocalData, now: Date): string {
  return EXPORT_PREFIX + encodeBase64Url(JSON.stringify(buildExport(data, now)));
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function asRecord(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}

function normalizeDay(key: string, v: unknown): DayRecord | null {
  if (typeof v !== 'object' || v === null) return null;
  const d = v as Record<string, unknown>;
  if (!(d.count === null || (typeof d.count === 'number' && Number.isFinite(d.count)))) {
    return null;
  }
  if (d.postponed !== undefined && typeof d.postponed !== 'number') return null;
  if (d.uncounted !== undefined && typeof d.uncounted !== 'number') return null;
  const updatedAt =
    typeof d.updatedAt === 'string'
      ? d.updatedAt
      : typeof d.updatedAt === 'number'
        ? new Date(d.updatedAt).toISOString()
        : new Date(0).toISOString();
  const stitch = d.stitch === true || d.stitchGranted === true;
  return {
    count: d.count as number | null,
    postponed: typeof d.postponed === 'number' ? d.postponed : 0,
    uncounted: typeof d.uncounted === 'number' ? d.uncounted : 0,
    stitch,
    ...(typeof d.slot === 'string' ? { slot: d.slot } : {}),
    updatedAt,
    date: key,
    stitchGranted: stitch,
    folded: d.folded === true,
  };
}

function normalizeFriend(v: unknown): FriendRecord | null {
  const f = asRecord(v);
  if (typeof f.id !== 'string' || !f.id || typeof f.name !== 'string' || !f.name) return null;
  const message =
    typeof f.message === 'string' ? f.message : typeof f.msg === 'string' ? f.msg : null;
  return {
    id: f.id,
    name: f.name,
    ...(message ? { msg: message } : {}),
    message,
    cushionColor:
      typeof f.cushionColor === 'string' && f.cushionColor
        ? f.cushionColor
        : typeof f.color === 'string' && f.color
          ? f.color
          : DEFAULT_CUSHION_COLOR,
    addedAt: typeof f.addedAt === 'string' ? f.addedAt : '',
  };
}

function normalizeReceivedCard(v: unknown): ReceivedCardRecord | null {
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
    typeof r.openAfter === 'string' && DATE_KEY_RE.test(r.openAfter)
      ? r.openAfter
      : Number.isFinite(openAtMs)
        ? dateKey(new Date(openAtMs))
        : '';
  if (!fromName || !DATE_KEY_RE.test(date) || count === undefined || !openAfter) return null;
  const openAt = Number.isFinite(openAtMs)
    ? new Date(openAtMs).toISOString()
    : new Date(`${openAfter}T00:00:00`).toISOString();
  return {
    id:
      typeof r.id === 'string' && r.id
        ? r.id
        : `card-${encodeBase64Url(`${fromName}|${date}|${count}|${openAt}`).slice(0, 16)}`,
    fromName,
    from: fromName,
    cushionColor:
      typeof r.cushionColor === 'string' && r.cushionColor
        ? r.cushionColor
        : DEFAULT_CUSHION_COLOR,
    date,
    count,
    openAfter,
    openAt,
    opened: r.opened === true,
  };
}

function normalizeCell(v: unknown): CellRecord | null {
  if (typeof v === 'string' && v.trim()) return parseCellString(v);
  const r = asRecord(v);
  if (typeof r.trigger === 'string' && r.trigger.trim()) {
    return { trigger: r.trigger, action: typeof r.action === 'string' ? r.action : '' };
  }
  return null;
}

function sanitizeCountModes(v: unknown): Record<string, CountMode> {
  const modes: Record<string, CountMode> = {};
  for (const [k, mode] of Object.entries(asRecord(v))) {
    if (isCountMode(mode)) modes[k] = mode;
  }
  return modes;
}

function sanitizeSettings(parsed: Record<string, unknown>): AppSettings {
  const base = defaultSettings();
  const s = asRecord(parsed.settings);
  const profile = asRecord(parsed.profile);

  const cell = normalizeCell(s.cell) ?? normalizeCell(parsed.cell);
  if (cell) base.cell = cellToString(cell);
  if (typeof s.myName === 'string' && s.myName) base.myName = s.myName;
  else if (typeof profile.name === 'string' && profile.name) base.myName = profile.name;
  if (typeof s.cushionColor === 'string' && s.cushionColor) base.cushionColor = s.cushionColor;
  else if (typeof profile.cushionColor === 'string' && profile.cushionColor) {
    base.cushionColor = profile.cushionColor;
  }

  const friendsSource = Array.isArray(s.friends)
    ? s.friends
    : Array.isArray(parsed.friends)
      ? parsed.friends
      : [];
  base.friends = friendsSource
    .map(normalizeFriend)
    .filter((f): f is FriendRecord => f !== null);

  base.countModes = {
    ...sanitizeCountModes(s.countModes),
    ...sanitizeCountModes(parsed.countModes),
  };
  if (isCountMode(s.shareMode)) base.shareMode = s.shareMode;
  // 전역 모드만 온 경우(모바일) 친구들에게 펼쳐 친구별 모드로 만든다.
  if (Object.keys(base.countModes).length === 0 && isCountMode(s.shareMode)) {
    for (const f of base.friends) base.countModes[f.id] = s.shareMode;
  }
  if (!isCountMode(s.shareMode) && Object.keys(base.countModes).length > 0) {
    base.shareMode = mostRestrictiveMode(Object.values(base.countModes));
  }
  if (typeof s.swirl === 'boolean') base.swirl = s.swirl;
  if (typeof s.hide === 'boolean') base.hide = s.hide;
  if (typeof s.activityShare === 'boolean') base.activityShare = s.activityShare;
  return base;
}

/**
 * 코드 문자열을 해석한다. 형식이 틀리면 null.
 * 표준 접두사(MORAK1.)와 구 접두사(morakmorak:v1:)를 모두 읽고,
 * 모바일 구형식 페이로드(version·exportedAt 없음)도 수용한다.
 */
export function decodeExport(code: string): ExportPayload | null {
  const trimmed = code.trim();
  const prefix = EXPORT_PREFIXES.find((p) => trimmed.startsWith(p));
  if (!prefix) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(trimmed.slice(prefix.length))) as Record<
      string,
      unknown
    >;
    if (parsed.version !== undefined && parsed.version !== 1) return null;
    if (parsed.v !== undefined && parsed.v !== 1) return null;
    if (parsed.exportedAt !== undefined && typeof parsed.exportedAt !== 'string') return null;
    const stitchesRaw = parsed.stitches ?? parsed.totalStitches ?? 0;
    if (typeof stitchesRaw !== 'number' || !Number.isFinite(stitchesRaw)) return null;
    if (typeof parsed.days !== 'object' || parsed.days === null) return null;
    const days: Record<string, DayRecord> = {};
    for (const [key, value] of Object.entries(parsed.days as Record<string, unknown>)) {
      const day = DATE_KEY_RE.test(key) ? normalizeDay(key, value) : null;
      if (!day) return null;
      days[key] = day;
    }
    const settings = sanitizeSettings(parsed);
    const invitePromptRaw = asRecord(parsed.invitePrompt);
    return {
      version: 1,
      v: 1,
      exportedAt:
        typeof parsed.exportedAt === 'string'
          ? parsed.exportedAt
          : new Date(0).toISOString(),
      days,
      stitches: Math.max(0, Math.floor(stitchesRaw)),
      settings,
      cell: parseCellString(settings.cell),
      tomorrowCell: normalizeCell(parsed.tomorrowCell),
      entrustedLine: typeof parsed.entrustedLine === 'string' ? parsed.entrustedLine : null,
      pendingLine: typeof parsed.pendingLine === 'string' ? parsed.pendingLine : null,
      totalStitches: Math.max(0, Math.floor(stitchesRaw)),
      profile: { name: settings.myName, cushionColor: settings.cushionColor! },
      friends: settings.friends,
      countModes: { ...settings.countModes },
      receivedCards: (Array.isArray(parsed.receivedCards) ? parsed.receivedCards : [])
        .map(normalizeReceivedCard)
        .filter((c): c is ReceivedCardRecord => c !== null),
      invitePrompt: {
        lastDeclinedAt:
          typeof invitePromptRaw.lastDeclinedAt === 'string'
            ? invitePromptRaw.lastDeclinedAt
            : null,
        declineCount:
          typeof invitePromptRaw.declineCount === 'number' ? invitePromptRaw.declineCount : 0,
      },
      onboardingDone:
        typeof parsed.onboardingDone === 'boolean'
          ? parsed.onboardingDone
          : typeof parsed.onboarded === 'boolean'
            ? parsed.onboarded
            : undefined,
      onboarded:
        typeof parsed.onboarded === 'boolean'
          ? parsed.onboarded
          : typeof parsed.onboardingDone === 'boolean'
            ? parsed.onboardingDone
            : undefined,
    };
  } catch {
    return null;
  }
}

export interface MergeResult {
  data: LocalData;
  /** 가져온 쪽이 이긴(또는 새로 들어온) 날짜 수 */
  daysTaken: number;
  /** 기존 쪽이 유지된 날짜 수 */
  daysKept: number;
}

/**
 * 충돌 규칙: 날짜별 더 최근 updatedAt 우선(동률이면 기존 유지),
 * stitches는 큰 값, 설정(이름·한 칸·개수 모드)은 가져온 값 우선.
 * 친구·친구별 모드·받은 카드는 id 기준 합집합(가져온 쪽 우선,
 * 카드 열람은 어느 한쪽이라도 열었으면 열림). 온보딩 상태는 기존 유지.
 */
export function mergeImport(local: LocalData, imported: ExportPayload): MergeResult {
  const days: Record<string, DayRecord> = { ...local.days };
  let daysTaken = 0;
  let daysKept = 0;
  for (const [key, incoming] of Object.entries(imported.days)) {
    const existing = days[key];
    if (!existing || incoming.updatedAt > existing.updatedAt) {
      days[key] = incoming;
      daysTaken += 1;
    } else {
      daysKept += 1;
    }
  }
  const friendsById = new Map(local.settings.friends.map((f) => [f.id, f]));
  for (const f of imported.settings.friends) friendsById.set(f.id, f);
  const cardsById = new Map((local.receivedCards ?? []).map((c) => [c.id, c]));
  for (const c of imported.receivedCards ?? []) {
    const existing = cardsById.get(c.id);
    cardsById.set(c.id, existing ? { ...c, opened: c.opened || existing.opened } : c);
  }
  return {
    data: {
      days,
      stitches: Math.max(local.stitches, imported.stitches),
      settings: {
        ...local.settings,
        ...imported.settings,
        friends: [...friendsById.values()],
        // 가져온 쪽에 친구별 모드가 없으면 전역 모드(shareMode)를 모든 친구에게 적용한다.
        countModes:
          Object.keys(imported.settings.countModes).length > 0
            ? { ...local.settings.countModes, ...imported.settings.countModes }
            : Object.fromEntries(
                [...friendsById.keys()].map((id) => [
                  id,
                  imported.settings.shareMode ?? 'never',
                ]),
              ),
      },
      onboarded: local.onboarded,
      tomorrowCell: imported.tomorrowCell ?? local.tomorrowCell ?? null,
      entrustedLine: imported.entrustedLine ?? local.entrustedLine ?? null,
      pendingLine: imported.pendingLine ?? local.pendingLine ?? null,
      receivedCards: [...cardsById.values()],
      invitePrompt: imported.invitePrompt ?? local.invitePrompt,
    },
    daysTaken,
    daysKept,
  };
}

// ---------- 한 땀 ----------

/**
 * 하루 첫 돌아옴(자리 지키기 시작)에 한 땀을 지급한다. 이미 받았으면 변화 없음.
 * 지급된 한 땀은 어떤 결과로도 회수하지 않는다.
 */
export function grantStitch(
  data: LocalData,
  today: string,
  now: Date,
): { data: LocalData; granted: boolean } {
  const day = data.days[today] ?? emptyDay(now);
  if (day.stitch) return { data, granted: false };
  return {
    data: {
      ...data,
      stitches: data.stitches + 1,
      days: {
        ...data.days,
        [today]: { ...day, stitch: true, updatedAt: now.toISOString() },
      },
    },
    granted: true,
  };
}

// ---------- 주간 패턴 피드백 ----------

export interface WeeklySummary {
  /** 최근 7일 날짜 키(오래된 순) */
  keys: string[];
  /** 미룬 횟수 합계 — 요약에서 먼저 보여준다 */
  postponedTotal: number;
  /** 기록이 있는 날들의 개수 합계 — 뒤에 보여준다. 기록 없는 날은 0으로 세지 않는다 */
  countTotal: number;
  /** 개수를 기록한 날 수 */
  recordedDays: number;
  /** 한 칸을 지킨 날(미룬 횟수 0보다 큰 날) 수 */
  postponedDays: number;
  /** 사실만 담은 한 줄. 실패·등급·비교 문구는 만들지 않는다 */
  line: string;
  /** 다음 주 한 칸 제안 1개(거절해도 아무 일 없음) */
  suggestion: string;
}

export function weeklySummary(
  days: Record<string, DayRecord>,
  today: string,
  currentCell: string,
): WeeklySummary {
  const keys = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i - 6));
  let postponedTotal = 0;
  let countTotal = 0;
  let recordedDays = 0;
  let postponedDays = 0;
  for (const key of keys) {
    const day = days[key];
    if (!day) continue;
    postponedTotal += day.postponed;
    if (day.postponed > 0) postponedDays += 1;
    if (day.count !== null) {
      countTotal += day.count;
      recordedDays += 1;
    }
  }

  let line: string;
  if (postponedTotal > 0) {
    line = `최근 7일 동안 ${postponedTotal}번 미뤘어요.`;
    if (recordedDays > 0) line += ` 기록한 개수는 ${countTotal}개비예요.`;
  } else if (recordedDays > 0) {
    line = `최근 7일 기록한 개수는 ${countTotal}개비예요. 미룬 기록은 아직 없어요.`;
  } else {
    line = '최근 7일은 조용했어요. 기록이 없어도 방석은 그대로 있어요.';
  }

  const suggestion =
    postponedDays >= 3
      ? `다음 주도 같은 한 칸이면 돼요 — ${currentCell}`
      : `다음 주 한 칸은 조금 가볍게 가도 돼요 — ${currentCell}`;

  return { keys, postponedTotal, countTotal, recordedDays, postponedDays, line, suggestion };
}
