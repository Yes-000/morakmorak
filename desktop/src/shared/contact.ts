// 인앱 문의하기: 서버 수집 없이 사용자 메일 앱으로 여는 mailto 링크.
// 제목·본문에 앱 버전과 플랫폼만 자동으로 넣는다. 계정·기록·기기
// 식별자는 넣지 않으며, 본문은 보내기 전에 사용자가 지우거나 고칠
// 수 있다(데이터 안전 양식 변경이 필요 없는 이유).
// 웹(app/src/ui/contact.ts)·Android(ContactLogic.kt)와 같은 문구를 쓴다.
export const CONTACT_EMAIL = 'minminy1346@gmail.com';

/** 문의 메일 제목. 버전·플랫폼이 비면 그 항목만 뺀다. */
export function contactSubject(version: string, platform: string): string {
  const parts = [version.trim() && `v${version.trim()}`, platform.trim()].filter(Boolean);
  return parts.length ? `[UnM 문의] ${parts.join(' · ')}` : '[UnM 문의]';
}

/** 문의 메일 본문 틀. 자동 포함 정보는 버전·플랫폼뿐이다. */
export function contactBody(version: string, platform: string): string {
  return [
    '문의 내용을 적어 주세요.',
    '',
    '',
    '---',
    `앱 버전: ${version.trim() || '알 수 없음'}`,
    `플랫폼: ${platform.trim() || '알 수 없음'}`,
    '(위 두 줄은 답변에 도움이 되도록 자동으로 넣었어요. 지워도 돼요.)',
  ].join('\n');
}

export function contactMailto(version: string, platform: string): string {
  const subject = encodeURIComponent(contactSubject(version, platform));
  const body = encodeURIComponent(contactBody(version, platform));
  return `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
}

/** 데스크톱 플랫폼 표기: "데스크톱 (Windows)"처럼 표면과 OS를 함께 적는다. */
export function desktopPlatformLabel(nav: {
  userAgentData?: { platform?: string };
  platform?: string;
  userAgent?: string;
}): string {
  const raw =
    nav.userAgentData?.platform?.trim() ||
    nav.platform?.trim() ||
    osFromUserAgent(nav.userAgent ?? '');
  const os = normalizeOs(raw);
  return os ? `데스크톱 (${os})` : '데스크톱';
}

function normalizeOs(raw: string): string {
  if (/win/i.test(raw)) return 'Windows';
  if (/mac/i.test(raw)) return 'macOS';
  if (/linux/i.test(raw)) return 'Linux';
  return raw;
}

function osFromUserAgent(ua: string): string {
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS|Macintosh/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return '';
}
