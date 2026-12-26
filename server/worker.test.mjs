// 서버 보안 테스트. 실행: node --test server/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { handle } from './worker.js';

function makeEnv(extra = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(sql) {
      let params = [];
      return {
        bind(...p) { params = p; return this; },
        async first() { return sqlite.prepare(sql).get(...params) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...params) }; },
        async run() {
          const r = sqlite.prepare(sql).run(...params);
          return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
        },
      };
    },
  };
  return { DB, PEPPER: 'test-pepper-0123456789abcdef', _sqlite: sqlite, ...extra };
}

let ipCounter = 0;
function req(path, { method = 'GET', body, token, ip, origin, headers: extra, rawBody } = {}) {
  ip = ip ?? `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;
  const headers = { 'CF-Connecting-IP': ip, ...(extra ?? {}) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (origin) headers['Origin'] = origin;
  return new Request('https://api.example' + path, {
    method, headers,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
}
// 첨부 업로드 계약: raw body + X-File-Name(encodeURIComponent)/X-Mime-Type/대상 헤더
async function upload(env, user, { name, mime, bytes, groupId, recipientId }) {
  const headers = { 'X-File-Name': encodeURIComponent(name), 'X-Mime-Type': mime };
  if (groupId) headers['X-Group-Id'] = groupId;
  if (recipientId) headers['X-Recipient-Id'] = recipientId;
  const res = await handle(req('/attachments', {
    method: 'POST', token: user.token, headers, rawBody: bytes,
  }), env);
  return { res, json: await res.clone().json().catch(() => null) };
}
// 꼬리 구조까지 갖춘 최소 유효 파일들 (서버가 IEND/EOI/트레일러/RIFF 크기/%%EOF 검증)
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // 시그니처
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR 길이+타입
  0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 0x90, 0x77, 0x53, 0xde, // IHDR 데이터+CRC
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82, // IEND
]);
const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 1, 2, // SOI + APP0 세그먼트
  0xff, 0xda, 0x00, 0x04, 1, 2, 0x11, 0xff, 0x00, 0x22, // SOS + 엔트로피(FF00 이스케이프)
  0xff, 0xd9, // EOI
]);
const GIF_BYTES = new Uint8Array([...new TextEncoder().encode('GIF89a'),
  1, 0, 1, 0, 0, 0, 0, 0x3b]); // 헤더 + 화면 기술자 + 트레일러
const WEBP_BYTES = new Uint8Array([...new TextEncoder().encode('RIFF'), 16, 0, 0, 0,
  ...new TextEncoder().encode('WEBP'), ...new TextEncoder().encode('VP8 '),
  4, 0, 0, 0, 1, 2, 3, 4]);
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n본문\n%%EOF');
const TXT_BYTES = new TextEncoder().encode('안녕하세요 메모입니다\n둘째 줄');
// 영상 최소 유효 파일: 서버가 컨테이너 구조(BMFF 박스/EBML 요소)를 끝까지 걷는다
const ascii = (s) => [...new TextEncoder().encode(s)];
const bmffBox = (type, payload) => {
  const size = 8 + payload.length;
  return [(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff,
    ...ascii(type), ...payload];
};
const MP4_BYTES = new Uint8Array([
  ...bmffBox('ftyp', [...ascii('isom'), 0, 0, 2, 0, ...ascii('isomiso2avc1mp41')]),
  ...bmffBox('free', []),
  ...bmffBox('mdat', [1, 2, 3, 4]),
  ...bmffBox('moov', [0, 0, 0, 0, 0, 0, 0, 0]),
]);
const MOV_BYTES = new Uint8Array([
  ...bmffBox('ftyp', [...ascii('qt  '), 0, 0, 0, 0, ...ascii('qt  ')]),
  ...bmffBox('mdat', [1, 2, 3, 4]),
  ...bmffBox('moov', [0, 0, 0, 0, 0, 0, 0, 0]),
]);
const ebmlEl = (id, payload) => [...id, 0x80 | payload.length, ...payload]; // payload 127 미만 전용
const webmHead = (docType) => ebmlEl([0x1a, 0x45, 0xdf, 0xa3], [
  ...ebmlEl([0x42, 0x86], [1]), // EBMLVersion
  ...ebmlEl([0x42, 0x82], ascii(docType)), // DocType
  ...ebmlEl([0x42, 0x87], [2]), // DocTypeVersion
  ...ebmlEl([0x42, 0x85], [2]), // DocTypeReadVersion
]);
const WEBM_INFO = ebmlEl([0x15, 0x49, 0xa9, 0x66], [1, 2, 3, 4]);
const WEBM_TRACKS = ebmlEl([0x16, 0x54, 0xae, 0x6b], [1, 2, 3, 4]);
// MediaRecorder 방식: Segment/Cluster 크기 unknown
const WEBM_BYTES = new Uint8Array([
  ...webmHead('webm'),
  0x18, 0x53, 0x80, 0x67, 0xff, // Segment, unknown 크기
  ...WEBM_INFO, ...WEBM_TRACKS,
  0x1f, 0x43, 0xb6, 0x75, 0xff, // Cluster, unknown 크기
  ...ebmlEl([0xe7], [0]), // Timestamp
  ...ebmlEl([0xa3], [1, 2, 3, 4]), // SimpleBlock
]);
// ffmpeg 방식: Segment/Cluster 크기 명시
const WEBM_SIZED_BYTES = new Uint8Array([
  ...webmHead('webm'),
  ...ebmlEl([0x18, 0x53, 0x80, 0x67], [
    ...WEBM_INFO, ...WEBM_TRACKS,
    ...ebmlEl([0x1f, 0x43, 0xb6, 0x75], [...ebmlEl([0xe7], [0])]),
  ]),
]);
const MATROSKA_BYTES = new Uint8Array([...webmHead('matroska'), ...WEBM_BYTES.slice(webmHead('webm').length)]);
const CONSENT = {
  termsAgreed: true, privacyAgreed: true,
  termsVersion: '2026-12-21', privacyVersion: '2026-12-22',
};
const CONSENT_QUERY =
  'consent_terms_version=2026-12-21&consent_privacy_version=2026-12-22&platform=web';
async function register(env, email, name = '테스터', ip) {
  const res = await handle(req('/auth/register', {
    method: 'POST', ip, headers: { 'X-Platform': 'web' },
    body: { email, password: 'password-1234', name, consent: CONSENT },
  }), env);
  return { res, json: await res.json() };
}
async function befriend(env, a, b) {
  await handle(req('/friends/request', { method: 'POST', token: a.token, body: { code: b.user.friendCode } }), env);
  const res = await handle(req(`/friends/${a.user.id}/accept`, { method: 'POST', token: b.token, body: {} }), env);
  assert.equal(res.status, 200);
}

test('회원가입→로그인→내 정보, 비밀번호는 해시로만 저장', async () => {
  const env = makeEnv();
  const { res, json } = await register(env, 'a@example.com');
  assert.equal(res.status, 201);
  assert.ok(json.token.length >= 32);
  const row = env._sqlite.prepare('SELECT pw_hash FROM users').get();
  assert.match(row.pw_hash, /^pbkdf2-sha256\$v2\$100000\$/);
  assert.ok(!row.pw_hash.includes('password-1234'));
  const session = env._sqlite.prepare('SELECT token_hash, provider FROM sessions').get();
  assert.notEqual(session.token_hash, json.token); // 원문 토큰 미저장
  assert.equal(session.provider, 'email');
  assert.equal(json.user.authProvider, 'email');
  const me = await handle(req('/me', { token: json.token }), env);
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.authProvider, 'email');
  const login = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'a@example.com', password: 'password-1234' },
  }), env);
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.authProvider, 'email');
});

test('가입 필수 동의: 체크·현재 버전 없으면 가입 불가, 동의 기록 저장', async () => {
  const env = makeEnv();
  const base = { email: 'consent@example.com', password: 'password-1234', name: '동의' };
  for (const consent of [
    undefined,
    { ...CONSENT, termsAgreed: false },
    { ...CONSENT, privacyAgreed: false },
    { ...CONSENT, termsVersion: '2020-01-01' },
    { ...CONSENT, privacyVersion: '2020-01-01' },
  ]) {
    const res = await handle(req('/auth/register', {
      method: 'POST', body: { ...base, consent },
    }), env);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'signup_consent_required');
  }
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users').get().c, 0);
  const before = Date.now();
  const { res, json } = await register(env, 'consent@example.com', '동의');
  assert.equal(res.status, 201);
  const row = env._sqlite.prepare('SELECT * FROM user_consents').get();
  assert.equal(row.user_id, json.user.id);
  assert.equal(row.terms_version, '2026-12-21');
  assert.equal(row.privacy_version, '2026-12-22');
  assert.ok(row.agreed_at >= before && row.agreed_at <= Date.now());
  assert.equal(row.signup_source, 'email');
  assert.equal(row.signup_platform, 'web');
  // 선택 동의(통계)는 필수 동의와 분리돼 기본 꺼짐 그대로다.
  assert.equal(env._sqlite.prepare('SELECT stats_consent FROM users').get().stats_consent, 0);
  const exported = await (await handle(req('/me/export', { token: json.token }), env)).json();
  assert.equal(exported.consents.length, 1);
  assert.equal(exported.consents[0].signup_source, 'email');
});

test('소셜 가입 필수 동의: 신규는 체크 필요·기록, 기존 로그인은 소급 강제 없음', async () => {
  const env = makeEnv({ KAKAO_REST_API_KEY: 'rest-key' });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('kauth.kakao.com/oauth/token')) {
      return Response.json({ access_token: 'kakao-access' });
    }
    return Response.json({ id: 987654, kakao_account: { profile: { nickname: '소셜동의' } } });
  };
  const runCallback = async (query) => {
    const start = await handle(req(`/auth/oauth/kakao/start${query}`), env);
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('Location')).searchParams.get('state');
    return handle(req(`/auth/oauth/kakao/callback?code=auth-code&state=${state}`), env);
  };
  try {
    // 체크 없이(구버전 클라이언트) 최초 가입 시도: 계정을 만들지 않는다.
    let cb = await runCallback('');
    assert.equal(cb.status, 302);
    assert.ok(cb.headers.get('Location').includes('login_error=signup_consent_required'));
    assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users').get().c, 0);
    // 체크하고 가입: 버전·일시·경로가 기록된다.
    cb = await runCallback(`?${CONSENT_QUERY.replace('platform=web', 'platform=android')}`);
    assert.equal(cb.status, 302);
    assert.ok(cb.headers.get('Location').includes('code='));
    const row = env._sqlite.prepare('SELECT * FROM user_consents').get();
    assert.equal(row.terms_version, '2026-12-21');
    assert.equal(row.privacy_version, '2026-12-22');
    assert.ok(row.agreed_at > 0);
    assert.equal(row.signup_source, 'kakao');
    assert.equal(row.signup_platform, 'android');
    // 기존 계정 재로그인은 동의 파라미터가 없어도 되고 기록이 늘지 않는다.
    cb = await runCallback('');
    assert.equal(cb.status, 302);
    assert.ok(cb.headers.get('Location').includes('code='));
    assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM user_consents').get().c, 1);
    assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users').get().c, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('인증 없는 API 접근 차단', async () => {
  const env = makeEnv();
  for (const [method, path] of [['GET', '/me'], ['GET', '/friends'], ['GET', '/events'],
    ['PUT', '/counts'], ['POST', '/events'], ['GET', '/me/export'], ['DELETE', '/me']]) {
    const res = await handle(req(path, { method, body: method === 'GET' ? undefined : {} }), env);
    assert.equal(res.status, 401, path);
  }
  const bad = await handle(req('/me', { token: 'forged-token-aaaaaaaaaaaaaaaaaaaa' }), env);
  assert.equal(bad.status, 401);
});

test('SQL 인젝션 시도 차단', async () => {
  const env = makeEnv();
  await register(env, 'victim@example.com');
  const inj = await handle(req('/auth/login', {
    method: 'POST', body: { email: "' OR '1'='1", password: 'x' },
  }), env);
  assert.ok([400, 401].includes(inj.status));
  const inj2 = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'victim@example.com', password: "' OR '1'='1' --" },
  }), env);
  assert.equal(inj2.status, 401);
  const { json } = await register(env, 'b@example.com');
  const inj3 = await handle(req('/friends/request', {
    method: 'POST', token: json.token, body: { code: "'; DROP TABLE users; --" },
  }), env);
  assert.equal(inj3.status, 404);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users').get().c, 2);
});

test('타인 데이터 접근(IDOR) 차단: 개수·이벤트는 친구+동의 필요', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const c = (await register(env, 'c@example.com')).json;
  await befriend(env, a, b);
  // 공유 동의 전에는 개수 업로드 자체가 거부
  let res = await handle(req('/counts', { method: 'PUT', token: a.token, body: { date: '2026-12-19', count: 5 } }), env);
  assert.equal(res.status, 403);
  // a가 b에게만 공유 동의
  res = await handle(req('/share', { method: 'PUT', token: a.token, body: { friendId: b.user.id, enabled: true } }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/counts', { method: 'PUT', token: a.token, body: { date: '2026-12-19', count: 5 } }), env);
  assert.equal(res.status, 200);
  // b는 볼 수 있음
  res = await handle(req(`/friends/${a.user.id}/count?date=2026-12-19`, { token: b.token }), env);
  assert.deepEqual(await res.json(), { shared: true, count: 5 });
  // 친구 아닌 c는 차단
  res = await handle(req(`/friends/${a.user.id}/count?date=2026-12-19`, { token: c.token }), env);
  assert.equal(res.status, 403);
  // c가 a에게 이벤트 전송 시도 차단
  res = await handle(req('/events', { method: 'POST', token: c.token, body: { to: a.user.id, type: 'ball' } }), env);
  assert.equal(res.status, 403);
  // 공유를 끄면 즉시 차단
  await handle(req('/share', { method: 'PUT', token: a.token, body: { friendId: b.user.id, enabled: false } }), env);
  res = await handle(req(`/friends/${a.user.id}/count?date=2026-12-19`, { token: b.token }), env);
  assert.deepEqual(await res.json(), { shared: false });
});

test('이벤트 동기화: 공 던지기/채팅이 상대에게 도착', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await befriend(env, a, b);
  let res = await handle(req('/events', { method: 'POST', token: a.token, body: { to: b.user.id, type: 'ball' } }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/events', { method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body: '안녕 <script>alert(1)</script>' } }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/events?since=0', { token: b.token }), env);
  const { events } = await res.json();
  assert.equal(events.length, 2);
  assert.equal(events[0].type, 'ball');
  // XSS 문자열은 데이터로만 전달되고, 클라이언트는 textContent/React 이스케이프로 렌더링
  assert.ok(events[1].body.includes('<script>'));
  assert.equal(res.headers.get('Content-Security-Policy'), "default-src 'none'; frame-ancestors 'none'");
  // 첫 폴링 커서 초기화: 과거 이벤트 없이 최대 id만 받는다
  res = await handle(req('/events?since=latest', { token: b.token }), env);
  const latest = await res.json();
  assert.deepEqual(latest.events, []);
  assert.equal(latest.cursor, events[events.length - 1].id);
  res = await handle(req(`/events?since=${latest.cursor}`, { token: b.token }), env);
  assert.deepEqual((await res.json()).events, []);
});

test('무차별 대입 로그인 제한+잠금', async () => {
  const env = makeEnv();
  await register(env, 'a@example.com');
  let last;
  for (let i = 0; i < 11; i++) {
    last = await handle(req('/auth/login', {
      method: 'POST', ip: '9.9.9.9', body: { email: 'a@example.com', password: 'wrong-password' },
    }), env);
  }
  assert.equal(last.status, 429);
  // 잠긴 상태에서는 맞는 비밀번호도 거부
  const locked = await handle(req('/auth/login', {
    method: 'POST', ip: '9.9.9.9', body: { email: 'a@example.com', password: 'password-1234' },
  }), env);
  assert.equal(locked.status, 429);
});

test('보안 헤더와 CORS 최소 허용', async () => {
  const env = makeEnv();
  const ok = await handle(req('/health', { origin: 'https://morakmorak.pages.dev' }), env);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://morakmorak.pages.dev');
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(ok.headers.get('X-Frame-Options'), 'DENY');
  assert.match(ok.headers.get('Strict-Transport-Security'), /max-age=/);
  const evil = await handle(req('/health', { origin: 'https://evil.example' }), env);
  assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
});

test('입력 검증: 짧은 비밀번호, 긴 채팅, 잘못된 개수 거부', async () => {
  const env = makeEnv();
  let res = await handle(req('/auth/register', {
    method: 'POST', body: { email: 'a@example.com', password: 'short', name: 'x' },
  }), env);
  assert.equal(res.status, 400);
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await befriend(env, a, b);
  res = await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body: 'x'.repeat(501) },
  }), env);
  assert.equal(res.status, 400);
  res = await handle(req('/counts', { method: 'PUT', token: a.token, body: { date: '2026-12-19', count: -1 } }), env);
  assert.equal(res.status, 400);
});

test('로그아웃하면 토큰 폐기, 계정 삭제하면 데이터 삭제', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  await handle(req('/auth/logout', { method: 'POST', token: a.token, body: {} }), env);
  let res = await handle(req('/me', { token: a.token }), env);
  assert.equal(res.status, 401);
  const login = await (await handle(req('/auth/login', {
    method: 'POST', body: { email: 'a@example.com', password: 'password-1234' },
  }), env)).json();
  res = await handle(req('/me', { method: 'DELETE', token: login.token, body: { password: 'wrong' } }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/me', { method: 'DELETE', token: login.token, body: { password: 'password-1234' } }), env);
  assert.equal(res.status, 200);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users').get().c, 0);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM sessions').get().c, 0);
});

test('소셜 로그인: 키 없으면 비활성 표시, 이메일은 동작', async () => {
  const env = makeEnv();
  const res = await handle(req('/auth/providers'), env);
  assert.deepEqual(await res.json(), { email: true, kakao: false, google: false, emailMail: false });
  const start = await handle(req('/auth/oauth/kakao/start'), env);
  assert.equal(start.status, 503);
});

test('소셜 로그인: 키 있으면 시작 URL 생성, 오픈 리다이렉트 차단', async () => {
  const env = makeEnv({ KAKAO_REST_API_KEY: 'test-key', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' });
  const res = await handle(req('/auth/providers'), env);
  assert.deepEqual(await res.json(), { email: true, kakao: true, google: true, emailMail: false });
  const start = await handle(req('/auth/oauth/kakao/start'), env);
  assert.equal(start.status, 302);
  const loc = start.headers.get('Location');
  assert.ok(loc.startsWith('https://kauth.kakao.com/oauth/authorize'));
  assert.ok(loc.includes('scope=profile_nickname'));
  assert.ok(!loc.includes('account_email'));
  const evil = await handle(req('/auth/oauth/google/start?redirect=https://evil.example/steal'), env);
  assert.equal(evil.status, 400);
  const gstart = await handle(req('/auth/oauth/google/start'), env);
  const gloc = gstart.headers.get('Location');
  assert.ok(gloc.includes('code_challenge='));
  assert.ok(!gloc.includes('email'));
});

test('오류 응답에 내부 정보 없음', async () => {
  const env = makeEnv();
  const res = await handle(req('/nope'), env);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['error']);
});

test('어드민: 일반 회원·비로그인 차단, 관리자만 조회/정지/감사 로그', async () => {
  const env = makeEnv();
  const admin = (await register(env, 'admin@example.com')).json;
  const user = (await register(env, 'user@example.com')).json;
  env.ADMIN_USER_IDS = admin.user.id;
  // 비로그인
  let res = await handle(req('/admin/users'), env);
  assert.equal(res.status, 401);
  // 일반 회원
  res = await handle(req('/admin/users', { token: user.token }), env);
  assert.equal(res.status, 403);
  res = await handle(req('/admin/stats', { token: user.token }), env);
  assert.equal(res.status, 403);
  // 관리자 조회: 민감 데이터(개수/채팅) 필드 없음
  res = await handle(req('/admin/users', { token: admin.token }), env);
  assert.equal(res.status, 200);
  const { users } = await res.json();
  assert.equal(users.length, 2);
  assert.ok(!('count' in users[0]) && !('body' in users[0]) && !('pw_hash' in users[0]));
  // 정지하면 세션·로그인 차단
  res = await handle(req(`/admin/users/${user.user.id}/suspend`, { method: 'POST', token: admin.token, body: {} }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/me', { token: user.token }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'user@example.com', password: 'password-1234' },
  }), env);
  assert.equal(res.status, 403);
  // 감사 로그
  res = await handle(req('/admin/audit', { token: admin.token }), env);
  const { audit } = await res.json();
  assert.equal(audit[0].action, 'suspend');
  assert.equal(audit[0].target_id, user.user.id);
});

test('어드민 통계: 소수 집단 숨김, 집계만 반환', async () => {
  const env = makeEnv();
  const admin = (await register(env, 'admin@example.com')).json;
  env.ADMIN_USER_IDS = admin.user.id;
  await handle(req('/me/stats-consent', {
    method: 'PUT', token: admin.token, body: { enabled: true, mode: 'reduce' },
  }), env);
  const res = await handle(req('/admin/stats', { token: admin.token }), env);
  assert.equal(res.status, 200);
  const stats = await res.json();
  assert.equal(stats.totalUsers, null); // 1명 < 5 숨김
  assert.equal(stats.modeDistribution[0].count, null);
  assert.ok(stats.note.includes('숨김'));
});

test('복구 코드로 비밀번호 재설정, 기존 세션 폐기', async () => {
  const env = makeEnv();
  const { json } = await register(env, 'a@example.com');
  assert.ok(json.recoveryCode.length >= 12);
  let res = await handle(req('/auth/reset-password', {
    method: 'POST', body: { email: 'a@example.com', recoveryCode: 'WRONGCODE12345', newPassword: 'new-password-1' },
  }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/auth/reset-password', {
    method: 'POST', body: { email: 'a@example.com', recoveryCode: json.recoveryCode, newPassword: 'new-password-1' },
  }), env);
  assert.equal(res.status, 200);
  const reset = await res.json();
  assert.ok(reset.recoveryCode && reset.recoveryCode !== json.recoveryCode);
  res = await handle(req('/me', { token: json.token }), env);
  assert.equal(res.status, 401); // 기존 세션 폐기
  res = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'a@example.com', password: 'new-password-1' },
  }), env);
  assert.equal(res.status, 200);
});

test('차단하면 친구 관계·공유 끊기고 재요청·이벤트 차단', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await befriend(env, a, b);
  await handle(req('/share', { method: 'PUT', token: a.token, body: { friendId: b.user.id, enabled: true } }), env);
  let res = await handle(req('/blocks', { method: 'POST', token: a.token, body: { targetId: b.user.id } }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/friends/request', { method: 'POST', token: b.token, body: { code: a.user.friendCode } }), env);
  assert.equal(res.status, 403);
  res = await handle(req('/events', { method: 'POST', token: b.token, body: { to: a.user.id, type: 'ball' } }), env);
  assert.equal(res.status, 403);
  res = await handle(req(`/friends/${a.user.id}/count?date=2026-12-19`, { token: b.token }), env);
  assert.equal(res.status, 403);
});

test('공지·앱 설정, 어드민만 공지 등록', async () => {
  const env = makeEnv();
  const admin = (await register(env, 'admin@example.com')).json;
  const user = (await register(env, 'user@example.com')).json;
  env.ADMIN_USER_IDS = admin.user.id;
  let res = await handle(req('/admin/notices', {
    method: 'POST', token: user.token, body: { title: '점검', body: '오늘 밤 점검' },
  }), env);
  assert.equal(res.status, 403);
  res = await handle(req('/admin/notices', {
    method: 'POST', token: admin.token, body: { title: '점검 안내', body: '오늘 밤 10시 점검해요' },
  }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/app-config'), env);
  const cfg = await res.json();
  assert.equal(cfg.notice.title, '점검 안내');
  assert.ok('minVersionCode' in cfg);
});

test('보관 기간 자동 삭제: 오래된 counts/events 제거', async () => {
  const { cleanup } = await import('./worker.js');
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const old = Date.now() - 40 * 86400_000;
  env._sqlite.prepare('INSERT INTO counts (owner_id, date, count, updated_at) VALUES (?, ?, ?, ?)')
    .run(a.user.id, '2026-01-01', 5, old);
  env._sqlite.prepare('INSERT INTO events (from_id, to_id, type, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(a.user.id, b.user.id, 'chat', '오래된 채팅', old);
  env._sqlite.prepare('INSERT INTO events (from_id, to_id, type, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(a.user.id, b.user.id, 'ball', null, Date.now());
  await cleanup(env);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM counts').get().c, 0);
  const events = env._sqlite.prepare('SELECT type FROM events').all();
  assert.deepEqual(events.map((e) => e.type), ['ball']);
});

test('기록 백업/복원은 본인만', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await handle(req('/me/backup', { method: 'PUT', token: a.token, body: { data: 'EXPORT-CODE' } }), env);
  let res = await handle(req('/me/backup', { token: a.token }), env);
  assert.equal((await res.json()).data, 'EXPORT-CODE');
  res = await handle(req('/me/backup', { token: b.token }), env);
  assert.equal((await res.json()).data, null);
});

// ---------- 그룹 ----------
async function createGroup(env, user, name = '우리 그룹') {
  const res = await handle(req('/groups', { method: 'POST', token: user.token, body: { name } }), env);
  return { res, json: await res.json() };
}
async function joinGroup(env, user, code) {
  const res = await handle(req('/groups/join', { method: 'POST', token: user.token, body: { code } }), env);
  return { res, json: await res.json() };
}
async function myGroups(env, user) {
  const res = await handle(req('/groups', { token: user.token }), env);
  assert.equal(res.status, 200);
  return (await res.json()).groups;
}

test('그룹 생성→초대 가입→목록, 고정 코드 재조회 동일, 캐릭터/presence 반영', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '방장')).json;
  const b = (await register(env, 'b@example.com', '멤버')).json;
  // 캐릭터 설정: allowlist 검증
  let res = await handle(req('/me/character', {
    method: 'PUT', token: b.token, body: { variant: 'sprout', color: '#aabbcc' },
  }), env);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).character, { variant: 'sprout', color: '#AABBCC', custom: null });
  for (const bad of [{ variant: 'dragon', color: '#AABBCC' }, { variant: 'bun', color: 'red' },
    { variant: 'bun', color: '#ABC' }, { variant: 'bun' }]) {
    res = await handle(req('/me/character', { method: 'PUT', token: b.token, body: bad }), env);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  const { res: cres, json: created } = await createGroup(env, a);
  assert.equal(cres.status, 201);
  assert.match(created.inviteCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(created.group.capacity, 5);
  assert.equal(created.group.memberCount, 1);
  assert.equal(created.group.role, 'owner');
  assert.equal(created.group.visible, true);
  assert.equal(created.group.inviteCode, created.inviteCode);
  assert.equal(created.group.inviteExpiresAt, null); // 고정 코드, 만료 없음
  const row = env._sqlite.prepare('SELECT invite_code_hash, invite_code_plain, invite_expires_at FROM groups').get();
  assert.equal(row.invite_code_plain, created.inviteCode);
  assert.equal(row.invite_expires_at, null);
  assert.ok(row.invite_code_hash && !row.invite_code_hash.includes(created.inviteCode.replace(/-/g, '')));
  // 소문자/하이픈 없이 입력해도 가입 가능
  const joined = await joinGroup(env, b, created.inviteCode.replace(/-/g, '').toLowerCase());
  assert.equal(joined.res.status, 201);
  assert.equal(joined.json.group.inviteCode, created.inviteCode); // 멤버에게는 코드 포함
  assert.equal(joined.json.group.memberCount, 2);
  assert.equal(joined.json.group.visible, true);
  // 이미 멤버면 409
  assert.equal((await joinGroup(env, b, created.inviteCode)).res.status, 409);
  const groups = await myGroups(env, a);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].inviteCode, created.inviteCode);
  // 재조회해도 같은 고정 코드
  assert.equal((await myGroups(env, b))[0].inviteCode, created.inviteCode);
  assert.equal((await myGroups(env, a))[0].inviteCode, created.inviteCode);
  const memberB = groups[0].members.find((m) => m.id === b.user.id);
  assert.equal(memberB.characterVariant, 'sprout');
  assert.equal(memberB.characterColor, '#AABBCC');
  assert.equal(memberB.presence, 'online');
  // presence 경계: 20분 전 away, 2시간 전 offline
  env._sqlite.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
    .run(Date.now() - 20 * 60_000, b.user.id);
  assert.equal((await myGroups(env, a))[0].members.find((m) => m.id === b.user.id).presence, 'away');
  env._sqlite.prepare('UPDATE users SET last_active_at = ? WHERE id = ?')
    .run(Date.now() - 2 * 3600_000, b.user.id);
  assert.equal((await myGroups(env, a))[0].members.find((m) => m.id === b.user.id).presence, 'offline');
  // export에 그룹 포함, 해시는 없음(고정 코드는 본인 데이터라 포함)
  res = await handle(req('/me/export', { token: a.token }), env);
  const exported = await res.json();
  assert.equal(exported.groups.length, 1);
  assert.ok(!JSON.stringify(exported).includes(row.invite_code_hash));
});

test('그룹 생성 멱등성: clientRequestId 재요청·동시 클릭은 기존 그룹 반환, 쿼터 미소모', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const create = (user, body) =>
    handle(req('/groups', { method: 'POST', token: user.token, body }), env);
  const attempts = (user) => env._sqlite.prepare(
    "SELECT COUNT(*) c FROM group_join_attempts WHERE user_id = ? AND kind = 'create'")
    .get(user.user.id).c;

  const first = await create(a, { name: '멱등 그룹', clientRequestId: 'req-0001-abcd' });
  assert.equal(first.status, 201);
  const firstJson = await first.json();
  assert.ok(firstJson.inviteCode);
  // 같은 키 재요청(이름이 달라도 키 우선): 새 그룹 없이 기존 그룹 반환
  const retry = await create(a, { name: '다른 이름', clientRequestId: 'req-0001-abcd' });
  assert.equal(retry.status, 200);
  const retryJson = await retry.json();
  assert.equal(retryJson.group.id, firstJson.group.id);
  assert.equal(retryJson.group.name, '멱등 그룹');
  assert.equal(retryJson.inviteCode, firstJson.inviteCode); // 멱등 재요청에도 고정 코드 반환
  assert.equal(retryJson.group.inviteCode, firstJson.inviteCode);
  assert.equal(retryJson.deduplicated, true);
  assert.equal(attempts(a), 1); // 재시도는 하루 생성 제한 쿼터를 태우지 않는다
  // 다른 키 + 동명: 의도적인 동명 그룹은 즉시 새로 만들 수 있다
  const second = await create(a, { name: '멱등 그룹', clientRequestId: 'req-0002-abcd' });
  assert.equal(second.status, 201);
  assert.notEqual((await second.json()).group.id, firstJson.group.id);
  // 같은 키라도 다른 사용자면 별개 그룹
  const other = await create(b, { name: '멱등 그룹', clientRequestId: 'req-0001-abcd' });
  assert.equal(other.status, 201);
  assert.notEqual((await other.json()).group.id, firstJson.group.id);
  // 형식 틀린 키는 조용히 무시하지 않고 400
  for (const bad of ['짧음', 'has space in it', 123, 'x'.repeat(65)]) {
    assert.equal((await create(a, { name: 'x', clientRequestId: bad })).status, 400,
      JSON.stringify(bad));
  }
  // 렉으로 동시 3회 클릭(같은 키): 그룹 1개, 201은 1개만, 시도 기록도 1건만
  const before = env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c;
  const raced = await Promise.all([0, 1, 2].map(() =>
    create(b, { name: '동시 그룹', clientRequestId: 'req-race-0001' })));
  const racedJson = await Promise.all(raced.map((r) => r.json()));
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 200, 201]);
  assert.equal(new Set(racedJson.map((j) => j.group.id)).size, 1);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c, before + 1);
  assert.equal(attempts(b), 2); // 첫 그룹 1 + 동시 그룹 1 (중복 클릭분은 환불/미기록)
  // 하루 5개 제한을 채워도 멱등 재요청은 429가 아니라 기존 그룹을 받는다
  for (let i = 0; i < 3; i++) {
    assert.equal((await create(a, { name: `채움${i}`, clientRequestId: `req-fill-000${i}` })).status, 201);
  }
  assert.equal((await create(a, { name: '여섯째', clientRequestId: 'req-fill-9999' })).status, 429);
  const replayAtLimit = await create(a, { name: '멱등 그룹', clientRequestId: 'req-0001-abcd' });
  assert.equal(replayAtLimit.status, 200);
  assert.equal((await replayAtLimit.json()).group.id, firstJson.group.id);
});

test('그룹 생성 멱등성: 키 없으면 10초 안 동명만 중복 방지, 지나면 동명 생성 가능', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const create = (body) => handle(req('/groups', { method: 'POST', token: a.token, body }), env);

  const first = await create({ name: '동명 그룹' });
  assert.equal(first.status, 201);
  const firstJson = await first.json();
  // 구버전 클라이언트 중복 클릭: 즉시 같은 이름 재요청은 기존 그룹 반환
  const retry = await create({ name: '동명 그룹' });
  assert.equal(retry.status, 200);
  const retryJson = await retry.json();
  assert.equal(retryJson.group.id, firstJson.group.id);
  assert.equal(retryJson.deduplicated, true);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c, 1);
  // 다른 이름은 즉시 새로 생성
  assert.equal((await create({ name: '다른 그룹' })).status, 201);
  // 10초가 지나면 동명 그룹도 정상 생성 가능(생성 시각을 과거로 이동해 검증)
  env._sqlite.prepare('UPDATE groups SET created_at = ? WHERE id = ?')
    .run(Date.now() - 11_000, firstJson.group.id);
  const third = await create({ name: '동명 그룹' });
  assert.equal(third.status, 201);
  assert.notEqual((await third.json()).group.id, firstJson.group.id);
  // 키 없는 동시 3회 클릭도 그룹 1개만
  const before = env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c;
  const raced = await Promise.all([0, 1, 2].map(() => create({ name: '동시 동명' })));
  const racedJson = await Promise.all(raced.map((r) => r.json()));
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 200, 201]);
  assert.equal(new Set(racedJson.map((j) => j.group.id)).size, 1);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c, before + 1);
});

test('그룹 정원 5명 상한: 6번째 가입 거부, 동시 가입 경합에도 정원 유지', async () => {
  const env = makeEnv();
  const users = [];
  for (let i = 0; i < 7; i++) users.push((await register(env, `u${i}@example.com`)).json);
  const { json: created } = await createGroup(env, users[0]);
  assert.equal((await joinGroup(env, users[1], created.inviteCode)).res.status, 201);
  assert.equal((await joinGroup(env, users[2], created.inviteCode)).res.status, 201);
  assert.equal((await joinGroup(env, users[3], created.inviteCode)).res.status, 201);
  // 마지막 한 자리를 두고 동시 가입: 한 명만 성공
  const race = await Promise.all([
    joinGroup(env, users[4], created.inviteCode),
    joinGroup(env, users[5], created.inviteCode),
  ]);
  assert.deepEqual(race.map((r) => r.res.status).sort(), [201, 409]);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM group_members').get().c, 5);
  const full = await joinGroup(env, users[6], created.inviteCode);
  assert.equal(full.res.status, 409);
  assert.equal(full.json.error, 'group_full');
});

test('비멤버는 그룹 접근 불가(404), 멤버 비방장은 방장 전용 기능 403', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const outsider = (await register(env, 'c@example.com')).json;
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const gid = created.group.id;
  assert.deepEqual(await myGroups(env, outsider), []);
  const attempts = [
    ['PATCH', `/groups/${gid}`, { name: '바꿈' }],
    ['PUT', `/groups/${gid}/visibility`, { visible: false }],
    ['POST', `/groups/${gid}/leave`, {}],
    ['POST', `/groups/${gid}/invite/rotate`, {}],
    ['DELETE', `/groups/${gid}/invite`, undefined],
    ['DELETE', `/groups/${gid}/members/${b.user.id}`, undefined],
    ['DELETE', `/groups/${gid}`, undefined],
    ['POST', `/groups/${gid}/events`, { type: 'ball' }],
  ];
  for (const [method, path, body] of attempts) {
    const res = await handle(req(path, { method, token: outsider.token, body }), env);
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  // 없는 그룹도 같은 404
  const ghost = await handle(req('/groups/00000000-0000-4000-8000-000000000000', {
    method: 'PATCH', token: a.token, body: { name: 'x' },
  }), env);
  assert.equal(ghost.status, 404);
  // 멤버이지만 방장이 아니면 403
  for (const [method, path, body] of [
    ['PATCH', `/groups/${gid}`, { name: '바꿈' }],
    ['POST', `/groups/${gid}/invite/rotate`, {}],
    ['DELETE', `/groups/${gid}/invite`, undefined],
    ['DELETE', `/groups/${gid}/members/${a.user.id}`, undefined],
    ['DELETE', `/groups/${gid}`, undefined],
  ]) {
    const res = await handle(req(path, { method, token: b.token, body }), env);
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  // 그룹은 그대로
  assert.equal((await myGroups(env, a))[0].memberCount, 2);
});

test('표시 그룹 2개 제한: 기본값과 visibility 토글 원자 검증', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const g1 = (await createGroup(env, a, '하나')).json;
  const g2 = (await createGroup(env, a, '둘')).json;
  const g3 = (await createGroup(env, a, '셋')).json;
  assert.equal(g1.group.visible, true);
  assert.equal(g2.group.visible, true);
  assert.equal(g3.group.visible, false); // 표시 2개 차면 기본 숨김
  // 이미 2개 표시 중이면 세 번째 켜기 409 visible_limit
  let res = await handle(req(`/groups/${g3.group.id}/visibility`, {
    method: 'PUT', token: a.token, body: { visible: true },
  }), env);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'visible_limit');
  // 이미 켜진 그룹을 다시 켜는 건 성공(멱등)
  res = await handle(req(`/groups/${g1.group.id}/visibility`, {
    method: 'PUT', token: a.token, body: { visible: true },
  }), env);
  assert.equal(res.status, 200);
  // 하나 끄면 세 번째 켤 수 있음
  await handle(req(`/groups/${g1.group.id}/visibility`, {
    method: 'PUT', token: a.token, body: { visible: false },
  }), env);
  res = await handle(req(`/groups/${g3.group.id}/visibility`, {
    method: 'PUT', token: a.token, body: { visible: true },
  }), env);
  assert.equal(res.status, 200);
  // 가입 기본값: b는 표시 0개라 visible, 표시 2개를 채운 뒤 가입하면 숨김
  const j1 = await joinGroup(env, b, g1.inviteCode);
  assert.equal(j1.json.group.visible, true);
  await joinGroup(env, b, g2.inviteCode);
  const j3 = await joinGroup(env, b, g3.inviteCode);
  assert.equal(j3.json.group.visible, false);
});

test('고정 그룹코드: 만료 없이 가입, 재발급/폐기는 410, 차단·도배 제한 유지', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const c = (await register(env, 'c@example.com')).json;
  const { json: created } = await createGroup(env, a);
  const gid = created.group.id;
  // 구 만료 시각이 지나 있어도 고정 코드는 만료 없이 가입된다
  env._sqlite.prepare('UPDATE groups SET invite_expires_at = ? WHERE id = ?').run(Date.now() - 1000, gid);
  let joined = await joinGroup(env, b, created.inviteCode);
  assert.equal(joined.res.status, 201);
  assert.equal(joined.json.group.inviteCode, created.inviteCode);
  // 재발급/폐기는 410이고 코드는 그대로다
  let res = await handle(req(`/groups/${gid}/invite/rotate`, { method: 'POST', token: a.token, body: {} }), env);
  assert.equal(res.status, 410);
  assert.equal((await res.json()).error, 'invite_code_fixed');
  res = await handle(req(`/groups/${gid}/invite`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 410);
  assert.equal((await myGroups(env, a))[0].inviteCode, created.inviteCode);
  assert.equal((await myGroups(env, a))[0].inviteExpiresAt, null);
  // 방장이 차단한 사람은 고정 코드로도 가입 불가
  await handle(req('/blocks', { method: 'POST', token: a.token, body: { targetId: c.user.id } }), env);
  joined = await joinGroup(env, c, created.inviteCode);
  assert.equal(joined.res.status, 403);
  assert.equal(joined.json.error, 'blocked');
  // 가입 시도 하루 20회 제한(틀린 코드 반복)
  const d = (await register(env, 'd@example.com')).json;
  let last;
  for (let i = 0; i < 21; i++) last = await joinGroup(env, d, 'AAAA-AAAA-AAAA');
  assert.equal(last.res.status, 429);
});

test('기존 그룹 백필: plain NULL이면 목록 조회 시 한 번만 새 고정 코드 생성', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const { json: created } = await createGroup(env, a);
  const gid = created.group.id;
  // 구 그룹 상태 재현: 평문 없음 + 만료 시각 지남(해시는 옛 코드)
  env._sqlite.prepare('UPDATE groups SET invite_code_plain = NULL, invite_expires_at = ? WHERE id = ?')
    .run(Date.now() - 1000, gid);
  const first = (await myGroups(env, a))[0];
  assert.match(first.inviteCode, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.notEqual(first.inviteCode, created.inviteCode);
  assert.equal(first.inviteExpiresAt, null);
  const row = env._sqlite.prepare(
    'SELECT invite_code_plain, invite_expires_at FROM groups WHERE id = ?').get(gid);
  assert.equal(row.invite_code_plain, first.inviteCode);
  assert.equal(row.invite_expires_at, null);
  // 두 번째 조회부터는 같은 코드로 고정
  assert.equal((await myGroups(env, a))[0].inviteCode, first.inviteCode);
  // 옛 코드는 무효, 백필된 코드로는 만료 없이 가입
  assert.equal((await joinGroup(env, b, created.inviteCode)).res.status, 404);
  const joined = await joinGroup(env, b, first.inviteCode);
  assert.equal(joined.res.status, 201);
  assert.equal(joined.json.group.inviteCode, first.inviteCode);
});

test('authProvider: OAuth 교환은 provider 기록, 구 세션은 pw/identity로 추론', async () => {
  const env = makeEnv();
  const sha256 = (v) => createHash('sha256').update(v).digest('hex');
  const now = Date.now();
  const insertUser = (id, email, pwHash, name) => env._sqlite.prepare(
    `INSERT INTO users (id, email, pw_hash, display_name, friend_code, activity_detail_default_v2, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`).run(id, email, pwHash, name, 'MORAK-' + id.slice(0, 6).toUpperCase(), now);
  // 구글 소셜 사용자 + provider가 실린 교환 코드
  insertUser('google-user-1', null, null, '구글친구');
  env._sqlite.prepare('INSERT INTO identities (provider, provider_user_id, user_id) VALUES (?, ?, ?)')
    .run('google', 'g-1', 'google-user-1');
  env._sqlite.prepare('INSERT INTO exchange_codes (code_hash, user_id, provider, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256('exchange-google'), 'google-user-1', 'google', now + 60_000);
  let res = await handle(req('/auth/exchange', {
    method: 'POST', body: { code: 'exchange-google' },
  }), env);
  assert.equal(res.status, 200);
  const exchanged = await res.json();
  assert.equal(exchanged.user.authProvider, 'google');
  assert.equal(env._sqlite.prepare(
    'SELECT provider FROM sessions WHERE user_id = ?').get('google-user-1').provider, 'google');
  res = await handle(req('/me', { token: exchanged.token }), env);
  assert.equal((await res.json()).user.authProvider, 'google');
  // 쿠키 세션 교환도 provider를 이어받는다
  res = await handle(req('/auth/session-cookie', {
    method: 'POST', token: exchanged.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.authProvider, 'google');
  assert.equal(env._sqlite.prepare(
    'SELECT provider FROM sessions WHERE user_id = ?').get('google-user-1').provider, 'google');
  // 구 교환 코드(provider NULL): identity로 추론
  insertUser('kakao-user-1', null, null, '카카오친구');
  env._sqlite.prepare('INSERT INTO identities (provider, provider_user_id, user_id) VALUES (?, ?, ?)')
    .run('kakao', 'k-1', 'kakao-user-1');
  env._sqlite.prepare('INSERT INTO exchange_codes (code_hash, user_id, provider, expires_at) VALUES (?, ?, NULL, ?)')
    .run(sha256('exchange-legacy'), 'kakao-user-1', now + 60_000);
  res = await handle(req('/auth/exchange', {
    method: 'POST', body: { code: 'exchange-legacy' },
  }), env);
  assert.equal((await res.json()).user.authProvider, 'kakao');
  // 구 세션(provider NULL) 추론: pw 있으면 email, 없으면 identity provider
  const legacySession = (token, userId) => env._sqlite.prepare(
    'INSERT INTO sessions (token_hash, user_id, provider, created_at, expires_at) VALUES (?, ?, NULL, ?, ?)')
    .run(sha256(token), userId, now, now + 3600_000);
  const emailUser = (await register(env, 'legacy@example.com')).json;
  legacySession('legacy-email-token-0001', emailUser.user.id);
  res = await handle(req('/me', { token: 'legacy-email-token-0001' }), env);
  assert.equal((await res.json()).user.authProvider, 'email');
  legacySession('legacy-kakao-token-0001', 'kakao-user-1');
  res = await handle(req('/me', { token: 'legacy-kakao-token-0001' }), env);
  assert.equal((await res.json()).user.authProvider, 'kakao');
  // pw와 identity가 둘 다 있는 구 세션은 email로 추론
  env._sqlite.prepare('INSERT INTO identities (provider, provider_user_id, user_id) VALUES (?, ?, ?)')
    .run('google', 'g-legacy', emailUser.user.id);
  legacySession('legacy-both-token-00001', emailUser.user.id);
  res = await handle(req('/me', { token: 'legacy-both-token-00001' }), env);
  assert.equal((await res.json()).user.authProvider, 'email');
});

test('방장 승계: 나가기/계정 삭제 시 최선임 멤버, 혼자면 그룹 삭제', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const c = (await register(env, 'c@example.com')).json;
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  await joinGroup(env, c, created.inviteCode);
  // 일반 멤버 나가기
  let res = await handle(req(`/groups/${created.group.id}/leave`, { method: 'POST', token: c.token, body: {} }), env);
  assert.deepEqual(await res.json(), { ok: true, deleted: false, newOwnerId: null });
  await joinGroup(env, c, created.inviteCode);
  // 방장 나가면 최선임(b) 승계
  res = await handle(req(`/groups/${created.group.id}/leave`, { method: 'POST', token: a.token, body: {} }), env);
  const left = await res.json();
  assert.equal(left.deleted, false);
  assert.equal(left.newOwnerId, b.user.id);
  const groups = await myGroups(env, b);
  assert.equal(groups[0].ownerId, b.user.id);
  assert.equal(groups[0].role, 'owner');
  assert.equal(groups[0].members.find((m) => m.id === b.user.id).role, 'owner');
  assert.deepEqual(await myGroups(env, a), []);
  // 새 방장 계정 삭제 시에도 승계(c가 방장)
  res = await handle(req('/me', { method: 'DELETE', token: b.token, body: { password: 'password-1234' } }), env);
  assert.equal(res.status, 200);
  assert.equal((await myGroups(env, c))[0].ownerId, c.user.id);
  // 혼자 남은 방장이 나가면 그룹 삭제
  res = await handle(req(`/groups/${created.group.id}/leave`, { method: 'POST', token: c.token, body: {} }), env);
  assert.equal((await res.json()).deleted, true);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c, 0);
});

test('그룹 이벤트 fan-out: 다른 멤버 전원, 차단 제외, group_id/name 포함', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  const c = (await register(env, 'c@example.com', '씨')).json;
  const { json: created } = await createGroup(env, a, '공놀이');
  await joinGroup(env, b, created.inviteCode);
  await joinGroup(env, c, created.inviteCode);
  let res = await handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token, body: { type: 'chat', body: '다들 안녕' },
  }), env);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).delivered, 2);
  for (const member of [b, c]) {
    const ev = await (await handle(req('/events?since=0', { token: member.token }), env)).json();
    assert.equal(ev.events.length, 1);
    assert.equal(ev.events[0].group_id, created.group.id);
    assert.equal(ev.events[0].group_name, '공놀이');
    assert.equal(ev.events[0].body, '다들 안녕');
  }
  // 보낸 본인에게는 안 옴
  const mine = await (await handle(req('/events?since=0', { token: a.token }), env)).json();
  assert.equal(mine.events.length, 0);
  // c가 a를 차단하면 fan-out에서 c 제외
  await handle(req('/blocks', { method: 'POST', token: c.token, body: { targetId: a.user.id } }), env);
  res = await handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token, body: { type: 'ball' },
  }), env);
  assert.equal((await res.json()).delivered, 1);
  // 같은 그룹 멤버끼리는 친구가 아니어도 직접 이벤트 가능
  res = await handle(req('/events', { method: 'POST', token: b.token, body: { to: a.user.id, type: 'grow' } }), env);
  assert.equal(res.status, 201);
  const direct = await (await handle(req('/events?since=0', { token: a.token }), env)).json();
  assert.equal(direct.events[0].group_id, null);
  assert.equal(direct.events[0].group_name, null);
  // 그룹도 친구도 아니면 직접 이벤트 거부, 개수 공유도 그룹만으로는 불가
  const outsider = (await register(env, 'd@example.com')).json;
  res = await handle(req('/events', { method: 'POST', token: outsider.token, body: { to: a.user.id, type: 'ball' } }), env);
  assert.equal(res.status, 403);
  res = await handle(req(`/friends/${a.user.id}/count?date=2026-12-19`, { token: b.token }), env);
  assert.equal(res.status, 403);
});

test('그룹 이름 변경/추방/삭제, 생성 하루 5개·멤버십 20 상한', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const { json: created } = await createGroup(env, a, '옛 이름');
  await joinGroup(env, b, created.inviteCode);
  const gid = created.group.id;
  let res = await handle(req(`/groups/${gid}`, { method: 'PATCH', token: a.token, body: { name: '새 이름' } }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).group.name, '새 이름');
  res = await handle(req(`/groups/${gid}`, { method: 'PATCH', token: a.token, body: { name: '' } }), env);
  assert.equal(res.status, 400);
  // 본인(방장) 추방 불가, 멤버 추방 가능
  res = await handle(req(`/groups/${gid}/members/${a.user.id}`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 400);
  res = await handle(req(`/groups/${gid}/members/${b.user.id}`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await myGroups(env, b), []);
  // 방장 그룹 삭제
  res = await handle(req(`/groups/${gid}`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await myGroups(env, a), []);
  // 생성 하루 5개 제한(위에서 1개 만들었으므로 4개 더 가능, 6번째 거부)
  for (let i = 0; i < 4; i++) assert.equal((await createGroup(env, a, `그룹${i}`)).res.status, 201);
  assert.equal((await createGroup(env, a, '여섯째')).res.status, 429);
  // 멤버십 상한 20: DB에 직접 20개 멤버십을 채우면 생성/가입 모두 409
  const c = (await register(env, 'c@example.com')).json;
  const now = Date.now();
  for (let i = 0; i < 20; i++) {
    env._sqlite.prepare(
      'INSERT INTO groups (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(`seed-group-${i}`, '씨앗', a.user.id, now, now);
    env._sqlite.prepare(
      "INSERT INTO group_members (group_id, user_id, role, visible, joined_at) VALUES (?, ?, 'member', 0, ?)")
      .run(`seed-group-${i}`, c.user.id, now);
  }
  res = await handle(req('/groups', { method: 'POST', token: c.token, body: { name: '넘침' } }), env);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'membership_limit');
  const { json: another } = await createGroup(env, b, '초대용');
  const joined = await joinGroup(env, c, another.inviteCode);
  assert.equal(joined.res.status, 409);
  assert.equal(joined.json.error, 'membership_limit');
});

// ---------- 닉네임 동기화 / 활동 공유 / 파일 첨부 ----------
test('닉네임 변경: 검증(길이·금칙) 후 그룹/친구/이벤트 from_name에 반영', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '옛이름')).json;
  const b = (await register(env, 'b@example.com', '친구')).json;
  await befriend(env, a, b);
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  // 검증 실패: 빈 값/공백만/21자/꺾쇠/줄바꿈/제어문자/타입 오류
  for (const bad of ['', '   ', '가'.repeat(21), '<script>', 'a>b', '줄\n바꿈', '탭\t문자',
    '제어\u0001문자', 123, null]) {
    const res = await handle(req('/me/profile', {
      method: 'PUT', token: a.token, body: { displayName: bad },
    }), env);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  // trim 후 20자까지 허용
  let res = await handle(req('/me/profile', {
    method: 'PUT', token: a.token, body: { displayName: '  새 닉네임  ' },
  }), env);
  assert.equal(res.status, 200);
  const { user } = await res.json();
  assert.equal(user.name, '새 닉네임');
  assert.equal(user.displayName, '새 닉네임');
  // 그룹 멤버 이름 반영
  const groups = await myGroups(env, b);
  assert.equal(groups[0].members.find((m) => m.id === a.user.id).name, '새 닉네임');
  // 친구 목록 반영
  res = await handle(req('/friends', { token: b.token }), env);
  assert.equal((await res.json()).friends.find((f) => f.id === a.user.id).display_name, '새 닉네임');
  // 이벤트 from_name 반영 (변경 전에 보낸 이벤트도 조회 시점 이름으로)
  await handle(req('/events', { method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body: '안녕' } }), env);
  await handle(req('/me/profile', { method: 'PUT', token: a.token, body: { displayName: '또바뀜' } }), env);
  res = await handle(req('/events?since=0', { token: b.token }), env);
  assert.equal((await res.json()).events[0].from_name, '또바뀜');
  // 내 정보에도 반영
  res = await handle(req('/me', { token: a.token }), env);
  assert.equal((await res.json()).user.displayName, '또바뀜');
});

test('활동 공유: 기본 꺼짐, 켜면 그룹/친구에게 보이고 끄면 숨김+문구 삭제', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  await befriend(env, a, b);
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const memberOf = async () =>
    (await myGroups(env, b))[0].members.find((m) => m.id === a.user.id);
  const friendOf = async () =>
    (await (await handle(req('/friends', { token: b.token }), env)).json())
      .friends.find((f) => f.id === a.user.id);
  // 기본 켜짐(문구는 아직 없음)
  assert.deepEqual(
    { s: (await memberOf()).activityShare, t: (await memberOf()).activity },
    { s: true, t: null });
  assert.equal((await friendOf()).activity, null);
  const me0 = await (await handle(req('/me', { token: a.token }), env)).json();
  assert.equal(me0.user.activityShare, true);
  // 검증: 41자/꺾쇠/줄바꿈/share 타입 오류 거부
  for (const bad of [{ share: true, activity: '가'.repeat(41) },
    { share: true, activity: '<b>코딩</b>' }, { share: true, activity: '줄\n바꿈' },
    { share: 'yes', activity: '코딩 중' }, { activity: '코딩 중' }]) {
    const res = await handle(req('/me/activity', { method: 'PUT', token: a.token, body: bad }), env);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  // 켜면 보임 (40자 경계 허용, trim)
  let res = await handle(req('/me/activity', {
    method: 'PUT', token: a.token, body: { share: true, activity: '  Chrome 하는 중  ' },
  }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.clone().json().then((j) => [j.activityShare, j.activity]),
    [true, 'Chrome 하는 중']);
  assert.equal((await memberOf()).activityShare, true);
  assert.equal((await memberOf()).activity, 'Chrome 하는 중');
  assert.equal((await friendOf()).activity, 'Chrome 하는 중');
  // 끄면 즉시 숨고 문구는 DB에서도 삭제
  res = await handle(req('/me/activity', {
    method: 'PUT', token: a.token, body: { share: false, activity: '남으면 안 됨' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activityShare, false);
  assert.equal((await memberOf()).activity, null);
  assert.equal((await friendOf()).activity, null);
  const row = env._sqlite.prepare('SELECT activity_share, activity_text FROM users WHERE id = ?')
    .get(a.user.id);
  assert.deepEqual([row.activity_share, row.activity_text], [0, null]);
  // 문구 없이 켜는 것도 가능(activity null)
  res = await handle(req('/me/activity', { method: 'PUT', token: a.token, body: { share: true } }), env);
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activityShare, true);
  assert.equal((await memberOf()).activity, null);
});

test('활동 2단계: 세부는 눈 토글 기본 켜짐, 감으면 문구 삭제', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  await befriend(env, a, b);
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const memberOf = async () =>
    (await myGroups(env, b))[0].members.find((m) => m.id === a.user.id);
  const friendOf = async () =>
    (await (await handle(req('/friends', { token: b.token }), env)).json())
      .friends.find((f) => f.id === a.user.id);
  const put = (body) => handle(req('/me/activity', { method: 'PUT', token: a.token, body }), env);
  const row = () => env._sqlite.prepare(
    'SELECT activity_share, activity_text, activity_detail_share, activity_detail_text FROM users WHERE id = ?')
    .get(a.user.id);

  // 기본: 세부 켜짐. detailShare를 생략하고 상위를 켜면 세부까지
  // 저장되고 보인다(신규 계정 기본값).
  let res = await put({ share: true, activity: 'YouTube 하는 중', detail: '♪ 어떤 영상' });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activity, 'YouTube 하는 중');
  assert.equal((await memberOf()).activityDetailShare, true);
  assert.equal((await memberOf()).activityDetail, '♪ 어떤 영상');
  assert.equal((await friendOf()).activityDetail, '♪ 어떤 영상');
  assert.deepEqual({ ...row() }, {
    activity_share: 1, activity_text: 'YouTube 하는 중',
    activity_detail_share: 1, activity_detail_text: '♪ 어떤 영상',
  });

  // 눈을 뜨면 세부까지 보인다(그룹·친구 모두).
  res = await put({
    share: true, activity: 'YouTube 하는 중', detailShare: true, detail: '♪ 어떤 영상',
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.clone().json().then((j) => [j.activityDetailShare, j.activityDetail]),
    [true, '♪ 어떤 영상']);
  assert.equal((await memberOf()).activityDetail, '♪ 어떤 영상');
  assert.equal((await friendOf()).activityDetail, '♪ 어떤 영상');

  // 구버전 클라이언트(세부 필드 없음)가 상위만 갱신하면 눈 선호는
  // 유지되지만 옛 세부 문구는 비워진다.
  res = await put({ share: true, activity: 'Chrome 하는 중' });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activity, 'Chrome 하는 중');
  assert.equal((await memberOf()).activityDetail, null);
  assert.equal(row().activity_detail_share, 1);
  assert.equal(row().activity_detail_text, null);

  // 세부 다시 채운 뒤 눈을 감으면 상위는 그대로, 세부만 숨고 삭제된다.
  await put({ share: true, activity: 'Chrome 하는 중', detailShare: true, detail: '♪ 곡명' });
  res = await put({ share: true, activity: 'Chrome 하는 중', detailShare: false, detail: '♪ 곡명' });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activity, 'Chrome 하는 중');
  assert.equal((await memberOf()).activityDetail, null);
  assert.equal(row().activity_detail_text, null);

  // 세부 검증: 타입 오류·41자·꺾쇠 거부. 눈이 감겨 있어도 형식은 검증한다.
  for (const bad of [
    { share: true, activity: 'Chrome 하는 중', detailShare: 'yes' },
    { share: true, activity: 'Chrome 하는 중', detailShare: true, detail: '가'.repeat(41) },
    { share: true, activity: 'Chrome 하는 중', detailShare: false, detail: '<b>곡</b>' },
  ]) {
    assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  }

  // 상위를 끄면 상위·세부 문구 모두 삭제, 눈 선호는 남는다.
  await put({ share: true, activity: 'Chrome 하는 중', detailShare: true, detail: '♪ 곡명' });
  res = await put({ share: false });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activity, null);
  assert.equal((await memberOf()).activityDetail, null);
  assert.equal((await memberOf()).activityDetailShare, false); // 실효값만 노출
  assert.deepEqual({ ...row() }, {
    activity_share: 0, activity_text: null,
    activity_detail_share: 1, activity_detail_text: null,
  });
  // 본인 조회에서는 눈 선호가 그대로 보인다.
  const me = await (await handle(req('/me', { token: a.token }), env)).json();
  assert.equal(me.user.activityShare, false);
  assert.equal(me.user.activityDetailShare, true);
  assert.equal(me.user.activityDetail, null);
});

test('세부 링크: 눈을 뜬 경우에만 저장·노출, 감으면 링크도 숨김+삭제', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  await befriend(env, a, b);
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const memberOf = async () =>
    (await myGroups(env, b))[0].members.find((m) => m.id === a.user.id);
  const put = (body) => handle(req('/me/activity', { method: 'PUT', token: a.token, body }), env);
  const url = 'https://www.youtube.com/watch?v=abc123';

  // 기본 켜짐: detailShare 생략 시 세부와 링크가 함께 보인다.
  let res = await put({
    share: true, activity: 'YouTube 하는 중', detail: '♪ 어떤 영상', detailUrl: url,
  });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activityDetailUrl, url);

  // 눈 뜸 명시: 세부와 링크가 함께 보인다.
  res = await put({
    share: true, activity: 'YouTube 하는 중',
    detailShare: true, detail: '♪ 어떤 영상', detailUrl: url,
  });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activityDetail, '♪ 어떤 영상');
  assert.equal((await memberOf()).activityDetailUrl, url);

  // 위험한 링크는 거부한다.
  for (const bad of ['javascript:alert(1)', 'https://user:pw@example.com/x',
    'not-a-url', 'https://example.com/' + 'a'.repeat(500)]) {
    assert.equal((await put({
      share: true, activity: 'YouTube 하는 중',
      detailShare: true, detail: '♪ 어떤 영상', detailUrl: bad,
    })).status, 400, bad);
  }

  // 눈을 감으면 링크도 숨고 DB에서도 지워진다. 상위는 그대로다.
  res = await put({
    share: true, activity: 'YouTube 하는 중', detailShare: false,
    detail: '♪ 어떤 영상', detailUrl: url,
  });
  assert.equal(res.status, 200);
  assert.equal((await memberOf()).activity, 'YouTube 하는 중');
  assert.equal((await memberOf()).activityDetailUrl, null);
  const row = env._sqlite.prepare(
    'SELECT activity_detail_text, activity_detail_url FROM users WHERE id = ?')
    .get(a.user.id);
  assert.deepEqual({ ...row }, { activity_detail_text: null, activity_detail_url: null });
});

test('첨부 직접 전송: 업로드→파일 이벤트→메타 조회→수신자 다운로드, 비수신자 404', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  const outsider = (await register(env, 'c@example.com', '씨')).json;
  await befriend(env, a, b);
  // 허용 형식 전부 업로드 가능 (한글 파일명 포함)
  const cases = [
    ['사진.png', 'image/png', PNG_BYTES], ['사진.jpg', 'image/jpeg', JPEG_BYTES],
    ['움짤.gif', 'image/gif', GIF_BYTES], ['그림.webp', 'image/webp', WEBP_BYTES],
    ['문서.pdf', 'application/pdf', PDF_BYTES], ['메모.txt', 'text/plain', TXT_BYTES],
    ['영상.mp4', 'video/mp4', MP4_BYTES], ['영상.webm', 'video/webm', WEBM_BYTES],
    ['영상.mov', 'video/quicktime', MOV_BYTES],
  ];
  let first = null;
  for (const [name, mime, bytes] of cases) {
    const { res, json } = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(res.status, 201, name);
    assert.equal(json.attachment.fileName, name);
    assert.equal(json.attachment.mimeType, mime);
    assert.equal(json.attachment.size, bytes.byteLength);
    assert.equal(json.attachment.recipientId, b.user.id);
    assert.ok(json.attachment.expiresAt > Date.now() + 29 * 86400_000);
    first ??= json.attachment;
  }
  // 파일명 sanitize: 경로/이중 확장자 제거
  const sneaky = await upload(env, a, {
    name: '../../evil.exe.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: b.user.id,
  });
  assert.equal(sneaky.res.status, 201);
  assert.equal(sneaky.json.attachment.fileName, 'evil_exe.png');
  // 파일 이벤트 전송 + 메타 포함 조회
  let res = await handle(req('/events', {
    method: 'POST', token: a.token,
    body: { to: b.user.id, type: 'file', attachmentId: first.id, body: '사진 봐봐' },
  }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/events?since=0', { token: b.token }), env);
  const { events } = await res.json();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'file');
  assert.equal(events[0].body, '사진 봐봐');
  assert.deepEqual(
    [events[0].attachment.id, events[0].attachment.fileName,
     events[0].attachment.mimeType, events[0].attachment.size],
    [first.id, '사진.png', 'image/png', PNG_BYTES.byteLength]);
  // 수신자 다운로드: 원본 바이트 + 안전 헤더
  res = await handle(req(`/attachments/${first.id}`, { token: b.token }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'image/png');
  assert.match(res.headers.get('Content-Disposition'), /^attachment;/);
  assert.ok(res.headers.get('Content-Disposition').includes(encodeURIComponent('사진.png')));
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Content-Security-Policy'), 'sandbox');
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG_BYTES);
  // 소유자도 다운로드 가능, 제3자는 404(존재 숨김), 없는 id도 404
  res = await handle(req(`/attachments/${first.id}`, { token: a.token }), env);
  assert.equal(res.status, 200);
  res = await handle(req(`/attachments/${first.id}`, { token: outsider.token }), env);
  assert.equal(res.status, 404);
  res = await handle(req('/attachments/00000000-0000-4000-8000-000000000000', { token: b.token }), env);
  assert.equal(res.status, 404);
  // 남의 첨부를 내 이벤트에 실을 수 없음, 대상 불일치 거부
  res = await handle(req('/events', {
    method: 'POST', token: b.token, body: { to: a.user.id, type: 'file', attachmentId: first.id },
  }), env);
  assert.equal(res.status, 404);
  await befriend(env, a, outsider);
  res = await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: outsider.user.id, type: 'file', attachmentId: first.id },
  }), env);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'attachment_target_mismatch');
});

test('첨부 차단: 악성 형식/위장/초과 용량/쿼터/권한 없는 대상', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  const stranger = (await register(env, 'c@example.com')).json;
  await befriend(env, a, b);
  const enc = new TextEncoder();
  const malicious = [
    // svg/html/js/실행파일/zip 확장자 자체 차단
    ['그림.svg', 'image/svg+xml', enc.encode('<svg onload=alert(1)>')],
    ['페이지.html', 'text/html', enc.encode('<html><script>alert(1)</script>')],
    ['코드.js', 'text/javascript', enc.encode('alert(1)')],
    ['설치.exe', 'application/octet-stream', new Uint8Array([0x4d, 0x5a, 1, 2, 3])],
    ['압축.zip', 'application/zip', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])],
    // 확장자/MIME 위장: 내용은 HTML인데 png로 선언
    ['사진.png', 'image/png', enc.encode('<html><script>alert(1)</script></html>')],
    // MIME 불일치: png 파일에 jpeg 선언
    ['사진.png', 'image/jpeg', PNG_BYTES],
    // txt로 위장한 HTML/SVG/스크립트/바이너리
    ['메모.txt', 'text/plain', enc.encode('<!DOCTYPE html><script>alert(1)</script>')],
    ['메모.txt', 'text/plain', enc.encode('<svg onload=alert(1)>')],
    ['메모.txt', 'text/plain', enc.encode('#!/bin/sh\nrm -rf /')],
    ['메모.txt', 'text/plain', new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03])],
    ['메모.txt', 'text/plain', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])],
    // pdf 매직 없음
    ['문서.pdf', 'application/pdf', enc.encode('그냥 텍스트')],
    // 영상 위장: MIME 불일치, 브랜드/DocType 불일치, 구조 없음
    ['영상.mp4', 'video/webm', MP4_BYTES],
    ['영상.webm', 'video/mp4', WEBM_BYTES],
    ['영상.mov', 'video/quicktime', MP4_BYTES], // isom 브랜드를 mov로 선언
    ['영상.mp4', 'video/mp4', MOV_BYTES], // qt 브랜드를 mp4로 선언
    ['영상.webm', 'video/webm', MATROSKA_BYTES], // DocType matroska
    ['영상.mp4', 'video/mp4', enc.encode('<html><script>alert(1)</script></html>')],
    ['영상.webm', 'video/webm', new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x84, 1, 2, 3])],
  ];
  for (const [name, mime, bytes] of malicious) {
    const { res } = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(res.status, 415, name);
  }
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM attachments').get().c, 0);
  // 2MB 초과 차단, 빈 파일 거부, 대상 헤더 누락/중복 거부
  const big = new Uint8Array(2 * 1024 * 1024 + 1);
  big.set(PNG_BYTES);
  let up = await upload(env, a, { name: '큰사진.png', mime: 'image/png', bytes: big, recipientId: b.user.id });
  assert.equal(up.res.status, 413);
  assert.equal(up.json.error, 'file_too_large');
  up = await upload(env, a, { name: '빈파일.txt', mime: 'text/plain', bytes: new Uint8Array(0), recipientId: b.user.id });
  assert.equal(up.res.status, 400);
  up = await upload(env, a, { name: '사진.png', mime: 'image/png', bytes: PNG_BYTES });
  assert.equal(up.res.status, 400);
  const both = await handle(req('/attachments', {
    method: 'POST', token: a.token, rawBody: PNG_BYTES,
    headers: {
      'X-File-Name': 'a.png', 'X-Mime-Type': 'image/png',
      'X-Group-Id': 'whatever-group', 'X-Recipient-Id': b.user.id,
    },
  }), env);
  assert.equal(both.status, 400);
  // 친구도 같은 그룹도 아닌 상대에게는 업로드 불가, 비멤버 그룹은 404
  up = await upload(env, a, { name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: stranger.user.id });
  assert.equal(up.res.status, 403);
  const { json: created } = await createGroup(env, b);
  up = await upload(env, a, { name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, groupId: created.group.id });
  assert.equal(up.res.status, 404);
  // 사용자 총량 쿼터: 합계 20MB를 채우면 추가 업로드 413
  const now = Date.now();
  env._sqlite.prepare(
    `INSERT INTO attachments (id, owner_id, recipient_id, file_name, mime_type, size, data, created_at, expires_at)
     VALUES (?, ?, ?, 'seed.png', 'image/png', ?, ?, ?, ?)`)
    .run('seed-quota-1', a.user.id, b.user.id, 20 * 1024 * 1024, PNG_BYTES, now, now + 86400_000);
  up = await upload(env, a, { name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: b.user.id });
  assert.equal(up.res.status, 413);
  assert.equal(up.json.error, 'attachment_quota_exceeded');
  env._sqlite.prepare('DELETE FROM attachments').run();
  // 개수 쿼터: 30개 채우면 413
  for (let i = 0; i < 30; i++) {
    env._sqlite.prepare(
      `INSERT INTO attachments (id, owner_id, recipient_id, file_name, mime_type, size, data, created_at, expires_at)
       VALUES (?, ?, ?, 'seed.png', 'image/png', 1, ?, ?, ?)`)
      .run(`seed-count-${i}`, a.user.id, b.user.id, PNG_BYTES, now, now + 86400_000);
  }
  up = await upload(env, a, { name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: b.user.id });
  assert.equal(up.res.status, 413);
});

test('그룹 파일 fan-out: 멤버 전원 수신·다운로드, 비멤버 차단, 차단 멤버 제외', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  const c = (await register(env, 'c@example.com', '씨')).json;
  const outsider = (await register(env, 'd@example.com', '디')).json;
  const { json: created } = await createGroup(env, a, '파일방');
  await joinGroup(env, b, created.inviteCode);
  await joinGroup(env, c, created.inviteCode);
  const up = await upload(env, a, {
    name: '단체사진.png', mime: 'image/png', bytes: PNG_BYTES, groupId: created.group.id,
  });
  assert.equal(up.res.status, 201);
  const attId = up.json.attachment.id;
  assert.equal(up.json.attachment.groupId, created.group.id);
  // 그룹 첨부를 직접 이벤트로 보내는 것은 거부(그룹 이벤트로만)
  let res = await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'file', attachmentId: attId },
  }), env);
  assert.equal(res.status, 403);
  // fan-out: 다른 멤버 2명에게 전달
  res = await handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token, body: { type: 'file', attachmentId: attId },
  }), env);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).delivered, 2);
  for (const member of [b, c]) {
    const ev = await (await handle(req('/events?since=0', { token: member.token }), env)).json();
    assert.equal(ev.events.length, 1);
    assert.equal(ev.events[0].type, 'file');
    assert.equal(ev.events[0].group_id, created.group.id);
    assert.equal(ev.events[0].attachment.id, attId);
    assert.equal(ev.events[0].attachment.fileName, '단체사진.png');
    const dl = await handle(req(`/attachments/${attId}`, { token: member.token }), env);
    assert.equal(dl.status, 200);
  }
  // 비멤버는 다운로드 404, 그룹 파일 이벤트도 404
  res = await handle(req(`/attachments/${attId}`, { token: outsider.token }), env);
  assert.equal(res.status, 404);
  res = await handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: outsider.token, body: { type: 'file', attachmentId: attId },
  }), env);
  assert.equal(res.status, 404);
  // c가 a를 차단하면 다음 fan-out에서 제외되고 다운로드도 차단
  await handle(req('/blocks', { method: 'POST', token: c.token, body: { targetId: a.user.id } }), env);
  const up2 = await upload(env, a, {
    name: '두번째.png', mime: 'image/png', bytes: PNG_BYTES, groupId: created.group.id,
  });
  assert.equal(up2.res.status, 201);
  res = await handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token, body: { type: 'file', attachmentId: up2.json.attachment.id },
  }), env);
  assert.equal((await res.json()).delivered, 1);
  res = await handle(req(`/attachments/${up2.json.attachment.id}`, { token: c.token }), env);
  assert.equal(res.status, 404);
  // 차단 관계인 개인 상대에게는 업로드도 차단(같은 그룹이어도)
  const up3 = await upload(env, a, {
    name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: c.user.id,
  });
  assert.equal(up3.res.status, 403);
});

test('첨부 만료·export 메타·계정 삭제 시 첨부 삭제', async () => {
  const { cleanup } = await import('./worker.js');
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await befriend(env, a, b);
  const up = await upload(env, a, {
    name: '메모.txt', mime: 'text/plain', bytes: TXT_BYTES, recipientId: b.user.id,
  });
  assert.equal(up.res.status, 201);
  const attId = up.json.attachment.id;
  await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'file', attachmentId: attId },
  }), env);
  // export에는 메타만, 원본 바이트 없음
  let res = await handle(req('/me/export', { token: a.token }), env);
  const exported = await res.json();
  assert.equal(exported.attachments.length, 1);
  assert.equal(exported.attachments[0].fileName, '메모.txt');
  assert.ok(!('data' in exported.attachments[0]));
  assert.ok(!JSON.stringify(exported).includes('안녕하세요 메모'));
  // 만료되면 다운로드 404 + 이벤트 메타 null + cleanup이 행 삭제
  env._sqlite.prepare('UPDATE attachments SET expires_at = ? WHERE id = ?')
    .run(Date.now() - 1000, attId);
  res = await handle(req(`/attachments/${attId}`, { token: b.token }), env);
  assert.equal(res.status, 404);
  res = await handle(req('/events?since=0', { token: b.token }), env);
  assert.equal((await res.json()).events[0].attachment, null);
  await cleanup(env);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM attachments').get().c, 0);
  // 계정 삭제하면 본인 첨부도 삭제
  const up2 = await upload(env, a, {
    name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: b.user.id,
  });
  assert.equal(up2.res.status, 201);
  res = await handle(req('/me', {
    method: 'DELETE', token: a.token, body: { password: 'password-1234' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM attachments').get().c, 0);
  res = await handle(req(`/attachments/${up2.json.attachment.id}`, { token: b.token }), env);
  assert.equal(res.status, 404);
});

test('카카오 클라이언트 시크릿: 있으면 토큰 교환에 포함, 없으면 기존 동작', async () => {
  const realFetch = globalThis.fetch;
  const tokenBodies = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('kauth.kakao.com/oauth/token')) {
      tokenBodies.push(new URLSearchParams(init.body));
      return Response.json({ access_token: 'kakao-access-token' });
    }
    if (String(url).includes('kapi.kakao.com/v2/user/me')) {
      return Response.json({ id: 424242, kakao_account: { profile: { nickname: '카카오친구' } } });
    }
    throw new Error('unexpected fetch: ' + url);
  };
  try {
    for (const [extra, expectSecret] of [
      [{ KAKAO_REST_API_KEY: 'rest-key', KAKAO_CLIENT_SECRET: 'the-secret' }, 'the-secret'],
      [{ KAKAO_REST_API_KEY: 'rest-key' }, null],
    ]) {
      const env = makeEnv(extra);
      const start = await handle(req(`/auth/oauth/kakao/start?${CONSENT_QUERY}`), env);
      assert.equal(start.status, 302);
      const state = new URL(start.headers.get('Location')).searchParams.get('state');
      const cb = await handle(req(`/auth/oauth/kakao/callback?code=auth-code&state=${state}`), env);
      assert.equal(cb.status, 302);
      assert.ok(cb.headers.get('Location').includes('code='), '교환 코드로 복귀');
      const body = tokenBodies.at(-1);
      assert.equal(body.get('client_id'), 'rest-key');
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('client_secret'), expectSecret);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('그룹코드 무차별 대입: 실패 10회 누적 시 사용자+IP 잠금, 다른 IP는 가능', async () => {
  const env = makeEnv();
  const owner = (await register(env, 'owner@example.com')).json;
  const guest = (await register(env, 'guest@example.com')).json;
  const created = await (await handle(req('/groups', {
    method: 'POST', token: owner.token, body: { name: '우리 그룹' },
  }), env)).json();
  const ip = '203.0.113.7';
  // 틀린 코드 10회 → 전부 404, 11번째부터 잠금(맞는 코드여도)
  for (let i = 0; i < 10; i++) {
    const res = await handle(req('/groups/join', {
      method: 'POST', token: guest.token, ip, body: { code: 'AAAA-AAAA-AAAA' },
    }), env);
    assert.equal(res.status, 404, `시도 ${i + 1}`);
  }
  const locked = await handle(req('/groups/join', {
    method: 'POST', token: guest.token, ip, body: { code: created.inviteCode },
  }), env);
  assert.equal(locked.status, 429);
  assert.equal((await locked.json()).error, 'join_locked');
  // IP 원문이 DB에 남지 않는다(해시 키만)
  const keys = env._sqlite.prepare('SELECT key FROM login_attempts').all().map((r) => r.key);
  assert.ok(keys.length >= 2 && keys.every((k) => /^[0-9a-f]{64}$/.test(k) && !k.includes(ip)));
  // 다른 IP에서는 정상 가입되고, 성공하면 본인 실패 카운트가 지워진다
  const joined = await handle(req('/groups/join', {
    method: 'POST', token: guest.token, ip: '203.0.113.8', body: { code: created.inviteCode },
  }), env);
  assert.equal(joined.status, 201);
});

test('그룹코드 무차별 대입: 같은 IP 다계정 실패 30회면 IP 잠금', async () => {
  const env = makeEnv();
  const ip = '203.0.113.99';
  // 계정 3개가 각자 10회씩 실패하면 IP 카운트가 30에 닿는다
  for (let u = 0; u < 3; u++) {
    const user = (await register(env, `attacker${u}@example.com`)).json;
    for (let i = 0; i < 10; i++) {
      const res = await handle(req('/groups/join', {
        method: 'POST', token: user.token, ip, body: { code: 'BBBB-BBBB-BBBB' },
      }), env);
      assert.equal(res.status, 404);
    }
  }
  // 새 계정이라도 같은 IP면 잠긴다
  const fresh = (await register(env, 'fresh@example.com')).json;
  const res = await handle(req('/groups/join', {
    method: 'POST', token: fresh.token, ip, body: { code: 'CCCC-CCCC-CCCC' },
  }), env);
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'join_locked');
  // 다른 IP의 새 계정은 영향 없음
  const ok = await handle(req('/groups/join', {
    method: 'POST', token: fresh.token, ip: '203.0.113.100', body: { code: 'CCCC-CCCC-CCCC' },
  }), env);
  assert.equal(ok.status, 404);
});

test('첨부 폴리글롯 차단: 정상 파일 뒤에 붙인 ZIP/스크립트 거부', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com')).json;
  const b = (await register(env, 'b@example.com')).json;
  await befriend(env, a, b);
  const enc = new TextEncoder();
  const zipTail = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
  const concat = (...parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  };
  const polyglots = [
    ['사진.png', 'image/png', concat(PNG_BYTES, zipTail)], // PNG 뒤 ZIP
    ['사진.png', 'image/png', concat(PNG_BYTES, enc.encode('<script>alert(1)</script>'))],
    ['움짤.gif', 'image/gif', concat(GIF_BYTES, zipTail)], // GIFAR
    ['그림.webp', 'image/webp', concat(WEBP_BYTES, zipTail)], // RIFF 크기 불일치
    ['사진.jpg', 'image/jpeg', concat(JPEG_BYTES, zipTail)], // JPEG 뒤 ZIP
    ['문서.pdf', 'application/pdf', enc.encode('%PDF-1.7\n본문만 있고 EOF 없음')],
    // 머리말만 흉내 낸 가짜 PNG(IHDR 없음)
    ['사진.png', 'image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])],
    // 영상 뒤에 붙인 ZIP/스크립트, moov/mdat 없는 ftyp만, 잘린 박스
    ['영상.mp4', 'video/mp4', concat(MP4_BYTES, zipTail)],
    ['영상.mp4', 'video/mp4', concat(MP4_BYTES, enc.encode('<script>alert(1)</script>'))],
    ['영상.mov', 'video/quicktime', concat(MOV_BYTES, zipTail)],
    ['영상.webm', 'video/webm', concat(WEBM_BYTES, zipTail)],
    ['영상.webm', 'video/webm', concat(WEBM_SIZED_BYTES, zipTail)],
    ['영상.webm', 'video/webm', concat(WEBM_BYTES, enc.encode('<script>alert(1)</script>'))],
    ['영상.mp4', 'video/mp4', new Uint8Array(bmffBox('ftyp',
      [...ascii('isom'), 0, 0, 2, 0, ...ascii('isom')]))],
    ['영상.mp4', 'video/mp4', MP4_BYTES.slice(0, MP4_BYTES.length - 3)],
    ['영상.webm', 'video/webm', WEBM_BYTES.slice(0, WEBM_BYTES.length - 2)],
  ];
  for (const [name, mime, bytes] of polyglots) {
    const { res } = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(res.status, 415, name);
  }
  // 정상 파일과 0 패딩만 붙은 파일은 통과
  for (const [name, mime, bytes] of [
    ['사진.png', 'image/png', PNG_BYTES],
    ['사진.png', 'image/png', concat(PNG_BYTES, new Uint8Array([0, 0, 0]))],
    ['사진.jpg', 'image/jpeg', JPEG_BYTES],
    ['움짤.gif', 'image/gif', GIF_BYTES],
    ['그림.webp', 'image/webp', WEBP_BYTES],
    ['문서.pdf', 'application/pdf', PDF_BYTES],
    ['영상.mp4', 'video/mp4', MP4_BYTES],
    ['영상.mp4', 'video/mp4', concat(MP4_BYTES, new Uint8Array([0, 0, 0]))],
    ['영상.mov', 'video/quicktime', MOV_BYTES],
    ['영상.webm', 'video/webm', WEBM_BYTES],
    ['영상.webm', 'video/webm', WEBM_SIZED_BYTES],
  ]) {
    const { res } = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(res.status, 201, name);
  }
});

test('첨부 영상 다운로드: inline + Range(206/416) + HEAD, 2MB 제한 유지', async () => {
  const env = makeEnv();
  const a = (await register(env, 'a@example.com', '에이')).json;
  const b = (await register(env, 'b@example.com', '비')).json;
  const outsider = (await register(env, 'c@example.com', '씨')).json;
  await befriend(env, a, b);
  const up = await upload(env, a, {
    name: '영상.mp4', mime: 'video/mp4', bytes: MP4_BYTES, recipientId: b.user.id,
  });
  assert.equal(up.res.status, 201);
  const id = up.json.attachment.id;
  const total = MP4_BYTES.byteLength;
  const download = (user, headers = {}, method = 'GET') =>
    handle(req(`/attachments/${id}`, { method, token: user.token, headers }), env);
  // 전체 다운로드: inline + 정확한 Content-Type + Accept-Ranges/ETag
  let res = await download(b);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'video/mp4');
  assert.match(res.headers.get('Content-Disposition'), /^inline;/);
  assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(res.headers.get('Content-Length'), String(total));
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Content-Security-Policy'), 'sandbox');
  const etag = res.headers.get('ETag');
  assert.ok(etag);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), MP4_BYTES);
  // Range: 닫힌 구간/열린 구간/suffix/끝 초과 clamp
  for (const [range, start, end] of [
    ['bytes=4-11', 4, 11], ['bytes=10-', 10, total - 1],
    ['bytes=-5', total - 5, total - 1], [`bytes=0-${total + 999}`, 0, total - 1],
  ]) {
    res = await download(b, { Range: range });
    assert.equal(res.status, 206, range);
    assert.equal(res.headers.get('Content-Range'), `bytes ${start}-${end}/${total}`);
    assert.equal(res.headers.get('Content-Length'), String(end - start + 1));
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), MP4_BYTES.slice(start, end + 1));
  }
  // 범위 밖은 416, 다중 Range/형식 오류는 무시하고 200 전체
  res = await download(b, { Range: `bytes=${total}-` });
  assert.equal(res.status, 416);
  assert.equal(res.headers.get('Content-Range'), `bytes */${total}`);
  for (const range of ['bytes=0-1,3-4', 'items=0-1', 'bytes=9-3']) {
    res = await download(b, { Range: range });
    assert.equal(res.status, 200, range);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), MP4_BYTES);
  }
  // If-Range: ETag 일치 시에만 Range 적용
  res = await download(b, { Range: 'bytes=0-3', 'If-Range': etag });
  assert.equal(res.status, 206);
  res = await download(b, { Range: 'bytes=0-3', 'If-Range': '"stale"' });
  assert.equal(res.status, 200);
  // HEAD: 본문 없이 헤더만
  res = await download(b, {}, 'HEAD');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Length'), String(total));
  assert.equal((await res.arrayBuffer()).byteLength, 0);
  // 권한 없는 사용자는 Range 요청이어도 404
  res = await download(outsider, { Range: 'bytes=0-3' });
  assert.equal(res.status, 404);
  // webm/mov도 inline + 정확한 Content-Type
  for (const [name, mime, bytes] of [
    ['영상.webm', 'video/webm', WEBM_BYTES],
    ['영상.mov', 'video/quicktime', MOV_BYTES],
  ]) {
    const video = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(video.res.status, 201, name);
    res = await handle(req(`/attachments/${video.json.attachment.id}`, { token: b.token }), env);
    assert.equal(res.status, 200, name);
    assert.equal(res.headers.get('Content-Type'), mime);
    assert.match(res.headers.get('Content-Disposition'), /^inline;/);
  }
  // 영상도 2MB(약 1.99MB) 제한 그대로
  const big = new Uint8Array(2 * 1024 * 1024 + 1);
  big.set(MP4_BYTES);
  const tooBig = await upload(env, a, {
    name: '큰영상.mp4', mime: 'video/mp4', bytes: big, recipientId: b.user.id,
  });
  assert.equal(tooBig.res.status, 413);
  assert.equal(tooBig.json.error, 'file_too_large');
});

// ---------- 자체 캐릭터 공유 ----------
function pixelCharacter(name, filled = 10, size = 14) {
  const total = size * size;
  return {
    name, size, palette: ['#ff0000', '#00FF00'],
    pixels: '0'.repeat(filled) + '1'.repeat(Math.max(0, total - filled - 1)) + '.',
  };
}
async function shareCharacter(env, author, body) {
  const res = await handle(req('/shared-characters', {
    method: 'POST', token: author.token, body,
  }), env);
  return { res, json: await res.json() };
}
async function approveCharacter(env, admin, id) {
  const res = await handle(req(`/admin/shared-characters/${id}/approve`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  return (await res.json()).character;
}
async function makeAdmin(env, email = 'admin@example.com') {
  const admin = (await register(env, email, '관리자')).json;
  env.ADMIN_USER_IDS = admin.user.id;
  return admin;
}

test('자체 캐릭터: 등록은 심사 대기 비노출, 관리자 승인 후 목록/랭킹/좋아요/즐겨찾기', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author@example.com', '작가')).json;
  const fan = (await register(env, 'fan@example.com', '팬')).json;
  const fan2 = (await register(env, 'fan2@example.com', '팬둘')).json;

  const first = await shareCharacter(env, author, pixelCharacter('첫째', 10));
  assert.equal(first.res.status, 201);
  assert.equal(first.json.character.status, 'pending_review');
  assert.deepEqual(first.json.character.palette, ['#FF0000', '#00FF00']); // 대문자 정규화
  const second = await shareCharacter(env, author, pixelCharacter('둘째', 20));
  const third = await shareCharacter(env, author, pixelCharacter('셋째', 30));

  // 승인 전: 목록/랭킹 비노출, 타인 상세/좋아요 404, 본인은 상태 확인 가능
  let res = await handle(req('/shared-characters', { token: fan.token }), env);
  let list = await res.json();
  assert.deepEqual(list.characters, []);
  assert.deepEqual(list.ranking, []);
  res = await handle(req(`/shared-characters/${first.json.character.id}`, { token: fan.token }), env);
  assert.equal(res.status, 404);
  res = await handle(req(`/shared-characters/${first.json.character.id}/like`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.equal(res.status, 404);
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  assert.equal((await res.json()).characters.length, 3);
  // 일반 회원은 승인 불가
  res = await handle(req(`/admin/shared-characters/${first.json.character.id}/approve`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.equal(res.status, 403);
  // 심사 큐: 오래된 순
  res = await handle(req('/admin/shared-characters', { token: admin.token }), env);
  const queue = await res.json();
  assert.equal(queue.status, 'pending_review');
  assert.deepEqual(queue.characters.map((c) => c.name), ['첫째', '둘째', '셋째']);
  assert.equal(queue.characters[0].aiVerdict, 'unavailable'); // AI 바인딩 없음

  for (const c of [first, second, third]) {
    const approved = await approveCharacter(env, admin, c.json.character.id);
    assert.equal(approved.status, 'visible');
  }
  // 좋아요: 셋째 2, 첫째 1, 둘째 0 → 랭킹 셋째>첫째>둘째
  for (const [user, target] of [[fan, third], [fan2, third], [fan, first]]) {
    res = await handle(req(`/shared-characters/${target.json.character.id}/like`, {
      method: 'POST', token: user.token, body: {},
    }), env);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).liked, true);
  }
  res = await handle(req('/shared-characters?sort=likes', { token: fan.token }), env);
  list = await res.json();
  assert.deepEqual(list.characters.map((c) => c.name), ['셋째', '첫째', '둘째']);
  assert.deepEqual(list.ranking.map((c) => [c.rank, c.name]),
    [[1, '셋째'], [2, '첫째'], [3, '둘째']]);
  assert.equal(list.characters[0].likeCount, 2);
  assert.equal(list.characters[0].liked, true);
  assert.equal(list.characters[0].author.name, '작가');
  assert.equal(list.total, 3);
  // 최신순은 등록 역순, rank는 랭킹 기준으로 붙는다
  res = await handle(req('/shared-characters?sort=latest&limit=2', { token: fan.token }), env);
  list = await res.json();
  assert.deepEqual(list.characters.map((c) => c.name), ['셋째', '둘째']);
  assert.equal(list.characters[0].rank, 1);
  assert.equal(list.nextOffset, 2);
  // 좋아요 토글 해제
  res = await handle(req(`/shared-characters/${third.json.character.id}/like`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.deepEqual(await res.json(), { ok: true, liked: false, likeCount: 1 });
  // 즐겨찾기 토글 + 내 즐겨찾기 목록
  res = await handle(req(`/shared-characters/${second.json.character.id}/favorite`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.deepEqual(await res.json(), { ok: true, favorited: true, favoriteCount: 1 });
  res = await handle(req('/me/favorite-characters', { token: fan.token }), env);
  const favorites = await res.json();
  assert.deepEqual(favorites.characters.map((c) => c.name), ['둘째']);
  assert.equal(favorites.characters[0].favorited, true);
  res = await handle(req(`/shared-characters/${second.json.character.id}/favorite`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.equal((await res.json()).favorited, false);
  // 잘못된 정렬/페이징
  for (const path of ['/shared-characters?sort=new', '/shared-characters?limit=0',
    '/shared-characters?limit=51', '/shared-characters?offset=-1']) {
    res = await handle(req(path, { token: fan.token }), env);
    assert.equal(res.status, 400, path);
  }
  // 차단한 작성자의 캐릭터는 목록에서 숨김
  await handle(req('/blocks', {
    method: 'POST', token: fan.token, body: { targetId: author.user.id },
  }), env);
  res = await handle(req('/shared-characters', { token: fan.token }), env);
  assert.deepEqual((await res.json()).characters, []);
});

test('자체 캐릭터 랭킹: 좋아요순 상위 10개까지, 목록 rank 배지는 3위까지만', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  // 등록 일일 한도(작성자당 5개)가 있어 작성자 3명이 나눠 올린다
  const authors = [];
  for (let i = 0; i < 3; i += 1) {
    authors.push((await register(env, `rank-author${i}@example.com`, '작가')).json);
  }
  const fan = (await register(env, 'rank-fan@example.com', '팬')).json;

  // 공개 캐릭터 12개 등록·승인(그림이 서로 달라야 하므로 채운 칸 수를 달리한다)
  const created = [];
  for (let i = 0; i < 12; i += 1) {
    const { res, json } = await shareCharacter(
      env, authors[i % authors.length], pixelCharacter(`순위${i + 1}`, 10 + i));
    assert.equal(res.status, 201);
    await approveCharacter(env, admin, json.character.id);
    created.push(json.character);
  }
  // 마지막(12번째) 캐릭터에만 좋아요 1개 → 1위로 올라오고,
  // 나머지는 동률이라 먼저 등록된 순으로 2위부터 이어진다.
  let res = await handle(req(`/shared-characters/${created[11].id}/like`, {
    method: 'POST', token: fan.token, body: {},
  }), env);
  assert.equal(res.status, 200);

  res = await handle(req('/shared-characters?sort=latest&limit=30', { token: fan.token }), env);
  const list = await res.json();
  // 랭킹은 상위 10개 상한: 12위·11위(순위10·순위11)는 빠진다
  assert.equal(list.ranking.length, 10);
  assert.deepEqual(list.ranking.map((c) => [c.rank, c.name]), [
    [1, '순위12'], [2, '순위1'], [3, '순위2'], [4, '순위3'], [5, '순위4'],
    [6, '순위5'], [7, '순위6'], [8, '순위7'], [9, '순위8'], [10, '순위9'],
  ]);
  assert.equal(list.ranking[0].likeCount, 1);
  // 목록(characters) rank 배지는 1·2·3위만: 4위(순위3)부터는 null
  const rankByName = new Map(list.characters.map((c) => [c.name, c.rank]));
  assert.equal(rankByName.get('순위12'), 1);
  assert.equal(rankByName.get('순위1'), 2);
  assert.equal(rankByName.get('순위2'), 3);
  assert.equal(rankByName.get('순위3'), null);
  assert.equal(rankByName.get('순위9'), null);
  assert.equal(list.characters.filter((c) => c.rank != null).length, 3);
});

test('자체 캐릭터 랭킹 동점: 공유 수 우선, 그다음 먼저 기록에 도달한 순', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const author = (await register(env, 'tie-author@example.com', '작가')).json;
  const fan = (await register(env, 'tie-fan@example.com', '팬')).json;
  const fan2 = (await register(env, 'tie-fan2@example.com', '팬둘')).json;
  const fan3 = (await register(env, 'tie-fan3@example.com', '팬셋')).json;

  const chars = {};
  for (const [key, name, filled] of [['a', '동점갑', 41], ['b', '동점을', 42], ['c', '동점병', 43]]) {
    const { res, json } = await shareCharacter(env, author, pixelCharacter(name, filled));
    assert.equal(res.status, 201);
    await approveCharacter(env, admin, json.character.id);
    chars[key] = json.character;
  }
  const like = async (user, target) => {
    const res = await handle(req(`/shared-characters/${target.id}/like`, {
      method: 'POST', token: user.token, body: {},
    }), env);
    assert.equal(res.status, 200);
  };
  const applyShared = async (user, target) => {
    const res = await handle(req('/me/character', {
      method: 'PUT', token: user.token,
      body: { custom: { source: 'shared', id: target.id } },
    }), env);
    assert.equal(res.status, 200);
  };
  // 셋 다 좋아요 1개로 동점
  for (const target of [chars.a, chars.b, chars.c]) await like(fan, target);
  // 공유 수: 을=2(fan2 적용 + fan3 복사본), 갑=1, 병=1
  await applyShared(fan2, chars.b);
  await applyShared(fan2, chars.b); // 같은 사용자 재적용은 중복 카운트 안 함
  await applyShared(author, chars.b); // 작성자 본인 적용은 제외
  const copyBody = { ...pixelCharacter('을복사본', 44), sourceSharedCharacterId: chars.b.id };
  let res = await handle(req('/me/custom-characters', {
    method: 'POST', token: fan3.token, body: copyBody,
  }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/me/custom-characters', {
    method: 'POST', token: fan3.token, body: copyBody,
  }), env);
  assert.equal((await res.json()).duplicate, true); // 재복사도 중복 카운트 안 함
  await applyShared(fan2, chars.a);
  await applyShared(fan3, chars.c);

  // 도달 시각을 고정한다: 갑은 3000, 병은 2000에 현재 기록(좋아요1+공유1)에
  // 도달 → 병이 앞. 을은 도달이 가장 늦어도 공유 수가 많아 1위.
  const setEventTimes = (characterId, likeAt, shareAt) => {
    env._sqlite.prepare(
      'UPDATE shared_character_likes SET created_at = ? WHERE character_id = ?')
      .run(likeAt, characterId);
    env._sqlite.prepare(
      'UPDATE shared_character_shares SET created_at = ? WHERE character_id = ?')
      .run(shareAt, characterId);
  };
  setEventTimes(chars.a.id, 1000, 3000);
  setEventTimes(chars.b.id, 1000, 9000);
  setEventTimes(chars.c.id, 1000, 2000);

  res = await handle(req('/shared-characters?sort=likes', { token: fan.token }), env);
  const list = await res.json();
  assert.deepEqual(list.ranking.map((c) => [c.rank, c.name, c.likeCount, c.shareCount]), [
    [1, '동점을', 1, 2],
    [2, '동점병', 1, 1],
    [3, '동점갑', 1, 1],
  ]);
  // 좋아요순 목록도 같은 동점 규칙을 따른다
  assert.deepEqual(list.characters.map((c) => c.name), ['동점을', '동점병', '동점갑']);
});

test('자체 캐릭터 검증: 크기/팔레트/픽셀/이름 금칙, 개인 사용은 금칙 없음', async () => {
  const env = makeEnv();
  const user = (await register(env, 'a@example.com')).json;
  const good = pixelCharacter('정상', 10);
  const badBodies = [
    { ...good, size: 15, pixels: '0'.repeat(225) },
    { ...good, size: '14' },
    { ...good, palette: [] },
    { ...good, palette: Array.from({ length: 37 }, () => '#FF0000') },
    { ...good, palette: ['red'] },
    { ...good, palette: ['#FF00'] },
    { ...good, pixels: '0'.repeat(195) },
    { ...good, pixels: '2' + '0'.repeat(195) }, // 팔레트 범위 밖 인덱스
    { ...good, pixels: 'x' + '0'.repeat(195) },
    { ...good, pixels: '.'.repeat(196) }, // 전부 투명
    { ...good, name: '' },
    { ...good, name: '가'.repeat(21) },
    { ...good, name: '<b>이름</b>' },
    { ...good, name: '시 발이' }, // 공백 우회 금칙어
    { ...good, name: '관리자' }, // 사칭
    { ...good, name: 'official cat' },
  ];
  for (const body of badBodies) {
    const { res } = await shareCharacter(env, user, body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
  }
  // 인증 없으면 등록/목록 차단
  let res = await handle(req('/shared-characters', { method: 'POST', body: good }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/shared-characters'), env);
  assert.equal(res.status, 401);
  // 개인 복사본은 이름 금칙 심사 없음(본인 사용 제한 없음)
  res = await handle(req('/me/custom-characters', {
    method: 'POST', token: user.token, body: { ...good, name: '시발이' },
  }), env);
  assert.equal(res.status, 201);
  // 28/56 크기도 가능
  for (const size of [28, 56]) {
    const body = pixelCharacter('크기' + size, 5, size);
    res = await handle(req('/me/custom-characters', {
      method: 'POST', token: user.token, body,
    }), env);
    assert.equal(res.status, 201, 'size ' + size);
    assert.equal((await res.json()).character.pixels.length, size * size);
  }
});

test('공유 등록 제한: 하루 5개(삭제 포함), 중복 등록은 기존 반환', async () => {
  const env = makeEnv();
  const user = (await register(env, 'a@example.com')).json;
  let last;
  for (let i = 0; i < 5; i++) {
    last = await shareCharacter(env, user, pixelCharacter('캐릭' + i, 10 + i));
    assert.equal(last.res.status, 201);
  }
  const over = await shareCharacter(env, user, pixelCharacter('여섯째', 99));
  assert.equal(over.res.status, 429);
  assert.equal(over.json.error, 'daily_character_limit');
  // 동일 캐릭터 재등록은 제한과 무관하게 기존 행 반환
  const dup = await shareCharacter(env, user, pixelCharacter('캐릭0', 10));
  assert.equal(dup.res.status, 200);
  assert.equal(dup.json.duplicate, true);
  // 삭제해도 하루 제한은 풀리지 않는다
  let res = await handle(req(`/shared-characters/${last.json.character.id}`, {
    method: 'DELETE', token: user.token,
  }), env);
  assert.equal(res.status, 200);
  const afterDelete = await shareCharacter(env, user, pixelCharacter('새캐릭', 77));
  assert.equal(afterDelete.res.status, 429);
  // 타인 캐릭터 삭제 시도 404
  const other = (await register(env, 'b@example.com')).json;
  res = await handle(req(`/shared-characters/${dup.json.character.id}`, {
    method: 'DELETE', token: other.token,
  }), env);
  assert.equal(res.status, 404);
});

test('즐겨찾기 수정본은 본인 복사본으로만 저장, 그룹 멤버에 적용 반영', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author@example.com', '작가')).json;
  const fan = (await register(env, 'fan@example.com', '팬')).json;
  const shared = await shareCharacter(env, author, pixelCharacter('원본', 10));
  await approveCharacter(env, admin, shared.json.character.id);
  const sharedId = shared.json.character.id;
  await handle(req(`/shared-characters/${sharedId}/favorite`, {
    method: 'POST', token: fan.token, body: {},
  }), env);

  // 그룹을 만들어 멤버 조회로 확인
  const { json: created } = await createGroup(env, fan);
  await joinGroup(env, author, created.inviteCode);
  const fanMember = async () =>
    (await myGroups(env, author))[0].members.find((m) => m.id === fan.user.id);

  // 공유 캐릭터 그대로 적용
  let res = await handle(req('/me/character', {
    method: 'PUT', token: fan.token, body: { custom: { source: 'shared', id: sharedId } },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).character.custom.name, '원본');
  assert.equal((await fanMember()).customCharacter.pixels, shared.json.character.pixels);
  // 내 정보에도 적용 캐릭터 포함
  res = await handle(req('/me', { token: fan.token }), env);
  assert.equal((await res.json()).user.customCharacter.id, sharedId);

  // 수정본을 복사본으로 저장+적용: 원본은 그대로
  const modified = pixelCharacter('내수정본', 50);
  res = await handle(req('/me/custom-characters', {
    method: 'POST', token: fan.token,
    body: { ...modified, sourceSharedCharacterId: sharedId, apply: true },
  }), env);
  assert.equal(res.status, 201);
  const copy = (await res.json()).character;
  assert.equal(copy.sourceSharedCharacterId, sharedId);
  assert.equal(copy.applied, true);
  assert.equal((await fanMember()).customCharacter.name, '내수정본');
  res = await handle(req(`/shared-characters/${sharedId}`, { token: author.token }), env);
  assert.equal((await res.json()).character.pixels, shared.json.character.pixels);
  // 복사본 수정은 그룹에 바로 반영, 원본 무영향
  res = await handle(req(`/me/custom-characters/${copy.id}`, {
    method: 'PUT', token: fan.token, body: pixelCharacter('또수정', 60),
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await fanMember()).customCharacter.name, '또수정');
  // 타인은 복사본 수정/삭제/적용 불가
  for (const [method, path, body] of [
    ['PUT', `/me/custom-characters/${copy.id}`, pixelCharacter('탈취', 1)],
    ['DELETE', `/me/custom-characters/${copy.id}`, undefined],
    ['PUT', '/me/character', { custom: { source: 'mine', id: copy.id } }],
  ]) {
    res = await handle(req(path, { method, token: author.token, body }), env);
    assert.equal(res.status, 404, method + ' ' + path);
  }
  // 없는 출처 지정 404
  res = await handle(req('/me/custom-characters', {
    method: 'POST', token: fan.token,
    body: { ...pixelCharacter('출처없음', 3), sourceSharedCharacterId: 'no-such-id-1234' },
  }), env);
  assert.equal(res.status, 404);
  // 프리셋 선택 시 커스텀 적용 해제
  res = await handle(req('/me/character', {
    method: 'PUT', token: fan.token, body: { variant: 'bun', color: '#112233' },
  }), env);
  assert.equal((await res.json()).character.custom, null);
  assert.equal((await fanMember()).customCharacter, null);
  assert.equal((await fanMember()).characterVariant, 'bun');
  // 다시 공유본 적용 후 작성자가 삭제하면 그룹은 프리셋 폴백, 즐겨찾기에서도 제외
  await handle(req('/me/character', {
    method: 'PUT', token: fan.token, body: { custom: { source: 'shared', id: sharedId } },
  }), env);
  assert.ok((await fanMember()).customCharacter);
  res = await handle(req(`/shared-characters/${sharedId}`, {
    method: 'DELETE', token: author.token,
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await fanMember()).customCharacter, null);
  res = await handle(req('/me/favorite-characters', { token: fan.token }), env);
  assert.deepEqual((await res.json()).characters, []);
  // 복사본은 원본 삭제와 무관하게 남아 있다
  res = await handle(req('/me/custom-characters', { token: fan.token }), env);
  assert.equal((await res.json()).characters.length, 1);
});

test('신고 누적 5명 자동 숨김, 관리자 해제 시 카운트 리셋', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author@example.com', '작가')).json;
  const shared = await shareCharacter(env, author, pixelCharacter('신고대상', 10));
  const id = shared.json.character.id;
  await approveCharacter(env, admin, id);
  // 본인 신고 불가
  let res = await handle(req(`/shared-characters/${id}/report`, {
    method: 'POST', token: author.token, body: { reason: '내꺼' },
  }), env);
  assert.equal(res.status, 400);
  const reporters = [];
  for (let i = 0; i < 5; i++) {
    reporters.push((await register(env, `r${i}@example.com`)).json);
  }
  // 자동 숨김은 가입 24시간 지난 신고자만 센다(담합 방지). 기존 계정으로 만든다.
  env._sqlite.prepare('UPDATE users SET created_at = ? WHERE email LIKE ?')
    .run(Date.now() - 48 * 3600_000, 'r%@example.com');
  for (let i = 0; i < 4; i++) {
    res = await handle(req(`/shared-characters/${id}/report`, {
      method: 'POST', token: reporters[i].token, body: { reason: '부적절해요' },
    }), env);
    assert.deepEqual(await res.json(), { ok: true, hidden: false });
  }
  // 중복 신고는 카운트에 안 들어간다
  res = await handle(req(`/shared-characters/${id}/report`, {
    method: 'POST', token: reporters[0].token, body: {},
  }), env);
  assert.deepEqual(await res.json(), { ok: true, alreadyReported: true, hidden: false });
  // 5번째 신고자에서 자동 숨김
  res = await handle(req(`/shared-characters/${id}/report`, {
    method: 'POST', token: reporters[4].token, body: {},
  }), env);
  assert.deepEqual(await res.json(), { ok: true, hidden: true });
  res = await handle(req('/shared-characters', { token: reporters[0].token }), env);
  assert.deepEqual((await res.json()).characters, []);
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  const mine = (await res.json()).characters[0];
  assert.equal(mine.status, 'hidden');
  assert.match(mine.moderationNote, /자동으로 숨김/);
  assert.equal(mine.openReportCount, 5);
  // 관리자 해제 → 다시 공개, 신고 카운트 리셋이라 같은 사람이 다시 신고 가능
  res = await handle(req(`/admin/shared-characters/${id}/unhide`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal((await res.json()).character.status, 'visible');
  res = await handle(req(`/shared-characters/${id}/report`, {
    method: 'POST', token: reporters[0].token, body: {},
  }), env);
  assert.equal(res.status, 201);
});

test('관리자 심사: AI 플래그는 자동 거절 아님, 거절/승인 번복/숨김/삭제', async () => {
  const env = makeEnv({
    AI: { run: async () => ({ response: '{"flagged": true, "reason": "possible nudity"}' }) },
  });
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author@example.com', '작가')).json;
  const shared = await shareCharacter(env, author, pixelCharacter('의심캐릭', 10));
  const id = shared.json.character.id;
  // AI가 플래그해도 자동 거절 없이 심사 대기 상태
  assert.equal(shared.json.character.status, 'pending_review');
  let res = await handle(req('/admin/shared-characters', { token: admin.token }), env);
  const queue = await res.json();
  assert.equal(queue.characters[0].aiVerdict, 'flagged');
  assert.equal(queue.characters[0].aiReason, 'possible nudity');
  // 작성자에게는 AI 판정이 보이지 않는다
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  assert.equal((await res.json()).characters[0].aiVerdict, undefined);
  // 거절 + 사유 노출
  res = await handle(req(`/admin/shared-characters/${id}/reject`, {
    method: 'POST', token: admin.token, body: { reason: '성적 표현이 있어요' },
  }), env);
  assert.equal((await res.json()).character.status, 'rejected');
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  const mine = (await res.json()).characters[0];
  assert.equal(mine.status, 'rejected');
  assert.equal(mine.moderationNote, '성적 표현이 있어요');
  // 거절된 동일 그림 재등록은 기존 거절 행 반환
  const again = await shareCharacter(env, author, pixelCharacter('의심캐릭', 10));
  assert.equal(again.json.character.status, 'rejected');
  assert.equal(again.json.duplicate, true);
  // 승인으로 번복 가능 → 공개, 관리자 숨김 → 비노출, 삭제 → 본인 목록에서도 제외
  await approveCharacter(env, admin, id);
  res = await handle(req('/shared-characters', { token: author.token }), env);
  assert.equal((await res.json()).characters.length, 1);
  res = await handle(req(`/admin/shared-characters/${id}/hide`, {
    method: 'POST', token: admin.token, body: { reason: '확인 중' },
  }), env);
  assert.equal((await res.json()).character.status, 'hidden');
  res = await handle(req('/shared-characters', { token: author.token }), env);
  assert.deepEqual((await res.json()).characters, []);
  res = await handle(req(`/admin/shared-characters/${id}`, {
    method: 'DELETE', token: admin.token,
  }), env);
  assert.equal((await res.json()).character.status, 'deleted');
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  assert.deepEqual((await res.json()).characters, []);
  // 감사 로그 기록
  res = await handle(req('/admin/audit', { token: admin.token }), env);
  const actions = (await res.json()).audit.map((a) => a.action);
  for (const action of ['reject_character', 'approve_character', 'hide_character', 'delete_character']) {
    assert.ok(actions.includes(action), action);
  }
  // 심사 대기 캐릭터에 hide는 상태 오류(거절을 써야 함)
  const pending = await shareCharacter(env, author, pixelCharacter('대기중', 33));
  res = await handle(req(`/admin/shared-characters/${pending.json.character.id}/hide`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 409);
});

test('AI 사전 심사 clear여도 관리자 승인 전에는 비노출, AI 오류 시 큐로', async () => {
  const env = makeEnv({
    AI: { run: async () => ({ response: '{"flagged": false, "reason": "cute cat"}' }) },
  });
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author@example.com')).json;
  const shared = await shareCharacter(env, author, pixelCharacter('고양이', 10));
  assert.equal(shared.json.character.status, 'pending_review');
  let res = await handle(req('/shared-characters', { token: author.token }), env);
  assert.deepEqual((await res.json()).characters, []);
  res = await handle(req('/admin/shared-characters', { token: admin.token }), env);
  assert.equal((await res.json()).characters[0].aiVerdict, 'clear');

  const env2 = makeEnv({ AI: { run: async () => { throw new Error('quota'); } } });
  const admin2 = await makeAdmin(env2);
  const author2 = (await register(env2, 'author@example.com')).json;
  const shared2 = await shareCharacter(env2, author2, pixelCharacter('고양이', 10));
  assert.equal(shared2.res.status, 201);
  res = await handle(req('/admin/shared-characters', { token: admin2.token }), env2);
  assert.equal((await res.json()).characters[0].aiVerdict, 'unavailable');
});

test('내 복사본 상한 50개, 적용 해제(custom:null)', async () => {
  const env = makeEnv();
  const user = (await register(env, 'a@example.com')).json;
  const now = Date.now();
  const insert = env._sqlite.prepare(
    `INSERT INTO my_custom_characters (id, owner_id, name, size, palette, pixels, created_at, updated_at)
     VALUES (?, ?, 'x', 14, '["#FF0000"]', ?, ?, ?)`);
  for (let i = 0; i < 50; i++) {
    insert.run('copy-' + i + '-abcdefgh', user.user.id, '0'.repeat(196), now, now);
  }
  let res = await handle(req('/me/custom-characters', {
    method: 'POST', token: user.token, body: pixelCharacter('초과', 5),
  }), env);
  assert.equal(res.status, 409);
  // 기존 복사본 적용 후 해제
  res = await handle(req('/me/character', {
    method: 'PUT', token: user.token,
    body: { custom: { source: 'mine', id: 'copy-0-abcdefgh' } },
  }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/me/character', {
    method: 'PUT', token: user.token, body: { custom: null },
  }), env);
  assert.equal((await res.json()).character.custom, null);
  res = await handle(req('/me', { token: user.token }), env);
  assert.equal((await res.json()).user.customCharacter, null);
  // 프리셋+커스텀 동시 지정은 거부
  res = await handle(req('/me/character', {
    method: 'PUT', token: user.token,
    body: { variant: 'bun', color: '#112233', custom: null },
  }), env);
  assert.equal(res.status, 400);
});

test('신고 24시간 중복 합치기 + 통계 같은 이름 반복 거부 (2026-12-20 감사)', async () => {
  const env = makeEnv();
  const a = (await register(env, 'rep-a@example.com')).json;
  const b = (await register(env, 'rep-b@example.com')).json;
  let res = await handle(req('/reports', {
    method: 'POST', token: a.token, body: { targetId: b.user.id, reason: '스팸' },
  }), env);
  assert.equal(res.status, 201);
  res = await handle(req('/reports', {
    method: 'POST', token: a.token, body: { targetId: b.user.id, reason: '또 스팸' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).duplicate, true);
  const rows = env._sqlite.prepare('SELECT COUNT(*) c FROM reports').get();
  assert.equal(rows.c, 1);
  // 통계: 동의 후 같은 이름 반복은 거부, 서로 다른 이름은 허용
  res = await handle(req('/me/stats-consent', {
    method: 'PUT', token: a.token, body: { enabled: true, mode: 'messenger' },
  }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/analytics', {
    method: 'POST', token: a.token,
    body: { events: [{ name: 'grow', count: 1000 }, { name: 'grow', count: 1000 }] },
  }), env);
  assert.equal(res.status, 400);
  res = await handle(req('/analytics', {
    method: 'POST', token: a.token,
    body: { events: [{ name: 'grow', count: 3 }, { name: 'chat_send', count: 2 }] },
  }), env);
  assert.equal(res.status, 200);
});


// ---------- 2026-12-20 서버/보안 보완 ----------

test('웹 세션 쿠키: 본문에 토큰 없음, 쿠키만으로 인증, 헤더 없는 쿠키는 거부', async () => {
  const env = makeEnv();
  const res = await handle(req('/auth/register', {
    method: 'POST',
    headers: { 'X-UnM-Client': 'web', 'X-Session-Cookie': '1', 'X-Platform': 'web' },
    body: { email: 'cookie@example.com', password: 'password-1234', name: '쿠키', consent: CONSENT },
  }), env);
  assert.equal(res.status, 201);
  const json = await res.json();
  assert.equal(json.token, undefined); // JS가 읽을 수 있는 곳에 토큰을 싣지 않음
  const setCookie = res.headers.get('Set-Cookie');
  assert.match(setCookie, /unm_session=[^;]+; HttpOnly; Secure; SameSite=Lax/);
  const cookie = setCookie.split(';')[0];
  let me = await handle(req('/me', { headers: { Cookie: cookie, 'X-UnM-Client': 'web' } }), env);
  assert.equal(me.status, 200);
  // 커스텀 헤더/허용 Origin 없는 쿠키 요청(교차 사이트 폼 흉내)은 거부
  me = await handle(req('/me', { headers: { Cookie: cookie } }), env);
  assert.equal(me.status, 401);
  // 로그아웃하면 세션 폐기 + 쿠키 삭제 지시
  const out = await handle(req('/auth/logout', {
    method: 'POST', headers: { Cookie: cookie, 'X-UnM-Client': 'web' }, body: {},
  }), env);
  assert.equal(out.status, 200);
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  me = await handle(req('/me', { headers: { Cookie: cookie, 'X-UnM-Client': 'web' } }), env);
  assert.equal(me.status, 401);
});

test('기존 Bearer 토큰을 쿠키로 교환하면 옛 토큰은 무효', async () => {
  const env = makeEnv();
  const a = (await register(env, 'migrate@example.com')).json;
  const res = await handle(req('/auth/session-cookie', {
    method: 'POST', token: a.token, headers: { 'X-UnM-Client': 'web' }, body: {},
  }), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Set-Cookie'), /unm_session=/);
  const me = await handle(req('/me', { token: a.token }), env);
  assert.equal(me.status, 401); // localStorage에 남은 원문이 무효화됨
});

test('백업은 암호문으로 저장, 평문 행은 조회 시 마이그레이션, 변조는 거부', async () => {
  const env = makeEnv();
  const a = (await register(env, 'backup@example.com')).json;
  await handle(req('/me/backup', {
    method: 'PUT', token: a.token, body: { data: 'SECRET-RECORD-CODE' },
  }), env);
  let row = env._sqlite.prepare('SELECT data FROM backups').get();
  assert.ok(row.data.startsWith('enc:v1:'));
  assert.ok(!row.data.includes('SECRET-RECORD-CODE'));
  let res = await handle(req('/me/backup', { token: a.token }), env);
  assert.equal((await res.json()).data, 'SECRET-RECORD-CODE');
  // 구버전 평문 행 직접 삽입 → 조회하면 값은 같고 저장본은 암호문이 된다
  env._sqlite.prepare('UPDATE backups SET data = ?').run('LEGACY-PLAIN');
  res = await handle(req('/me/backup', { token: a.token }), env);
  assert.equal((await res.json()).data, 'LEGACY-PLAIN');
  row = env._sqlite.prepare('SELECT data FROM backups').get();
  assert.ok(row.data.startsWith('enc:v1:'));
  // 암호문 변조 시 평문인 척 돌려주지 않는다
  env._sqlite.prepare('UPDATE backups SET data = ?').run('enc:v1:AAAA:BBBB');
  res = await handle(req('/me/backup', { token: a.token }), env);
  assert.equal(res.status, 500);
});

test('차단하면 기존 채팅/파일이 양방향으로 숨고, 풀면 다시 보인다', async () => {
  const env = makeEnv();
  const a = (await register(env, 'block-a@example.com')).json;
  const b = (await register(env, 'block-b@example.com')).json;
  await befriend(env, a, b);
  await handle(req('/events', {
    method: 'POST', token: b.token, body: { to: a.user.id, type: 'chat', body: '차단 전 채팅' },
  }), env);
  const up = await upload(env, b, {
    name: '사진.png', mime: 'image/png', bytes: PNG_BYTES, recipientId: a.user.id,
  });
  const attId = up.json.attachment.id;
  await handle(req('/events', {
    method: 'POST', token: b.token,
    body: { to: a.user.id, type: 'file', attachmentId: attId },
  }), env);
  let res = await handle(req('/events?since=0', { token: a.token }), env);
  assert.equal((await res.json()).events.length, 2);
  await handle(req('/blocks', { method: 'POST', token: a.token, body: { targetId: b.user.id } }), env);
  res = await handle(req('/events?since=0', { token: a.token }), env);
  assert.equal((await res.json()).events.length, 0); // 기존 채팅/파일 숨김
  res = await handle(req(`/attachments/${attId}`, { token: a.token }), env);
  assert.equal(res.status, 404); // 파일 다운로드도 차단
  // 차단당한 쪽에서도 차단한 사람의 기존 이벤트는 숨는다(양방향)
  await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body: 'x' },
  }), env); // 차단 관계라 전송 자체가 403
  res = await handle(req(`/blocks/${b.user.id}`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/events?since=0', { token: a.token }), env);
  assert.equal((await res.json()).events.length, 2); // 삭제가 아니라 숨김이었음
});

test('메일 연동 시 인증/재설정 링크 동작, 토큰 1회용, 존재 여부 비노출', async () => {
  const env = makeEnv({ RESEND_API_KEY: 'test-key', MAIL_FROM: 'UnM <no-reply@example.com>' });
  const mails = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    mails.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 'x' }), { status: 200 });
  };
  try {
    const a = (await register(env, 'mail@example.com')).json;
    assert.equal(a.verificationEmailSent, true);
    assert.equal(mails.length, 1);
    const verifyToken = mails[0].body.text.match(/verify_token=([A-Za-z0-9_-]+)/)[1];
    // 토큰 원문은 DB에 없다
    const stored = env._sqlite.prepare('SELECT token_hash FROM email_tokens').get();
    assert.notEqual(stored.token_hash, verifyToken);
    let res = await handle(req('/auth/email-verification/confirm', {
      method: 'POST', body: { token: verifyToken },
    }), env);
    assert.equal(res.status, 200);
    res = await handle(req('/me', { token: a.token }), env);
    assert.equal((await res.json()).user.emailVerified, true);
    res = await handle(req('/auth/email-verification/confirm', {
      method: 'POST', body: { token: verifyToken },
    }), env);
    assert.equal(res.status, 401); // 1회용
    // 없는 이메일도 같은 202, 메일은 안 감
    res = await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'nobody@example.com' },
    }), env);
    assert.equal(res.status, 202);
    assert.equal(mails.length, 1);
    res = await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'mail@example.com' },
    }), env);
    assert.equal(res.status, 202);
    assert.equal(mails.length, 2);
    const resetToken = mails[1].body.text.match(/reset_token=([A-Za-z0-9_-]+)/)[1];
    res = await handle(req('/auth/password-reset/confirm', {
      method: 'POST', body: { token: resetToken, newPassword: 'new-password-9' },
    }), env);
    assert.equal(res.status, 200);
    assert.ok((await res.json()).recoveryCode);
    res = await handle(req('/me', { token: a.token }), env);
    assert.equal(res.status, 401); // 전 세션 폐기
    res = await handle(req('/auth/login', {
      method: 'POST', body: { email: 'mail@example.com', password: 'new-password-9' },
    }), env);
    assert.equal(res.status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Brevo 연동 시 재설정 메일이 Brevo API 형식으로 발송된다', async () => {
  const env = makeEnv({ BREVO_API_KEY: 'test-key', MAIL_FROM: 'UnM <sender@example.com>' });
  const mails = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    mails.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ messageId: 'x' }), { status: 201 });
  };
  try {
    await register(env, 'brevo@example.com');
    const res = await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'brevo@example.com' },
    }), env);
    assert.equal(res.status, 202);
    const reset = mails.find((m) => m.body.textContent.includes('reset_token='));
    assert.ok(reset);
    assert.equal(reset.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(reset.headers['api-key'], 'test-key');
    assert.deepEqual(reset.body.sender, { name: 'UnM', email: 'sender@example.com' });
    assert.deepEqual(reset.body.to, [{ email: 'brevo@example.com' }]);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('메일 미연동이면 인증 재발송 503, 재설정 요청은 그래도 202', async () => {
  const env = makeEnv();
  const a = (await register(env, 'nomail@example.com')).json;
  assert.equal(a.verificationEmailSent, false);
  let res = await handle(req('/auth/email-verification/request', {
    method: 'POST', token: a.token, body: {},
  }), env);
  assert.equal(res.status, 503);
  res = await handle(req('/auth/password-reset/request', {
    method: 'POST', body: { email: 'nomail@example.com' },
  }), env);
  assert.equal(res.status, 202);
});

test('복구 코드 재발급: 비밀번호 확인 필요, 옛 코드 무효, 하이픈 없이 입력 가능', async () => {
  const env = makeEnv();
  const a = (await register(env, 'reissue@example.com')).json;
  let res = await handle(req('/auth/recovery-code', {
    method: 'POST', token: a.token, body: { password: 'wrong-password' },
  }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/auth/recovery-code', {
    method: 'POST', token: a.token, body: { password: 'password-1234' },
  }), env);
  assert.equal(res.status, 200);
  const { recoveryCode } = await res.json();
  assert.match(recoveryCode, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/);
  res = await handle(req('/auth/reset-password', {
    method: 'POST',
    body: { email: 'reissue@example.com', recoveryCode: a.recoveryCode, newPassword: 'new-password-1' },
  }), env);
  assert.equal(res.status, 401); // 옛 코드 무효
  res = await handle(req('/auth/reset-password', {
    method: 'POST',
    body: {
      email: 'reissue@example.com',
      recoveryCode: recoveryCode.replace(/-/g, '').toLowerCase(),
      newPassword: 'new-password-1',
    },
  }), env);
  assert.equal(res.status, 200);
});

test('어드민 사용량 프록시 지표와 usage-check 임계 평가', async () => {
  const env = makeEnv();
  const admin = (await register(env, 'usage-admin@example.com')).json;
  let res = await handle(req('/admin/usage', { token: admin.token }), env);
  assert.equal(res.status, 403);
  env.ADMIN_USER_IDS = admin.user.id;
  res = await handle(req('/admin/usage', { token: admin.token }), env);
  assert.equal(res.status, 200);
  const usage = await res.json();
  assert.equal(usage.limits.workersRequestsPerDay, 100_000);
  assert.equal(usage.users, 1);
  const { evaluateUsage } = await import('./usage-check.mjs');
  assert.equal(evaluateUsage({ workersRequestsPerDay: 10 }).exitCode, 0);
  assert.equal(evaluateUsage({ workersRequestsPerDay: 75_000 }).exitCode, 1);
  assert.equal(evaluateUsage({ d1RowsWrittenPerDay: 95_000 }).exitCode, 2);
});

test('채팅 도배 방지: 동일 내용 중복·버스트 제한 429와 재시도 안내', async () => {
  const env = makeEnv();
  const a = (await register(env, 'spam-a@example.com')).json;
  const b = (await register(env, 'spam-b@example.com')).json;
  await befriend(env, a, b);
  const send = (body) => handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body },
  }), env);
  assert.equal((await send('같은 말')).status, 201);
  // 짧은 시간 안 같은 본문(공백 차이 포함)은 중복으로 막고 재시도 안내를 준다
  let res = await send('같은  말');
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('Retry-After')) >= 1);
  const dup = await res.json();
  assert.equal(dup.error, 'duplicate_message');
  assert.ok(dup.retryAfterSeconds >= 1 && dup.retryAfterSeconds <= 5);
  assert.match(dup.message, /다시|잠시/);
  // 다른 본문은 정상 전송되고, 중복으로 막힌 메시지는 DB에 남지 않는다
  assert.equal((await send('다른 말')).status, 201);
  const rows = env._sqlite.prepare(
    "SELECT COUNT(*) c FROM events WHERE type = 'chat'").get();
  assert.equal(rows.c, 2);

  // 버스트: 10초 안에 서로 다른 메시지 8개까지, 9번째는 429
  const c = (await register(env, 'spam-c@example.com')).json;
  const d = (await register(env, 'spam-d@example.com')).json;
  await befriend(env, c, d);
  for (let i = 0; i < 8; i++) {
    res = await handle(req('/events', {
      method: 'POST', token: c.token,
      body: { to: d.user.id, type: 'chat', body: '메시지 ' + i },
    }), env);
    assert.equal(res.status, 201, 'burst ' + i);
  }
  res = await handle(req('/events', {
    method: 'POST', token: c.token,
    body: { to: d.user.id, type: 'chat', body: '메시지 9' },
  }), env);
  assert.equal(res.status, 429);
  const limited = await res.json();
  assert.equal(limited.error, 'chat_rate_limited');
  assert.ok(limited.retryAfterSeconds >= 1);
  assert.ok(res.headers.get('Retry-After'));

  // 그룹 채팅도 같은 중복 제한을 받는다
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const groupSend = (body) => handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token, body: { type: 'chat', body },
  }), env);
  assert.equal((await groupSend('그룹 같은 말')).status, 201);
  res = await groupSend('그룹 같은 말');
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'duplicate_message');
});

test('공개 응답만 캐시 헤더, 개인 응답은 no-store 유지', async () => {
  const env = makeEnv();
  const a = (await register(env, 'cache@example.com')).json;
  for (const path of ['/health', '/auth/providers', '/app-config', '/notices']) {
    const res = await handle(req(path), env);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('Cache-Control'), /^public, max-age=\d+/, path);
    assert.equal(res.headers.get('Vary'), 'Origin', path);
  }
  for (const path of ['/me', '/friends', '/events?since=0', '/groups']) {
    const res = await handle(req(path, { token: a.token }), env);
    assert.equal(res.headers.get('Cache-Control'), 'no-store', path);
  }
});

test('변화 없는 재전송은 D1 쓰기를 생략한다 (활동/공유/개수)', async () => {
  const env = makeEnv();
  const a = (await register(env, 'nowrite-a@example.com')).json;
  const b = (await register(env, 'nowrite-b@example.com')).json;
  await befriend(env, a, b);
  const changes = () =>
    env._sqlite.prepare('SELECT total_changes() c').get().c;
  const activity = { share: true, activity: 'Chrome 하는 중' };
  await handle(req('/me/activity', { method: 'PUT', token: a.token, body: activity }), env);
  await handle(req('/share', {
    method: 'PUT', token: a.token, body: { friendId: b.user.id, enabled: true },
  }), env);
  await handle(req('/counts', {
    method: 'PUT', token: a.token, body: { date: '2026-12-20', count: 3 },
  }), env);
  const before = changes();
  // 전부 같은 값 재전송: 응답은 200이지만 행 변경은 0이어야 한다
  let res = await handle(req('/me/activity', { method: 'PUT', token: a.token, body: activity }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/share', {
    method: 'PUT', token: a.token, body: { friendId: b.user.id, enabled: true },
  }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/counts', {
    method: 'PUT', token: a.token, body: { date: '2026-12-20', count: 3 },
  }), env);
  assert.equal(res.status, 200);
  assert.equal(changes() - before, 0);
  // 실제로 바뀌면 쓴다
  await handle(req('/counts', {
    method: 'PUT', token: a.token, body: { date: '2026-12-20', count: 4 },
  }), env);
  assert.ok(changes() - before >= 1);
});

test('메일 발송 실패 안내와 재시도 동선, 일시 오류는 1회 재시도', async () => {
  const env = makeEnv({ BREVO_API_KEY: 'test-key', MAIL_FROM: 'UnM <sender@example.com>' });
  const origFetch = globalThis.fetch;
  let attempts = 0;
  // 첫 시도 500, 재시도 성공 → 가입 인증 메일은 결국 발송됨
  globalThis.fetch = async () => {
    attempts++;
    return new Response('{}', { status: attempts === 1 ? 500 : 201 });
  };
  try {
    const a = (await register(env, 'retry@example.com')).json;
    assert.equal(a.verificationEmailSent, true);
    assert.equal(a.verificationEmail.status, 'sent');
    assert.equal(attempts, 2);
    // 계속 실패하면 재발송 응답에 안내 문구/재시도 동선이 드러난다
    globalThis.fetch = async () => new Response('{}', { status: 500 });
    const res = await handle(req('/auth/email-verification/request', {
      method: 'POST', token: a.token, body: {},
    }), env);
    assert.equal(res.status, 502);
    assert.equal(res.headers.get('Retry-After'), '60');
    const body = await res.json();
    assert.equal(body.error, 'mail_send_failed');
    assert.match(body.message, /다시 보내기/);
    assert.equal(body.retry.path, '/auth/email-verification/request');
    assert.equal(body.alternative, 'recovery_code');
    // 재설정 요청은 실패해도 계정 존재를 드러내지 않게 모두 같은 안내
    const known = await (await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'retry@example.com' },
    }), env)).json();
    const unknown = await (await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'nobody2@example.com' },
    }), env)).json();
    assert.deepEqual(known, unknown);
    assert.match(known.message, /스팸함/);
    assert.equal(known.alternative, 'recovery_code');
  } finally {
    globalThis.fetch = origFetch;
  }
  // 미연동 가입 응답도 상태와 대안(복구 코드)을 알려준다
  const env2 = makeEnv();
  const b = (await register(env2, 'nomail2@example.com')).json;
  assert.equal(b.verificationEmailSent, false);
  assert.equal(b.verificationEmail.status, 'not_configured');
  assert.match(b.verificationEmail.message, /복구 코드/);
});

test('usage-check 투영 경고와 정리 인덱스 존재', async () => {
  const { evaluateUsage } = await import('./usage-check.mjs');
  // UTC 정오(하루 50% 경과)에 60% 사용 → 현재는 주의 미만이지만
  // 하루 끝 예상 120%라 주의로 올린다
  const noon = new Date('2026-12-20T12:00:00Z');
  const projected = evaluateUsage({ workersRequestsPerDay: 60_000 }, undefined, noon);
  assert.equal(projected.worst, 'warn');
  assert.equal(projected.exitCode, 1);
  const row = projected.rows.find((r) => r.key === 'workersRequestsPerDay');
  assert.equal(row.reason, 'projected_over_limit');
  assert.equal(row.remaining, 40_000);
  assert.equal(row.projected, 120_000);
  // 하루 초반(25% 미만)에는 투영으로 경고하지 않는다(오경보 방지)
  const early = evaluateUsage(
    { workersRequestsPerDay: 60_000 }, undefined, new Date('2026-12-20T03:00:00Z'));
  assert.equal(early.rows[0].reason, null);
  assert.equal(early.exitCode, 0);

  const env = makeEnv();
  const indexes = env._sqlite.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name);
  for (const name of ['idx_events_from_created', 'idx_events_type_created',
    'idx_sessions_expires', 'idx_email_tokens_expires', 'idx_login_attempts_window']) {
    assert.ok(indexes.includes(name), name);
  }
});

// ---------- 2026-12-21 서버 감사 ----------

test('감사1 메일 제한: 계정/이메일 상한, 재설정은 존재 비노출 유지', async () => {
  const env = makeEnv({ BREVO_API_KEY: 'test-key', MAIL_FROM: 'UnM <sender@example.com>' });
  const origFetch = globalThis.fetch;
  let mails = 0;
  globalThis.fetch = async () => { mails++; return new Response('{}', { status: 201 }); };
  try {
    const a = (await register(env, 'limit@example.com')).json;
    assert.equal(a.verificationEmailSent, true);
    assert.equal(mails, 1);
    // 인증 재발송 2회까지(가입 포함 계정/이메일 시간당 3회), 다음은 429
    for (let i = 0; i < 2; i++) {
      const res = await handle(req('/auth/email-verification/request', {
        method: 'POST', token: a.token, body: {},
      }), env);
      assert.equal(res.status, 200);
    }
    assert.equal(mails, 3);
    const limited = await handle(req('/auth/email-verification/request', {
      method: 'POST', token: a.token, body: {},
    }), env);
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('Retry-After')) >= 1);
    assert.equal((await limited.json()).error, 'mail_rate_limited');
    assert.equal(mails, 3);
    // 재설정 요청은 제한에 걸려도 없는 계정과 같은 202, 메일은 안 감
    const known = await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'limit@example.com' },
    }), env);
    const unknown = await handle(req('/auth/password-reset/request', {
      method: 'POST', body: { email: 'nobody-limit@example.com' },
    }), env);
    assert.equal(known.status, 202);
    assert.deepEqual(await known.json(), await unknown.json());
    assert.equal(mails, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('감사1 메일 제한: IP 시간당 상한과 전역 일일 상한', async () => {
  const origFetch = globalThis.fetch;
  let mails = 0;
  globalThis.fetch = async () => { mails++; return new Response('{}', { status: 201 }); };
  try {
    // 같은 IP에서 서로 다른 계정 11개 가입: IP 상한 10에서 막힌다
    const env = makeEnv({ BREVO_API_KEY: 'test-key', MAIL_FROM: 'UnM <sender@example.com>' });
    let last;
    for (let i = 0; i < 11; i++) {
      last = (await register(env, `ip-limit-${i}@example.com`, '테스터', '7.7.7.7')).json;
    }
    assert.equal(mails, 10);
    assert.equal(last.verificationEmailSent, false);
    assert.equal(last.verificationEmail.status, 'rate_limited');
    // 전역 일일 상한(env로 2): 세 번째 가입 메일부터 막힌다
    mails = 0;
    const env2 = makeEnv({
      BREVO_API_KEY: 'test-key', MAIL_FROM: 'UnM <sender@example.com>', MAIL_DAILY_LIMIT: '2',
    });
    await register(env2, 'global-1@example.com');
    await register(env2, 'global-2@example.com');
    const third = (await register(env2, 'global-3@example.com')).json;
    assert.equal(mails, 2);
    assert.equal(third.verificationEmail.status, 'rate_limited');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('감사2 강퇴 재가입 차단과 방장 차단 해제', async () => {
  const env = makeEnv();
  const owner = (await register(env, 'ban-owner@example.com')).json;
  const member = (await register(env, 'ban-member@example.com')).json;
  const other = (await register(env, 'ban-other@example.com')).json;
  const { json: created } = await createGroup(env, owner);
  await joinGroup(env, member, created.inviteCode);
  await joinGroup(env, other, created.inviteCode);
  // 비방장은 차단 목록 조회 불가, 비멤버는 404
  let res = await handle(req(`/groups/${created.group.id}/bans`, { token: other.token }), env);
  assert.equal(res.status, 403);
  // 강퇴 → 재가입 차단
  res = await handle(req(`/groups/${created.group.id}/members/${member.user.id}`, {
    method: 'DELETE', token: owner.token,
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).banned, true);
  const rejoin = await joinGroup(env, member, created.inviteCode);
  assert.equal(rejoin.res.status, 403);
  assert.equal(rejoin.json.error, 'group_banned');
  // 방장 목록에 보이고, 해제하면 다시 가입 가능
  res = await handle(req(`/groups/${created.group.id}/bans`, { token: owner.token }), env);
  const { bans } = await res.json();
  assert.equal(bans.length, 1);
  assert.equal(bans[0].userId, member.user.id);
  res = await handle(req(`/groups/${created.group.id}/bans/${member.user.id}`, {
    method: 'DELETE', token: other.token,
  }), env);
  assert.equal(res.status, 403); // 비방장 해제 불가
  res = await handle(req(`/groups/${created.group.id}/bans/${member.user.id}`, {
    method: 'DELETE', token: owner.token,
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await joinGroup(env, member, created.inviteCode)).res.status, 201);
  // 자발적 나가기는 차단이 아니다
  res = await handle(req(`/groups/${created.group.id}/leave`, {
    method: 'POST', token: member.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await joinGroup(env, member, created.inviteCode)).res.status, 201);
});

test('감사3 딥링크 교환코드 기기 바인딩: verifier 맞는 기기만 교환', async () => {
  const env = makeEnv({ KAKAO_REST_API_KEY: 'rest-key' });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('kauth.kakao.com/oauth/token')) {
      return Response.json({ access_token: 'kakao-access-token' });
    }
    return Response.json({ id: 777, kakao_account: { profile: { nickname: '바인딩친구' } } });
  };
  try {
    const verifier = 'device-verifier-' + 'a'.repeat(40);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const start = await handle(req(
      `/auth/oauth/kakao/start?redirect=morakmorak://auth&code_challenge=${challenge}&code_challenge_method=S256&consent_terms_version=2026-12-21&consent_privacy_version=2026-12-22&platform=android`), env);
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('Location')).searchParams.get('state');
    const cb = await handle(req(`/auth/oauth/kakao/callback?code=auth-code&state=${state}`), env);
    assert.equal(cb.status, 302);
    const code = new URL(cb.headers.get('Location')).searchParams.get('code');
    assert.ok(code);
    // verifier 없음/틀림: 교환 불가(코드는 소비되지 않음)
    let res = await handle(req('/auth/exchange', { method: 'POST', body: { code } }), env);
    assert.equal(res.status, 401);
    res = await handle(req('/auth/exchange', {
      method: 'POST', body: { code, codeVerifier: 'wrong-verifier-' + 'b'.repeat(40) },
    }), env);
    assert.equal(res.status, 401);
    // 맞는 verifier: 교환 성공, 재사용 불가
    res = await handle(req('/auth/exchange', {
      method: 'POST', body: { code, codeVerifier: verifier },
    }), env);
    assert.equal(res.status, 200);
    assert.ok((await res.json()).token);
    res = await handle(req('/auth/exchange', {
      method: 'POST', body: { code, codeVerifier: verifier },
    }), env);
    assert.equal(res.status, 401);
    // 잘못된 challenge 형식은 시작 단계에서 거부
    res = await handle(req('/auth/oauth/kakao/start?code_challenge=short'), env);
    assert.equal(res.status, 400);
    // 강제 모드에서는 바인딩 없는 시작 거부
    env.OAUTH_REQUIRE_DEVICE_CHALLENGE = '1';
    res = await handle(req('/auth/oauth/kakao/start'), env);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'code_challenge_required');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('감사4 백업 암호화/전 테이블 순서/보관 정리', async () => {
  const { encryptBackupText, decryptBackupText, orderTables, pruneBackups } =
    await import('./backup-lib.mjs');
  const plain = JSON.stringify({ format: 'unm-backup-v2', data: { users: [{ id: 'u1' }] } });
  const encrypted = encryptBackupText(plain, 'test-passphrase-1234');
  assert.ok(!encrypted.includes('u1'));
  assert.equal(decryptBackupText(encrypted, 'test-passphrase-1234'), plain);
  assert.throws(() => decryptBackupText(encrypted, 'wrong-passphrase-1234'), /decryption failed/);
  assert.equal(decryptBackupText(plain, null), plain); // 평문 구 덤프 호환
  const { ordered, unknown } = orderTables(
    ['events', 'shared_character_shares', 'users', 'brand_new_table', 'group_bans', 'groups']);
  assert.ok(ordered.indexOf('users') < ordered.indexOf('groups'));
  assert.ok(ordered.indexOf('groups') < ordered.indexOf('group_bans'));
  assert.ok(ordered.includes('shared_character_shares'));
  assert.deepEqual(unknown, ['brand_new_table']);
  assert.equal(ordered.at(-1), 'brand_new_table');
  // 보관 정리: 최신 keep개만 남긴다
  const { mkdtempSync, writeFileSync, readdirSync, utimesSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'unm-backup-test-'));
  for (let i = 0; i < 4; i++) {
    const name = `morakmorak-backup-2026122${i}-0000.json.enc`;
    writeFileSync(join(dir, name), 'x');
    const when = new Date(Date.now() - (4 - i) * 86400_000);
    utimesSync(join(dir, name), when, when);
  }
  writeFileSync(join(dir, 'unrelated.txt'), 'x');
  const removed = pruneBackups(dir, 2);
  assert.equal(removed.length, 2);
  assert.equal(readdirSync(dir).filter((n) => n.endsWith('.enc')).length, 2);
  assert.ok(readdirSync(dir).includes('unrelated.txt'));
});

test('감사5 IP/이메일 제한 키는 PEPPER 해시로만 저장', async () => {
  const env = makeEnv();
  await register(env, 'pepper@example.com');
  await handle(req('/auth/login', {
    method: 'POST', ip: '8.8.8.8', body: { email: 'pepper@example.com', password: 'wrong-password' },
  }), env);
  const keys = env._sqlite.prepare('SELECT key FROM login_attempts').all().map((r) => r.key);
  assert.ok(keys.length >= 1);
  for (const key of keys) {
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.ok(!key.includes('8.8.8.8') && !key.includes('pepper@example.com'));
  }
  const expected = createHash('sha256')
    .update('login|pepper@example.com|8.8.8.8\0' + env.PEPPER).digest('hex');
  assert.ok(keys.includes(expected));
});

test('감사6 채팅 clientRequestId 멱등: 재시도는 기존 이벤트, 충돌은 409, 429 유지', async () => {
  const env = makeEnv();
  const a = (await register(env, 'idem-a@example.com')).json;
  const b = (await register(env, 'idem-b@example.com')).json;
  await befriend(env, a, b);
  const send = (body) => handle(req('/events', { method: 'POST', token: a.token, body }), env);
  const first = await send({ to: b.user.id, type: 'chat', body: '멱등 메시지', clientRequestId: 'req-00000001' });
  assert.equal(first.status, 201);
  const firstJson = await first.json();
  // 같은 키+같은 본문 재시도: 중복 429가 아니라 기존 id 반환, 행은 1개
  const retry = await send({ to: b.user.id, type: 'chat', body: '멱등 메시지', clientRequestId: 'req-00000001' });
  assert.equal(retry.status, 200);
  const retryJson = await retry.json();
  assert.equal(retryJson.id, firstJson.id);
  assert.equal(retryJson.deduplicated, true);
  assert.equal(env._sqlite.prepare("SELECT COUNT(*) c FROM events WHERE type = 'chat'").get().c, 1);
  // 같은 키 다른 본문은 충돌
  const conflict = await send({ to: b.user.id, type: 'chat', body: '다른 본문', clientRequestId: 'req-00000001' });
  assert.equal(conflict.status, 409);
  // 키 없는 중복 전송은 기존대로 429 + Retry-After
  assert.equal((await send({ to: b.user.id, type: 'chat', body: '키 없음' })).status, 201);
  const dup = await send({ to: b.user.id, type: 'chat', body: '키 없음' });
  assert.equal(dup.status, 429);
  assert.ok(Number(dup.headers.get('Retry-After')) >= 1);
  // 그룹 채팅도 멱등
  const { json: created } = await createGroup(env, a);
  await joinGroup(env, b, created.inviteCode);
  const groupSend = () => handle(req(`/groups/${created.group.id}/events`, {
    method: 'POST', token: a.token,
    body: { type: 'chat', body: '그룹 멱등', clientRequestId: 'req-group-001' },
  }), env);
  assert.equal((await groupSend()).status, 201);
  const groupRetry = await groupSend();
  assert.equal(groupRetry.status, 200);
  assert.equal((await groupRetry.json()).delivered, 1);
  assert.equal(env._sqlite.prepare(
    "SELECT COUNT(*) c FROM events WHERE body = '그룹 멱등'").get().c, 1);
});

test('감사7 세션 목록/기기별 폐기', async () => {
  const env = makeEnv();
  const a = (await register(env, 'sessions@example.com')).json;
  const login = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'sessions@example.com', password: 'password-1234' },
    headers: { 'X-Device-Label': encodeURIComponent('내 노트북') },
  }), env);
  const second = await login.json();
  let res = await handle(req('/auth/sessions', { token: a.token }), env);
  assert.equal(res.status, 200);
  const { sessions } = await res.json();
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter((x) => x.current).length, 1);
  assert.ok(sessions.some((x) => x.deviceLabel === '내 노트북'));
  assert.ok(sessions.every((x) => x.id && !('token_hash' in x)));
  // 다른 기기 세션 폐기 → 그 토큰은 401, 현재 세션은 유지
  const other = sessions.find((x) => !x.current);
  res = await handle(req(`/auth/sessions/${other.id}`, { method: 'DELETE', token: a.token }), env);
  assert.equal(res.status, 200);
  res = await handle(req('/me', { token: second.token }), env);
  assert.equal(res.status, 401);
  res = await handle(req('/me', { token: a.token }), env);
  assert.equal(res.status, 200);
  // 남의 세션은 폐기 불가(404)
  const b = (await register(env, 'sessions-b@example.com')).json;
  const bSessions = await (await handle(req('/auth/sessions', { token: b.token }), env)).json();
  res = await handle(req(`/auth/sessions/${bSessions.sessions[0].id}`, {
    method: 'DELETE', token: a.token,
  }), env);
  assert.equal(res.status, 404);
  // revoke-others
  await handle(req('/auth/login', {
    method: 'POST', body: { email: 'sessions@example.com', password: 'password-1234' },
  }), env);
  res = await handle(req('/auth/sessions/revoke-others', {
    method: 'POST', token: a.token, body: {},
  }), env);
  assert.equal((await res.json()).revoked, 1);
});

test('감사7 관리자 재인증과 감사로그 작업 전 기록', async () => {
  const env = makeEnv();
  const admin = (await register(env, 'reauth-admin@example.com')).json;
  const user = (await register(env, 'reauth-user@example.com')).json;
  env.ADMIN_USER_IDS = admin.user.id;
  // 인증이 오래된 세션으로 만든다
  env._sqlite.prepare('UPDATE sessions SET auth_at = ? WHERE user_id = ?')
    .run(Date.now() - 3600_000, admin.user.id);
  let res = await handle(req(`/admin/users/${user.user.id}/suspend`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'reauth_required');
  // 정지는 일어나지 않았고 감사 로그도 없다(재인증 실패는 작업 아님)
  assert.equal(env._sqlite.prepare('SELECT status FROM users WHERE id = ?')
    .get(user.user.id).status, 'active');
  // 틀린 비밀번호 재인증 실패, 맞는 비밀번호면 갱신 후 작업 가능
  res = await handle(req('/admin/reauth', {
    method: 'POST', token: admin.token, body: { password: 'wrong-password' },
  }), env);
  assert.equal(res.status, 403);
  res = await handle(req('/admin/reauth', {
    method: 'POST', token: admin.token, body: { password: 'password-1234' },
  }), env);
  assert.equal(res.status, 200);
  res = await handle(req(`/admin/users/${user.user.id}/suspend`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  // 본문 password로도 민감 작업 가능
  env._sqlite.prepare('UPDATE sessions SET auth_at = ? WHERE user_id = ?')
    .run(Date.now() - 3600_000, admin.user.id);
  res = await handle(req(`/admin/users/${user.user.id}/unsuspend`, {
    method: 'POST', token: admin.token, body: { password: 'password-1234' },
  }), env);
  assert.equal(res.status, 200);
  const audit = env._sqlite.prepare(
    'SELECT action FROM audit_log ORDER BY id ASC').all().map((r) => r.action);
  assert.deepEqual(audit, ['suspend', 'unsuspend']);
});

test('감사8 비밀번호 해시 v2와 구 해시 로그인 업그레이드', async () => {
  const { hashPassword, verifyPassword, needsPasswordUpgrade, parsePasswordHash } =
    await import('./lib/crypto.js');
  const env = makeEnv();
  const a = (await register(env, 'v2@example.com')).json;
  let row = env._sqlite.prepare('SELECT pw_hash FROM users WHERE id = ?').get(a.user.id);
  assert.match(row.pw_hash, /^pbkdf2-sha256\$v2\$100000\$/);
  assert.equal(needsPasswordUpgrade(row.pw_hash), false);
  // 구 포맷으로 되돌려도 검증되고, 로그인하면 v2로 업그레이드된다
  const parts = row.pw_hash.split('$');
  const v1 = ['pbkdf2-sha256', parts[2], parts[3], parts[4]].join('$');
  assert.equal(await verifyPassword('password-1234', env.PEPPER, v1), true);
  assert.equal(needsPasswordUpgrade(v1), true);
  assert.equal(parsePasswordHash(v1).iterations, 100000);
  env._sqlite.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(v1, a.user.id);
  const login = await handle(req('/auth/login', {
    method: 'POST', body: { email: 'v2@example.com', password: 'password-1234' },
  }), env);
  assert.equal(login.status, 200);
  row = env._sqlite.prepare('SELECT pw_hash FROM users WHERE id = ?').get(a.user.id);
  assert.match(row.pw_hash, /^pbkdf2-sha256\$v2\$100000\$/);
  // 저장된 반복횟수를 그대로 쓴다(낮은 반복횟수 해시도 검증 후 업그레이드 대상)
  const low = await hashPassword('password-1234', env.PEPPER);
  assert.equal(await verifyPassword('password-1234', env.PEPPER, low), true);
  assert.equal(await verifyPassword('wrong', env.PEPPER, 'pbkdf2-sha256$v2$1$AAAA$BBBB'), false);
});

test('감사9 CORS localhost는 env 허용 시에만', async () => {
  const env = makeEnv();
  let res = await handle(req('/health', { origin: 'http://localhost:5173' }), env);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  res = await handle(req('/health', { origin: 'https://morakmorak.pages.dev' }), env);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://morakmorak.pages.dev');
  const devEnv = makeEnv({ ALLOW_LOCALHOST_ORIGINS: '1' });
  res = await handle(req('/health', { origin: 'http://localhost:5173' }), devEnv);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
  // OAuth 복귀 주소도 같은 규칙
  const oauthEnv = makeEnv({ KAKAO_REST_API_KEY: 'rest-key' });
  res = await handle(req(
    '/auth/oauth/kakao/start?redirect=http://localhost:5173/auth-callback'), oauthEnv);
  assert.equal(res.status, 400);
  oauthEnv.ALLOW_LOCALHOST_ORIGINS = '1';
  res = await handle(req(
    '/auth/oauth/kakao/start?redirect=http://localhost:5173/auth-callback'), oauthEnv);
  assert.equal(res.status, 302);
});

test('감사10 보관기간 cleanup: 감사로그/집계/신고/대기요청/공지', async () => {
  const { cleanup } = await import('./worker.js');
  const env = makeEnv();
  const a = (await register(env, 'retention-a@example.com')).json;
  const b = (await register(env, 'retention-b@example.com')).json;
  const day = 86400_000;
  const old = Date.now() - 400 * day;
  const insert = (sql, ...binds) => env._sqlite.prepare(sql).run(...binds);
  insert('INSERT INTO audit_log (admin_id, action, created_at) VALUES (?, ?, ?)', a.user.id, 'old', old);
  insert('INSERT INTO audit_log (admin_id, action, created_at) VALUES (?, ?, ?)', a.user.id, 'new', Date.now());
  insert('INSERT INTO feature_daily (date, name, total) VALUES (?, ?, ?)', '2025-01-01', 'x', 1);
  insert('INSERT INTO error_daily (date, code, total) VALUES (?, ?, ?)', '2025-01-01', 'x', 1);
  insert('INSERT INTO reports (reporter_id, target_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?)',
    a.user.id, b.user.id, 'old resolved', 'resolved', Date.now() - 200 * day);
  insert('INSERT INTO reports (reporter_id, target_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?)',
    a.user.id, b.user.id, 'old open', 'open', Date.now() - 200 * day);
  insert('INSERT INTO friendships (requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, ?)',
    a.user.id, b.user.id, 'pending', Date.now() - 100 * day);
  insert('INSERT INTO notices (title, body, created_at, active) VALUES (?, ?, ?, 0)', 'old', 'x', old);
  insert('INSERT INTO notices (title, body, created_at, active) VALUES (?, ?, ?, 1)', 'active old', 'x', old);
  await cleanup(env);
  const count = (sql) => env._sqlite.prepare(sql).get().c;
  assert.equal(count('SELECT COUNT(*) c FROM audit_log'), 1);
  assert.equal(count('SELECT COUNT(*) c FROM feature_daily'), 0);
  assert.equal(count('SELECT COUNT(*) c FROM error_daily'), 0);
  assert.equal(count("SELECT COUNT(*) c FROM reports WHERE status = 'open'"), 1);
  assert.equal(count('SELECT COUNT(*) c FROM reports'), 1);
  assert.equal(count('SELECT COUNT(*) c FROM friendships'), 0);
  assert.equal(count('SELECT COUNT(*) c FROM notices'), 1);
});

test('감사11 계정 삭제는 FK 꺼진 DB에서도 고아 행이 남지 않는다', async () => {
  const env = makeEnv();
  const a = (await register(env, 'delete-a@example.com')).json;
  const b = (await register(env, 'delete-b@example.com')).json;
  await befriend(env, a, b);
  const { json: created } = await createGroup(env, b);
  await joinGroup(env, a, created.inviteCode);
  await handle(req('/events', {
    method: 'POST', token: a.token, body: { to: b.user.id, type: 'chat', body: '삭제될 채팅' },
  }), env);
  await handle(req('/me/backup', {
    method: 'PUT', token: a.token, body: { data: 'EXPORT-CODE' },
  }), env);
  env._sqlite.exec('PRAGMA foreign_keys = OFF;');
  const res = await handle(req('/me', {
    method: 'DELETE', token: a.token, body: { password: 'password-1234' },
  }), env);
  assert.equal(res.status, 200);
  const tables = env._sqlite.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all().map((r) => r.name);
  for (const table of tables) {
    const cols = env._sqlite.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
    for (const col of cols.filter((c) => c.endsWith('_id') || c === 'id')) {
      const row = env._sqlite.prepare(
        `SELECT COUNT(*) c FROM ${table} WHERE ${col} = ?`).get(a.user.id);
      assert.equal(row.c, 0, `${table}.${col}에 고아 행`);
    }
  }
  // 상대 계정과 그룹은 남는다
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM users WHERE id = ?')
    .get(b.user.id).c, 1);
  assert.equal(env._sqlite.prepare('SELECT COUNT(*) c FROM groups').get().c, 1);
});

test('감사12 첨부 EXIF 서버측 제거 (JPEG/PNG/WebP)', async () => {
  const env = makeEnv();
  const a = (await register(env, 'exif-a@example.com')).json;
  const b = (await register(env, 'exif-b@example.com')).json;
  await befriend(env, a, b);
  const enc = new TextEncoder();
  const seg = (marker, payload) => [0xff, marker, 0, payload.length + 2, ...payload];
  const jpg = new Uint8Array([0xff, 0xd8,
    ...seg(0xe1, [...enc.encode('Exif\0\0GPS-SECRET')]),
    ...seg(0xe0, [1, 2]), ...seg(0xda, [1, 2]), 0x11, 0xff, 0x00, 0x22, 0xff, 0xd9]);
  const pngChunk = (t, d) => [(d.length >>> 24) & 255, (d.length >>> 16) & 255,
    (d.length >>> 8) & 255, d.length & 255, ...enc.encode(t), ...d, 0, 0, 0, 0];
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
    ...pngChunk('eXIf', [...enc.encode('GPS-SECRET')]),
    ...pngChunk('tEXt', [...enc.encode('Comment\0GPS-SECRET')]),
    ...pngChunk('IDAT', [1, 2]),
    0, 0, 0, 0, ...enc.encode('IEND'), 0xae, 0x42, 0x60, 0x82]);
  const chunk = (t, d) => [...enc.encode(t), d.length, 0, 0, 0, ...d, ...(d.length % 2 ? [0] : [])];
  const webpBody = [...chunk('VP8X', [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ...chunk('VP8 ', [1, 2, 3, 4]), ...chunk('EXIF', [...enc.encode('GPS-SECRET!!')])];
  const webp = new Uint8Array([...enc.encode('RIFF'), (4 + webpBody.length) & 255, 0, 0, 0,
    ...enc.encode('WEBP'), ...webpBody]);
  for (const [name, mime, bytes] of [
    ['사진.jpg', 'image/jpeg', jpg],
    ['사진.png', 'image/png', png],
    ['사진.webp', 'image/webp', webp],
  ]) {
    const { res, json } = await upload(env, a, { name, mime, bytes, recipientId: b.user.id });
    assert.equal(res.status, 201, name);
    const row = env._sqlite.prepare('SELECT data, size FROM attachments WHERE id = ?')
      .get(json.attachment.id);
    const stored = new Uint8Array(row.data);
    assert.ok(!new TextDecoder().decode(stored).includes('GPS-SECRET'), name);
    assert.ok(row.size < bytes.length, name);
  }
});

test('감사13 세부활동 기본 켜짐 고지 응답과 숨김 시 미저장', async () => {
  const env = makeEnv();
  const a = (await register(env, 'detail-notice@example.com')).json;
  let res = await handle(req('/me', { token: a.token }), env);
  const { user } = await res.json();
  assert.equal(user.activityDetailDefaultOn, true);
  assert.match(user.activityDetailNotice, /세부 활동/);
  assert.equal(user.activityDetailShare, true); // 기본 켜짐 유지
  // 상위 켜면 응답에 고지 + 실효 공유
  res = await handle(req('/me/activity', {
    method: 'PUT', token: a.token,
    body: { share: true, activity: 'Chrome 하는 중', detail: '어떤 곡' },
  }), env);
  const body = await res.json();
  assert.match(body.activityDetailNotice, /눈 토글/);
  assert.equal(body.activityDetailEffectiveShare, true);
  assert.equal(body.activityDetail, '어떤 곡');
  // 눈 감으면 세부 미저장
  res = await handle(req('/me/activity', {
    method: 'PUT', token: a.token,
    body: { share: true, activity: 'Chrome 하는 중', detailShare: false, detail: '숨길 곡' },
  }), env);
  assert.equal((await res.json()).activityDetail, null);
  const row = env._sqlite.prepare(
    'SELECT activity_detail_text FROM users WHERE id = ?').get(a.user.id);
  assert.equal(row.activity_detail_text, null);
});

test('감사14 마이그레이션 원장: 명명/체크섬/오류 분류', async () => {
  const { MIGRATIONS, migrationChecksum, classifyMigrationError } =
    await import('./migrations.mjs');
  const ids = MIGRATIONS.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of MIGRATIONS) assert.equal(m.checksum, migrationChecksum(m.sql));
  assert.ok(ids.includes('0037_group_bans_table'));
  assert.equal(classifyMigrationError('duplicate column name: status'), 'already_present');
  assert.equal(classifyMigrationError('table group_bans already exists'), 'already_present');
  assert.equal(classifyMigrationError('no such table: users'), 'table_absent_schema_creates');
  assert.equal(classifyMigrationError('syntax error near "SELEC"'), null);
  // 구 DB(일부 테이블만)에 마이그레이션+schema 적용이 되는지 시뮬레이션
  const { DatabaseSync } = await import('node:sqlite');
  const { readFileSync } = await import('node:fs');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE, pw_hash TEXT,
    display_name TEXT NOT NULL, friend_code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT NOT NULL,
      to_id TEXT NOT NULL, type TEXT NOT NULL, body TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL,
      invite_code_hash TEXT, invite_expires_at INTEGER, created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL);
    INSERT INTO sessions VALUES ('hash1', 'u1', 1, 9999999999999);`);
  for (const m of MIGRATIONS) {
    try { db.exec(m.sql); } catch (e) {
      assert.ok(classifyMigrationError(e.message), `${m.id}: ${e.message}`);
    }
  }
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const session = db.prepare('SELECT session_id FROM sessions').get();
  assert.equal(session.session_id, 'hash1'); // 백필됨
  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
  assert.ok(tables.includes('group_bans'));
  assert.ok(tables.includes('user_consents'));
  assert.ok(tables.includes('schema_migrations'));
});

test('감사15 LATEST_VERSION_CODE 없으면 0+known false', async () => {
  const env = makeEnv();
  let res = await handle(req('/app-config'), env);
  let cfg = await res.json();
  assert.equal(cfg.latestVersionCode, 0);
  assert.equal(cfg.latestVersionKnown, false);
  const env2 = makeEnv({ LATEST_VERSION_CODE: '52', MIN_VERSION_CODE: '40' });
  res = await handle(req('/app-config'), env2);
  cfg = await res.json();
  assert.equal(cfg.latestVersionCode, 52);
  assert.equal(cfg.latestVersionKnown, true);
  assert.equal(cfg.minVersionCode, 40);
});


test('담합 방지: 본인 좋아요 차단·랭킹 제외, 신규 계정 신고만으로는 자동 숨김 없음', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const author = (await register(env, 'author2@example.com', '작가둘')).json;
  const shared = await shareCharacter(env, author, pixelCharacter('담합대상', 10));
  const id = shared.json.character.id;
  await approveCharacter(env, admin, id);
  // 본인 좋아요는 400
  let res = await handle(req(`/shared-characters/${id}/like`, {
    method: 'POST', token: author.token, body: {},
  }), env);
  assert.equal(res.status, 400);
  // 과거에 쌓인 본인 좋아요 행이 있어도 랭킹 카운트에서 제외
  env._sqlite.prepare(
    'INSERT INTO shared_character_likes (character_id, user_id, created_at) VALUES (?, ?, ?)')
    .run(id, author.user.id, Date.now());
  res = await handle(req('/shared-characters?sort=likes', { token: author.token }), env);
  assert.equal((await res.json()).characters[0].likeCount, 0);
  // 갓 만든 계정 5개 신고: 기록은 되지만 자동 숨김은 안 된다
  for (let i = 0; i < 5; i++) {
    const r = (await register(env, `brigade${i}@example.com`)).json;
    res = await handle(req(`/shared-characters/${id}/report`, {
      method: 'POST', token: r.token, body: { reason: '신고' },
    }), env);
    assert.deepEqual(await res.json(), { ok: true, hidden: false });
  }
  res = await handle(req('/shared-characters', { token: author.token }), env);
  assert.equal((await res.json()).characters.length, 1);
  // 관리자 큐에는 신고 수가 보인다
  res = await handle(req('/me/shared-characters', { token: author.token }), env);
  assert.equal((await res.json()).characters[0].openReportCount, 5);
});

test('app-config 점검 모드 플래그', async () => {
  const env = makeEnv({ MAINTENANCE_MODE: '1', MIN_VERSION_CODE: '58', LATEST_VERSION_CODE: '58' });
  const res = await handle(req('/app-config'), env);
  const cfg = await res.json();
  assert.equal(cfg.maintenance, true);
  assert.equal(cfg.minVersionCode, 58);
  const env2 = makeEnv();
  const cfg2 = await (await handle(req('/app-config'), env2)).json();
  assert.equal(cfg2.maintenance, false);
});

test('어드민 확장: overview/사용자 검색·상세/신고 필터/감사 검색/usage/stats 기간', async () => {
  const env = makeEnv({ MAINTENANCE_MODE: '1', MIN_VERSION_CODE: '58', LATEST_VERSION_CODE: '60' });
  const admin = await makeAdmin(env);
  const target = (await register(env, 'target@example.com', '대상유저')).json;
  const reporter = (await register(env, 'reporter@example.com', '신고자')).json;
  const created = (await createGroup(env, target, '운영그룹')).json;
  const groupId = created.group.id;
  assert.equal((await joinGroup(env, reporter, created.inviteCode)).res.status, 201);
  const shared = await shareCharacter(env, target, pixelCharacter('대상캐릭', 10));
  assert.equal(shared.res.status, 201);
  let res = await handle(req('/reports', {
    method: 'POST', token: reporter.token, body: { targetId: target.user.id, reason: '욕설' },
  }), env);
  assert.equal(res.status, 201);
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const oldDate = new Date(now - 20 * 86400_000).toISOString().slice(0, 10);
  const ins = (sql, ...p) => env._sqlite.prepare(sql).run(...p);
  ins("INSERT INTO reports (reporter_id, target_id, reason, status, created_at) VALUES (?, ?, '과거 신고', 'resolved', ?)",
    admin.user.id, target.user.id, now - 1000);
  // 채팅 본문/감연 개수는 관리자 응답 어디에도 나오면 안 된다
  ins("INSERT INTO events (from_id, to_id, type, body, group_id, created_at) VALUES (?, ?, 'chat', '비밀채팅', ?, ?)",
    target.user.id, reporter.user.id, groupId, now);
  ins('INSERT INTO counts (owner_id, date, count, updated_at) VALUES (?, ?, 42, ?)', target.user.id, today, now);
  ins('INSERT INTO error_daily (date, code, total) VALUES (?, ?, 3)', today, 'boom');
  ins('INSERT INTO error_daily (date, code, total) VALUES (?, ?, 9)', oldDate, 'old_err');
  ins('INSERT INTO feature_daily (date, name, total) VALUES (?, ?, 10)', today, 'chat_send');
  ins('INSERT INTO feature_daily (date, name, total) VALUES (?, ?, 99)', today, 'plus_record');
  ins('INSERT INTO feature_daily (date, name, total) VALUES (?, ?, 50)', today, 'pace_on');
  ins('INSERT INTO feature_daily (date, name, total) VALUES (?, ?, 7)', oldDate, 'chat_send');
  const backupAt = now - 5000;
  ins('INSERT INTO backups (user_id, data, updated_at) VALUES (?, ?, ?)', target.user.id, 'enc', backupAt);
  ins('INSERT OR REPLACE INTO activity_days (user_id, date, platform, app_version) VALUES (?, ?, ?, ?)',
    target.user.id, today, 'web', '0.14.30');
  ins('INSERT INTO audit_log (admin_id, action, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    admin.user.id, 'suspend', target.user.id, '사유테스트', now);
  ins('INSERT INTO audit_log (admin_id, action, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    'ghost-admin', 'delete', target.user.id, null, now);

  // 관리자 아닌 계정은 새 엔드포인트 전부 403
  for (const path of ['/admin/overview', `/admin/users/${target.user.id}`, '/admin/groups',
    `/admin/groups/${groupId}`, '/admin/notices', '/admin/reports?status=open',
    '/admin/audit?q=x', '/admin/stats?days=30', '/admin/usage']) {
    res = await handle(req(path, { token: reporter.token }), env);
    assert.equal(res.status, 403, path);
  }

  res = await handle(req('/admin/overview', { token: admin.token }), env);
  assert.equal(res.status, 200);
  const overview = await res.json();
  assert.equal(overview.openReports, 1);
  assert.equal(overview.pendingCharacters, 1);
  assert.equal(overview.signupsToday, 3);
  assert.equal(overview.activeToday, 3);
  assert.equal(overview.totalUsers, 3);
  assert.equal(overview.totalGroups, 1);
  assert.equal(overview.activeGroups7d, 1);
  assert.equal(overview.errorsToday, 3);
  assert.equal(overview.lastUserBackupAt, backupAt);
  assert.equal(overview.signupsByDay.length, 7);
  assert.equal(overview.signupsByDay.reduce((s, d) => s + d.count, 0), 3);
  assert.equal(overview.signupsByDay[6].date, today);
  assert.ok(overview.versionDistribution.some((v) => v.version === '0.14.30' && v.count === 1));
  assert.ok(overview.recentAudit.length >= 2 && overview.recentAudit.length <= 5);
  assert.ok(!JSON.stringify(overview).includes('비밀채팅'));

  // 사용자 검색/필터 + 추가 카운트
  const usersOf = async (path) => {
    const r = await handle(req(path, { token: admin.token }), env);
    assert.equal(r.status, 200, path);
    return (await r.json()).users;
  };
  let users = await usersOf(`/admin/users?q=${encodeURIComponent('대상')}`);
  assert.equal(users.length, 1);
  assert.equal(users[0].id, target.user.id);
  assert.equal(users[0].group_count, 1);
  assert.equal(users[0].total_reports, 2);
  assert.equal(users[0].character_count, 1);
  assert.equal(users[0].open_reports, 1);
  users = await usersOf('/admin/users?q=target%40example');
  assert.equal(users.length, 1);
  users = await usersOf(`/admin/users?q=${encodeURIComponent(users[0].friend_code)}`);
  assert.equal(users.length, 1);
  users = await usersOf(`/admin/users?q=${encodeURIComponent('%')}`); // LIKE 와일드카드 이스케이프
  assert.equal(users.length, 0);
  users = await usersOf('/admin/users?filter=reported');
  assert.deepEqual(users.map((u) => u.id), [target.user.id]);
  users = await usersOf('/admin/users?filter=suspended');
  assert.equal(users.length, 0);
  users = await usersOf('/admin/users?filter=recent');
  assert.equal(users.length, 3);
  res = await handle(req('/admin/users?filter=bogus', { token: admin.token }), env);
  assert.equal(res.status, 400);

  // 사용자 상세: 그룹/캐릭터/받은 신고/감사 이력, 채팅·개수 없음
  res = await handle(req(`/admin/users/${target.user.id}`, { token: admin.token }), env);
  assert.equal(res.status, 200);
  const detail = await res.json();
  assert.equal(detail.user.group_count, 1);
  assert.equal(detail.groups[0].name, '운영그룹');
  assert.equal(detail.groups[0].role, 'owner');
  assert.equal(detail.groups[0].member_count, 2);
  assert.equal(detail.characters[0].name, '대상캐릭');
  assert.equal(detail.characters[0].status, 'pending_review');
  assert.equal(detail.characters[0].like_count, 0);
  assert.equal(detail.reportsReceived.length, 2);
  assert.ok(detail.reportsReceived.some((r) => r.reporter_name === '신고자' && r.status === 'open'));
  assert.equal(detail.auditTrail.length, 2);
  assert.ok(!('count' in detail.user) && !('body' in detail.user));
  assert.ok(!JSON.stringify(detail).includes('비밀채팅'));
  assert.ok(!JSON.stringify(detail).includes(created.inviteCode));
  res = await handle(req('/admin/users/no-such-user', { token: admin.token }), env);
  assert.equal(res.status, 404);

  // 신고 상태 필터 + 누적 열린 신고/신고자 id
  const reportsOf = async (path) => (await (await handle(req(path, { token: admin.token }), env)).json()).reports;
  let reports = await reportsOf('/admin/reports?status=open');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].reporter_id, reporter.user.id);
  assert.equal(reports[0].target_open_reports, 1);
  reports = await reportsOf('/admin/reports?status=resolved');
  assert.equal(reports.length, 1);
  reports = await reportsOf('/admin/reports?status=all');
  assert.equal(reports.length, 2);
  reports = await reportsOf('/admin/reports'); // 기본값 기존 동작(전체)
  assert.equal(reports.length, 2);
  res = await handle(req('/admin/reports?status=bogus', { token: admin.token }), env);
  assert.equal(res.status, 400);

  // 감사 로그 검색/액션 필터/관리자 이름 조인
  const auditOf = async (path) => (await (await handle(req(path, { token: admin.token }), env)).json()).audit;
  let audit = await auditOf(`/admin/audit?q=${encodeURIComponent('사유테스트')}`);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].admin_name, '관리자');
  audit = await auditOf('/admin/audit?action=delete');
  assert.equal(audit.length, 1);
  assert.equal(audit[0].admin_name, null); // 없는 관리자 계정
  audit = await auditOf(`/admin/audit?q=${encodeURIComponent(target.user.id.slice(0, 8))}`);
  assert.equal(audit.length, 2);

  // usage 확장
  res = await handle(req('/admin/usage', { token: admin.token }), env);
  const usage = await res.json();
  assert.equal(usage.errorsToday, 3);
  assert.equal(usage.lastUserBackupAt, backupAt);
  assert.deepEqual(usage.appConfig, { maintenance: true, minVersionCode: 58, latestVersionCode: 60 });

  // stats: 감연 필드 제거, 기간 반영, 기본 동작 유지
  ins('INSERT INTO users (id, display_name, friend_code, created_at) VALUES (?, ?, ?, ?)',
    'olduser-1234', '옛유저', 'OLDCODE1', now - 20 * 86400_000);
  const statsOf = async (path) => {
    const r = await handle(req(path, { token: admin.token }), env);
    assert.equal(r.status, 200, path);
    return r.json();
  };
  let stats = await statsOf('/admin/stats');
  assert.equal(stats.days, null);
  assert.ok(!('avgCountByDay' in stats) && !('recordStreak' in stats) && !('paceToggle' in stats));
  assert.equal(stats.featureUsage.find((f) => f.name === 'chat_send').total, 10);
  assert.deepEqual(stats.featureUsage7d, stats.featureUsage);
  assert.ok(!stats.featureUsage.some((f) => f.name === 'plus_record' || f.name === 'pace_on'));
  assert.ok(stats.errors.some((e) => e.code === 'boom'));
  assert.ok(!stats.errors.some((e) => e.code === 'old_err'));
  assert.ok(stats.signupsByDay.some((d) => d.date === oldDate)); // 기본 가입 30일
  stats = await statsOf('/admin/stats?days=30');
  assert.equal(stats.days, 30);
  assert.equal(stats.featureUsage.find((f) => f.name === 'chat_send').total, 17);
  assert.deepEqual(stats.featureUsage30d, stats.featureUsage);
  assert.ok(stats.errors.some((e) => e.code === 'old_err'));
  stats = await statsOf('/admin/stats?days=7');
  assert.equal(stats.featureUsage.find((f) => f.name === 'chat_send').total, 10);
  assert.ok(!stats.signupsByDay.some((d) => d.date === oldDate));
  res = await handle(req('/admin/stats?days=14', { token: admin.token }), env);
  assert.equal(res.status, 400);
});

test('어드민 확장: 정지/삭제 사유 감사 기록, 공지 조회·수정·재게시', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const user = (await register(env, 'user@example.com', '일반')).json;
  const victim = (await register(env, 'victim@example.com', '삭제대상')).json;

  // 사유 길이 검증
  let res = await handle(req(`/admin/users/${user.user.id}/suspend`, {
    method: 'POST', token: admin.token, body: { reason: 'x'.repeat(501) },
  }), env);
  assert.equal(res.status, 400);
  res = await handle(req(`/admin/users/${user.user.id}/suspend`, {
    method: 'POST', token: admin.token, body: { reason: '반복 도배' },
  }), env);
  assert.equal(res.status, 200);
  let audit = (await (await handle(req('/admin/audit?action=suspend', { token: admin.token }), env)).json()).audit;
  assert.equal(audit[0].detail, '반복 도배');
  assert.equal(audit[0].target_id, user.user.id);
  let users = (await (await handle(req('/admin/users?filter=suspended', { token: admin.token }), env)).json()).users;
  assert.deepEqual(users.map((u) => u.id), [user.user.id]);
  res = await handle(req(`/admin/users/${user.user.id}/unsuspend`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 200);

  // 공지 전체 조회/수정/비활성/재게시 + 감사 로그
  res = await handle(req('/admin/notices', {
    method: 'POST', token: admin.token, body: { title: '점검 안내', body: '오늘 밤 점검' },
  }), env);
  assert.equal(res.status, 201);
  const noticeId = (await res.json()).id;
  // 관리자 아닌 계정은 수정/재게시 불가
  res = await handle(req(`/admin/notices/${noticeId}`, {
    method: 'PUT', token: victim.token, body: { title: '해킹', body: 'x' },
  }), env);
  assert.equal(res.status, 403);
  res = await handle(req(`/admin/notices/${noticeId}/activate`, {
    method: 'POST', token: victim.token, body: {},
  }), env);
  assert.equal(res.status, 403);

  let notices = (await (await handle(req('/admin/notices', { token: admin.token }), env)).json()).notices;
  assert.equal(notices.length, 1);
  assert.equal(notices[0].active, true);
  res = await handle(req(`/admin/notices/${noticeId}`, {
    method: 'PUT', token: admin.token, body: { title: '점검 연기', body: '내일 밤 점검' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).notice.title, '점검 연기');
  res = await handle(req(`/admin/notices/${noticeId}/deactivate`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  notices = (await (await handle(req('/admin/notices', { token: admin.token }), env)).json()).notices;
  assert.equal(notices[0].active, false);
  assert.equal(notices[0].body, '내일 밤 점검');
  res = await handle(req(`/admin/notices/${noticeId}/activate`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 200);
  notices = (await (await handle(req('/admin/notices', { token: admin.token }), env)).json()).notices;
  assert.equal(notices[0].active, true);
  for (const [method, path, body] of [
    ['PUT', '/admin/notices/99999', { title: 'x', body: 'y' }],
    ['POST', '/admin/notices/99999/activate', {}],
    ['POST', '/admin/notices/99999/deactivate', {}],
  ]) {
    res = await handle(req(path, { method, token: admin.token, body }), env);
    assert.equal(res.status, 404, path);
  }
  audit = (await (await handle(req('/admin/audit', { token: admin.token }), env)).json()).audit;
  for (const action of ['create_notice', 'update_notice', 'deactivate_notice', 'activate_notice']) {
    assert.ok(audit.some((a) => a.action === action), action);
  }

  // 삭제 사유도 감사 로그에
  res = await handle(req(`/admin/users/${victim.user.id}/delete`, {
    method: 'POST', token: admin.token, body: { reason: '사칭 계정' },
  }), env);
  assert.equal(res.status, 200);
  audit = (await (await handle(req('/admin/audit?action=delete', { token: admin.token }), env)).json()).audit;
  assert.equal(audit[0].detail, '사칭 계정');
  res = await handle(req(`/admin/users/${victim.user.id}`, { token: admin.token }), env);
  assert.equal(res.status, 404);
});

test('어드민 확장: 그룹 조회·상세·강퇴(차단 등록)·해산', async () => {
  const env = makeEnv();
  const admin = await makeAdmin(env);
  const owner = (await register(env, 'owner@example.com', '방장님')).json;
  const member = (await register(env, 'member@example.com', '멤버님')).json;
  const created = (await createGroup(env, owner, '운영대상그룹')).json;
  const groupId = created.group.id;
  assert.equal((await joinGroup(env, member, created.inviteCode)).res.status, 201);

  // 관리자 아닌 계정은 해산/강퇴 불가
  for (const [path, body] of [
    [`/admin/groups/${groupId}/dissolve`, {}],
    [`/admin/groups/${groupId}/kick`, { userId: member.user.id }],
  ]) {
    const r = await handle(req(path, { method: 'POST', token: member.token, body }), env);
    assert.equal(r.status, 403, path);
  }

  const groupsOf = async (path) => (await (await handle(req(path, { token: admin.token }), env)).json()).groups;
  let groups = await groupsOf(`/admin/groups?q=${encodeURIComponent('운영대상')}`);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].owner_id, owner.user.id);
  assert.equal(groups[0].owner_name, '방장님');
  assert.equal(groups[0].member_count, 2);
  assert.ok('last_event_at' in groups[0] && 'created_at' in groups[0] && 'updated_at' in groups[0]);
  assert.ok(!JSON.stringify(groups).includes(created.inviteCode));
  assert.ok(!('invite_code_plain' in groups[0]) && !('invite_code_hash' in groups[0]));
  groups = await groupsOf(`/admin/groups?q=${encodeURIComponent('방장님')}`);
  assert.equal(groups.length, 1);

  let res = await handle(req(`/admin/groups/${groupId}`, { token: admin.token }), env);
  assert.equal(res.status, 200);
  let detail = await res.json();
  assert.equal(detail.group.id, groupId);
  assert.equal(detail.members.length, 2);
  assert.equal(detail.members[0].role, 'owner');
  assert.equal(detail.members[0].display_name, '방장님');
  assert.equal(detail.members[0].status, 'active');
  assert.deepEqual(detail.bans, []);
  res = await handle(req('/admin/groups/no-such-group', { token: admin.token }), env);
  assert.equal(res.status, 404);

  // 방장 강퇴 불가, 없는 멤버 404, 잘못된 본문 400
  res = await handle(req(`/admin/groups/${groupId}/kick`, {
    method: 'POST', token: admin.token, body: { userId: owner.user.id },
  }), env);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'owner_cannot_kick');
  res = await handle(req(`/admin/groups/${groupId}/kick`, {
    method: 'POST', token: admin.token, body: { userId: admin.user.id },
  }), env);
  assert.equal(res.status, 404);
  res = await handle(req(`/admin/groups/${groupId}/kick`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 400);

  // 강퇴: 멤버 제거 + group_bans 등록 + 재가입 차단 + 감사 로그
  res = await handle(req(`/admin/groups/${groupId}/kick`, {
    method: 'POST', token: admin.token, body: { userId: member.user.id, reason: '도배' },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).banned, true);
  detail = await (await handle(req(`/admin/groups/${groupId}`, { token: admin.token }), env)).json();
  assert.equal(detail.members.length, 1);
  assert.equal(detail.bans.length, 1);
  assert.equal(detail.bans[0].user_id, member.user.id);
  assert.equal(detail.bans[0].display_name, '멤버님');
  const rejoin = await joinGroup(env, member, created.inviteCode);
  assert.equal(rejoin.res.status, 403);
  let audit = (await (await handle(req('/admin/audit?action=kick_group_member', { token: admin.token }), env)).json()).audit;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].target_id, member.user.id);
  assert.ok(audit[0].detail.includes(groupId) && audit[0].detail.includes('도배'));

  // 해산: 그룹 삭제 + 감사 로그, 재해산 404
  res = await handle(req(`/admin/groups/${groupId}/dissolve`, {
    method: 'POST', token: admin.token, body: { reason: '운영 종료' },
  }), env);
  assert.equal(res.status, 200);
  res = await handle(req(`/admin/groups/${groupId}`, { token: admin.token }), env);
  assert.equal(res.status, 404);
  res = await handle(req(`/admin/groups/${groupId}/dissolve`, {
    method: 'POST', token: admin.token, body: {},
  }), env);
  assert.equal(res.status, 404);
  audit = (await (await handle(req('/admin/audit?action=dissolve_group', { token: admin.token }), env)).json()).audit;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].target_id, groupId);
  assert.equal(audit[0].detail, '운영 종료');
});
