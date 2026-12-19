import { describe, expect, it } from 'vitest';
import {
  formatGroupCode,
  groupErrorMessage,
  inviteExpiryLabel,
  isGroupCodeFormat,
  maskGroupCode,
  normalizeGroupCode,
} from './groupCode';

describe('그룹코드 표시·검증', () => {
  it('공백·하이픈을 빼고 대문자로 정규화한다', () => {
    expect(normalizeGroupCode('abcd-efgh 1234')).toBe('ABCDEFGH1234');
    expect(isGroupCodeFormat('abcd-efgh-1234')).toBe(true);
    expect(isGroupCodeFormat('짧아요')).toBe(false);
    expect(isGroupCodeFormat('ABCDEFGH12345')).toBe(false);
  });

  it('마스킹은 뒤 4자만 보여준다', () => {
    expect(maskGroupCode('ABCDEFGH1234')).toBe('••••-••••-1234');
    expect(maskGroupCode('abcd-efgh-1234')).toBe('••••-••••-1234');
    expect(maskGroupCode('1234')).toBe('••••');
    expect(formatGroupCode('abcdefgh1234')).toBe('ABCD-EFGH-1234');
  });

  it('만료 표시는 남은 기간을 사람이 읽게 만든다', () => {
    const now = 1_700_000_000_000;
    expect(inviteExpiryLabel(null, now)).toBeNull();
    expect(inviteExpiryLabel(now - 1, now)).toBe('만료됨');
    expect(inviteExpiryLabel(now + 30 * 60_000, now)).toBe('30분 뒤 만료');
    expect(inviteExpiryLabel(now + 5 * 3_600_000, now)).toBe('5시간 뒤 만료');
    expect(inviteExpiryLabel(now + 30 * 3_600_000, now)).toBe('내일 만료');
    expect(inviteExpiryLabel(now + 6 * 86_400_000, now)).toBe('6일 뒤 만료');
  });

  it('오류 코드는 한국어 문구로 바꾸고 모르는 코드는 일반 문구다', () => {
    expect(groupErrorMessage('visible_limit')).toContain('최대 2개');
    expect(groupErrorMessage('group_full')).toContain('5명');
    expect(groupErrorMessage('invalid_invite')).toContain('그룹코드');
    expect(groupErrorMessage('http_500')).toContain('연결을 확인');
  });
});
