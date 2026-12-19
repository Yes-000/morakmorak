import { describe, expect, it } from 'vitest';
import {
  INTERACTION_OUTBOX_CAP,
  INTERACTION_OUTBOX_KEY,
  canPinByLongPress,
  characterClickAction,
  SINGLE_CLICK_WINDOW_MS,
  characterDoubleClickAction,
  createInteractionEvent,
  enqueueInteraction,
  loadInteractionOutbox,
  parseInteractionOutbox,
  type OutboxStorage,
} from './interaction';

function memoryStorage(initial: Record<string, string> = {}): OutboxStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('상호작용 이벤트', () => {
  it('ball/grow 이벤트를 from=me 구조로 만든다', () => {
    expect(createInteractionEvent('ball', 'seoyeon', 'gesture', 1234, 'e1')).toEqual({
      id: 'e1',
      type: 'ball',
      from: 'me',
      to: 'seoyeon',
      at: 1234,
      origin: 'gesture',
    });
    const grow = createInteractionEvent('grow', 'jiho', 'gesture', 2000);
    expect(grow.type).toBe('grow');
    expect(grow.origin).toBe('gesture');
    expect(grow.id.length).toBeGreaterThan(0);
  });

  it('outbox에 순서대로 적재하고 다시 읽힌다', () => {
    const storage = memoryStorage();
    enqueueInteraction(storage, createInteractionEvent('ball', 'a', 'gesture', 1, 'e1'));
    enqueueInteraction(storage, createInteractionEvent('grow', 'b', 'gesture', 2, 'e2'));
    expect(loadInteractionOutbox(storage).map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(JSON.parse(storage.data[INTERACTION_OUTBOX_KEY])).toHaveLength(2);
  });

  it('캡을 넘으면 오래된 이벤트부터 버린다', () => {
    const storage = memoryStorage();
    for (let i = 0; i < INTERACTION_OUTBOX_CAP + 5; i += 1) {
      enqueueInteraction(
        storage,
        createInteractionEvent('ball', 'a', 'gesture', i, `e${i}`),
      );
    }
    const loaded = loadInteractionOutbox(storage);
    expect(loaded).toHaveLength(INTERACTION_OUTBOX_CAP);
    expect(loaded[0].id).toBe('e5');
    expect(loaded[loaded.length - 1].id).toBe(`e${INTERACTION_OUTBOX_CAP + 4}`);
  });

  it('같은 id는 중복 적재하지 않는다', () => {
    const storage = memoryStorage();
    const event = createInteractionEvent('ball', 'a', 'gesture', 1, 'dup');
    enqueueInteraction(storage, event);
    enqueueInteraction(storage, event);
    expect(loadInteractionOutbox(storage)).toHaveLength(1);
  });

  it('깨진 JSON·형식이 다른 항목(옛 poke/greet 포함)은 버린다', () => {
    expect(parseInteractionOutbox(null)).toEqual([]);
    expect(parseInteractionOutbox('not-json')).toEqual([]);
    expect(parseInteractionOutbox('{"id":"x"}')).toEqual([]);
    const raw = JSON.stringify([
      { id: 'old', type: 'poke', from: 'me', to: 'a', at: 1, origin: 'menu' },
      { id: 'old2', type: 'greet', from: 'me', to: 'a', at: 1, origin: 'menu' },
      { id: 'bad-at', type: 'ball', from: 'me', to: 'a', at: 'now', origin: 'menu' },
      { id: 'menu-old', type: 'ball', from: 'me', to: 'a', at: 2, origin: 'menu' },
      { id: 'ok', type: 'grow', from: 'me', to: 'a', at: 2, origin: 'gesture' },
    ]);
    expect(parseInteractionOutbox(raw).map((e) => e.id)).toEqual(['ok']);
  });

  it('저장이 실패해도 예외를 던지지 않는다', () => {
    const storage: OutboxStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const event = createInteractionEvent('ball', 'a', 'gesture', 1, 'e1');
    expect(() => enqueueInteraction(storage, event)).not.toThrow();
    expect(enqueueInteraction(storage, event)).toEqual([event]);
    expect(loadInteractionOutbox(storage)).toEqual([]);
  });
});

describe('제스처 규칙', () => {
  it('친구 단일 클릭은 공 던지기, 내 캐릭터 단일 클릭은 패널이다', () => {
    expect(characterClickAction('seoyeon')).toBe('throw-ball');
    expect(characterClickAction('me')).toBe('open-panel');
  });

  it('더블클릭 커졌다 작아지기는 내 캐릭터만, 상대는 아니다', () => {
    expect(characterDoubleClickAction('seoyeon')).toBe('none');
    expect(characterDoubleClickAction('me')).toBe('grow');
  });

  it('단일/더블 판정 창은 260ms다', () => {
    expect(SINGLE_CLICK_WINDOW_MS).toBe(260);
  });

  it('길게 눌러 고정은 내 캐릭터와 상대 모두 내 화면에서 된다', () => {
    expect(canPinByLongPress('me')).toBe(true);
    expect(canPinByLongPress('seoyeon')).toBe(true);
  });
});
