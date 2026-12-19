// 친구 초대 해시 페이로드: #invite=base64url(JSON{v:1,kind:'invite',id,name,cushionColor,message,expiresAt})
// 서버가 없으므로 링크 문자열 자체가 전달 수단이다. 개수는 초대 링크에
// 실리지 않고, 공유를 켜도 서버가 생기기 전에는 실친구에게 보이지 않는다.
// (옛 봉인 카드는 폐기됐다 — 개수 공개는 단순 토글 하나로만 한다.)

import {
  DEFAULT_CUSHION_COLOR,
  FriendRecord,
  decodeBase64Url,
  encodeBase64Url,
} from './data';

export interface InvitePayload {
  name: string;
  msg: string;
  exp: string;
  v?: 1;
  kind?: 'invite';
  id?: string;
  cushionColor?: string;
  message?: string;
  expiresAt?: number;
}

export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

/** 초대 프리셋 문구. 가입·답장을 요구하지 않고 개수는 언급하지 않는다. */
export const INVITE_PRESETS = [
  '화면 가장자리에서 같이 걷는 캐릭터야. 가끔 옆자리 응원만 해줄래? 가입도 답장도 안 해도 돼.',
  '요즘 습관 하나 바꾸는 중인데, 가끔 옆에 앉아만 있어줄래? 개수는 안 보여.',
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

/** 전체 URL, #해시, 페이로드만 있는 문자열을 모두 받아들인다. */
function extractInvitePayload(input: string): string | null {
  const text = input.trim();
  const marker = '#invite=';
  const idx = text.indexOf(marker);
  if (idx >= 0) {
    const rest = text.slice(idx + marker.length);
    const end = rest.search(/[\s&#]/);
    return end >= 0 ? rest.slice(0, end) : rest;
  }
  if (/^[A-Za-z0-9_-]+$/.test(text) && text.length >= 8) return text;
  return null;
}

export type InviteResult =
  | { ok: true; invite: InvitePayload }
  | { ok: false; reason: 'invalid' | 'expired' };

export function parseInvite(input: string, now: Date): InviteResult {
  const encoded = extractInvitePayload(input);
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
    cushionColor: invite.cushionColor ?? DEFAULT_CUSHION_COLOR,
  };
  return { friends: [...friends, friend], friend, added: true };
}
