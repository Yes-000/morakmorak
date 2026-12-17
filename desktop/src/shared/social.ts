// 친구 초대 / 봉인 카드 해시 페이로드 규격 (모바일 앱과 공통 표준, README에 문서화).
//   초대: #invite=base64url(JSON)  봉인: #seal=base64url(JSON)  (구 모바일 #card=도 읽는다)
// 표준 JSON은 양쪽 필드를 함께 싣는다:
//   초대 {v:1, kind:'invite', id, name, cushionColor, message, expiresAt(ms), msg, exp(ISO)}
//   봉인 {v:1, kind:'card', id, fromName, from, cushionColor, date, count, openAfter, openAt}
// 구형식(데스크톱 {name,msg,exp} / {from,date,count,openAt},
// 모바일 {v,kind,id,name,cushionColor,message,expiresAt} /
// {v,kind,id,fromName,cushionColor,date,count,openAfter})도 모두 읽는다.
// exp/openAt은 발급 후 72시간 / 열 수 있는 시각(봉인: 다음 날 00:00, 공개: 즉시)이다.
// 서버가 없으므로 링크 문자열 자체가 전달 수단이다. 열람 사실은 어디에도 기록·통지하지 않는다.

import {
  CountMode,
  DEFAULT_CUSHION_COLOR,
  FriendRecord,
  dateKey,
  decodeBase64Url,
  encodeBase64Url,
} from './data';

export interface InvitePayload {
  name: string;
  msg: string;
  exp: string;
  // 모바일 규격 별칭/보존 필드
  v?: 1;
  kind?: 'invite';
  id?: string;
  cushionColor?: string;
  message?: string;
  expiresAt?: number;
}

export interface SealPayload {
  from: string;
  date: string;
  count: number | null;
  openAt: string;
  // 모바일 규격 별칭/보존 필드
  v?: 1;
  kind?: 'card';
  id?: string;
  fromName?: string;
  cushionColor?: string;
  openAfter?: string;
}

export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

/** 초대 프리셋 문구 (MASTER_PLAN §3.7). 흡연 단어를 숨기지 않되 가입·답장을 요구하지 않는다. */
export const INVITE_PRESETS = [
  '요즘 점심 후 습관 하나 바꾸는 중인데, 가끔 옆자리 응원만 해줄래? 가입도 답장도 안 해도 돼.',
  '나 요즘 점심 후 한 개비 미루는 연습 중이야. 개수는 안 보이고, 가끔 방석만 눌러주면 돼.',
] as const;

export function buildInvite(
  name: string,
  msg: string,
  now: Date,
  cushionColor: string = DEFAULT_CUSHION_COLOR,
): string {
  const expiresAt = now.getTime() + INVITE_TTL_MS;
  const exp = new Date(expiresAt).toISOString();
  const trimmedName = name.trim() || '나';
  const payload: InvitePayload = {
    v: 1,
    kind: 'invite',
    id: `friend-${encodeBase64Url(`${trimmedName}|${exp}`).slice(0, 16)}`,
    name: trimmedName,
    cushionColor,
    message: msg,
    expiresAt,
    msg,
    exp,
  };
  return `#invite=${encodeBase64Url(JSON.stringify(payload))}`;
}

/** 전체 URL, #해시, 페이로드만 있는 문자열을 모두 받아들인다. 봉인은 #seal=/#card= 둘 다. */
function extractPayload(input: string, kind: 'invite' | 'seal'): string | null {
  const text = input.trim();
  const markers = kind === 'seal' ? ['#seal=', '#card='] : ['#invite='];
  for (const marker of markers) {
    const idx = text.indexOf(marker);
    if (idx >= 0) {
      const rest = text.slice(idx + marker.length);
      const end = rest.search(/[\s&#]/);
      return end >= 0 ? rest.slice(0, end) : rest;
    }
  }
  // 마커 없이 base64url 페이로드만 붙여넣은 경우
  if (/^[A-Za-z0-9_-]+$/.test(text) && text.length >= 8) return text;
  return null;
}

export type InviteResult =
  | { ok: true; invite: InvitePayload }
  | { ok: false; reason: 'invalid' | 'expired' };

export function parseInvite(input: string, now: Date): InviteResult {
  const encoded = extractPayload(input, 'invite');
  if (!encoded) return { ok: false, reason: 'invalid' };
  try {
    const parsed = JSON.parse(decodeBase64Url(encoded)) as Record<string, unknown>;
    if (parsed.v !== undefined && parsed.v !== 1) return { ok: false, reason: 'invalid' };
    if (parsed.kind !== undefined && parsed.kind !== 'invite') {
      return { ok: false, reason: 'invalid' };
    }
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    const msg =
      typeof parsed.msg === 'string'
        ? parsed.msg
        : typeof parsed.message === 'string'
          ? parsed.message
          : null;
    const expiresAt =
      typeof parsed.expiresAt === 'number'
        ? parsed.expiresAt
        : typeof parsed.expiresAt === 'string'
          ? Date.parse(parsed.expiresAt)
          : typeof parsed.exp === 'string'
            ? Date.parse(parsed.exp)
            : typeof parsed.exp === 'number'
              ? parsed.exp
              : NaN;
    if (!name || msg === null || !Number.isFinite(expiresAt)) {
      return { ok: false, reason: 'invalid' };
    }
    if (expiresAt <= now.getTime()) return { ok: false, reason: 'expired' };
    const exp = new Date(expiresAt).toISOString();
    return {
      ok: true,
      invite: {
        v: 1,
        kind: 'invite',
        id:
          typeof parsed.id === 'string' && parsed.id
            ? parsed.id
            : `friend-${encodeBase64Url(`${name}|${exp}`).slice(0, 16)}`,
        name,
        cushionColor:
          typeof parsed.cushionColor === 'string' && parsed.cushionColor
            ? parsed.cushionColor
            : typeof parsed.color === 'string' && parsed.color
              ? parsed.color
              : DEFAULT_CUSHION_COLOR,
        message: msg,
        expiresAt,
        msg,
        exp,
      },
    };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

/**
 * 초대 코드에서 친구 id를 만든다. 모바일 초대의 id가 있으면 그대로 쓰고,
 * 없으면 이름+만료로 결정적으로 만든다. 같은 코드를 다시 넣으면 같은 친구다.
 */
export function friendIdFromInvite(invite: InvitePayload): string {
  return invite.id ?? `friend-${encodeBase64Url(`${invite.name}|${invite.exp}`).slice(0, 16)}`;
}

export function registerFriend(
  friends: FriendRecord[],
  invite: InvitePayload,
): { friends: FriendRecord[]; friend: FriendRecord; added: boolean } {
  const id = friendIdFromInvite(invite);
  const existing = friends.find((f) => f.id === id);
  if (existing) return { friends, friend: existing, added: false };
  const friend: FriendRecord = {
    id,
    name: invite.name,
    msg: invite.msg,
    message: invite.msg,
    cushionColor: invite.cushionColor ?? DEFAULT_CUSHION_COLOR,
    addedAt: '',
  };
  return { friends: [...friends, friend], friend, added: true };
}

/** 봉인 카드가 열리는 시각. 봉인 모드는 다음 날 00:00(로컬), 공개 모드는 즉시. 비공개는 카드 자체를 만들지 않는다. */
export function sealOpenAt(mode: CountMode, now: Date): string | null {
  if (mode === 'never') return null;
  if (mode === 'open') return now.toISOString();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.toISOString();
}

export function buildSeal(payload: SealPayload): string {
  const fromName = payload.fromName ?? payload.from;
  const openAfter = payload.openAfter ?? dateKey(new Date(payload.openAt));
  const full: SealPayload = {
    v: 1,
    kind: 'card',
    id:
      payload.id ??
      `card-${encodeBase64Url(
        `${fromName}|${payload.date}|${payload.count}|${payload.openAt}`,
      ).slice(0, 16)}`,
    fromName,
    from: fromName,
    cushionColor: payload.cushionColor ?? DEFAULT_CUSHION_COLOR,
    date: payload.date,
    count: payload.count,
    openAfter,
    openAt: payload.openAt,
  };
  return `#seal=${encodeBase64Url(JSON.stringify(full))}`;
}

export function parseSeal(input: string): SealPayload | null {
  const encoded = extractPayload(input, 'seal');
  if (!encoded) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(encoded)) as Record<string, unknown>;
    if (parsed.v !== undefined && parsed.v !== 1) return null;
    if (parsed.kind !== undefined && parsed.kind !== 'card' && parsed.kind !== 'seal') {
      return null;
    }
    const from =
      typeof parsed.from === 'string' && parsed.from.trim()
        ? parsed.from
        : typeof parsed.fromName === 'string' && parsed.fromName.trim()
          ? parsed.fromName
          : '';
    const date = typeof parsed.date === 'string' ? parsed.date : '';
    const count =
      parsed.count === null || typeof parsed.count === 'number' ? parsed.count : undefined;
    const openAtMs =
      typeof parsed.openAt === 'string'
        ? Date.parse(parsed.openAt)
        : typeof parsed.openAt === 'number'
          ? parsed.openAt
          : NaN;
    const openAfter =
      typeof parsed.openAfter === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.openAfter)
        ? parsed.openAfter
        : Number.isFinite(openAtMs)
          ? dateKey(new Date(openAtMs))
          : '';
    if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(date) || count === undefined || !openAfter) {
      return null;
    }
    const openAt = Number.isFinite(openAtMs)
      ? new Date(openAtMs).toISOString()
      : new Date(`${openAfter}T00:00:00`).toISOString();
    return {
      v: 1,
      kind: 'card',
      id:
        typeof parsed.id === 'string' && parsed.id
          ? parsed.id
          : `card-${encodeBase64Url(`${from}|${date}|${count}|${openAt}`).slice(0, 16)}`,
      from,
      fromName: from,
      cushionColor:
        typeof parsed.cushionColor === 'string' && parsed.cushionColor
          ? parsed.cushionColor
          : typeof parsed.color === 'string' && parsed.color
            ? parsed.color
            : DEFAULT_CUSHION_COLOR,
      date,
      count,
      openAfter,
      openAt,
    };
  } catch {
    return null;
  }
}

/** openAt 전에는 잠금. 잠긴 카드의 개수는 화면(DOM)에 올리지 않는다. */
export function isSealOpenable(seal: SealPayload, now: Date): boolean {
  return now.getTime() >= Date.parse(seal.openAt);
}

export const COUNT_MODE_LABEL: Record<CountMode, string> = {
  never: '비공개',
  sealed: '봉인',
  open: '공개',
};

export const COUNT_MODE_HELP: Record<CountMode, string> = {
  never: '개수를 어떤 형태로도 보내지 않아요.',
  sealed: '봉인 카드로만 보내고, 다음 날부터 열 수 있어요. 열었는지는 알려주지 않아요.',
  open: '카드 링크를 만들면 바로 열 수 있어요. 그래도 열었는지는 알려주지 않아요.',
};
