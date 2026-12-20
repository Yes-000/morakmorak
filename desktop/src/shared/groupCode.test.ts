import { describe, expect, it } from 'vitest';
import {
  formatGroupCode,
  groupErrorMessage,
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

  it('마스킹은 앞 2자·뒤 2자만 보이고 중간은 **다', () => {
    expect(maskGroupCode('ABCDEFGH1234')).toBe('AB**34');
    expect(maskGroupCode('abcd-efgh-1234')).toBe('AB**34');
    expect(maskGroupCode('AB1234YZ89AB')).toBe('AB**AB');
    expect(maskGroupCode('1234')).toBe('**');
    expect(formatGroupCode('abcdefgh1234')).toBe('ABCD-EFGH-1234');
  });

  it('오류 코드는 한국어 문구로 바꾸고 모르는 코드는 일반 문구다', () => {
    expect(groupErrorMessage('visible_limit')).toContain('최대 2개');
    expect(groupErrorMessage('group_full')).toContain('5명');
    expect(groupErrorMessage('invalid_invite')).toContain('그룹코드');
    expect(groupErrorMessage('invalid_invite')).not.toContain('만료');
    expect(groupErrorMessage('invalid_invite')).not.toContain('폐기');
    expect(groupErrorMessage('http_500')).toContain('연결을 확인');
  });
});
