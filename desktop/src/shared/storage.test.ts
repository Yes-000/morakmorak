import { describe, expect, it } from 'vitest';
import { saveWithFallbacks } from './storage';

describe('localStorage 저장 안전장치', () => {
  it('첫 저장이 성공하면 축소본을 시도하지 않는다', () => {
    const saved: [string, string][] = [];
    const storage = { setItem: (k: string, v: string) => void saved.push([k, v]) };
    expect(saveWithFallbacks(storage, 'k', ['full', 'small'])).toBe(true);
    expect(saved).toEqual([['k', 'full']]);
  });

  it('용량 초과면 사진 제외 축소본으로 재시도한다', () => {
    const saved: string[] = [];
    const storage = {
      setItem: (_k: string, v: string) => {
        if (v.length > 10) throw new Error('QuotaExceededError');
        saved.push(v);
      },
    };
    expect(saveWithFallbacks(storage, 'k', ['x'.repeat(100), 'small'])).toBe(true);
    expect(saved).toEqual(['small']);
  });

  it('전부 실패해도 예외를 던지지 않고 false를 돌려준다', () => {
    const storage = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(saveWithFallbacks(storage, 'k', ['a', 'b'])).toBe(false);
  });
});
