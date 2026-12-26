import { describe, expect, it } from 'vitest';
import {
  CONTACT_EMAIL,
  contactBody,
  contactMailto,
  contactSubject,
  desktopPlatformLabel,
} from './contact';

describe('인앱 문의하기 mailto', () => {
  it('제목에 앱 버전과 플랫폼을 넣는다', () => {
    expect(contactSubject('0.14.30', '데스크톱 (Windows)')).toBe(
      '[UnM 문의] v0.14.30 · 데스크톱 (Windows)',
    );
    expect(contactSubject('', '')).toBe('[UnM 문의]');
  });

  it('본문 자동 포함 정보는 버전·플랫폼뿐이고 지울 수 있다고 알린다', () => {
    const body = contactBody('0.14.30', '데스크톱 (macOS)');
    expect(body).toContain('앱 버전: 0.14.30');
    expect(body).toContain('플랫폼: 데스크톱 (macOS)');
    expect(body).toContain('지워도 돼요');
  });

  it('mailto 주소와 인코딩이 맞다', () => {
    const url = new URL(contactMailto('0.14.30', '데스크톱 (Windows)'));
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe(CONTACT_EMAIL);
    expect(url.searchParams.get('subject')).toBe('[UnM 문의] v0.14.30 · 데스크톱 (Windows)');
    expect(url.searchParams.get('body')).toContain('앱 버전: 0.14.30');
  });

  it('플랫폼 표기는 OS 이름을 정규화한다', () => {
    expect(desktopPlatformLabel({ platform: 'Win32' })).toBe('데스크톱 (Windows)');
    expect(desktopPlatformLabel({ platform: 'MacIntel' })).toBe('데스크톱 (macOS)');
    expect(desktopPlatformLabel({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(
      '데스크톱 (Linux)',
    );
    expect(desktopPlatformLabel({})).toBe('데스크톱');
  });
});
