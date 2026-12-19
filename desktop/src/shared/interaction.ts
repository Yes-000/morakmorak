// 친구 상호작용 이벤트 구조화 + 로컬 outbox.
//
// 공 던지기·커졌다 작아지기는 제스처로만 한다. 설정·메뉴·호버에
// 버튼을 두지 않는다(전 플랫폼 공통 규칙). 주민·손님·로컬 친구 대상
// 이벤트는 서버로 가지 않고 localStorage outbox에 캡을 두고 적재만
// 한다. 내 캐릭터 커졌다 작아지기는 서버 그룹이 선택돼 있으면
// 그룹 이벤트로도 전송한다(renderer/serverApi.ts).

export type InteractionType = 'ball' | 'grow';
export type InteractionOrigin = 'gesture';

export interface InteractionEvent {
  id: string;
  type: InteractionType;
  from: 'me';
  /** 대상 친구 id (주민·손님·등록 친구 공통) */
  to: string;
  /** 발생 시각 (epoch ms) */
  at: number;
  /** 발생 경로. 버튼이 없으므로 항상 제스처다 */
  origin: InteractionOrigin;
}

export const INTERACTION_OUTBOX_KEY = 'morakmorak:interaction-outbox';
export const INTERACTION_OUTBOX_CAP = 100;

/** localStorage 호환 최소 인터페이스 (shared는 DOM 타입에 기대지 않는다) */
export interface OutboxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

let seq = 0;

export function createInteractionEvent(
  type: InteractionType,
  to: string,
  origin: InteractionOrigin,
  at: number = Date.now(),
  id?: string,
): InteractionEvent {
  seq += 1;
  return {
    id: id ?? `${at.toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    from: 'me',
    to,
    at,
    origin,
  };
}

function isInteractionEvent(value: unknown): value is InteractionEvent {
  if (typeof value !== 'object' || value === null) return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    e.id.length > 0 &&
    (e.type === 'ball' || e.type === 'grow') &&
    e.from === 'me' &&
    typeof e.to === 'string' &&
    e.to.length > 0 &&
    typeof e.at === 'number' &&
    Number.isFinite(e.at) &&
    e.origin === 'gesture'
  );
}

/** 저장된 outbox 파싱. 깨진 JSON·형식이 다른 항목은 버리고 캡을 지킨다. */
export function parseInteractionOutbox(raw: string | null): InteractionEvent[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isInteractionEvent).slice(-INTERACTION_OUTBOX_CAP);
  } catch {
    return [];
  }
}

export function loadInteractionOutbox(storage: OutboxStorage): InteractionEvent[] {
  try {
    return parseInteractionOutbox(storage.getItem(INTERACTION_OUTBOX_KEY));
  } catch {
    return [];
  }
}

/**
 * 이벤트를 outbox 끝에 적재하고 캡을 넘으면 오래된 것부터 버린다.
 * 같은 id가 이미 있으면 중복 적재하지 않는다. 저장 실패(용량 초과 등)는
 * 삼키고 적재하려던 목록을 돌려준다 — 화면을 죽이지 않는다.
 */
export function enqueueInteraction(
  storage: OutboxStorage,
  event: InteractionEvent,
  cap: number = INTERACTION_OUTBOX_CAP,
): InteractionEvent[] {
  const prev = loadInteractionOutbox(storage);
  if (prev.some((e) => e.id === event.id)) return prev;
  const next = [...prev, event].slice(-Math.max(1, cap));
  try {
    storage.setItem(INTERACTION_OUTBOX_KEY, JSON.stringify(next));
  } catch {
    /* 저장 실패는 무시 — 서버 전송이 없는 로컬 적재일 뿐이다 */
  }
  return next;
}

/* ── 제스처 규칙 (전 플랫폼 공통) ────────────────────────────────
 * 친구 클릭 = 말랑공 던지기, 내 캐릭터 클릭 = 기존 동작(미니 패널/
 * 채팅 포커스), 내 캐릭터 더블클릭만 커졌다 작아지기(인사 문구·
 * 말풍선·기록 없음, 크기 변화만). 상대 더블클릭은 커졌다 작아지기가
 * 아니며 단일 클릭 동작(공 던지기)도 취소된다. 단일/더블 충돌 방지:
 * 첫 클릭 후 판정 창 동안 기다리고, 두 번째 클릭이 없으면 단일 클릭
 * 동작을 한다. 길게 누르기 고정은 내 캐릭터와 상대 캐릭터 모두
 * 내 화면에서 고정/해제한다. 고정 버튼은 두지 않는다.
 */

export const SINGLE_CLICK_WINDOW_MS = 260;

export type CharacterClickAction = 'throw-ball' | 'open-panel';
export type CharacterDoubleClickAction = 'grow' | 'none';

export function characterClickAction(id: string): CharacterClickAction {
  return id === 'me' ? 'open-panel' : 'throw-ball';
}

export function characterDoubleClickAction(id: string): CharacterDoubleClickAction {
  return id === 'me' ? 'grow' : 'none';
}

/** 길게 눌러 내 화면에 고정/해제할 수 있다. 내 캐릭터·상대 모두 가능하다. */
export function canPinByLongPress(_id: string): boolean {
  return true;
}
