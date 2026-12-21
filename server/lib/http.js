// 세션 쿠키와 JSON 응답/보안 헤더 유틸. worker.js에서 분리(동작 변경 없음).
import { SESSION_COOKIE, SESSION_TTL_MS, ALLOWED_ORIGINS } from './config.js';

// origin 인자는 문자열이거나 { value, allowed:Set } 컨텍스트다.
// worker가 env(ALLOW_LOCALHOST_ORIGINS 등)로 만든 허용 집합을 컨텍스트로
// 넘기면 localhost는 env 허용 시에만 CORS가 열린다. 문자열만 오면 운영
// 기본 집합(ALLOWED_ORIGINS, localhost 없음)으로 판정한다.
export function originValue(origin) {
  return typeof origin === 'string' ? origin : (origin?.value ?? null);
}
export function isAllowedOrigin(origin) {
  const value = originValue(origin);
  if (!value) return false;
  const allowed = (origin && typeof origin === 'object' && origin.allowed) || ALLOWED_ORIGINS;
  return allowed.has(value);
}

// ---------- 웹 세션 쿠키 ----------
export function sessionCookieHeader(token) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; ` +
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}
export function clearSessionCookieHeader() {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
function cookieToken(request) {
  const raw = request.headers.get('Cookie') ?? '';
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) {
      const value = rest.join('=').trim();
      return value.length >= 20 && value.length <= 200 ? value : null;
    }
  }
  return null;
}
// 쿠키 인증은 커스텀 헤더나 허용 Origin이 있을 때만 인정한다(CSRF 방지).
// Bearer는 헤더 자체가 교차 사이트 폼으로 붙일 수 없어 그대로 인정한다.
export function requestToken(request, origin) {
  const header = request.headers.get('Authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token.length >= 20 && token.length <= 200 ? token : null;
  }
  if (request.headers.get('X-UnM-Client') || isAllowedOrigin(origin)) {
    return cookieToken(request);
  }
  return null;
}
function wantsSessionCookie(request) {
  return request.headers.get('X-Session-Cookie') === '1';
}
// 로그인 응답: 쿠키를 원하는 웹 클라이언트에게는 토큰 원문을 본문에 싣지
// 않는다(JS가 읽을 수 있는 곳에 토큰이 남지 않게). 앱/데스크톱은 기존대로.
export function sessionResponse(status, token, user, origin, request, extra = {}) {
  if (wantsSessionCookie(request)) {
    return json(status, { user, ...extra }, origin,
      { 'Set-Cookie': sessionCookieHeader(token) });
  }
  return json(status, { token, user, ...extra }, origin);
}

export function securityHeaders(origin) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  };
  if (isAllowedOrigin(origin)) {
    h['Access-Control-Allow-Origin'] = originValue(origin);
    h['Vary'] = 'Origin';
  }
  return h;
}
export function json(status, body, origin, extraHeaders) {
  const headers = securityHeaders(origin);
  if (extraHeaders) Object.assign(headers, extraHeaders);
  return new Response(JSON.stringify(body), { status, headers });
}
export function fail(status, code, origin) {
  // 내부 정보 없는 고정 오류 코드만 반환
  return json(status, { error: code }, origin);
}
// 429는 재시도 안내를 함께 준다: Retry-After 헤더 + 본문 retryAfterSeconds/
// message. 클라이언트는 이 값으로 카운트다운/안내를 띄우면 된다.
export function fail429(origin, code, retryAfterSeconds, message) {
  // 정확한 재시도 시각을 모르는 하루 상한 등은 retryAfterSeconds=null로
  // 안내 문구만 준다(틀린 카운트다운을 주지 않는다).
  if (!retryAfterSeconds) {
    return json(429, {
      error: code,
      message: message ?? '요청이 너무 많아요. 잠시 뒤에 다시 시도해 주세요.',
    }, origin);
  }
  const retry = Math.max(1, Math.ceil(retryAfterSeconds));
  return json(429, {
    error: code,
    retryAfterSeconds: retry,
    message: message ?? `요청이 너무 많아요. ${retry}초 뒤에 다시 시도해 주세요.`,
  }, origin, { 'Retry-After': String(retry) });
}
