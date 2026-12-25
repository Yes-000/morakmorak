// UnM 계정 API 클라이언트.
// - 로그인 없이도 앱은 그대로 쓸 수 있다. 친구 동기화만 로그인이 필요하다.
// - 세션 토큰은 httpOnly 쿠키에만 있다(JS가 읽을 수 없음). API는 같은
//   출처 /api 프록시(Pages _worker.js, 개발 시 Vite proxy)를 거쳐 쿠키가
//   1자 쿠키가 된다. localStorage에는 비밀 아닌 표시(쿠키 세션 여부와
//   사용자 캐시)만 남는다. 구버전 localStorage 토큰은 첫 로드 때 쿠키로
//   교환하고 지운다(migrateLegacyToken). 교환이 실패한 구버전 서버에서는
//   토큰을 메모리에만 들고 쓰는 폴백으로 동작한다(새로고침 시 재로그인).
// - 캐릭터 위치/드래그는 서버로 보내지 않는다.
import type {
  AppliedCustomCharacter,
  CustomCharacterData,
  MyCustomCharacter,
  SharedCharacter,
} from '../domain/customCharacter';
import { stripFileMetadata } from './exif';

export type {
  AppliedCustomCharacter,
  CustomCharacterData,
  MyCustomCharacter,
  SharedCharacter,
};

export interface AdminSharedCharacter extends SharedCharacter {
  openReportCount?: number;
  aiVerdict?: string | null;
  aiReason?: string | null;
  // status·moderationNote·author는 SharedCharacter에 이미 있다.
}

// ── 관리자(/admin 전용) 타입. 채팅 내용·감연 개수는 계약에 없다. ──
export type AdminTimestamp = number | string | null;

export interface AdminAuditEntry {
  id: number | string;
  admin_id?: string | null;
  admin_name?: string | null;
  action: string;
  target_id?: string | null;
  detail?: string | null;
  created_at: AdminTimestamp;
}

export interface AdminOverview {
  openReports: number;
  pendingCharacters: number;
  signupsToday: number;
  activeToday: number;
  totalUsers: number;
  totalGroups: number;
  activeGroups7d: number;
  errorsToday: number;
  lastUserBackupAt: AdminTimestamp;
  recentAudit: AdminAuditEntry[];
  signupsByDay: { date: string; count: number | null }[];
  versionDistribution: { version: string; count: number | null }[];
}

export type AdminUserFilter = 'all' | 'suspended' | 'reported' | 'recent';
export interface AdminUser {
  id: string;
  email: string | null;
  display_name: string;
  friend_code: string | null;
  status: string;
  created_at: AdminTimestamp;
  last_active_at: AdminTimestamp;
  providers: string | string[] | null;
  friend_count: number;
  open_reports: number;
  group_count: number;
  total_reports: number;
  character_count: number;
}

export interface AdminUserDetail {
  user: AdminUser;
  groups: {
    id: string; name: string; role: string;
    member_count: number; joined_at: AdminTimestamp;
  }[];
  characters: {
    id: string; name: string; status: string;
    created_at: AdminTimestamp; like_count: number;
  }[];
  reportsReceived: {
    id: number | string; reason: string; status: string;
    created_at: AdminTimestamp; reporter_name: string | null;
  }[];
  auditTrail: {
    id: number | string; action: string;
    detail: string | null; created_at: AdminTimestamp;
  }[];
}

export interface AdminReport {
  id: number | string;
  reason: string;
  status: string;
  created_at: AdminTimestamp;
  reporter_name: string | null;
  reporter_id: string | null;
  target_id: string | null;
  target_name: string | null;
  target_open_reports: number;
}

export interface AdminGroup {
  id: string;
  name: string;
  owner_id: string | null;
  owner_name: string | null;
  member_count: number;
  created_at: AdminTimestamp;
  updated_at: AdminTimestamp;
  last_event_at: AdminTimestamp;
}

export interface AdminGroupDetail {
  group: AdminGroup;
  members: {
    user_id: string; display_name: string; role: string;
    joined_at: AdminTimestamp; status: string;
  }[];
  bans: { user_id: string; display_name: string; created_at: AdminTimestamp }[];
}

export interface AdminNotice {
  id: number | string;
  title: string;
  body: string;
  created_at: AdminTimestamp;
  active: boolean | number;
}

/** 분포 항목. 키 이름(platform/version/mode/name/date)은 항목마다 다르다. */
export interface AdminDistributionItem {
  count: number | null;
  [key: string]: unknown;
}

export interface AdminStats {
  totalUsers: number | null;
  dau: number | null;
  wau: number | null;
  mau: number | null;
  retentionD1: number | null;
  retentionD7: number | null;
  retentionD14: number | null;
  platformDistribution: AdminDistributionItem[] | null;
  versionDistribution: AdminDistributionItem[] | null;
  featureUsage7d: AdminDistributionItem[] | null;
  signupsByDay: { date: string; count: number | null }[] | null;
  modeDistribution: AdminDistributionItem[] | null;
  events7d: number | AdminDistributionItem[] | null;
  errors7d: number | AdminDistributionItem[] | null;
  note?: string | null;
  [key: string]: unknown;
}

export interface AdminUsage {
  users: number;
  events24h: number;
  attachments: number;
  attachmentBytes: number;
  backups: number;
  groups: number;
  errorsToday: number;
  lastUserBackupAt: AdminTimestamp;
  appConfig: {
    maintenance: boolean;
    minVersionCode: number;
    latestVersionCode: number;
  } | null;
  limits: Record<string, unknown> | null;
  thresholds: Record<string, unknown> | null;
  note?: string | null;
  [key: string]: unknown;
}

const BASE = '/api';
const API_ORIGIN = 'https://morakmorak-api.minminy1346.workers.dev';
const TOKEN_KEY = 'morakmorak:auth-token'; // 구버전 마이그레이션 전용
const COOKIE_SESSION_KEY = 'morakmorak:cookie-session';
const USER_KEY = 'morakmorak:auth-user';
const EVENT_CURSOR_KEY = 'morakmorak:event-cursor';
/**
 * 로그아웃 시 지우는 서버파생 데이터 키.
 * 받은 채팅 기록·이벤트 커서·재전송 큐·그룹코드 캐시처럼 서버에서 왔거나
 * 서버로 갈 데이터다. 개수 기록·설정·캐릭터 같은 로컬 데이터는 남긴다.
 */
export const SERVER_DERIVED_KEYS = [
  TOKEN_KEY,
  COOKIE_SESSION_KEY,
  USER_KEY,
  EVENT_CURSOR_KEY,
  'morakmorak:chat:v1',
  'morakmorak:chat-queue:v1',
  'morakmorak:group-codes',
] as const;
/** 서버파생 데이터를 지웠을 때 같은 탭에 알리는 이벤트(기록 화면 비우기용). */
export const SERVER_DATA_PURGED_EVENT = 'unm:server-data-purged';
/** 로그인/로그아웃/계정 삭제 시 같은 탭에 알리는 이벤트(주기 동기화 대체). */
export const AUTH_CHANGED_EVENT = 'unm:auth-changed';

export type AuthProvider = 'kakao' | 'google' | 'email';

/**
 * 가입 필수 동의 문서 버전(public/terms.html·privacy.html 시행일).
 * 서버 lib/config.js의 TERMS_VERSION/PRIVACY_VERSION과 같아야 한다.
 * 선택 동의(통계/공유)와는 분리한다.
 */
export const TERMS_VERSION = '2026-12-21';
export const PRIVACY_VERSION = '2026-12-22';
export interface RequiredConsent {
  termsAgreed: boolean;
  privacyAgreed: boolean;
  termsVersion: string;
  privacyVersion: string;
}
export function requiredConsent(termsAgreed: boolean, privacyAgreed: boolean): RequiredConsent {
  return {
    termsAgreed,
    privacyAgreed,
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
  };
}
export interface AuthUser {
  id: string;
  email: string | null;
  /** 이번 세션을 만든 로그인 수단. 구 서버/미상이면 null·없음. */
  authProvider?: AuthProvider | null;
  /** 이메일 소유 확인 여부(미확인도 로그인 가능). */
  emailVerified?: boolean;
  name: string;
  friendCode: string;
  /** 활동 공유 여부(서버 원본, 기본 꺼짐). 다른 기기 자동 감지가 켰을 수 있다. */
  activityShare?: boolean;
  /** 공유를 켠 경우에만 현재 상위 활동 문구, 아니면 null. */
  activity?: string | null;
  /** 세부 활동 눈 토글 선호(서버 원본, 기본 켜짐). 상위가 꺼져도 유지된다. */
  activityDetailShare?: boolean;
  /** 상위+눈을 모두 켠 경우에만 세부 문구, 아니면 null. */
  activityDetail?: string | null;
  /** 세부 링크. 세부와 같은 게이트라 눈이 감기면 null이다. */
  activityDetailUrl?: string | null;
  /** 프리셋 캐릭터 종류/색(커스텀 적용 중이어도 폴백으로 유지된다). */
  characterVariant?: string;
  characterColor?: string;
  /** 적용 중인 자체 도트 캐릭터. 없거나 숨김/삭제됐으면 null(프리셋 사용). */
  customCharacter?: AppliedCustomCharacter | null;
}
export interface Providers { email: boolean; kakao: boolean; google: boolean; emailMail?: boolean }
export interface ServerFriend {
  id: string;
  display_name: string;
  status: 'pending' | 'accepted';
  direction: 'incoming' | 'outgoing';
  i_share: number;
  /** 수락된 친구이고 상대가 활동 공유를 켠 경우에만 문구가 온다. */
  activityShare?: boolean;
  activity?: string | null;
  /** 세부까지 허용한 경우에만 세부 문구가 온다(기본 켜짐). */
  activityDetailShare?: boolean;
  activityDetail?: string | null;
  activityDetailUrl?: string | null;
}
export interface AttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export type ServerEventType = 'ball' | 'grow' | 'chat' | 'file';

export interface ServerEvent {
  id: number;
  from_id: string;
  from_name: string;
  type: ServerEventType;
  body: string | null;
  created_at: number;
  /** 그룹 이벤트면 그룹 id/이름, 1:1 친구 이벤트면 null/없음. */
  group_id?: string | null;
  group_name?: string | null;
  /** type='file'이면 첨부 메타(서버 응답 형태가 달라도 유연하게 파싱해 채운다). */
  attachment?: AttachmentMeta | null;
  attachment_id?: string | null;
}

/**
 * 첨부 메타 유연 파싱. 서버가 {attachment:{...}}로 주든 평평하게 주든,
 * camelCase/snake_case 어느 쪽이든 읽는다. id가 없으면 null.
 */
export function parseAttachmentMeta(raw: unknown): AttachmentMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const outer = raw as Record<string, unknown>;
  const inner =
    outer.attachment && typeof outer.attachment === 'object'
      ? (outer.attachment as Record<string, unknown>)
      : outer;
  const idRaw = inner.id ?? inner.attachmentId ?? inner.attachment_id ?? outer.attachmentId ?? outer.attachment_id;
  if (idRaw === null || idRaw === undefined || String(idRaw) === '') return null;
  const nameRaw = inner.fileName ?? inner.file_name ?? inner.name;
  const mimeRaw = inner.mimeType ?? inner.mime_type ?? inner.contentType ?? inner.content_type;
  const sizeRaw = inner.size;
  return {
    id: String(idRaw),
    fileName: typeof nameRaw === 'string' && nameRaw ? nameRaw : '첨부 파일',
    mimeType: typeof mimeRaw === 'string' && mimeRaw ? mimeRaw : 'application/octet-stream',
    size: typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) ? sizeRaw : 0,
  };
}

/** 이벤트 한 건의 첨부 메타를 정규화해 채운다(GET /events 응답 보정). */
export function normalizeServerEvent(event: ServerEvent): ServerEvent {
  // 이벤트 자체의 id와 첨부 id를 혼동하지 않는다: attachment 객체가
  // 있으면 그걸, 없으면 attachment_id/attachmentId를 첨부 id로 쓴다.
  const raw = event as unknown as Record<string, unknown>;
  const attachment =
    parseAttachmentMeta(event.attachment) ??
    (raw.attachment_id || raw.attachmentId
      ? parseAttachmentMeta({
          id: raw.attachment_id ?? raw.attachmentId,
          fileName: raw.fileName ?? raw.file_name,
          mimeType: raw.mimeType ?? raw.mime_type,
          size: raw.size,
        })
      : null);
  return {
    ...event,
    attachment,
    attachment_id: attachment?.id ?? event.attachment_id ?? null,
  };
}

export type GroupRole = 'owner' | 'member';
export interface ServerGroupMember {
  id: string;
  name: string;
  role: GroupRole;
  characterVariant: string | null;
  characterColor: string | null;
  /** 멤버가 적용 중인 자체 도트 캐릭터. 없으면 null(프리셋 렌더링). */
  customCharacter?: AppliedCustomCharacter | null;
  presence: string | null;
  /** 활동 공유 여부. 꺼져 있으면 activity는 null로 온다(서버 계약). */
  activityShare?: boolean | number | null;
  activity_share?: boolean | number | null;
  /** 공유를 켠 경우에만 현재 상위 활동 문구, 아니면 null. */
  activity?: string | null;
  /** 세부 허용 실효값. 꺼져 있으면 activityDetail은 null로 온다. */
  activityDetailShare?: boolean | number | null;
  activity_detail_share?: boolean | number | null;
  /** 상위+세부를 모두 허용한 경우에만 세부 문구, 아니면 null. */
  activityDetail?: string | null;
  /** 세부 링크. 눈이 감기면 null로 온다. */
  activityDetailUrl?: string | null;
}
export interface ServerGroup {
  id: string;
  name: string;
  ownerId: string;
  role: GroupRole;
  memberCount: number;
  /** 정원. 본인 포함 5명(본인 외 초대 최대 4명). */
  capacity: 5;
  /** 내 무대에 표시 중인지(개인 설정, 최대 2개). */
  visible: boolean;
  /** 그룹마다 고정된 그룹코드(멤버에게만 온다). 만료 없음. */
  inviteCode?: string | null;
  members: ServerGroupMember[];
}

// 폴백(구버전 서버) 토큰은 메모리에만 둔다. 쿠키 세션이면 원문이 없으므로
// loadToken은 로그인 여부 표시용 센티넬을 돌려준다(호출 쪽은 truthiness만
// 쓰고, 실제 인증 헤더는 bearerToken()이 정한다).
let memoryToken: string | null = null;
const COOKIE_SESSION = 'cookie-session';
function hasCookieSession(): boolean {
  try { return localStorage.getItem(COOKIE_SESSION_KEY) === '1'; } catch { return false; }
}
function legacyToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function loadToken(): string | null {
  if (memoryToken) return memoryToken;
  if (hasCookieSession()) return COOKIE_SESSION;
  return legacyToken();
}
export function hasSession(): boolean { return loadToken() !== null; }
function bearerToken(): string | null {
  if (memoryToken) return memoryToken;
  return hasCookieSession() ? null : legacyToken();
}
function authHeaders(): Record<string, string> {
  const token = bearerToken();
  return {
    'X-Platform': 'web',
    'X-UnM-Client': 'web',
    'X-Session-Cookie': '1',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  };
}
export function loadUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch { return null; }
}
function saveAuth(token: string | null | undefined, user: AuthUser) {
  try {
    if (token) {
      // 구버전 서버 폴백: 쿠키를 안 줬으므로 메모리에만 보관한다.
      memoryToken = token;
      localStorage.removeItem(COOKIE_SESSION_KEY);
    } else {
      memoryToken = null;
      localStorage.setItem(COOKIE_SESSION_KEY, '1');
    }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* 저장 실패 무시 */ }
}
/** 저장된 로그인 사용자의 표시 이름을 바꾼다(닉네임 동기화 후). */
export function updateStoredUserName(name: string): AuthUser | null {
  const user = loadUser();
  if (!user) return null;
  const next = { ...user, name };
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(next));
  } catch { /* 저장 실패 무시 */ }
  return next;
}
/** 저장된 로그인 사용자의 적용 캐릭터를 바꾼다(새로고침 뒤에도 무대가 맞게). */
export function updateStoredUserCharacter(
  customCharacter: AppliedCustomCharacter | null,
): AuthUser | null {
  const user = loadUser();
  if (!user) return null;
  const next = { ...user, customCharacter };
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(next));
  } catch { /* 저장 실패 무시 */ }
  return next;
}
export function clearAuth() {
  memoryToken = null;
  try {
    for (const key of SERVER_DERIVED_KEYS) localStorage.removeItem(key);
  } catch { /* 무시 */ }
  try {
    sessionStorage.removeItem('morakmorak:reset-token');
  } catch { /* 무시 */ }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(SERVER_DATA_PURGED_EVENT));
  }
}

/**
 * 구버전 localStorage 토큰을 httpOnly 쿠키로 1회 교환한다.
 * 성공하면 localStorage 원문을 지우고 옛 세션은 서버가 폐기한다.
 * 실패(구버전 서버/오프라인)하면 토큰을 메모리로 옮기고 localStorage에서는
 * 지운다 — 새로고침하면 재로그인이 필요하지만 원문이 디스크에 남지 않는다.
 */
export async function migrateLegacyToken(): Promise<void> {
  const legacy = legacyToken();
  if (!legacy || hasCookieSession()) return;
  try {
    const res = await fetch(BASE + '/auth/session-cookie', {
      method: 'POST',
      credentials: 'same-origin',
      signal: timeoutSignal(15_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Platform': 'web',
        'X-UnM-Client': 'web',
        Authorization: 'Bearer ' + legacy,
      },
      body: '{}',
    });
    if (!res.ok) throw new Error('exchange_failed');
    const data = (await res.json().catch(() => ({}))) as { user?: AuthUser };
    saveAuth(null, data.user ?? loadUser() ?? ({} as AuthUser));
  } catch {
    memoryToken = legacy;
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ }
  }
}

export class ApiError extends Error {
  /** 서버가 그대로 보여주라고 준 안내 문구(메일 실패 등). 없으면 undefined */
  serverMessage?: string;
  /** 429일 때 다시 시도해도 되는 시점까지의 초(Retry-After). 없으면 undefined */
  retryAfterSeconds?: number;
  constructor(
    public code: string,
    public status: number,
    serverMessage?: string,
    retryAfterSeconds?: number,
  ) {
    super(code);
    this.serverMessage = serverMessage;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** 응답에서 Retry-After(헤더 우선, 본문 retryAfterSeconds 폴백)를 읽는다. */
export function parseRetryAfter(
  headerValue: string | null,
  bodyValue: unknown,
): number | undefined {
  const fromHeader = headerValue ? Number(headerValue) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader > 0) return fromHeader;
  if (typeof bodyValue === 'number' && Number.isFinite(bodyValue) && bodyValue > 0) {
    return bodyValue;
  }
  return undefined;
}

/** 메일 발송 결과 안내(서버 mailGuidance). message를 그대로 화면에 보여준다. */
export interface MailGuidance {
  sent: boolean;
  status: 'sent' | 'failed' | 'not_configured';
  message: string;
  retryAfterSeconds?: number;
  alternative?: string;
}

// 네트워크가 멈춰도 로딩이 영원히 돌지 않게 모든 요청에 상한을 둔다.
export function timeoutSignal(ms: number): AbortSignal | undefined {
  try { return AbortSignal.timeout(ms); } catch { return undefined; }
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    signal: timeoutSignal(15_000),
    credentials: 'same-origin',
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.error ?? 'unknown'),
      res.status,
      typeof data.message === 'string' ? data.message : undefined,
      parseRetryAfter(res.headers.get('Retry-After'), data.retryAfterSeconds),
    );
  }
  return data as T;
}

export const api = {
  providers: () => call<Providers>('/auth/providers'),
  async register(email: string, password: string, name: string, consent: RequiredConsent) {
    const r = await call<{ token?: string; user: AuthUser; recoveryCode: string; verificationEmailSent?: boolean; verificationEmail?: MailGuidance }>('/auth/register', {
      method: 'POST', body: { email, password, name, consent },
    });
    saveAuth(r.token, r.user);
    return {
      user: r.user,
      recoveryCode: r.recoveryCode,
      verificationEmailSent: r.verificationEmailSent,
      verificationEmail: r.verificationEmail,
    };
  },
  resetPassword: (email: string, recoveryCode: string, newPassword: string) =>
    call<{ ok: boolean; recoveryCode: string }>('/auth/reset-password', {
      method: 'POST', body: { email, recoveryCode, newPassword },
    }),
  /** 재설정 메일 요청. 계정 존재 여부와 무관하게 항상 성공으로 온다. */
  requestPasswordResetMail: (email: string) =>
    call<{ ok: boolean; message?: string; alternative?: string }>('/auth/password-reset/request', {
      method: 'POST', body: { email },
    }),
  confirmPasswordResetMail: (token: string, newPassword: string) =>
    call<{ ok: boolean; recoveryCode: string }>('/auth/password-reset/confirm', {
      method: 'POST', body: { token, newPassword },
    }),
  requestEmailVerification: () =>
    call<{ ok: boolean; alreadyVerified?: boolean } & Partial<MailGuidance>>(
      '/auth/email-verification/request',
      { method: 'POST', body: {} },
    ),
  confirmEmailVerification: (token: string) =>
    call<{ ok: boolean }>('/auth/email-verification/confirm', {
      method: 'POST', body: { token },
    }),
  /** 복구 코드 재발급(로그인+비밀번호 확인). 옛 코드는 즉시 무효. */
  reissueRecoveryCode: (password: string) =>
    call<{ ok: boolean; recoveryCode: string }>('/auth/recovery-code', {
      method: 'POST', body: { password },
    }),
  appConfig: () => call<{
    minVersionCode: number; latestVersionCode: number;
    latestVersionKnown?: boolean; maintenance?: boolean;
    notice: { id: number; title: string; body: string } | null;
  }>('/app-config'),
  block: (targetId: string) => call('/blocks', { method: 'POST', body: { targetId } }),
  unblock: (id: string) => call(`/blocks/${id}`, { method: 'DELETE' }),
  blocks: () => call<{ blocks: { id: string; display_name: string }[] }>('/blocks'),
  putBackup: (data: string) => call('/me/backup', { method: 'PUT', body: { data } }),
  getBackup: () => call<{ data: string | null; updatedAt?: number }>('/me/backup'),
  deleteBackup: () => call('/me/backup', { method: 'DELETE' }),
  reportError: (code: string) => call('/errors', { method: 'POST', body: { code } }),
  async login(email: string, password: string) {
    const r = await call<{ token?: string; user: AuthUser }>('/auth/login', {
      method: 'POST', body: { email, password },
    });
    saveAuth(r.token, r.user);
    return r.user;
  },
  async logout() {
    try { await call('/auth/logout', { method: 'POST', body: {} }); } catch { /* 무시 */ }
    clearAuth();
  },
  me: () => call<{ user: AuthUser }>('/me'),
  exportData: () => call<Record<string, unknown>>('/me/export'),
  deleteAccount: (body: { password?: string; confirm?: string }) =>
    call('/me', { method: 'DELETE', body }),
  friends: () => call<{ friends: ServerFriend[] }>('/friends'),
  requestFriend: (code: string) =>
    call<{ ok: boolean; status: string; name?: string }>('/friends/request', { method: 'POST', body: { code } }),
  acceptFriend: (id: string) => call(`/friends/${id}/accept`, { method: 'POST', body: {} }),
  removeFriend: (id: string) => call(`/friends/${id}`, { method: 'DELETE' }),
  setShare: (friendId: string, enabled: boolean) =>
    call('/share', { method: 'PUT', body: { friendId, enabled } }),
  uploadCount: (date: string, count: number) =>
    call('/counts', { method: 'PUT', body: { date, count } }),
  friendCount: (id: string, date: string) =>
    call<{ shared: boolean; count?: number | null }>(`/friends/${id}/count?date=${date}`),
  sendEvent: (
    to: string,
    type: ServerEventType,
    body?: string,
    attachmentId?: string,
    clientRequestId?: string,
  ) =>
    call('/events', {
      method: 'POST',
      body: {
        to,
        type,
        ...(body !== undefined ? { body } : {}),
        ...(attachmentId !== undefined ? { attachmentId } : {}),
        // 채팅 재전송 큐의 멱등 키. 같은 의도의 재시도는 같은 키를 보낸다.
        ...(clientRequestId !== undefined ? { clientRequestId } : {}),
      },
    }),
  // 실제 친구 그룹(정원 5명, 표시 그룹 최대 2개)
  groups: () => call<{ groups: ServerGroup[] }>('/groups'),
  // clientRequestId: 중복 클릭·재시도에도 그룹이 한 번만 만들어지게 하는
  // 멱등키(UUID). 같은 의도의 재시도는 같은 키를 다시 보낸다.
  createGroup: (name: string, clientRequestId: string) =>
    // 멱등 재요청(중복 생성 방지)에도 고정 inviteCode가 그대로 온다.
    call<{ group: ServerGroup; inviteCode: string | null }>('/groups', {
      method: 'POST', body: { name, clientRequestId },
    }),
  joinGroup: (code: string) =>
    call<{ group?: ServerGroup; ok?: boolean }>('/groups/join', {
      method: 'POST', body: { code },
    }),
  renameGroup: (id: string, name: string) =>
    call<{ group: ServerGroup }>(`/groups/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: { name },
    }),
  setGroupVisibility: (id: string, visible: boolean) =>
    call(`/groups/${encodeURIComponent(id)}/visibility`, {
      method: 'PUT', body: { visible },
    }),
  leaveGroup: (id: string) =>
    call(`/groups/${encodeURIComponent(id)}/leave`, { method: 'POST', body: {} }),
  removeGroupMember: (id: string, userId: string) =>
    call(
      `/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
  deleteGroup: (id: string) =>
    call(`/groups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sendGroupEvent: (
    id: string,
    type: ServerEventType,
    body?: string,
    attachmentId?: string,
    clientRequestId?: string,
  ) =>
    call(`/groups/${encodeURIComponent(id)}/events`, {
      method: 'POST',
      body: {
        type,
        ...(body !== undefined ? { body } : {}),
        ...(attachmentId !== undefined ? { attachmentId } : {}),
        ...(clientRequestId !== undefined ? { clientRequestId } : {}),
      },
    }),
  setMyCharacter: (variant: string, color: string) =>
    call('/me/character', { method: 'PUT', body: { variant, color } }),
  // ── 자체 도트 캐릭터 ──
  // 개인 사용(내 복사본 저장·적용)은 심사 없음. 공유판 등록만 심사 대기라
  // 승인 전에는 목록·랭킹에 노출되지 않는다(server/CHARACTER_MODERATION.md).
  /** 커스텀 캐릭터 적용(공유는 공개 상태만, 내 복사본은 본인 것만). */
  applyCustomCharacter: (source: 'shared' | 'mine', id: string) =>
    call<{
      ok: boolean;
      character: { variant: string; color: string; custom: AppliedCustomCharacter };
    }>('/me/character', { method: 'PUT', body: { custom: { source, id } } }),
  /** 커스텀 적용 해제 → 프리셋으로 돌아간다. */
  clearCustomCharacter: () =>
    call('/me/character', { method: 'PUT', body: { custom: null } }),
  /** 공유판 목록 + 좋아요 랭킹 상위 10개(ranking은 정렬과 무관하게 함께 온다.
   *  목록 characters의 rank 배지는 1·2·3위만 붙는다). */
  sharedCharacters: (sort: 'latest' | 'likes', offset = 0, limit = 30) =>
    call<{
      characters: SharedCharacter[];
      ranking: SharedCharacter[];
      sort: string;
      total: number;
      nextOffset: number | null;
    }>(`/shared-characters?sort=${sort}&limit=${limit}&offset=${offset}`),
  /** 공유판 등록. 심사 대기(pending_review)로 들어가 승인 전 비노출이다. */
  createSharedCharacter: (data: CustomCharacterData) =>
    call<{ character: SharedCharacter; duplicate?: boolean }>('/shared-characters', {
      method: 'POST',
      body: data,
    }),
  deleteSharedCharacter: (id: string) =>
    call(`/shared-characters/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** 내가 등록한 공유 캐릭터(심사 대기/거절/숨김 상태 포함). */
  mySharedCharacters: () =>
    call<{ characters: SharedCharacter[] }>('/me/shared-characters'),
  /** 즐겨찾기한 공유 캐릭터(공개 상태만). */
  favoriteCharacters: (offset = 0, limit = 50) =>
    call<{ characters: SharedCharacter[]; total: number; nextOffset: number | null }>(
      `/me/favorite-characters?limit=${limit}&offset=${offset}`,
    ),
  likeSharedCharacter: (id: string) =>
    call<{ ok: boolean; liked: boolean; likeCount: number }>(
      `/shared-characters/${encodeURIComponent(id)}/like`,
      { method: 'POST', body: {} },
    ),
  favoriteSharedCharacter: (id: string) =>
    call<{ ok: boolean; favorited: boolean; favoriteCount: number }>(
      `/shared-characters/${encodeURIComponent(id)}/favorite`,
      { method: 'POST', body: {} },
    ),
  reportSharedCharacter: (id: string, reason?: string) =>
    call<{ ok: boolean; hidden?: boolean; alreadyReported?: boolean }>(
      `/shared-characters/${encodeURIComponent(id)}/report`,
      { method: 'POST', body: reason ? { reason } : {} },
    ),
  /** 내 복사본 목록. */
  myCustomCharacters: () =>
    call<{ characters: MyCustomCharacter[] }>('/me/custom-characters'),
  /**
   * 내 복사본 저장(심사 없음). 즐겨찾기/공유 캐릭터 수정본은
   * sourceSharedCharacterId를 함께 보내 출처를 남기고, 원본은 바뀌지 않는다.
   * apply=true면 저장과 동시에 내 캐릭터로 적용한다.
   */
  createMyCustomCharacter: (
    data: CustomCharacterData,
    opts?: { sourceSharedCharacterId?: string | null; apply?: boolean },
  ) =>
    call<{ character: MyCustomCharacter; applied: boolean; duplicate?: boolean }>(
      '/me/custom-characters',
      {
        method: 'POST',
        body: {
          ...data,
          ...(opts?.sourceSharedCharacterId
            ? { sourceSharedCharacterId: opts.sourceSharedCharacterId }
            : {}),
          ...(opts?.apply ? { apply: true } : {}),
        },
      },
    ),
  updateMyCustomCharacter: (id: string, data: CustomCharacterData) =>
    call<{ character: MyCustomCharacter }>(
      `/me/custom-characters/${encodeURIComponent(id)}`,
      { method: 'PUT', body: data },
    ),
  deleteMyCustomCharacter: (id: string) =>
    call(`/me/custom-characters/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** 닉네임 동기화. 응답 형태가 달라도 표시 이름을 유연하게 읽는다. */
  async updateProfile(displayName: string): Promise<string> {
    const r = await call<Record<string, unknown>>('/me/profile', {
      method: 'PUT', body: { displayName },
    });
    const user = (r.user ?? {}) as Record<string, unknown>;
    const name =
      (typeof r.displayName === 'string' && r.displayName) ||
      (typeof user.displayName === 'string' && user.displayName) ||
      (typeof user.name === 'string' && user.name) ||
      displayName;
    updateStoredUserName(name);
    return name;
  },
  /**
   * 활동 공유 동기화(2단계). 상위를 켜면 상위 문구를, 눈까지 뜬
   * 경우에만 세부 문구를 보낸다. 눈이 감겨 있으면 세부 문구는 아예
   * 보내지 않고 detailShare:false로 서버 세부도 비운다. 상위를 끄면
   * share:false와 눈 선호만 보내 문구는 서버가 삭제하게 한다.
   */
  setActivity: (
    share: boolean,
    activity?: string,
    detailShare = false,
    detail?: string | null,
    detailUrl?: string | null,
  ) =>
    call<{
      ok: boolean;
      activityShare: boolean;
      activity: string | null;
      activityDetailShare: boolean;
      activityDetail: string | null;
      activityDetailUrl: string | null;
    }>('/me/activity', {
      method: 'PUT',
      body: share
        ? {
            share: true,
            activity: activity ?? '',
            detailShare,
            detail: detailShare ? (detail ?? null) : null,
            // 링크도 세부와 같은 게이트: 눈이 감기면 보내지 않는다.
            detailUrl: detailShare ? (detailUrl ?? null) : null,
          }
        : { share: false, detailShare },
    }),
  /**
   * 첨부 업로드: raw body + x-file-name/x-mime-type 헤더,
   * 대상은 x-group-id 또는 x-recipient-id 중 하나.
   */
  async uploadAttachment(
    file: File,
    mimeType: string,
    target: { groupId: string } | { recipientId: string },
  ): Promise<AttachmentMeta> {
    // 사진 메타데이터(EXIF 위치·기기 정보)는 보내기 전에 지운다.
    file = await stripFileMetadata(file);
    // 헤더 값은 latin1만 안전하다. 한글 파일명은 인코딩해서 보낸다.
    const headerName = /^[\x00-\x7f]*$/.test(file.name)
      ? file.name
      : encodeURIComponent(file.name);
    const res = await fetch(BASE + '/attachments', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        ...authHeaders(),
        'x-file-name': headerName,
        'x-mime-type': mimeType,
        ...('groupId' in target
          ? { 'x-group-id': target.groupId }
          : { 'x-recipient-id': target.recipientId }),
      },
      body: file,
      signal: timeoutSignal(60_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new ApiError(String(data.error ?? 'upload_failed'), res.status);
    const meta = parseAttachmentMeta(data);
    if (!meta) throw new ApiError('upload_failed', res.status);
    return meta;
  },
  /** 첨부 다운로드(인증 필요). blob으로 받아 미리보기/저장에 쓴다. */
  async downloadAttachment(id: string): Promise<Blob> {
    const res = await fetch(`${BASE}/attachments/${encodeURIComponent(id)}`, {
      signal: timeoutSignal(60_000),
      credentials: 'same-origin',
      headers: authHeaders(),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(String(data.error ?? 'download_failed'), res.status);
    }
    return res.blob();
  },
  async pollEvents(): Promise<ServerEvent[]> {
    let stored: string | null = null;
    try { stored = localStorage.getItem(EVENT_CURSOR_KEY); } catch { /* 무시 */ }
    if (stored === null) {
      // 첫 폴링: 과거 이벤트를 재생·알림하지 않도록 커서만 최신으로 맞춘다.
      const init = await call<{ cursor?: number }>('/events?since=latest');
      try {
        localStorage.setItem(EVENT_CURSOR_KEY, String(init.cursor ?? 0));
      } catch { /* 무시 */ }
      return [];
    }
    const since = Number(stored) || 0;
    const r = await call<{ events: ServerEvent[] }>(`/events?since=${since}`);
    r.events = (r.events ?? []).map(normalizeServerEvent);
    if (r.events.length > 0) {
      try {
        localStorage.setItem(EVENT_CURSOR_KEY, String(r.events[r.events.length - 1].id));
      } catch { /* 무시 */ }
    }
    return r.events;
  },
  report: (targetId: string, reason: string) =>
    call('/reports', { method: 'POST', body: { targetId, reason } }),
  setStatsConsent: (enabled: boolean, mode?: string) =>
    call('/me/stats-consent', { method: 'PUT', body: { enabled, mode } }),
  sendAnalytics: (events: { name: string; count: number }[]) =>
    call('/analytics', { method: 'POST', body: { events } }),
  // ── 어드민(/admin 전용 화면에서만 호출한다. 앱 안에는 표시하지 않는다) ──
  adminOverview: () => call<AdminOverview>('/admin/overview'),
  adminUsers: (q = '', filter: AdminUserFilter = 'all') =>
    call<{ users: AdminUser[] }>(
      `/admin/users?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`),
  adminUser: (id: string) =>
    call<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`),
  adminUserAction: (
    id: string,
    action: 'suspend' | 'unsuspend' | 'delete',
    reason?: string,
  ) => call(`/admin/users/${encodeURIComponent(id)}/${action}`, {
    method: 'POST', body: reason ? { reason } : {},
  }),
  /** 구 이름 호환. 새 코드는 adminUserAction을 쓴다. */
  adminAction: (
    id: string,
    action: 'suspend' | 'unsuspend' | 'delete',
    reason?: string,
  ) => call(`/admin/users/${encodeURIComponent(id)}/${action}`, {
    method: 'POST', body: reason ? { reason } : {},
  }),
  adminReports: (status: 'open' | 'resolved' | 'all' = 'open') =>
    call<{ reports: AdminReport[] }>(
      `/admin/reports?status=${encodeURIComponent(status)}`),
  adminResolveReport: (id: number | string) =>
    call(`/admin/reports/${encodeURIComponent(String(id))}/resolve`,
      { method: 'POST', body: {} }),
  adminGroups: (q = '') =>
    call<{ groups: AdminGroup[] }>(`/admin/groups?q=${encodeURIComponent(q)}`),
  adminGroup: (id: string) =>
    call<AdminGroupDetail>(`/admin/groups/${encodeURIComponent(id)}`),
  adminDissolveGroup: (id: string, reason?: string) =>
    call(`/admin/groups/${encodeURIComponent(id)}/dissolve`, {
      method: 'POST', body: reason ? { reason } : {},
    }),
  adminKickGroupMember: (id: string, userId: string, reason?: string) =>
    call(`/admin/groups/${encodeURIComponent(id)}/kick`, {
      method: 'POST', body: { userId, ...(reason ? { reason } : {}) },
    }),
  adminNotices: () => call<{ notices: AdminNotice[] }>('/admin/notices'),
  adminCreateNotice: (title: string, body: string) =>
    call('/admin/notices', { method: 'POST', body: { title, body } }),
  adminUpdateNotice: (id: number | string, title: string, body: string) =>
    call(`/admin/notices/${encodeURIComponent(String(id))}`, {
      method: 'PUT', body: { title, body },
    }),
  adminNoticeAction: (id: number | string, action: 'activate' | 'deactivate') =>
    call(`/admin/notices/${encodeURIComponent(String(id))}/${action}`,
      { method: 'POST', body: {} }),
  adminSharedCharacters: (status = 'pending_review', limit = 50) =>
    call<{ characters: AdminSharedCharacter[]; total: number }>(
      `/admin/shared-characters?status=${encodeURIComponent(status)}&limit=${limit}`),
  adminCharacterAction: (
    id: string,
    action: 'approve' | 'reject' | 'hide' | 'unhide',
    reason?: string,
  ) => call(`/admin/shared-characters/${encodeURIComponent(id)}/${action}`, {
    method: 'POST', body: reason ? { reason } : {},
  }),
  adminDeleteCharacter: (id: string) =>
    call(`/admin/shared-characters/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminStats: (days: 7 | 30 = 7) =>
    call<AdminStats>(`/admin/stats?days=${days}`),
  adminUsage: () => call<AdminUsage>('/admin/usage'),
  adminAudit: (q = '') =>
    call<{ audit: AdminAuditEntry[] }>(`/admin/audit?q=${encodeURIComponent(q)}`),
};

/**
 * 소셜 로그인 시작 주소. 키가 없으면 서버가 503을 주므로 버튼을 비활성화한다.
 * 필수 동의를 체크한 경우에만 버전을 실어 보내고, 서버는 신규 가입 때만
 * 검사·기록한다(기존 계정 로그인에는 소급 강제하지 않는다).
 */
export function socialStartUrl(provider: 'kakao' | 'google', consentAgreed = false): string {
  const consent = consentAgreed
    ? `&consent_terms_version=${TERMS_VERSION}` +
      `&consent_privacy_version=${PRIVACY_VERSION}&platform=web`
    : '';
  return `${API_ORIGIN}/auth/oauth/${provider}/start?redirect=${encodeURIComponent(
    'https://morakmorak.pages.dev/auth-callback')}${consent}`;
}

/** 소셜 로그인 복귀 시 URL의 1회용 코드를 세션으로 교환한다. */
const RESET_TOKEN_KEY = 'morakmorak:reset-token';
/** 메일 재설정 링크로 들어온 토큰(설정 > 계정에서 새 비밀번호 입력에 쓴다). */
export function pendingResetToken(): string | null {
  try { return sessionStorage.getItem(RESET_TOKEN_KEY); } catch { return null; }
}
export function clearPendingResetToken() {
  try { sessionStorage.removeItem(RESET_TOKEN_KEY); } catch { /* 무시 */ }
}

export interface AuthCallbackResult {
  user: AuthUser | null;
  /** 재설정 메일 링크로 들어왔으면 true — 계정 화면을 바로 열어야 한다. */
  resetPending: boolean;
  /** 이메일 인증 링크 결과. 인증 링크가 아니었으면 undefined. */
  emailVerified?: boolean;
}

export async function handleAuthCallback(): Promise<AuthCallbackResult> {
  try {
    await migrateLegacyToken();
    const params = new URLSearchParams(window.location.search);
    // 이메일 인증 링크: 확정하고 주소창에서 토큰을 지운다.
    const verifyToken = params.get('verify_token');
    if (verifyToken) {
      window.history.replaceState(null, '', window.location.pathname);
      const emailVerified = await api.confirmEmailVerification(verifyToken)
        .then(() => true)
        .catch(() => false);
      return { user: loadUser(), resetPending: false, emailVerified };
    }
    // 재설정 링크: 토큰은 sessionStorage에만 잠시 두고 계정 화면이 쓴다.
    const resetToken = params.get('reset_token');
    if (resetToken) {
      try { sessionStorage.setItem(RESET_TOKEN_KEY, resetToken); } catch { /* 무시 */ }
      window.history.replaceState(null, '', window.location.pathname);
      return { user: loadUser(), resetPending: true };
    }
    const loginError = params.get('login_error');
    if (loginError) {
      window.history.replaceState(null, '', window.location.pathname);
      throw new Error(loginError === 'access_denied'
        ? '로그인을 취소했어요.'
        : loginError === 'signup_consent_required'
          ? '처음 가입하려면 이용약관과 개인정보처리방침 필수 동의에 체크한 뒤 다시 로그인해 주세요.'
          : '소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요.');
    }
    const code = params.get('code');
    if (!code) return { user: null, resetPending: pendingResetToken() !== null };
    const r = await call<{ token?: string; user: AuthUser }>('/auth/exchange', {
      method: 'POST', body: { code },
    });
    saveAuth(r.token, r.user);
    window.history.replaceState(null, '', window.location.pathname);
    return { user: r.user, resetPending: false };
  } catch (e) {
    if (e instanceof Error && e.message.includes('로그인')) throw e;
    return { user: null, resetPending: pendingResetToken() !== null };
  }
}

export const ERROR_MESSAGES: Record<string, string> = {
  invalid_input: '입력값을 확인해 주세요. 비밀번호는 8자 이상이에요.',
  email_taken: '이미 가입된 이메일이에요. 로그인해 주세요.',
  invalid_credentials: '이메일이나 비밀번호가 맞지 않아요.',
  invalid_recovery_code: '복구 코드가 맞지 않아요.',
  invalid_token: '링크가 만료됐거나 이미 썼어요. 다시 요청해 주세요.',
  mail_not_configured: '메일 발송이 아직 준비 중이에요. 복구 코드를 보관해 주세요.',
  mail_send_failed: '메일 발송에 실패했어요. 잠시 후 다시 보내기를 눌러 주세요. 계속 안 오면 스팸함을 확인하거나, 복구 코드로 비밀번호를 재설정할 수 있어요.',
  no_email: '이메일 계정이 아니에요.',
  backup_unreadable: '백업을 읽을 수 없어요. 잠시 뒤에 다시 해 주세요.',
  blocked: '차단 관계라 할 수 없어요.',
  login_locked: '로그인 시도가 많아 잠시 잠겼어요. 15분 뒤에 다시 해주세요.',
  join_locked: '그룹코드 입력이 여러 번 틀려 잠시 잠겼어요. 15분 뒤에 다시 해주세요.',
  rate_limited: '요청이 많아요. 잠시 뒤에 다시 해주세요.',
  account_suspended: '정지된 계정이에요.',
  not_found: '찾을 수 없어요. 입력한 내용을 확인해 주세요.',
  provider_not_configured: '아직 준비 중인 로그인 방식이에요.',
  unauthorized: '로그인이 필요해요.',
  sharing_off: '개수 공유를 먼저 켜 주세요.',
  consent_required: '통계 동의가 필요해요.',
  signup_consent_required: '이용약관과 개인정보처리방침 필수 동의에 체크해 주세요.',
  visible_limit: '표시 그룹은 최대 2개예요. 다른 그룹 표시를 먼저 꺼 주세요.',
  group_full: '그룹 정원이 찼어요. 정원 5명이라 본인 외 최대 4명까지 초대할 수 있어요.',
  member_limit: '그룹 정원이 찼어요. 정원 5명이라 본인 외 최대 4명까지 초대할 수 있어요.',
  invalid_invite: '그룹코드를 확인해 주세요.',
  invite_invalid: '그룹코드를 확인해 주세요.',
  invite_code_fixed: '그룹코드는 고정이라 바꿀 수 없어요.',
  already_member: '이미 이 그룹의 멤버예요.',
  not_member: '이 그룹의 멤버가 아니에요.',
  not_owner: '방장만 할 수 있어요.',
  forbidden: '권한이 없어요.',
  owner_cannot_leave: '방장은 나가기 대신 그룹을 삭제해 주세요.',
  group_limit: '만들 수 있는 그룹 수를 넘었어요.',
  membership_limit: '참여할 수 있는 그룹 수를 넘었어요.',
  invalid_group_name: '그룹 이름을 확인해 주세요.',
  invalid_display_name: '닉네임을 확인해 주세요. 1~20자로 지어 주세요.',
  invalid_name: '닉네임을 확인해 주세요. 1~20자로 지어 주세요.',
  forbidden_name: '그 닉네임은 쓸 수 없어요. 다른 이름을 골라 주세요.',
  file_too_large: '파일은 2MB까지 보낼 수 있어요.',
  unsupported_file_type: '사진·영상·PDF·txt 파일만 보낼 수 있어요.',
  invalid_file_type: '사진·영상·PDF·txt 파일만 보낼 수 있어요.',
  upload_failed: '파일을 보내지 못했어요. 연결을 확인해 주세요.',
  download_failed: '파일을 받지 못했어요. 연결을 확인해 주세요.',
  daily_character_limit: '공유판 등록은 하루 5개까지예요. 내일 다시 올려 주세요.',
  character_limit: '저장할 수 있는 캐릭터 수를 넘었어요. 안 쓰는 캐릭터를 먼저 지워 주세요.',
  favorite_limit: '즐겨찾기는 100개까지예요. 안 쓰는 즐겨찾기를 먼저 풀어 주세요.',
  source_not_found: '원본 캐릭터를 찾을 수 없어요. 숨김·삭제됐을 수 있어요.',
  self: '내 캐릭터에는 할 수 없어요.',
  reauth_required: '보안을 위해 다시 로그인한 뒤 시도해 주세요. 앱으로 가서 로그아웃 후 다시 로그인하면 돼요.',
  recent_login_required: '보안을 위해 다시 로그인한 뒤 시도해 주세요. 앱으로 가서 로그아웃 후 다시 로그인하면 돼요.',
  reauthentication_required: '보안을 위해 다시 로그인한 뒤 시도해 주세요. 앱으로 가서 로그아웃 후 다시 로그인하면 돼요.',
  admin_forbidden: '관리자 권한이 없어요.',
  character_not_found: '캐릭터를 찾을 수 없어요. 이미 삭제됐을 수 있어요.',
  group_not_found: '그룹을 찾을 수 없어요. 이미 해산됐을 수 있어요.',
  user_not_found: '회원을 찾을 수 없어요. 이미 삭제됐을 수 있어요.',
  report_not_found: '신고를 찾을 수 없어요. 이미 처리됐을 수 있어요.',
  notice_not_found: '공지를 찾을 수 없어요.',
  already_resolved: '이미 처리된 신고예요.',
};
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    // 메일 실패처럼 서버가 안내 문구를 준 경우 그 문구를 그대로 보여준다.
    if (e.serverMessage) return e.serverMessage;
    return ERROR_MESSAGES[e.code] ?? '문제가 생겼어요. 잠시 뒤에 다시 해주세요.';
  }
  return '네트워크 문제가 생겼어요. 연결을 확인해 주세요.';
}
