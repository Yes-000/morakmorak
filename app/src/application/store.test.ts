import { describe, expect, it } from 'vitest';
import { initialState, recordPlus } from '../domain/model';
import {
  STATE_KEY,
  parseStoredState,
  serializeState,
  shouldApplyStorageEvent,
} from './store';

describe('멀티탭 storage 동기화 판정', () => {
  const base = { key: STATE_KEY, newValue: '{"a":1}', lastSerialized: null, demo: false };

  it('다른 탭의 새 값은 적용한다', () => {
    expect(shouldApplyStorageEvent(base)).toBe(true);
    expect(shouldApplyStorageEvent({ ...base, lastSerialized: '{"a":0}' })).toBe(true);
  });

  it('내가 방금 저장/적용한 값의 메아리는 적용하지 않는다(핑퐁 방지)', () => {
    expect(shouldApplyStorageEvent({ ...base, lastSerialized: '{"a":1}' })).toBe(false);
  });

  it('다른 키·빈 값·데모 모드는 적용하지 않는다', () => {
    expect(shouldApplyStorageEvent({ ...base, key: 'morakmorak:prefs:v1' })).toBe(false);
    expect(shouldApplyStorageEvent({ ...base, key: null })).toBe(false);
    expect(shouldApplyStorageEvent({ ...base, newValue: null })).toBe(false);
    expect(shouldApplyStorageEvent({ ...base, demo: true })).toBe(false);
  });

  it('저장 문자열 왕복과 깨진 값 처리', () => {
    const s = recordPlus(initialState(), new Date('2026-12-18T09:00:00').getTime());
    const parsed = parseStoredState(serializeState(s));
    expect(parsed?.days['2026-12-18'].times).toHaveLength(1);
    expect(parseStoredState(null)).toBeNull();
    expect(parseStoredState('깨짐')).toBeNull();
    expect(parseStoredState('42')).toBeNull();
  });
});
