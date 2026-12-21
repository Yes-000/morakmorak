// 채팅 재전송 큐.
//
// 그룹/친구 채팅 전송이 실패하면 버리지 않고 큐에 남겨 자동 재시도한다.
// - clientRequestId: 전송 의도 1건당 발급하는 멱등 키. 재시도에도 같은
//   키를 보내 서버가 중복을 알아볼 수 있게 한다(서버 멱등 처리는 별도).
// - 429는 Retry-After(retryAfterSeconds)를 존중해 그만큼 기다린다.
// - duplicate_message는 "이미 도착한 같은 메시지"로 보고 성공 처리한다.
//   (첫 전송이 실제로는 성공했는데 응답만 잃은 경우의 재시도가 여기 걸린다)
// - 네트워크/5xx는 지수 백오프, 그 외 4xx는 자동 재시도를 멈추고
//   실패 상태로 남겨 사용자가 다시 보내거나 버릴 수 있게 한다.
// - 큐는 localStorage에 최대 20건·3일만 보관한다. 로그아웃하면 지운다.

export interface ChatQueueItem {
  clientRequestId: string;
  targetKind: 'group' | 'friend';
  targetId: string;
  text: string;
  createdAt: number;
  attempts: number;
  nextRetryAt: number;
  status: 'pending' | 'failed';
  lastErrorCode?: string;
}

export const CHAT_QUEUE_KEY = 'morakmorak:chat-queue:v1';
export const CHAT_QUEUE_MAX = 20;
export const CHAT_QUEUE_MAX_ATTEMPTS = 8;
const CHAT_QUEUE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export function newClientRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `cr-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

interface QueueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function loadChatQueue(
  storage: QueueStorage,
  key = CHAT_QUEUE_KEY,
  now = Date.now(),
): ChatQueueItem[] {
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatQueueItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.clientRequestId === 'string' &&
          typeof item.targetId === 'string' &&
          typeof item.text === 'string' &&
          typeof item.createdAt === 'number' &&
          now - item.createdAt < CHAT_QUEUE_TTL_MS,
      )
      .slice(-CHAT_QUEUE_MAX);
  } catch {
    return [];
  }
}

export function saveChatQueue(
  storage: QueueStorage,
  items: ChatQueueItem[],
  key = CHAT_QUEUE_KEY,
): void {
  try {
    if (items.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(items.slice(-CHAT_QUEUE_MAX)));
  } catch {
    /* 저장 실패해도 메모리 큐는 계속 동작한다 */
  }
}

export function enqueueChat(
  items: ChatQueueItem[],
  item: Omit<ChatQueueItem, 'attempts' | 'nextRetryAt' | 'status' | 'createdAt'> &
    Partial<Pick<ChatQueueItem, 'createdAt'>>,
  now = Date.now(),
): ChatQueueItem[] {
  const next: ChatQueueItem = {
    ...item,
    createdAt: item.createdAt ?? now,
    attempts: 0,
    nextRetryAt: now,
    status: 'pending',
  };
  return [...items.filter((i) => i.clientRequestId !== next.clientRequestId), next].slice(
    -CHAT_QUEUE_MAX,
  );
}

/** 재시도 간격. Retry-After가 있으면 그 값을 존중한다(1초~5분으로 제한). */
export function retryDelayMs(attempts: number, retryAfterSeconds?: number): number {
  if (retryAfterSeconds && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(5 * 60_000, Math.max(1000, Math.ceil(retryAfterSeconds * 1000)));
  }
  return Math.min(60_000, 2000 * 2 ** Math.max(0, attempts - 1));
}

export type SendClassification =
  | { kind: 'sent' }
  | { kind: 'retry'; code: string; retryAfterSeconds?: number }
  | { kind: 'failed'; code: string };

interface ErrorShape {
  code?: unknown;
  status?: unknown;
  retryAfterSeconds?: unknown;
  message?: unknown;
}

/** 전송 오류를 성공 간주/재시도/실패로 분류한다. */
export function classifySendError(error: unknown): SendClassification {
  const shape = (error ?? {}) as ErrorShape;
  const code =
    typeof shape.code === 'string'
      ? shape.code
      : typeof shape.message === 'string'
        ? shape.message
        : 'unknown';
  const status = typeof shape.status === 'number' ? shape.status : 0;
  const retryAfterSeconds =
    typeof shape.retryAfterSeconds === 'number' ? shape.retryAfterSeconds : undefined;
  if (code === 'duplicate_message') return { kind: 'sent' };
  if (status === 429 || code === 'rate_limited' || code === 'chat_rate_limited') {
    return { kind: 'retry', code, retryAfterSeconds };
  }
  if (status === 0 || status >= 500) return { kind: 'retry', code, retryAfterSeconds };
  return { kind: 'failed', code };
}

export interface FlushResult {
  items: ChatQueueItem[];
  sent: number;
  /** 이번 flush에서 새로 실패 상태가 된 건수 */
  newlyFailed: number;
}

/**
 * 보낼 때가 된 pending 항목을 순서대로 전송한다.
 * send는 성공하면 resolve, 실패하면 오류를 throw해야 한다.
 */
export async function flushChatQueue(
  items: ChatQueueItem[],
  send: (item: ChatQueueItem) => Promise<void>,
  now = Date.now(),
): Promise<FlushResult> {
  const remaining: ChatQueueItem[] = [];
  let sent = 0;
  let newlyFailed = 0;
  for (const item of items) {
    if (item.status !== 'pending' || item.nextRetryAt > now) {
      remaining.push(item);
      continue;
    }
    try {
      await send(item);
      sent += 1;
    } catch (error) {
      const classified = classifySendError(error);
      if (classified.kind === 'sent') {
        sent += 1;
        continue;
      }
      const attempts = item.attempts + 1;
      if (classified.kind === 'failed' || attempts >= CHAT_QUEUE_MAX_ATTEMPTS) {
        newlyFailed += 1;
        remaining.push({
          ...item,
          attempts,
          status: 'failed',
          lastErrorCode: classified.code,
        });
      } else {
        remaining.push({
          ...item,
          attempts,
          nextRetryAt: now + retryDelayMs(attempts, classified.retryAfterSeconds),
          lastErrorCode: classified.code,
        });
      }
    }
  }
  return { items: remaining, sent, newlyFailed };
}

/** 실패 항목을 다시 보낼 수 있게 pending으로 되돌린다. */
export function retryFailedChat(items: ChatQueueItem[], now = Date.now()): ChatQueueItem[] {
  return items.map((item) =>
    item.status === 'failed'
      ? { ...item, status: 'pending' as const, attempts: 0, nextRetryAt: now }
      : item,
  );
}
