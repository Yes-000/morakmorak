import { describe, expect, it } from 'vitest';
import {
  classifySendError,
  enqueueChat,
  flushChatQueue,
  loadChatQueue,
  retryDelayMs,
  retryFailedChat,
  saveChatQueue,
  type ChatQueueItem,
} from './chatQueue';

const base = (over: Partial<ChatQueueItem> = {}): ChatQueueItem => ({
  clientRequestId: 'cr-1',
  targetKind: 'group',
  targetId: 'g1',
  text: '안녕',
  createdAt: 1000,
  attempts: 0,
  nextRetryAt: 1000,
  status: 'pending',
  ...over,
});

describe('chatQueue', () => {
  it('enqueue는 같은 clientRequestId를 중복으로 쌓지 않는다', () => {
    const items = enqueueChat([base()], {
      clientRequestId: 'cr-1', targetKind: 'group', targetId: 'g1', text: '안녕',
    }, 2000);
    expect(items).toHaveLength(1);
    expect(items[0].createdAt).toBe(2000);
  });

  it('429는 Retry-After를 존중한다', () => {
    expect(retryDelayMs(1, 7)).toBe(7000);
    expect(retryDelayMs(1, 9999)).toBe(5 * 60_000);
    expect(classifySendError({ code: 'rate_limited', status: 429, retryAfterSeconds: 3 }))
      .toEqual({ kind: 'retry', code: 'rate_limited', retryAfterSeconds: 3 });
  });

  it('duplicate_message는 도착한 것으로 본다', () => {
    expect(classifySendError({ code: 'duplicate_message', status: 429 })).toEqual({ kind: 'sent' });
  });

  it('4xx는 실패로 남고 네트워크 오류는 백오프 재시도한다', async () => {
    const failed = await flushChatQueue([base()], async () => {
      throw { code: 'blocked', status: 403 };
    }, 1000);
    expect(failed.items[0].status).toBe('failed');
    expect(failed.newlyFailed).toBe(1);

    const retried = await flushChatQueue([base()], async () => {
      throw new TypeError('fetch failed');
    }, 1000);
    expect(retried.items[0].status).toBe('pending');
    expect(retried.items[0].nextRetryAt).toBe(1000 + 2000);
  });

  it('성공하면 큐에서 빠지고, 아직 때가 아니면 보내지 않는다', async () => {
    let calls = 0;
    const done = await flushChatQueue([base()], async () => { calls += 1; }, 1000);
    expect(done.items).toHaveLength(0);
    expect(done.sent).toBe(1);
    const early = await flushChatQueue([base({ nextRetryAt: 5000 })], async () => { calls += 1; }, 1000);
    expect(early.items).toHaveLength(1);
    expect(calls).toBe(1);
  });

  it('저장·복원과 실패 재시도 전환', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    saveChatQueue(storage, [base({ status: 'failed', attempts: 8 })]);
    const loaded = loadChatQueue(storage, undefined, 2000);
    expect(loaded).toHaveLength(1);
    const retried = retryFailedChat(loaded, 3000);
    expect(retried[0]).toMatchObject({ status: 'pending', attempts: 0, nextRetryAt: 3000 });
    // 3일 지난 항목은 버린다
    expect(loadChatQueue(storage, undefined, 1000 + 4 * 24 * 3600 * 1000)).toHaveLength(0);
  });
});
