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

  it('마스킹은 앞 2자·뒤 2자만 보이고 구분자는 유지한다(모바일과 동일)', () => {
    expect(maskGroupCode('ABCD-EFGH-JKLM')).toBe('AB**-****-**LM');
    expect(maskGroupCode('ABCDEFGH1234')).toBe('AB********34');
    expect(maskGroupCode('abcd-efgh-1234')).toBe('ab**-****-**34');
    expect(maskGroupCode('')).toBe('**-****-**');
    expect(maskGroupCode('  ')).toBe('**-****-**');
    expect(formatGroupCode('abcdefgh1234')).toBe('ABCD-EFGH-1234');
    // 화면 표시는 formatGroupCode로 구분자를 만든 뒤 마스킹한다
    expect(maskGroupCode(formatGroupCode('ab34cd56yz78'))).toBe('AB**-****-**78');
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
