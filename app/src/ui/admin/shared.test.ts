import { describe, expect, it } from 'vitest';
import { ApiError } from '../../application/api';
import {
  actionLabel, adminErrorMessage, fmtBytes, fmtNum, maskEmail, providersLabel,
} from './shared';

describe('관리자 표시 포맷', () => {
  it('이메일을 기본 마스킹한다', () => {
    expect(maskEmail('hello@example.com')).toBe('he***@example.com');
    expect(maskEmail('a@example.com')).toBe('a**@example.com');
    expect(maskEmail(null)).toBe('이메일 없음');
  });

  it('5명 미만(null) 집계는 숨김으로 표시한다', () => {
    expect(fmtNum(null)).toBe('숨김 (5명 미만)');
    expect(fmtNum(1234)).toBe('1,234');
  });

  it('용량과 로그인 수단을 사람이 읽게 바꾼다', () => {
    expect(fmtBytes(1536)).toBe('1.5 KB');
    expect(providersLabel(['kakao', 'email'])).toBe('카카오 · 이메일');
    expect(providersLabel('google')).toBe('구글');
  });

  it('재인증 오류는 다시 로그인 안내로 바꾼다', () => {
    expect(adminErrorMessage(new ApiError('reauth_required', 403)))
      .toContain('다시 로그인');
    expect(adminErrorMessage(new ApiError('not_found', 404)))
      .toContain('찾을 수 없어요');
  });

  it('조치 코드를 한글로 표시하고 모르는 코드는 그대로 둔다', () => {
    expect(actionLabel('suspend')).toBe('계정 정지');
    expect(actionLabel('unknown_action')).toBe('unknown_action');
  });
});
