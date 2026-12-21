// 데스크톱 서버 연동 클라이언트.
//
// 데스크톱 지원 범위: 이메일 로그인(Account.tsx), 서버 그룹
// 만들기·가입·나가기·삭제·표시·그룹코드(ServerGroups.tsx),
// 닉네임·활동 공유 동기화, 선택한 서버 그룹으로의 커졌다 작아지기·
// 파일 첨부 전송, 서버 이벤트 수신 폴링(채팅 기록·앱 밖 알림).
// 실시간 친구 무대 재생은 아직 데스크톱에 없어, 받은 채팅은 기록과
// 알림으로 알리고 파일 본문은 웹/앱에서 확인한다.
// 토큰은 메인 프로세스 safeStorage(OS 키체인/DPAPI)에 암호화 보관하고
// 렌더러는 메모리 캐시만 든다. localStorage 평문 보관은 폐지했다.
// 캐릭터 위치는 보내지 않는다.

import {
  normalizeAppliedCustomCharacter,
  normalizePixelCharacter,
  type AppliedCustomCharacter,
  type PixelCharacter,
} from '../shared/customCharacter';
import { GROUP_CAPACITY } from '../shared/groupCode';
import { stripFileMetadata } from '../shared/exif';

export const API_BASE = 'https://morakmorak-api.minminy1346.workers.dev';
export const WEB_BASE = 'https://morakmorak.pages.dev';
export const TOKEN_KEY = 'morakmorak:auth-token';
export const USER_KEY = 'morakmorak:auth-user';
export const SERVER_GROUP_KEY = 'morakmorak:server-group-id';
export const AUTH_CHANGED_EVENT = 'morak:auth-changed';
/**
 * 로그아웃 시 지우는 서버파생 데이터 키.
 * 받은 채팅 기록·이벤트 커서·선택 그룹·재전송 큐처럼 서버에서 왔거나
 * 서버로 갈 데이터다. 개수 기록·설정·캐릭터 같은 로컬 데이터는 남긴다.
 */
export const SERVER_DERIVED_KEYS = [
  TOKEN_KEY,
  USER_KEY,
  SERVER_GROUP_KEY,
  'morakmorak:event-cursor',
  'morakmorak-desktop:chat:v1',
  'morakmorak:chat-queue:v1',
  'morakmorak:group-codes',
  'morakmorak:interaction-outbox',
] as const;
/** 서버파생 데이터를 지웠을 때 같은 창에 알리는 이벤트(기록 화면 비우기용). */
export const SERVER_DATA_PURGED_EVENT = 'unm:server-data-purged';

export interface ServerGroupMember {
  id: string;
  name: string;
  role: string;
  characterVariant?: string;
  characterColor?: string;
  /** 적용 중인 도트 캐릭터. 숨김·삭제됐으면 서버가 null로 내려 프리셋 폴백 */
  customCharacter?: AppliedCustomCharacter | null;
  presence?: string;
  /**
   * 상대가 상위 활동 공유를 켠 경우에만 서버가 내려주는 '○○ 하는 중'
   * 문구. 상대가 눈까지 뜬 경우에만 세부(곡명 등)가 뒤에 붙어 있다.
   * 아니면 null.
   */
  activity?: string | null;
  /** 세부 이름 클릭 시 열 링크. 세부가 숨겨져 있으면 null. */
  activityLink?: string | null;
}

export interface ServerGroup {
  id: string;
  name: string;
  /** 내 역할('owner'면 방장) */
  role: string;
  memberCount: number;
  capacity: number;
  visible: boolean;
  /**
   * 고정 평문 그룹코드. 그룹 목록 응답에 실려 오며 만료·재발급·폐기가
   * 없다. 화면에는 마스킹해 보여주고 복사할 때만 전체를 쓴다.
   * 아직 못 받았으면(만드는 중 등) null.
   */
  inviteCode: string | null;
  members: ServerGroupMember[];
}

// 토큰 원본은 safeStorage, 렌더러는 메모리 캐시만. initAuthToken 전에는
// 구버전 localStorage 값을 임시로 읽어 로그인 상태가 깜빡이지 않게 하고,
// init이 끝나면 마이그레이션 후 localStorage 원문을 지운다.
let tokenCache: string | null = null;
let tokenInitDone = false;

export function loadToken(): string | null {
  if (tokenCache) return tokenCache;
  if (tokenInitDone) return null;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** 앱 시작 시 1회: safeStorage에서 토큰을 읽고 구버전 평문을 옮긴다. */
export async function initAuthToken(): Promise<boolean> {
  const bridge = typeof window !== 'undefined' ? window.morak : undefined;
  let legacy: string | null = null;
  try { legacy = localStorage.getItem(TOKEN_KEY); } catch { /* 무시 */ }
  try {
    tokenCache = bridge ? await bridge.getAuthToken() : null;
    if (!tokenCache && legacy) {
      // 구버전 평문 마이그레이션. safeStorage에 못 넣으면 메모리만 쓴다.
      tokenCache = legacy;
      if (bridge) await bridge.setAuthToken(legacy).catch(() => false);
    }
  } catch {
    tokenCache = legacy;
  }
  tokenInitDone = true;
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ }
  return Boolean(tokenCache);
}

/** 로그인 성공 시 토큰 저장. safeStorage 불가 환경이면 메모리만(재시작 시 재로그인). */
export async function saveAuthToken(token: string): Promise<void> {
  tokenCache = token;
  tokenInitDone = true;
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ }
  const bridge = typeof window !== 'undefined' ? window.morak : undefined;
  if (bridge) await bridge.setAuthToken(token).catch(() => false);
}

export async function clearAuthToken(): Promise<void> {
  tokenCache = null;
  tokenInitDone = true;
  try {
    for (const key of SERVER_DERIVED_KEYS) localStorage.removeItem(key);
  } catch { /* 무시 */ }
  const bridge = typeof window !== 'undefined' ? window.morak : undefined;
  if (bridge) await bridge.clearAuthToken().catch(() => undefined);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(SERVER_DATA_PURGED_EVENT));
  }
}

export function isLoggedIn(): boolean {
  return Boolean(loadToken());
}

/** 서버 오류. message는 오류 코드 그대로라 기존 표시 로직과 호환된다. */
export class ApiError extends Error {
  constructor(
    public code: string,
    public status: number,
    public retryAfterSeconds?: number,
    public serverMessage?: string,
  ) {
    super(code);
  }
}

async function call(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Record<string, unknown>> {
  const token = loadToken();
  const res = await fetch(API_BASE + path, {
    signal: AbortSignal.timeout(15_000),
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Platform': 'desktop',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const headerRetry = Number(res.headers.get('Retry-After'));
    const retryAfterSeconds =
      Number.isFinite(headerRetry) && headerRetry > 0
        ? headerRetry
        : typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
          ? data.retryAfterSeconds
          : undefined;
    throw new ApiError(
      String(data.error ?? `http_${res.status}`),
      res.status,
      retryAfterSeconds,
      typeof data.message === 'string' ? data.message : undefined,
    );
  }
  return data;
}

/** 오류 코드만 보고한다(본문·스택 수집 없음, 통계 동의자만 서버가 받는다). */
export async function reportError(code: string): Promise<void> {
  await call('/errors', { method: 'POST', body: { code } });
}

/** 닉네임 동기화: PUT /me/profile {displayName} */
export async function putProfile(displayName: string): Promise<void> {
  await call('/me/profile', { method: 'PUT', body: { displayName } });
  // 계정 섹션이 보여주는 저장 사용자 이름도 맞춘다.
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) {
      const user = JSON.parse(raw) as Record<string, unknown>;
      user.name = displayName;
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    }
  } catch {
    /* 표시용 캐시라 실패해도 무시 */
  }
}

/**
 * 세부 활동 문구. 데스크톱의 세부 원천은 직접 적은 곡명이다.
 * 음악 공유를 끄거나 곡이 비어 있으면 세부 자체가 없다(null).
 * 눈 토글(detailSharing)은 호출 쪽이 따로 판단한다.
 */
export function buildActivityDetail(
  musicSharing: boolean,
  musicTitle: string,
): string | null {
  const title = musicTitle.trim();
  if (!musicSharing || !title) return null;
  const detail = `♪ ${title}`
    .replace(/[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const capped = [...detail].slice(0, 40).join('').trimEnd();
  return capped === '♪' ? null : capped;
}

/** 상대 화면·내 미리보기 한 줄: 세부 허용이 없으면 상위만 보여준다. */
export function composeActivityText(
  activity: string | null | undefined,
  detail: string | null | undefined,
): string | null {
  const upper = activity?.trim();
  const lower = detail?.trim();
  if (upper && lower) return `${upper} · ${lower}`;
  return upper || lower || null;
}

/** 세부 링크로 쓸 수 있는 주소인지. http/https만 허용한다. */
export function validDetailUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    return value;
  } catch {
    return null;
  }
}

/**
 * 세부 이름을 눌렀을 때 열 링크. 실제 링크가 있으면 그걸, 없으면
 * 이름 검색 링크 폴백. 세부가 없으면 링크도 없다(숨김 연동).
 */
export function detailLinkFor(
  detail: string | null | undefined,
  url: string | null | undefined,
): string | null {
  const name = detail?.trim().replace(/^[♪▶]\s*/, '');
  if (!name) return null;
  return (
    validDetailUrl(url) ??
    `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}`
  );
}

/**
 * 활동 공유 동기화(2단계): PUT /me/activity.
 * 상위를 켜면 상위 문구를, 눈까지 뜬 경우에만 세부 문구를 보낸다.
 * 눈이 감겨 있으면 세부 문구는 보내지 않고 서버 세부도 비운다.
 * share=false면 서버가 두 문구를 모두 삭제하고 눈 선호만 남긴다.
 */
export async function putActivity(
  share: boolean,
  activity?: string | null,
  detailShare = false,
  detail?: string | null,
  detailUrl?: string | null,
): Promise<void> {
  await call('/me/activity', {
    method: 'PUT',
    body: share
      ? {
          share,
          ...(activity ? { activity } : {}),
          detailShare,
          detail: detailShare ? (detail ?? null) : null,
          detailUrl: detailShare ? (detailUrl ?? null) : null,
        }
      : { share, detailShare },
  });
}

export interface ActivitySyncState {
  sharing: boolean;
  label: string | null;
  detailSharing: boolean;
  detail: string | null;
  detailUrl: string | null;
}

/**
 * 서버에 PUT /me/activity를 보내야 하는지 정한다.
 * - 공유 켜짐: 상위 문구·눈 토글·세부 중 하나라도 바뀌면 보낸다.
 * - 공유 켜짐 → 꺼짐 전환: 삭제 PUT을 한 번 보낸다.
 * - 처음부터 꺼짐(앱 시작 등): 보내지 않는다. 다른 기기에서 켠 공유를
 *   데스크톱 시작만으로 지우지 않기 위해서다. 눈만 바꾼 경우도 상위가
 *   꺼져 있으면 보내지 않는다(선호는 로컬에 남아 켤 때 함께 간다).
 */
export function shouldSyncActivity(
  prev: ActivitySyncState | null,
  next: ActivitySyncState,
): boolean {
  if (next.sharing) {
    return (
      prev === null || !prev.sharing ||
      prev.label !== next.label ||
      prev.detailSharing !== next.detailSharing ||
      prev.detail !== next.detail ||
      prev.detailUrl !== next.detailUrl
    );
  }
  return prev !== null && prev.sharing;
}

/** 서버 그룹 응답 하나를 표시 가능한 모양으로 추린다. 형식이 아니면 null. */
export function parseServerGroup(item: unknown): ServerGroup | null {
  if (!item || typeof item !== 'object') return null;
  const g = item as Record<string, unknown>;
  if (typeof g.id !== 'string' || typeof g.name !== 'string') return null;
  const members = Array.isArray(g.members)
    ? g.members
        .filter(
          (m): m is Record<string, unknown> =>
            Boolean(m) && typeof m === 'object' && typeof (m as Record<string, unknown>).name === 'string',
        )
        .map((m) => ({
          id: typeof m.id === 'string' ? m.id : '',
          name: String(m.name),
          role: typeof m.role === 'string' ? m.role : 'member',
          characterVariant:
            typeof m.characterVariant === 'string' ? m.characterVariant : undefined,
          characterColor: typeof m.characterColor === 'string' ? m.characterColor : undefined,
          customCharacter: normalizeAppliedCustomCharacter(m.customCharacter),
          presence: typeof m.presence === 'string' ? m.presence : undefined,
          // 상위는 공유를 켠 경우에만, 세부는 눈까지 뜬 경우에만 붙인다.
          // 서버가 이미 걸러 보내지만, 허용 필드가 없으면 세부도 버린다.
          activity:
            m.activityShare === true || m.activityShare === 1
              ? composeActivityText(
                  typeof m.activity === 'string' ? m.activity : null,
                  (m.activityDetailShare === true || m.activityDetailShare === 1) &&
                    typeof m.activityDetail === 'string'
                    ? m.activityDetail
                    : null,
                )
              : null,
          // 링크도 세부와 같은 게이트: 눈이 감기면 링크도 숨긴다.
          activityLink:
            (m.activityShare === true || m.activityShare === 1) &&
            (m.activityDetailShare === true || m.activityDetailShare === 1) &&
            typeof m.activityDetail === 'string'
              ? detailLinkFor(
                  m.activityDetail,
                  typeof m.activityDetailUrl === 'string'
                    ? m.activityDetailUrl
                    : null,
                )
              : null,
        }))
    : [];
  return {
    id: g.id,
    name: g.name,
    role: typeof g.role === 'string' ? g.role : 'member',
    memberCount: typeof g.memberCount === 'number' ? g.memberCount : members.length,
    capacity: typeof g.capacity === 'number' ? g.capacity : GROUP_CAPACITY,
    visible: g.visible !== false,
    inviteCode:
      typeof g.inviteCode === 'string' && g.inviteCode.trim()
        ? g.inviteCode.trim()
        : null,
    members,
  };
}

/** 서버 그룹 목록. 응답 형식이 달라도 표시 가능한 것만 추린다. */
export async function fetchServerGroups(): Promise<ServerGroup[]> {
  const r = await call('/groups');
  const raw = Array.isArray(r.groups) ? r.groups : [];
  return raw
    .map(parseServerGroup)
    .filter((g): g is ServerGroup => g !== null);
}

/**
 * 그룹 만들기: POST /groups {name, clientRequestId}.
 * clientRequestId는 멱등 키라 같은 요청을 다시 보내도 그룹이 하나만 생긴다.
 * 고정 그룹코드는 그룹 객체(group.inviteCode)에 실려 온다. 최상위
 * inviteCode로 따로 오는 응답 모양도 받아 그룹에 합친다.
 */
export async function createServerGroup(
  name: string,
  clientRequestId: string,
): Promise<ServerGroup> {
  const r = await call('/groups', { method: 'POST', body: { name, clientRequestId } });
  const group = parseServerGroup(r.group);
  if (!group) throw new Error('group_missing');
  if (!group.inviteCode && typeof r.inviteCode === 'string' && r.inviteCode.trim()) {
    group.inviteCode = r.inviteCode.trim();
  }
  return group;
}

/** 그룹코드로 가입: POST /groups/join {code} */
export async function joinServerGroup(code: string): Promise<ServerGroup> {
  const r = await call('/groups/join', { method: 'POST', body: { code } });
  const group = parseServerGroup(r.group);
  if (!group) throw new Error('group_missing');
  return group;
}

/** 그룹 이름 변경(방장만): PATCH /groups/:id {name}. 응답 그룹이 없으면 null */
export async function renameServerGroup(
  id: string,
  name: string,
): Promise<ServerGroup | null> {
  const r = await call(`/groups/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { name },
  });
  return parseServerGroup(r.group);
}

/** 멤버 내보내기(방장만): DELETE /groups/:id/members/:userId */
export async function removeServerGroupMember(
  id: string,
  userId: string,
): Promise<void> {
  await call(
    `/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

/** 그룹 삭제(방장만): DELETE /groups/:id */
export async function deleteServerGroup(id: string): Promise<void> {
  await call(`/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** 그룹 나가기: POST /groups/:id/leave (방장이 나가면 승계되거나, 혼자면 삭제된다) */
export async function leaveServerGroup(id: string): Promise<void> {
  await call(`/groups/${encodeURIComponent(id)}/leave`, { method: 'POST', body: {} });
}

/** 화면 표시 토글: PUT /groups/:id/visibility {visible} (표시는 최대 2개) */
export async function setServerGroupVisibility(id: string, visible: boolean): Promise<void> {
  await call(`/groups/${encodeURIComponent(id)}/visibility`, {
    method: 'PUT',
    body: { visible },
  });
}

/** 서버 연결 상태: GET /health */
export async function checkServerHealth(): Promise<boolean> {
  try {
    const r = await call('/health');
    return r.ok === true;
  } catch {
    return false;
  }
}

/** 내 캐릭터 커졌다 작아지기를 선택한 서버 그룹에 전송한다. */
export async function sendGroupGrow(groupId: string): Promise<void> {
  await call(`/groups/${encodeURIComponent(groupId)}/events`, {
    method: 'POST',
    body: { type: 'grow' },
  });
}

/**
 * 그룹 채팅을 서버로 전송한다(웹과 같은 계약).
 * clientRequestId는 재전송 큐의 멱등 키로, 재시도에도 같은 값을 보낸다.
 */
export async function sendGroupChat(
  groupId: string,
  text: string,
  clientRequestId: string,
): Promise<void> {
  await call(`/groups/${encodeURIComponent(groupId)}/events`, {
    method: 'POST',
    body: { type: 'chat', body: text, clientRequestId },
  });
}

export interface UploadTarget {
  groupId?: string;
  recipientId?: string;
}

/**
 * 파일 첨부 업로드: POST /attachments raw body,
 * headers x-file-name/x-mime-type + x-group-id 또는 x-recipient-id.
 * 응답에서 첨부 id를 꺼낸다({id}|{attachmentId}|{attachment:{id}}).
 */
export async function uploadAttachment(
  file: File,
  mimeType: string,
  target: UploadTarget,
): Promise<string> {
  // 사진 메타데이터(EXIF 위치·기기 정보)는 보내기 전에 지운다.
  file = await stripFileMetadata(file);
  const token = loadToken();
  const headers: Record<string, string> = {
    'Content-Type': mimeType,
    'X-Platform': 'desktop',
    'x-file-name': encodeURIComponent(file.name),
    'x-mime-type': mimeType,
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  };
  if (target.groupId) headers['x-group-id'] = target.groupId;
  if (target.recipientId) headers['x-recipient-id'] = target.recipientId;
  const res = await fetch(API_BASE + '/attachments', {
    signal: AbortSignal.timeout(60_000),
    method: 'POST',
    headers,
    body: file,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.error ?? `http_${res.status}`));
  const nested =
    data.attachment && typeof data.attachment === 'object'
      ? (data.attachment as Record<string, unknown>)
      : null;
  const id = data.id ?? data.attachmentId ?? nested?.id;
  if (typeof id !== 'string' && typeof id !== 'number') {
    throw new Error('attachment_id_missing');
  }
  return String(id);
}

/** 업로드한 파일을 그룹 이벤트로 보낸다: type:'file', attachmentId. */
export async function sendGroupFileEvent(groupId: string, attachmentId: string): Promise<void> {
  await call(`/groups/${encodeURIComponent(groupId)}/events`, {
    method: 'POST',
    body: { type: 'file', attachmentId },
  });
}

/** 첨부 다운로드: GET /attachments/:id (인증 필요). */
export async function downloadAttachment(attachmentId: string): Promise<Blob> {
  const token = loadToken();
  const res = await fetch(`${API_BASE}/attachments/${encodeURIComponent(attachmentId)}`, {
    signal: AbortSignal.timeout(60_000),
    headers: {
      'X-Platform': 'desktop',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
  });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return res.blob();
}

/** 외부 브라우저로 연다. Electron에서는 메인 프로세스 허용 목록을 거친다. */
export function openExternal(url: string): void {
  if (window.morak?.openExternal) window.morak.openExternal(url);
  else window.open(url, '_blank');
}

// ---------- 자체 제작(도트) 캐릭터 ----------
// 계약: 캐릭터 {name,size:14|28|56,palette≤36,pixels size² '.'투명·인덱스 문자}.
// POST /shared-characters는 심사 대기(pending_review)로 들어가고 승인 뒤에만
// GET /shared-characters 목록·랭킹에 뜬다. 즐겨찾기 수정은 내 복사본
// (/me/custom-characters)에만 저장되고 원본은 바뀌지 않는다.
// 적용은 PUT /me/character {custom:{source:'shared'|'mine',id}}, 해제는
// {custom:null}, 프리셋 선택은 {variant,color}(서버가 커스텀 적용을 해제).

export type { AppliedCustomCharacter, PixelCharacter };

export interface SharedCharacter extends PixelCharacter {
  id: string;
  author: { id: string; name: string };
  mine: boolean;
  likeCount: number;
  /** 다른 사용자가 적용/복사해 간 횟수(사용자당 1회). 랭킹 동점 기준 */
  shareCount: number;
  favoriteCount: number;
  liked: boolean;
  favorited: boolean;
  /** 좋아요 랭킹 1~10위면 순위, 아니면 null */
  rank: number | null;
  /** 본인 캐릭터에만 온다: pending_review|visible|rejected|hidden */
  status?: string;
  moderationNote?: string | null;
  openReportCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface MyCustomCharacter extends PixelCharacter {
  id: string;
  sourceSharedCharacterId: string | null;
  applied: boolean;
  createdAt: number;
  updatedAt: number;
}

export function parseSharedCharacter(item: unknown): SharedCharacter | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Record<string, unknown>;
  const base = normalizePixelCharacter(r);
  if (!base || typeof r.id !== 'string' || !r.id) return null;
  const author =
    r.author && typeof r.author === 'object' ? (r.author as Record<string, unknown>) : {};
  return {
    ...base,
    id: r.id,
    author: {
      id: typeof author.id === 'string' ? author.id : '',
      name: typeof author.name === 'string' ? author.name : '이름 없음',
    },
    mine: r.mine === true,
    likeCount: typeof r.likeCount === 'number' ? r.likeCount : 0,
    shareCount: typeof r.shareCount === 'number' ? r.shareCount : 0,
    favoriteCount: typeof r.favoriteCount === 'number' ? r.favoriteCount : 0,
    liked: r.liked === true,
    favorited: r.favorited === true,
    rank: typeof r.rank === 'number' ? r.rank : null,
    status: typeof r.status === 'string' ? r.status : undefined,
    moderationNote: typeof r.moderationNote === 'string' ? r.moderationNote : null,
    openReportCount: typeof r.openReportCount === 'number' ? r.openReportCount : undefined,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
  };
}

export function parseMyCustomCharacter(item: unknown): MyCustomCharacter | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Record<string, unknown>;
  const base = normalizePixelCharacter(r);
  if (!base || typeof r.id !== 'string' || !r.id) return null;
  return {
    ...base,
    id: r.id,
    sourceSharedCharacterId:
      typeof r.sourceSharedCharacterId === 'string' ? r.sourceSharedCharacterId : null,
    applied: r.applied === true,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
  };
}

function parseCharacterList<T>(
  raw: unknown,
  parse: (item: unknown) => T | null,
): T[] {
  return (Array.isArray(raw) ? raw : [])
    .map(parse)
    .filter((c): c is T => c !== null);
}

export type SharedCharacterSort = 'latest' | 'likes';

export interface SharedCharacterPage {
  characters: SharedCharacter[];
  /**
   * 좋아요 상위 10개(목록 정렬과 무관, rank 1..10).
   * 동점이면 공유 수(shareCount) 많은 순, 그것도 같으면 먼저 기록 도달 순.
   */
  ranking: SharedCharacter[];
  total: number;
  nextOffset: number | null;
}

/** 공유판 목록+랭킹: GET /shared-characters?sort=latest|likes */
export async function fetchSharedCharacters(
  sort: SharedCharacterSort,
  offset = 0,
): Promise<SharedCharacterPage> {
  const r = await call(`/shared-characters?sort=${sort}&limit=30&offset=${offset}`);
  return {
    characters: parseCharacterList(r.characters, parseSharedCharacter),
    ranking: parseCharacterList(r.ranking, parseSharedCharacter),
    total: typeof r.total === 'number' ? r.total : 0,
    nextOffset: typeof r.nextOffset === 'number' ? r.nextOffset : null,
  };
}

/** 내가 등록한 공유 캐릭터(심사 대기·거절·숨김 포함): GET /me/shared-characters */
export async function fetchMySharedCharacters(): Promise<SharedCharacter[]> {
  const r = await call('/me/shared-characters');
  return parseCharacterList(r.characters, parseSharedCharacter);
}

/** 즐겨찾기 목록: GET /me/favorite-characters */
export async function fetchFavoriteCharacters(): Promise<SharedCharacter[]> {
  const r = await call('/me/favorite-characters?limit=60&offset=0');
  return parseCharacterList(r.characters, parseSharedCharacter);
}

/** 내 복사본 목록: GET /me/custom-characters */
export async function fetchMyCustomCharacters(): Promise<MyCustomCharacter[]> {
  const r = await call('/me/custom-characters');
  return parseCharacterList(r.characters, parseMyCustomCharacter);
}

/** 공유판 등록(심사 대기): POST /shared-characters */
export async function postSharedCharacter(
  character: PixelCharacter,
): Promise<SharedCharacter> {
  const r = await call('/shared-characters', { method: 'POST', body: character });
  const parsed = parseSharedCharacter(r.character);
  if (!parsed) throw new Error('character_missing');
  return parsed;
}

/** 내 공유 캐릭터 삭제: DELETE /shared-characters/:id */
export async function deleteSharedCharacter(id: string): Promise<void> {
  await call(`/shared-characters/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** 좋아요 토글: POST /shared-characters/:id/like */
export async function toggleSharedLike(
  id: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const r = await call(`/shared-characters/${encodeURIComponent(id)}/like`, {
    method: 'POST',
    body: {},
  });
  return {
    liked: r.liked === true,
    likeCount: typeof r.likeCount === 'number' ? r.likeCount : 0,
  };
}

/** 즐겨찾기 토글: POST /shared-characters/:id/favorite */
export async function toggleSharedFavorite(
  id: string,
): Promise<{ favorited: boolean; favoriteCount: number }> {
  const r = await call(`/shared-characters/${encodeURIComponent(id)}/favorite`, {
    method: 'POST',
    body: {},
  });
  return {
    favorited: r.favorited === true,
    favoriteCount: typeof r.favoriteCount === 'number' ? r.favoriteCount : 0,
  };
}

/** 신고: POST /shared-characters/:id/report {reason?} */
export async function reportSharedCharacter(
  id: string,
  reason?: string,
): Promise<{ alreadyReported: boolean; hidden: boolean }> {
  const r = await call(`/shared-characters/${encodeURIComponent(id)}/report`, {
    method: 'POST',
    body: reason?.trim() ? { reason: reason.trim().slice(0, 200) } : {},
  });
  return { alreadyReported: r.alreadyReported === true, hidden: r.hidden === true };
}

/**
 * 내 복사본 만들기: POST /me/custom-characters.
 * 즐겨찾기/공유 캐릭터를 수정한 결과는 sourceSharedCharacterId를 달아
 * 복사본으로만 저장한다(원본 불변). apply면 바로 내 캐릭터로 적용된다.
 */
export async function createMyCustomCharacter(
  character: PixelCharacter,
  options: { sourceSharedCharacterId?: string | null; apply?: boolean } = {},
): Promise<MyCustomCharacter> {
  const r = await call('/me/custom-characters', {
    method: 'POST',
    body: {
      ...character,
      ...(options.sourceSharedCharacterId
        ? { sourceSharedCharacterId: options.sourceSharedCharacterId }
        : {}),
      ...(options.apply ? { apply: true } : {}),
    },
  });
  const parsed = parseMyCustomCharacter(r.character);
  if (!parsed) throw new Error('character_missing');
  return parsed;
}

/** 내 복사본 수정: PUT /me/custom-characters/:id (출처는 서버가 유지) */
export async function updateMyCustomCharacter(
  id: string,
  character: PixelCharacter,
): Promise<MyCustomCharacter> {
  const r = await call(`/me/custom-characters/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: character,
  });
  const parsed = parseMyCustomCharacter(r.character);
  if (!parsed) throw new Error('character_missing');
  return parsed;
}

/** 내 복사본 삭제: DELETE /me/custom-characters/:id (적용 중이었으면 서버가 해제) */
export async function deleteMyCustomCharacter(id: string): Promise<void> {
  await call(`/me/custom-characters/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** 커스텀 캐릭터 적용: PUT /me/character {custom:{source,id}} */
export async function applyCustomCharacter(
  source: 'shared' | 'mine',
  id: string,
): Promise<AppliedCustomCharacter> {
  const r = await call('/me/character', {
    method: 'PUT',
    body: { custom: { source, id } },
  });
  const character =
    r.character && typeof r.character === 'object'
      ? (r.character as Record<string, unknown>)
      : {};
  const applied = normalizeAppliedCustomCharacter(character.custom);
  if (!applied) throw new Error('character_missing');
  return applied;
}

/** 커스텀 적용 해제: PUT /me/character {custom:null} */
export async function clearCustomCharacter(): Promise<void> {
  await call('/me/character', { method: 'PUT', body: { custom: null } });
}

/** 프리셋 선택: PUT /me/character {variant,color} (커스텀 적용이 해제된다) */
export async function putPresetCharacter(variant: string, color: string): Promise<void> {
  await call('/me/character', { method: 'PUT', body: { variant, color } });
}

/**
 * 서버에 적용된 내 커스텀 캐릭터: GET /me의 user.customCharacter.
 * 숨김·삭제됐으면 null이라 프리셋으로 폴백한다.
 */
export async function fetchMyAppliedCharacter(): Promise<AppliedCustomCharacter | null> {
  const r = await call('/me');
  const user =
    r.user && typeof r.user === 'object' ? (r.user as Record<string, unknown>) : {};
  return normalizeAppliedCustomCharacter(user.customCharacter);
}

// ---------- 서버 이벤트 수신 폴링 ----------

const EVENT_CURSOR_KEY = 'morakmorak:event-cursor';

export interface ServerEvent {
  id: number;
  fromId: string;
  fromName: string;
  type: string;
  body: string | null;
  groupId: string | null;
  groupName: string | null;
  attachmentName: string | null;
  createdAt: number;
}

/**
 * 내게 온 이벤트를 커서 이후로 가져온다. 첫 폴링은 과거 이벤트를
 * 재생·알림하지 않도록 커서만 최신으로 맞추고 빈 배열을 돌려준다.
 */
export async function pollServerEvents(): Promise<ServerEvent[]> {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(EVENT_CURSOR_KEY);
  } catch {
    /* 무시 */
  }
  if (stored === null) {
    const init = (await call('/events?since=latest')) as { cursor?: unknown };
    try {
      localStorage.setItem(
        EVENT_CURSOR_KEY,
        String(typeof init.cursor === 'number' ? init.cursor : 0),
      );
    } catch {
      /* 무시 */
    }
    return [];
  }
  const since = Number(stored) || 0;
  const r = (await call(`/events?since=${since}`)) as {
    events?: Record<string, unknown>[];
  };
  const events: ServerEvent[] = (r.events ?? [])
    .filter((e) => typeof e.id === 'number')
    .map((e) => {
      const att =
        e.attachment && typeof e.attachment === 'object'
          ? (e.attachment as Record<string, unknown>)
          : null;
      return {
        id: e.id as number,
        fromId: typeof e.from_id === 'string' ? e.from_id : '',
        fromName: typeof e.from_name === 'string' ? e.from_name : '친구',
        type: typeof e.type === 'string' ? e.type : '',
        body: typeof e.body === 'string' ? e.body : null,
        groupId: typeof e.group_id === 'string' ? e.group_id : null,
        groupName: typeof e.group_name === 'string' ? e.group_name : null,
        attachmentName:
          att && typeof att.fileName === 'string' ? att.fileName : null,
        createdAt: typeof e.created_at === 'number' ? e.created_at : Date.now(),
      };
    });
  if (events.length > 0) {
    try {
      localStorage.setItem(
        EVENT_CURSOR_KEY,
        String(events[events.length - 1].id),
      );
    } catch {
      /* 무시 */
    }
  }
  return events;
}
