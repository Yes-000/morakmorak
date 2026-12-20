import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INTERACTION_OUTBOX_CAP,
  INTERACTION_OUTBOX_KEY,
  createInteractionEvent,
  enqueueInteraction,
  loadInteractionOutbox,
  recordInteraction,
} from './interaction';

describe('상호작용 이벤트 생성', () => {
  it('ball/grow 이벤트에 from=me와 ISO 시각이 붙는다', () => {
    const at = new Date('2026-12-19T03:37:00.000Z');
    const ball = createInteractionEvent({
      type: 'ball',
      to: 'resident-서연',
      origin: 'gesture',
      at,
      id: 'evt-1',
    });
    expect(ball).toEqual({
      id: 'evt-1',
      type: 'ball',
      from: 'me',
      to: 'resident-서연',
      at: '2026-12-19T03:37:00.000Z',
      origin: 'gesture',
    });

    const grow = createInteractionEvent({ type: 'grow', to: 'resident-서연', origin: 'menu' });
    expect(grow.from).toBe('me');
    expect(grow.id).toBeTruthy();
    expect(Number.isNaN(Date.parse(grow.at))).toBe(false);
  });

  it('id를 주지 않으면 매번 다른 id가 생긴다', () => {
    const a = createInteractionEvent({ type: 'ball', to: 'resident-서연', origin: 'gesture' });
    const b = createInteractionEvent({ type: 'ball', to: 'resident-서연', origin: 'gesture' });
    expect(a.id).not.toBe(b.id);
  });
});

describe('로컬 outbox (morakmorak:interaction-outbox:v1)', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('recordInteraction이 생성과 적재를 함께 하고 순서대로 읽힌다', () => {
    recordInteraction({ type: 'ball', to: 'resident-서연', origin: 'gesture', id: 'a' });
    recordInteraction({ type: 'grow', to: 'resident-지호', origin: 'menu', id: 'b' });

    const outbox = loadInteractionOutbox();
    expect(outbox.map((e) => e.id)).toEqual(['a', 'b']);
    expect(outbox[0]).toMatchObject({ type: 'ball', from: 'me', origin: 'gesture' });
    expect(outbox[1]).toMatchObject({ type: 'grow', origin: 'menu' });
  });

  it('상한을 넘으면 오래된 것부터 버린다', () => {
    for (let i = 0; i < INTERACTION_OUTBOX_CAP + 5; i += 1) {
      enqueueInteraction(
        createInteractionEvent({
          type: 'ball',
          to: 'resident-서연',
          origin: 'gesture',
          id: `evt-${i}`,
        }),
      );
    }
    const outbox = loadInteractionOutbox();
    expect(outbox).toHaveLength(INTERACTION_OUTBOX_CAP);
    expect(outbox[0].id).toBe('evt-5');
    expect(outbox[outbox.length - 1].id).toBe(`evt-${INTERACTION_OUTBOX_CAP + 4}`);
  });

  it('깨진 저장값이나 규격 밖 항목은 버리고 읽는다', () => {
    store.set(INTERACTION_OUTBOX_KEY, 'not-json');
    expect(loadInteractionOutbox()).toEqual([]);

    store.set(
      INTERACTION_OUTBOX_KEY,
      JSON.stringify([
        { id: 'x', type: 'poke', from: 'me', to: 'resident-서연', at: '2026-12-19T00:00:00.000Z', origin: 'gesture' },
        createInteractionEvent({ type: 'grow', to: 'resident-서연', origin: 'menu', id: 'ok' }),
      ]),
    );
    expect(loadInteractionOutbox().map((e) => e.id)).toEqual(['ok']);
  });
});
