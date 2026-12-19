// 친구 상호작용 이벤트 (Sidey 방식 제스처의 구조화 기록).
//
// 정직한 한계: 서버가 없어서 이 이벤트는 상대에게 실제로 전송되지 않는다.
// 무대의 주민은 실제 사람이 아니고, 손님 카드로 온 손님도 실시간 연결이
// 아니다. 그래서 이벤트는 이 기기의 localStorage outbox에만 쌓인다.
// 나중에 서버가 생기면 이 outbox를 그대로 전송 큐로 쓸 수 있게 형태만
// 먼저 잡아 둔 것이다. 화면 반응(공 날아가기·커졌다 작아지기)은 로컬 연출이다.

export type InteractionType = 'ball' | 'grow';
export type InteractionOrigin = 'gesture' | 'menu';

export interface InteractionEvent {
  id: string;
  type: InteractionType;
  /** 보낸 쪽. 지금은 나만 보낸다. */
  from: 'me';
  /** 받는 친구 id. 무대 ActorDef id와 같은 값(예: 'resident-서연', 'guest'). */
  to: string;
  /** ISO 8601 시각. */
  at: string;
  /** 무대 제스처(탭/길게 누르기)인지, 메뉴·설정 버튼인지. */
  origin: InteractionOrigin;
}

export const INTERACTION_OUTBOX_KEY = 'morakmorak:interaction-outbox:v1';
/** outbox 상한. 넘으면 오래된 것부터 버린다(전송되지 않는 로컬 기록이라 무한히 쌓지 않는다). */
export const INTERACTION_OUTBOX_CAP = 100;

let fallbackCounter = 0;

function makeId(): string {
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  fallbackCounter += 1;
  return `interaction-${Date.now()}-${fallbackCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createInteractionEvent(input: {
  type: InteractionType;
  to: string;
  origin: InteractionOrigin;
  /** 테스트·재현용 주입. 없으면 지금 시각. */
  at?: Date;
  /** 테스트용 주입. 없으면 무작위 id. */
  id?: string;
}): InteractionEvent {
  return {
    id: input.id ?? makeId(),
    type: input.type,
    from: 'me',
    to: input.to,
    at: (input.at ?? new Date()).toISOString(),
    origin: input.origin,
  };
}

function isInteractionEvent(value: unknown): value is InteractionEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<InteractionEvent>;
  return (
    typeof e.id === 'string' &&
    (e.type === 'ball' || e.type === 'grow') &&
    e.from === 'me' &&
    typeof e.to === 'string' &&
    typeof e.at === 'string' &&
    (e.origin === 'gesture' || e.origin === 'menu')
  );
}

/** outbox에 쌓인 이벤트를 오래된 순으로 읽는다. 깨진 저장값은 빈 목록으로 본다. */
export function loadInteractionOutbox(): InteractionEvent[] {
  try {
    const raw = localStorage.getItem(INTERACTION_OUTBOX_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isInteractionEvent).slice(-INTERACTION_OUTBOX_CAP);
  } catch {
    return [];
  }
}

/**
 * 이벤트를 로컬 outbox에 적재하고, 적재 후 목록을 돌려준다.
 * 상한을 넘으면 오래된 것부터 버린다. 저장 실패(용량 등)는 조용히 무시한다.
 * 주의: 서버가 없어 상대에게 전송되지 않는다. 이 기기에만 남는다.
 */
export function enqueueInteraction(event: InteractionEvent): InteractionEvent[] {
  const next = [...loadInteractionOutbox(), event].slice(-INTERACTION_OUTBOX_CAP);
  try {
    localStorage.setItem(INTERACTION_OUTBOX_KEY, JSON.stringify(next));
  } catch {
    /* 저장 실패는 무시 */
  }
  return next;
}

/** 이벤트 생성 + outbox 적재를 한 번에. 적재된 이벤트를 돌려준다. */
export function recordInteraction(input: {
  type: InteractionType;
  to: string;
  origin: InteractionOrigin;
  at?: Date;
  id?: string;
}): InteractionEvent {
  const event = createInteractionEvent(input);
  enqueueInteraction(event);
  return event;
}
