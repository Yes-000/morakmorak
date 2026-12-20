// 계정 화면: 로그인 방식 표시(user.authProvider), 프로필 카드의
// 로그아웃, 맨 아래 계정 삭제, 로그인 화면(아이디+비밀번호만)과
// 공식 소셜 버튼, 비밀번호 찾기 토큰 해석을 SSR/단위로 확인한다.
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

function renderLoggedIn(authProvider: string | null, email: string | null) {
  stubStorage({
    [TOKEN_KEY]: 'token',
    [USER_KEY]: JSON.stringify({
      id: 'me', name: '은상', email, friendCode: 'ABCD1234', authProvider,
    }),
  });
  return renderToString(<AccountSection />);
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
  ])('%s 로그인 상태면 %s가 보이고 로그아웃은 프로필에, 계정 삭제는 맨 아래에 있다', (provider, email, label) => {
    const html = renderLoggedIn(provider, email);
    expect(html).toContain(label);
    // 로그인 상태에서는 로그인/회원가입 버튼이 어디에도 없다
    expect(html).not.toContain('>회원가입<');
    // 로그아웃 버튼은 프로필 카드 안(내 데이터 내보내기보다 앞)에 하나만 있다
    expect(html.match(/>로그아웃</g)).toHaveLength(1);
    expect(html.indexOf('>로그아웃<')).toBeGreaterThan(html.indexOf('은상 님'));
    expect(html.indexOf('>로그아웃<')).toBeLessThan(html.indexOf('내 데이터 내보내기'));
    // 맨 밑 중복 로그아웃(account-bottom-actions)은 없고, 계정 삭제가 마지막이다
    expect(html).not.toContain('account-bottom-actions');
    expect(html.lastIndexOf('계정 삭제')).toBeGreaterThan(html.indexOf('내 데이터 내보내기'));
    expect(html.lastIndexOf('계정 삭제')).toBeGreaterThan(html.lastIndexOf('>로그아웃<'));
    // 계정 삭제 버튼 뒤에는 다른 버튼이 없다(맨 아래)
    expect(html.slice(html.lastIndexOf('>계정 삭제<'))).not.toContain('<button');
  });
});

describe('비로그인 계정 화면', () => {
  it('로그인 화면은 아이디(이메일)+비밀번호만 있고 닉네임 칸이 없다', () => {
    stubStorage({});
    const html = renderToString(<AccountSection />);
    expect(html).toContain('아이디(이메일)');
    expect(html).toContain('aria-label="비밀번호"');
    // 닉네임은 회원가입 때만 받는다
    expect(html).not.toContain('aria-label="닉네임"');
    expect(html).toContain('비밀번호 찾기');
    // 로그인/회원가입 버튼이 위와 맨 밑에 보인다
    expect(html.match(/>로그인</g)?.length).toBeGreaterThanOrEqual(2);
    expect(html.match(/>회원가입</g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('account-bottom-actions');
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
