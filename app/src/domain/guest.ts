// 손님 캐릭터 카드 (PLAN_ADDITIONS 2-1).
// 내 캐릭터 종류·색·이름·한마디만 담아 URL 해시/코드로 보낸다.
// 개수·기록 시각·활동 정보는 어떤 경우에도 포함하지 않는다.
// 받은 쪽 무대에 "○월○일에 온 손님"으로 24시간 머물고, 찌르기·던지기
// 대상이 되며, 답장 카드를 한 번에 만들 수 있다. 실시간인 척하지 않는다.
import { decodePayload, encodePayload } from './model';

export const GUEST_CARD_PREFIX = 'MORAK-GUEST.';
export const GUEST_NAME_MAX = 12;
export const GUEST_MESSAGE_MAX = 40;
export const GUEST_STAY_MS = 24 * 60 * 60 * 1000;

export type GuestVariant =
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
// 구 카드(기존 4종)도 그대로 읽힌다.
const VARIANTS: GuestVariant[] = [
  'cushion',
  'tteok',
  'cloud',
  'sprout',
  'bun',
  'pudding',
  'potato',
  'chestnut',
  'fishbread',
  'hotteok',
  'yakgwa',
  'macaron',
  'donut',
  'cupcake',
  'jelly',
  'cottoncandy',
];

export interface GuestCard {
  variant: GuestVariant;
  /** #rrggbb */
  color: string;
  name: string;
  message: string;
}

/** 무대에 머무는 손님. receivedAt부터 24시간 뒤 조용히 떠난다. */
export interface GuestStay extends GuestCard {
  receivedAt: number;
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  // 제어문자·줄바꿈을 걷어내고 길이를 제한한다(악용 방지).
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return [...cleaned].slice(0, max).join('');
}

function cleanColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim().toLowerCase() : null;
}

/** 입력값을 카드 규격으로 다듬는다. 규격을 벗어나면 null. */
export function normalizeGuestCard(input: {
  variant: unknown;
  color: unknown;
  name: unknown;
  message: unknown;
}): GuestCard | null {
  if (!VARIANTS.includes(input.variant as GuestVariant)) return null;
  const color = cleanColor(input.color);
  const name = cleanText(input.name, GUEST_NAME_MAX);
  const message =
    input.message === '' || input.message == null
      ? ''
      : cleanText(input.message, GUEST_MESSAGE_MAX);
  if (!color || !name || message === null) return null;
  return {
    variant: input.variant as GuestVariant,
    color,
    name,
    message,
  };
}

/**
 * 손님 카드 코드 생성. 담기는 것은 종류·색·이름·한마디뿐이다(시각도 없음).
 * 이름/한마디는 길이 제한을 적용해 잘라 넣는다.
 */
export function makeGuestCardCode(
  input: { variant: GuestVariant; color: string; name: string; message: string },
): string | null {
  const card = normalizeGuestCard(input);
  if (!card) return null;
  return (
    GUEST_CARD_PREFIX +
    encodePayload({
      v: 1,
      kind: 'guest',
      variant: card.variant,
      color: card.color,
      name: card.name,
      message: card.message,
    })
  );
}

/** URL 해시(#guest=MORAK-GUEST.…)나 코드 문자열에서 카드를 읽는다. */
export function parseGuestCard(input: string): GuestCard | null {
  const text = input.trim();
  let code = text;
  const hashIdx = text.indexOf('guest=');
  if (hashIdx >= 0) {
    const rest = text.slice(hashIdx + 'guest='.length);
    const end = rest.search(/[\s&#]/);
    code = end >= 0 ? rest.slice(0, end) : rest;
    try {
      code = decodeURIComponent(code);
    } catch {
      /* 인코딩이 깨졌으면 원문으로 시도한다 */
    }
  }
  if (!code.startsWith(GUEST_CARD_PREFIX)) return null;
  const payload = decodePayload<Record<string, unknown>>(
    code.slice(GUEST_CARD_PREFIX.length),
  );
  if (!payload || typeof payload !== 'object') return null;
  if (payload.v !== 1) return null;
  if (payload.kind !== undefined && payload.kind !== 'guest') return null;
  if (payload.type !== undefined && payload.type !== 'guest') return null;
  // 개수·시각·활동 같은 여분 필드가 실린 카드는 받지 않는다.
  // (데스크톱·안드로이드 별칭 필드 line/msg/type만 예외로 허용)
  const allowed = new Set(['v', 'kind', 'type', 'variant', 'color', 'name', 'message', 'line', 'msg']);
  if (Object.keys(payload).some((k) => !allowed.has(k))) return null;
  return normalizeGuestCard({
    variant: payload.variant,
    color: payload.color,
    name: payload.name,
    message: payload.message ?? payload.line ?? payload.msg ?? '',
  });
}

/** 카드를 받아 무대에 앉힌다. 머무는 시간은 받은 순간부터 24시간. */
export function acceptGuestCard(card: GuestCard, now = Date.now()): GuestStay {
  return { ...card, receivedAt: now };
}

export function guestStayExpired(stay: GuestStay, now = Date.now()): boolean {
  return now - stay.receivedAt >= GUEST_STAY_MS;
}

/** 이름표 문구. 예: "3월 5일에 온 손님". */
export function guestArrivalLabel(stay: GuestStay): string {
  const d = new Date(stay.receivedAt);
  return `${d.getMonth() + 1}월 ${d.getDate()}일에 온 손님`;
}

/**
 * HTML 이스케이프. 화면은 React가 이스케이프하지만, 스냅샷·공유 텍스트
 * 같은 비-React 경로에서도 같은 규칙을 쓰도록 도메인에 둔다.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
