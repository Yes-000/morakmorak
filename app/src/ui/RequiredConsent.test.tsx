import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { RequiredConsent } from './RequiredConsent';
import { requiredConsent, socialStartUrl } from '../application/api';

describe('가입 필수 동의', () => {
  it('약관·처리방침 체크와 열람 링크를 따로 보여준다', () => {
    const html = renderToString(
      <RequiredConsent
        termsAgreed={false}
        privacyAgreed={false}
        onTermsChange={() => undefined}
        onPrivacyChange={() => undefined}
      />,
    );
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toContain('(필수)');
    expect(html).toContain('href="/terms.html"');
    expect(html).toContain('href="/privacy.html"');
    expect(html).toContain('이용약관');
    expect(html).toContain('개인정보처리방침');
    expect(html).not.toContain('checked=""');
  });

  it('동의 페이로드와 소셜 시작 URL에 현재 버전을 싣는다', () => {
    expect(requiredConsent(true, true)).toEqual({
      termsAgreed: true,
      privacyAgreed: true,
      termsVersion: '2026-12-21',
      privacyVersion: '2026-12-21',
    });
    const url = socialStartUrl('kakao', true);
    expect(url).toContain('consent_terms_version=2026-12-21');
    expect(url).toContain('consent_privacy_version=2026-12-21');
    expect(url).toContain('platform=web');
    expect(socialStartUrl('kakao')).not.toContain('consent_terms_version');
  });
});
