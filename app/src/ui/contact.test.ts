import { describe, expect, it } from 'vitest';
import {
  CONTACT_EMAIL,
  contactBody,
  contactMailto,
  contactSubject,
  webPlatformLabel,
} from './contact';

describe('인앱 문의하기 mailto', () => {
  it('제목에 앱 버전과 플랫폼을 넣는다', () => {
    expect(contactSubject('0.14.30', '웹 (macOS)')).toBe('[UnM 문의] v0.14.30 · 웹 (macOS)');
    expect(contactSubject('', '')).toBe('[UnM 문의]');
  });

  it('본문 자동 포함 정보는 버전·플랫폼뿐이고 지울 수 있다고 알린다', () => {
    const body = contactBody('0.14.30', '웹 (Windows)');
    expect(body).toContain('앱 버전: 0.14.30');
    expect(body).toContain('플랫폼: 웹 (Windows)');
    expect(body).toContain('지워도 돼요');
  });

  it('mailto 주소와 인코딩이 맞다', () => {
    const url = new URL(contactMailto('0.14.30', '웹 (Android)'));
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe(CONTACT_EMAIL);
    expect(url.searchParams.get('subject')).toBe('[UnM 문의] v0.14.30 · 웹 (Android)');
    expect(url.searchParams.get('body')).toContain('앱 버전: 0.14.30');
  });

  it('플랫폼 표기는 userAgentData → platform → UA 순으로 찾는다', () => {
    expect(webPlatformLabel({ userAgentData: { platform: 'Windows' } })).toBe('웹 (Windows)');
    expect(webPlatformLabel({ platform: 'iPhone' })).toBe('웹 (iPhone)');
    expect(webPlatformLabel({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(
      '웹 (Android)',
    );
    expect(webPlatformLabel({})).toBe('웹');
  });
});
