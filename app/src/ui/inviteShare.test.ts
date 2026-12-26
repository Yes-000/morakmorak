import { describe, expect, it } from 'vitest';
import { DOWNLOAD_URL, inviteShareText } from './inviteShare';

describe('inviteShareText', () => {
  it('그룹코드·다운로드 주소·가입 단계를 모두 포함한다', () => {
    const text = inviteShareText('우리팀', 'ABCD1234EFGH');
    expect(text).toContain('우리팀');
    expect(text).toContain('ABCD1234EFGH');
    expect(text).toContain(DOWNLOAD_URL);
    expect(text).toContain('그룹코드로 가입하기');
  });
  it('iPhone이 된다고 말하지 않는다 (현재 미지원)', () => {
    expect(inviteShareText('g', 'CODE')).not.toContain('iPhone');
    expect(inviteShareText('g', 'CODE')).not.toContain('아이폰');
  });
});
