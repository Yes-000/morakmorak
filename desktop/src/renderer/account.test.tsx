// 계정 화면: 모바일 웹 계정 설정과 통일한 항목·이름·순서, 로그인 방식
// 표시(user.authProvider), 프로필 행의 로그아웃, 맨 아래 계정 삭제,
// 로그인 화면(아이디 (이메일)+비밀번호만)과 공식 소셜 버튼, 비밀번호
// 찾기 토큰 해석을 SSR/단위로 확인한다.
import { afterEach, describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AccountSection, authProviderLabel, parseResetTokenInput } from './Account';
import { TOKEN_KEY, USER_KEY } from './serverApi';

const g = globalThis as Record<string, unknown>;
const origLocal = g.localStorage;

function stubStorage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  g.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

afterEach(() => {
  g.localStorage = origLocal;
});

function renderLoggedIn(
  authProvider: string | null,
  email: string | null,
  extra: Record<string, unknown> = {},
  props: Parameters<typeof AccountSection>[0] = {},
) {
  stubStorage({
    [TOKEN_KEY]: 'token',
    [USER_KEY]: JSON.stringify({
      id: 'me', name: '은상', email, friendCode: 'ABCD1234', authProvider, ...extra,
    }),
  });
  return renderToString(<AccountSection {...props} />);
}

describe('로그인 방식 표시', () => {
  it('authProvider를 한국어 문구로 바꾼다', () => {
    expect(authProviderLabel('kakao')).toBe('카카오로 로그인');
    expect(authProviderLabel('google')).toBe('Google로 로그인');
    expect(authProviderLabel('email')).toBe('이메일로 로그인');
    expect(authProviderLabel(null)).toBeNull();
    expect(authProviderLabel(undefined)).toBeNull();
  });

  it.each([
    ['kakao', null, '카카오로 로그인'],
    ['google', null, 'Google로 로그인'],
    ['email', 'me@example.com', '이메일로 로그인'],
  ])('%s 로그인 상태면 모바일 순서대로 보이고 계정 삭제가 맨 아래에 있다', (provider, email, label) => {
    const html = renderLoggedIn(provider, email);
    expect(html).toContain(label);
    // 프로필 행: "{이름} · {이메일}" (이메일이 없으면 이름만)
    if (email) expect(html).toContain(`은상 · ${email}`);
    // 로그인 상태에서는 로그인/회원가입 버튼이 어디에도 없다
    expect(html).not.toContain('>회원가입<');
    // 로그아웃 버튼은 프로필 행 안에 하나만 있다
    expect(html.match(/>로그아웃</g)).toHaveLength(1);
    expect(html.indexOf('>로그아웃<')).toBeGreaterThan(html.indexOf('은상'));
    // 모바일 순서: 로그아웃 → 개수 공유 안내 → 익명 통계 참여 →
    // 내 데이터 내보내기/기록 백업/기록 복원 → 약관 → 계정 삭제(맨 아래)
    const order = [
      '>로그아웃<',
      '개수 공유는 친구별로 직접 켠 경우에만',
      '익명 통계 참여 (모드·기능 사용 합계만, 개인 기록은 안 보내요)',
      '>내 데이터 내보내기<',
      '>기록 백업<',
      '>기록 복원<',
      '개인정보처리방침',
      '이용약관',
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(html.indexOf(order[i])).toBeGreaterThan(html.indexOf(order[i - 1]));
    }
    expect(html).toContain('https://morakmorak.pages.dev/privacy.html');
    expect(html).toContain('https://morakmorak.pages.dev/terms.html');
    // 맨 밑 중복 로그인/회원가입(account-bottom-actions)은 없고, 계정 삭제가 마지막이다
    expect(html).not.toContain('account-bottom-actions');
    expect(html.lastIndexOf('계정 삭제')).toBeGreaterThan(html.indexOf('이용약관'));
    // 계정 삭제 버튼 뒤에는 다른 버튼이 없다(맨 아래)
    expect(html.slice(html.lastIndexOf('>계정 삭제<'))).not.toContain('<button');
    // backupCode/onRestore props가 없으면 기록 백업/복원은 비활성이다
    expect(html).toContain('disabled');
  });

  it('미인증 이메일 계정만 이메일 인증/복구 코드 재발급이 보인다', () => {
    const unverified = renderLoggedIn('email', 'me@example.com');
    expect(unverified).toContain('>이메일 인증 메일 보내기<');
    expect(unverified).toContain('>복구 코드 재발급<');
    // 순서: 기록 복원 → 이메일 인증 메일 보내기 → 복구 코드 재발급 → 약관
    expect(unverified.indexOf('>이메일 인증 메일 보내기<'))
      .toBeGreaterThan(unverified.indexOf('>기록 복원<'));
    expect(unverified.indexOf('>복구 코드 재발급<'))
      .toBeGreaterThan(unverified.indexOf('>이메일 인증 메일 보내기<'));
    expect(unverified.indexOf('개인정보처리방침'))
      .toBeGreaterThan(unverified.indexOf('>복구 코드 재발급<'));

    const verified = renderLoggedIn('email', 'me@example.com', { emailVerified: true });
    expect(verified).not.toContain('이메일 인증 메일 보내기');
    expect(verified).toContain('>복구 코드 재발급<');

    const social = renderLoggedIn('kakao', null);
    expect(social).not.toContain('이메일 인증 메일 보내기');
    expect(social).not.toContain('복구 코드 재발급');
  });

  it('backupCode/onRestore props가 있으면 기록 백업/복원이 활성이다', () => {
    const html = renderLoggedIn('email', 'me@example.com', { emailVerified: true }, {
      backupCode: 'code',
      onRestore: () => true,
    });
    expect(html).toContain('>기록 백업<');
    expect(html).toContain('>기록 복원<');
    expect(html).not.toContain('disabled');
  });
});

describe('비로그인 계정 화면', () => {
  it('모바일 순서: 안내 → 탭 → 아이디 (이메일)/비밀번호 → 필수 동의 → 소셜 → 비밀번호 찾기 → 약관 → 계정 카드', () => {
    stubStorage({});
    const html = renderToString(<AccountSection />);
    expect(html).toContain('로그인 없이도 쓸 수 있어요. 실제 친구와 주고받을 때만 필요해요.');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('placeholder="아이디 (이메일)"');
    expect(html).toContain('placeholder="비밀번호 (8자 이상)"');
    expect(html).not.toContain('아이디(이메일)');
    // 닉네임은 회원가입 때만 받는다
    expect(html).not.toContain('aria-label="닉네임"');
    const order = [
      '로그인 없이도 쓸 수 있어요',
      'role="tablist"',
      'placeholder="아이디 (이메일)"',
      'placeholder="비밀번호 (8자 이상)"',
      '신규 가입 시 필수 동의예요',
      '카카오 로그인',
      'Google 계정으로 로그인',
      '>비밀번호 찾기<',
      'account-bottom-actions',
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(html.indexOf(order[i])).toBeGreaterThan(html.indexOf(order[i - 1]));
    }
    // 필수 동의 체크 2개(약관/처리방침)와 열람 링크가 가입·소셜보다 앞에 있다
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toContain('(필수)');
    expect(html.indexOf('이용약관')).toBeLessThan(html.indexOf('카카오 로그인'));
    expect(html.indexOf('개인정보처리방침')).toBeLessThan(html.indexOf('카카오 로그인'));
    // 맨 아래 약관 링크도 그대로 있다
    expect(html.lastIndexOf('개인정보처리방침'))
      .toBeGreaterThan(html.indexOf('>비밀번호 찾기<'));
    expect(html).toContain('https://morakmorak.pages.dev/privacy.html');
    expect(html).toContain('https://morakmorak.pages.dev/terms.html');
    // 맨 아래 "계정" 카드에 로그인/회원가입 버튼이 있다
    expect(html).toContain('<strong>계정</strong>');
    expect(html.match(/>로그인</g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.match(/>회원가입</g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.lastIndexOf('회원가입')).toBeGreaterThan(
      html.indexOf('account-bottom-actions'),
    );
    expect(html).not.toContain('>로그아웃<');
    expect(html).not.toContain('계정 삭제');
  });

  it('카카오/Google 버튼은 공식 문구와 브랜드 SVG로 보인다(이모지 없음)', () => {
    stubStorage({});
    const html = renderToString(<AccountSection />);
    expect(html).toContain('social-login-kakao');
    expect(html).toContain('카카오 로그인');
    expect(html).toContain('social-login-google');
    expect(html).toContain('Google 계정으로 로그인');
    // 브랜드 심볼은 SVG로 그린다
    expect(html).toContain('<svg');
  });
});

describe('비밀번호 찾기 토큰 해석', () => {
  it('메일 링크 전체를 붙여넣어도 토큰만 뽑는다', () => {
    expect(parseResetTokenInput('https://morakmorak.pages.dev/?reset_token=abc123'))
      .toBe('abc123');
    expect(parseResetTokenInput('reset_token=abc%20123&x=1')).toBe('abc 123');
  });

  it('토큰만 붙여넣으면 그대로, 빈 값은 빈 문자열이다', () => {
    expect(parseResetTokenInput('  abc123  ')).toBe('abc123');
    expect(parseResetTokenInput('')).toBe('');
    expect(parseResetTokenInput('https://morakmorak.pages.dev/')).toBe('');
  });
});
