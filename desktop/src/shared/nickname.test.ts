import { describe, expect, it } from 'vitest';
import { checkNickname } from './nickname';

describe('닉네임 검증', () => {
  it('앞뒤 공백을 다듬고 연속 공백을 하나로 줄인다', () => {
    expect(checkNickname('  은상  옆자리 ')).toEqual({ ok: true, value: '은상 옆자리' });
  });

  it('빈 닉네임은 막는다', () => {
    expect(checkNickname('   ').ok).toBe(false);
  });

  it('20자를 넘으면 막는다', () => {
    expect(checkNickname('가'.repeat(20)).ok).toBe(true);
    expect(checkNickname('가'.repeat(21)).ok).toBe(false);
  });
});
