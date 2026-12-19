// 손님 캐릭터 카드: 내 캐릭터 종류·색·이름·한마디만 담은 코드.
// 개수·시각·활동 정보는 절대 포함하지 않는다. 받은 사람 무대에
// "○월○일에 온 손님"으로 24시간 머물고 찌르기·던지기 대상이 된다.
// 실시간인 척하지 않는다 — 카드에 담긴 한마디가 전부다.
//
// 형식: "MORAK-GUEST." + base64url(JSON)
//   { v:1, kind:'guest', variant, color, name, message } (3플랫폼 공통)
// 디코더는 옛 별칭(characterKind/cushionColor/line/msg/type)도 받아들인다.

import { decodeBase64Url, encodeBase64Url } from './data';
import type { CharacterKind } from './desktopSettings';

export const GUEST_PREFIX = 'MORAK-GUEST.';
export const GUEST_NAME_MAX = 12;
export const GUEST_MESSAGE_MAX = 40;
export const GUEST_CODE_MAX_LENGTH = 600;
export const GUEST_STAY_MS = 24 * 60 * 60 * 1000;

export interface GuestCard {
  kind: CharacterKind;
  color: string;
  name: string;
  message: string;
}

export interface GuestStay extends GuestCard {
  /** 가져온 시각(epoch ms). 카드 자체에는 시각이 없고, 머무름 계산용 로컬 값 */
  arrivedAt: number;
}

const KINDS: CharacterKind[] = [
  'cushion',
  'tteok',
  'sprout',
  'cloud',
  'bun',
  'pudding',
  'potato',
  'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy',
];

function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // 제어문자·줄바꿈 제거, 길이 제한(텍스트 악용 방어)
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(v.trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

function cleanKind(v: unknown): CharacterKind {
  return typeof v === 'string' && (KINDS as string[]).includes(v)
    ? (v as CharacterKind)
    : 'cushion';
}

export function normalizeGuestCard(raw: unknown): GuestCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = cleanText(r.name, GUEST_NAME_MAX);
  if (!name) return null;
  const color = cleanColor(r.cushionColor ?? r.color);
  if (!color) return null;
  return {
    kind: cleanKind(r.characterKind ?? r.variant ?? r.kind),
    color,
    name,
    message: cleanText(r.message ?? r.line ?? r.msg, GUEST_MESSAGE_MAX),
  };
}

export function encodeGuestCard(card: GuestCard): string {
  const clean = normalizeGuestCard({
    characterKind: card.kind,
    cushionColor: card.color,
    name: card.name,
    message: card.message,
  });
  const safe: GuestCard = clean ?? { kind: 'cushion', color: '#F3E5C8', name: '손님', message: '' };
  // 3플랫폼 공통 형식: { v, kind, variant, color, name, message }만 담는다.
  const payload = {
    v: 1,
    kind: 'guest',
    variant: safe.kind,
    color: safe.color,
    name: safe.name,
    message: safe.message,
  };
  return GUEST_PREFIX + encodeBase64Url(JSON.stringify(payload));
}

/** 코드 전체·해시·URL 안에 섞인 코드를 모두 받아들인다. 검증 실패 시 null */
export function decodeGuestCard(input: string): GuestCard | null {
  const text = input.trim();
  if (!text || text.length > GUEST_CODE_MAX_LENGTH * 2) return null;
  const idx = text.indexOf(GUEST_PREFIX);
  const code = idx >= 0 ? text.slice(idx) : text;
  const end = code.search(/[\s&#"']/);
  const trimmed = (end >= 0 ? code.slice(0, end) : code).trim();
  if (!trimmed.startsWith(GUEST_PREFIX) || trimmed.length > GUEST_CODE_MAX_LENGTH) return null;
  try {
    const parsed: unknown = JSON.parse(decodeBase64Url(trimmed.slice(GUEST_PREFIX.length)));
    if (!parsed || typeof parsed !== 'object') return null;
    const r = parsed as Record<string, unknown>;
    if (r.v !== undefined && r.v !== 1) return null;
    if (r.type !== undefined && r.type !== 'guest') return null;
    if (r.kind !== undefined && r.type === undefined && r.kind !== 'guest' && !(KINDS as string[]).includes(String(r.kind))) {
      return null;
    }
    return normalizeGuestCard(r);
  } catch {
    return null;
  }
}

export function guestStayFromCard(card: GuestCard, now: Date): GuestStay {
  return { ...card, arrivedAt: now.getTime() };
}

export function isGuestStayActive(stay: GuestStay | null, now: Date): boolean {
  return Boolean(stay && now.getTime() - stay.arrivedAt < GUEST_STAY_MS && stay.arrivedAt <= now.getTime());
}

/** "12월 18일에 온 손님" */
export function guestArrivalLabel(stay: GuestStay): string {
  const d = new Date(stay.arrivedAt);
  return `${d.getMonth() + 1}월 ${d.getDate()}일에 온 손님`;
}

/** 저장값 검증. 만료(24시간)면 null */
export function normalizeGuestStay(raw: unknown, now: Date): GuestStay | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const card = normalizeGuestCard({
    characterKind: r.kind ?? r.characterKind,
    cushionColor: r.color ?? r.cushionColor,
    name: r.name,
    message: r.message,
  });
  if (!card || typeof r.arrivedAt !== 'number' || !Number.isFinite(r.arrivedAt)) return null;
  const stay = { ...card, arrivedAt: r.arrivedAt };
  return isGuestStayActive(stay, now) ? stay : null;
}
