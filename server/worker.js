// UnM 계정·동기화 서버 (Cloudflare Workers + D1, 무료 티어).
//
// 보안 원칙
// - 비밀번호: PBKDF2-SHA256 100,000회(Workers WebCrypto 상한) + 사용자별 salt
//   + 서버 시크릿 PEPPER. 해시 포맷 v2(반복횟수 포함), 구 해시는 로그인 시 업그레이드.
//   평문/원문 토큰은 DB에 저장하지 않는다(해시만). IP/이메일 제한 키도 PEPPER 해시다.
// - 세션: 32바이트 무작위 토큰, DB에는 SHA-256 해시, 30일 만료, 로그아웃 시 폐기.
// - 모든 SQL은 파라미터 바인딩(?). 문자열 결합 쿼리 없음 → SQL 인젝션 차단.
// - 인증은 Authorization: Bearer(앱/데스크톱) 또는 httpOnly 세션 쿠키(웹).
//   웹은 같은 출처 /api 프록시(Pages _worker.js)를 거쳐 쿠키가 1자 쿠키가
//   되고, 토큰 원문은 JS가 읽을 수 없다(localStorage 보관 폐지).
//   쿠키 인증은 X-UnM-Client 헤더나 허용 Origin이 있을 때만 인정해
//   교차 사이트 폼 CSRF를 막는다(폼은 커스텀 헤더를 못 붙인다).
// - 이메일 인증/비밀번호 재설정 메일은 선택 연동이다. BREVO_API_KEY(또는
//   RESEND_API_KEY)와 MAIL_FROM이 있을 때만 발송한다. Brevo 무료 티어는
//   소유 도메인 없이 발신 이메일 주소 인증만으로 하루 300통까지 보낼 수
//   있어 현재 본선이고, Resend는 인증된 도메인이 필요하다. 둘 다 없으면
//   가입 시 발급하는 복구 코드가 재설정의 본선이다. 메일 토큰은
//   해시만 저장하는 1회용(인증 24시간/재설정 1시간)이다.
// - 기록 백업(/me/backup)은 AES-256-GCM 암호문으로만 저장한다. 키는
//   BACKUP_ENCRYPTION_KEY(선택) 또는 PEPPER에서 유도하고, 구버전 평문 행은
//   조회 시점에 암호문으로 지연 마이그레이션한다. DB 덤프 유출 시 평문이
//   드러나지 않는 것이 목적이며, 서버 자체가 뚫리면 복호화되므로
//   종단간 암호화는 아니다(그건 복구 패스프레이즈 설계가 따로 필요).
// - 차단 정책: 차단 관계(양방향)의 기존 채팅/파일/공 이벤트는 조회에서
//   숨긴다(삭제 아님). 첨부 다운로드도 404. 차단을 풀면 보관 기간 안의
//   이벤트는 다시 보인다. 이미 기기에 저장된 로컬 채팅 기록은 클라이언트
//   정책 영역이라 서버가 지우지 않는다.
// - 가입 필수 동의(이용약관·개인정보처리방침)는 체크 없이는 계정을 만들지
//   않고, 버전·동의 일시·가입 경로를 user_consents에 기록한다. 소셜도
//   시작 화면 체크를 oauth_states로 전파해 신규 가입 때만 검사·기록하며,
//   기존 사용자의 로그인에는 소급 동의를 강제하지 않는다. 선택 동의
//   (통계/개수·활동 공유)는 필수 동의와 분리해 유지한다.
// - 개수 기록은 기본 비공개. 친구별 share_grants 동의가 있을 때만 조회 가능.
//   공유를 끄면 즉시 차단된다(조회 시점에 검사).
// - 캐릭터 위치/드래그는 서버로 보내지 않는다(로컬 전용).
// - 그룹(정원 5명, 표시 최대 2개): 그룹코드는 그룹마다 고정(만료·재발급·폐기 없음),
//   비멤버에게는 그룹 존재를 숨기고(404), 개수 공유는 그룹이어도 친구+동의만.
//   생성은 clientRequestId 멱등 키(없으면 10초 안 동명)로 중복 클릭을 막는다.
// - 닉네임은 users.display_name 단일 원본. 그룹 멤버/친구/이벤트 from_name은
//   전부 조회 시점 조인이라 PUT /me/profile 한 번으로 모든 표면에 반영된다.
// - 활동은 2단계다. 상위(activity_share 기본 켜짐, activity_text 예:
//   "Chrome 하는 중")는 설정 탭 토글로 켜면 그룹 멤버/친구에게 보이고,
//   끄면 텍스트를 삭제한다. 세부(activity_detail_share 눈 토글, 기본
//   켜짐, activity_detail_text 예: 곡명·영상 제목)는 눈이 뜬 경우에만
//   보이고 저장된다 — 숨김이면 세부 문구를 DB에 남기지 않는다.
// - 파일 첨부는 D1 BLOB(무료 티어): 1개 약 2MB(1,990,000바이트, D1 행 상한 때문),
//   사용자 총 20MB/30개, 30일 만료.
//   png/jpeg/gif/webp/pdf/txt/mp4/webm/mov만 확장자+MIME+매직바이트로 검증하고
//   (영상은 컨테이너 구조를 끝까지 걸어 폴리글롯 차단), 다운로드는
//   소유자/수신자/해당 그룹 멤버만(그 외 404). 영상만 inline(재생용,
//   nosniff+CSP sandbox 유지) + Range 지원, 나머지는 attachment로 내려준다.
// - 자체 캐릭터: 개인 사용(만들기/복사본/적용)은 제한·심사 없음. 공유판 공개
//   등록만 심사 대상: 도트 그리드(14/28/56)+팔레트(최대 36색)+픽셀 인덱스 문자열,
//   하루 5개/총 30개, 이름 금칙어·사칭 방지, 등록 시 pending_review로 비노출,
//   AI 사전 심사(Workers AI 바인딩 있을 때만, 플래그 전용)+관리자 승인 뒤 공개.
//   서로 다른 신고자 5명 누적 시 자동 숨김(관리자 해제 시 신고 카운트 리셋).
//   즐겨찾기 수정본은 본인 복사본
//   (my_custom_characters)에만 저장돼 원본/타인에 영향이 없고, 적용은
//   users.custom_character_source/id 참조라 숨김·삭제되면 그룹에서 프리셋으로 폴백.
// - 로그인 무차별 대입: 이메일+IP 기준 15분 창 10회 실패 시 잠금(429).
// - 그룹코드 무차별 대입: 가입 실패(형식 오류/없는 코드) 누적 시
//   사용자+IP 15분 창 10회, IP 단독 30회면 일시 잠금(429 join_locked).
//   IP는 PEPPER와 함께 해시해 저장하므로 원문 IP는 DB에 남지 않는다.
//   하루 시도 상한(20회/사용자)과 별도로 동작한다.
// - 일반 속도 제한: IP 기준 분당 요청 상한(인메모리, isolate 단위 완화책).
// - 채팅 도배 방지: 사용자별 10초 8개/분당 30개(인메모리) + 같은 대상에게
//   5초 안 같은 본문 중복 차단 + DB 행 기준 분당 30행. 429에는
//   Retry-After 헤더와 retryAfterSeconds/message 안내를 함께 준다.
// - 한도/제한값은 lib/config.js의 CONFIG 객체에 모았다(유료 전환 시 값만 변경).
// - 공개 응답(health/providers/app-config/notices)만 짧은 캐시 헤더를
//   주고, 개인 응답과 첨부 다운로드는 no-store를 유지한다.
// - 메일 발송은 계정/이메일 해시/IP/전역 일일 상한을 모두 통과해야 한다.
// - 강퇴한 사용자는 group_bans로 재가입이 막히고 방장만 해제할 수 있다.
// - OAuth 교환코드는 클라이언트 PKCE challenge로 기기에 바인딩할 수 있다.
// - 채팅 등 이벤트는 clientRequestId 멱등 키로 재시도 중복을 막는다.
// - 첨부 이미지는 저장 전에 EXIF 등 메타데이터를 서버에서 제거한다.
// - 관리자 변경 작업은 최근 인증(15분)/비밀번호 재인증이 필요하고
//   감사 로그를 작업 전에 기록한다. 세션은 기기별 목록/폐기가 가능하다.
// - CORS localhost는 env ALLOW_LOCALHOST_ORIGINS=1일 때만 열린다.
// - 오류 응답에 내부 정보(스택/SQL)를 넣지 않는다.
//
// 환경변수/시크릿 (wrangler secret 또는 대시보드):
//   PEPPER               필수. 긴 무작위 문자열.
//   KAKAO_REST_API_KEY   선택. 없으면 카카오 로그인 비활성(준비 중 표시).
//   KAKAO_CLIENT_SECRET  선택. 값이 있으면 토큰 교환에 client_secret을 포함하고,
//                        없으면 기존 동작(시크릿 없이 교환). 카카오 콘솔에서
//                        Client Secret을 켜기 전에 이 값을 먼저 등록해야 한다.
//                        순서가 반대면 KOE010으로 로그인이 막힌다(SETUP.md 참고).
//   GOOGLE_CLIENT_ID     선택. 없으면 구글 로그인 비활성.
//   GOOGLE_CLIENT_SECRET 선택.
//   BREVO_API_KEY        선택. MAIL_FROM과 함께 있을 때만 인증/재설정 메일
//                        발송(본선). 무료 티어 하루 300통, 발신 주소 인증 필요.
//   RESEND_API_KEY       선택. Brevo 키가 없을 때만 쓰는 대안(인증 도메인 필요).
//   MAIL_FROM            선택. 발신 주소. 예: UnM <인증한-이메일>
//   MAIL_APP_URL         선택. 메일 링크 기준 주소(기본 https://morakmorak.pages.dev)
//   BACKUP_ENCRYPTION_KEY 선택. 백업 암호화 전용 키. 없으면 PEPPER에서 유도.
//                        바꾸면 기존 백업을 복호화할 수 없으니 교체 시 주의.
//   ALLOW_LOCALHOST_ORIGINS 선택. '1'이면 localhost CORS/복귀 주소 허용(개발용).
//   EXTRA_ALLOWED_ORIGINS 선택. 쉼표 구분 추가 https Origin.
//   OAUTH_REQUIRE_DEVICE_CHALLENGE 선택. '1'이면 기기 바인딩 없는 OAuth 거부.
//   MAIL_DAILY_LIMIT     선택. 메일 전역 일일 상한(기본 250).
//   PROXY_SECRET         선택. Pages /api 프록시가 원본 IP를 서명해 넘길 때
//                        쓰는 공유 비밀. 없으면 프록시 경유 요청의 IP 속도
//                        제한이 프록시 IP 기준으로 뭉칠 수 있다(OPS.md).
// 바인딩: DB (D1)

// 순수 유틸/상수는 lib/ 모듈로 분리했다(동작 변경 없음).
// 배포(deploy.mjs)는 worker.js와 lib/*.js를 다중 모듈로 함께 올린다.
import {
  CONFIG,
  SESSION_TTL_MS,
  EMAIL_VERIFY_TTL_MS,
  EMAIL_RESET_TTL_MS,
  BACKUP_CIPHER_PREFIX,
  OAUTH_STATE_TTL_MS,
  EXCHANGE_TTL_MS,
  LOGIN_MAX_FAILS,
  LOGIN_WINDOW_MS,
  MAX_BODY_BYTES,
  GROUP_CAPACITY,
  GROUP_VISIBLE_LIMIT,
  GROUP_MEMBERSHIP_LIMIT,
  GROUP_JOIN_ATTEMPTS_PER_DAY,
  GROUP_CREATES_PER_DAY,
  GROUP_JOIN_FAIL_MAX,
  GROUP_JOIN_IP_FAIL_MAX,
  GROUP_JOIN_FAIL_WINDOW_MS,
  GROUP_CREATE_DEDUPE_WINDOW_MS,
  CLIENT_REQUEST_ID_RE,
  CHARACTER_VARIANTS,
  CHARACTER_COLOR_RE,
  CUSTOM_CHARACTER_SIZES,
  CUSTOM_PALETTE_MAX,
  CUSTOM_PIXEL_ALPHABET,
  SHARED_CHARACTER_DAILY_LIMIT,
  SHARED_CHARACTER_TOTAL_LIMIT,
  MY_CUSTOM_CHARACTER_LIMIT,
  CHARACTER_FAVORITE_LIMIT,
  CHARACTER_REPORT_AUTO_HIDE,
  CHARACTER_LIKES_PER_DAY_MAX,
  CHARACTER_REPORTS_PER_DAY_MAX,
  CHARACTER_REPORT_AUTO_HIDE_MIN_ACCOUNT_AGE_MS,
  CHARACTER_LIST_MAX_LIMIT,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_USER_MAX_BYTES,
  ATTACHMENT_USER_MAX_COUNT,
  ATTACHMENT_TTL_MS,
  allowedOrigins,
  allowedRedirects,
  ACTIVITY_DETAIL_NOTICE,
  TERMS_VERSION,
  PRIVACY_VERSION,
} from './lib/config.js';
import {
  enc,
  b64url,
  randomToken,
  sha256Hex,
  timingSafeEqual,
  hashPassword,
  verifyPassword,
  needsPasswordUpgrade,
  newRecoveryCode,
  recoveryHash,
  encryptBackup,
  decryptBackup,
} from './lib/crypto.js';
import {
  sessionCookieHeader,
  clearSessionCookieHeader,
  requestToken,
  sessionResponse,
  securityHeaders,
  isAllowedOrigin,
  originValue,
  json,
  fail,
  fail429,
} from './lib/http.js';
import { rateLimited, secondsToNextMinute, chatRateCheck } from './lib/rate-limit.js';
import {
  validEmail,
  validPassword,
  FORBIDDEN_TEXT_RE,
  validName,
  cleanName,
  validActivityText,
  validDetailUrl,
  validGroupName,
  cleanGroupName,
} from './lib/validate.js';
import { sanitizeFileName, attachmentContentOk, parseRangeHeader, attachmentMeta, stripImageMetadata } from './lib/attachment-files.js';
import { renderCharacterPngDataUrl } from './lib/character-png.js';

// 기존 공개 API 유지: CONFIG는 lib/config.js가 원본이다.
export { CONFIG } from './lib/config.js';

// ---------- 메일 (선택 연동, 없으면 복구 코드가 본선) ----------
function mailConfigured(env) {
  return Boolean((env.BREVO_API_KEY || env.RESEND_API_KEY) && env.MAIL_FROM);
}
// "UnM <a@b.c>" 또는 "a@b.c"를 {name, email}로 나눈다(Brevo 발신 형식).
function parseMailFrom(raw) {
  const m = String(raw ?? '').match(/^\s*(.*?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
  if (m) return { name: m[1] || 'UnM', email: m[2] };
  const email = String(raw ?? '').trim();
  return /^[^@\s]+@[^@\s]+$/.test(email) ? { name: 'UnM', email } : null;
}
// 발송 실패는 조용히 false. 주소/토큰을 로그에 남기지 않는다.
// 네트워크 오류/5xx 같은 일시 오류만 1회 재시도한다(같은 링크가 두 번
// 도착할 수 있지만 1회용 토큰이라 안전하다). 4xx(주소/설정 문제)는
// 재시도해도 같고 무료 발송 쿼터만 먹으므로 바로 실패로 돌린다.
async function sendMail(env, to, subject, text) {
  if (!mailConfigured(env)) return false;
  for (let attempt = 0; attempt <= CONFIG.mailSendRetries; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 300));
    try {
      let res;
      if (env.BREVO_API_KEY) {
        const sender = parseMailFrom(env.MAIL_FROM);
        if (!sender) return false;
        res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          signal: AbortSignal.timeout(CONFIG.mailSendTimeoutMs),
          headers: {
            'api-key': env.BREVO_API_KEY,
            'Content-Type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify({
            sender, to: [{ email: to }], subject, textContent: text,
          }),
        });
      } else {
        res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          signal: AbortSignal.timeout(CONFIG.mailSendTimeoutMs),
          headers: {
            Authorization: 'Bearer ' + env.RESEND_API_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
        });
      }
      if (res.ok) return true;
      if (res.status < 500) return false;
    } catch { /* 일시 오류로 보고 재시도 */ }
  }
  return false;
}
// 메일 결과 안내: 클라이언트가 그대로 보여줄 수 있는 문구와 재시도 동선.
// 계정 존재 여부를 드러내면 안 되는 경로(재설정 요청)에서는 이 객체를
// 쓰지 않고 모두에게 같은 일반 안내만 돌려준다.
// PEPPER 해시 키: 이메일/IP/계정 식별자가 DB 키에 원문으로 남지 않는다.
async function hashedKey(env, scope, ...parts) {
  return sha256Hex([scope, ...parts].join('|') + '\0' + env.PEPPER);
}
// 메일 발송 제한 예약: 계정/이메일 해시/IP(시간당)+전역(일일) 상한을 모두
// 통과해야 카운터를 올리고 발송을 허용한다. 하나라도 넘으면 아무것도
// 올리지 않고 retryAfterSeconds만 돌려준다(호출부가 존재 비노출 유지).
async function reserveMailSend(env, db, { accountId = null, email = null, ip = null, includeGlobal = true } = {}) {
  const now = Date.now();
  const hourMs = 3600_000;
  const dayMs = 86400_000;
  const globalLimitRaw = Number(env.MAIL_DAILY_LIMIT);
  const globalLimit = Number.isInteger(globalLimitRaw) && globalLimitRaw > 0
    ? globalLimitRaw : CONFIG.mailGlobalPerDay;
  const scopes = [];
  if (accountId) scopes.push({
    key: await hashedKey(env, 'mail-account', accountId),
    limit: CONFIG.mailPerAccountPerHour, windowMs: hourMs, windowStart: now,
  });
  if (email) scopes.push({
    key: await hashedKey(env, 'mail-email', email),
    limit: CONFIG.mailPerEmailPerHour, windowMs: hourMs, windowStart: now,
  });
  if (ip) scopes.push({
    key: await hashedKey(env, 'mail-ip', ip),
    limit: CONFIG.mailPerIpPerHour, windowMs: hourMs, windowStart: now,
  });
  if (includeGlobal) scopes.push({
    key: await hashedKey(env, 'mail-global', new Date(now).toISOString().slice(0, 10)),
    limit: globalLimit, windowMs: dayMs, windowStart: Math.floor(now / dayMs) * dayMs,
  });
  const rows = [];
  for (const scope of scopes) {
    const row = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
      .bind(scope.key).first();
    rows.push(row);
    if (row && now - row.window_start < scope.windowMs && row.count >= scope.limit) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((row.window_start + scope.windowMs - now) / 1000)),
      };
    }
  }
  for (let i = 0; i < scopes.length; i++) {
    const scope = scopes[i];
    const row = rows[i];
    if (!row || now - row.window_start >= scope.windowMs) {
      await db.prepare(
        'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
        .bind(scope.key, scope.windowStart).run();
    } else {
      const res = await db.prepare(
        'UPDATE login_attempts SET count = count + 1 WHERE key = ? AND count < ?')
        .bind(scope.key, scope.limit).run();
      if (!res.meta || res.meta.changes === 0) {
        return { ok: false, retryAfterSeconds: CONFIG.mailRetryAfterSeconds };
      }
    }
  }
  return { ok: true, retryAfterSeconds: null };
}
function mailGuidance(status, retryAfterSeconds) {
  if (status === 'sent') {
    return {
      sent: true, status,
      message: '메일을 보냈어요. 몇 분 안에 안 오면 스팸함을 확인해 주세요.',
    };
  }
  if (status === 'rate_limited') {
    return {
      sent: false, status,
      message: '메일 요청이 너무 잦아 잠시 발송을 멈췄어요. 안내된 시간이 지난 뒤 다시 시도해 주세요. ' +
        '복구 코드가 있으면 메일 없이도 비밀번호를 재설정할 수 있어요.',
      retryAfterSeconds: retryAfterSeconds ?? CONFIG.mailRetryAfterSeconds,
      retry: { method: 'POST', path: '/auth/email-verification/request' },
      alternative: 'recovery_code',
    };
  }
  if (status === 'not_configured') {
    return {
      sent: false, status,
      message: '지금은 메일 발송이 준비 중이라 메일을 보낼 수 없어요. ' +
        '가입할 때 받은 복구 코드로 비밀번호를 재설정할 수 있어요.',
      retry: null, alternative: 'recovery_code',
    };
  }
  return {
    sent: false, status: 'failed',
    message: '메일 발송에 실패했어요. 잠시 후 다시 보내기를 눌러 주세요. ' +
      '계속 안 오면 스팸함을 확인하거나, 복구 코드로 비밀번호를 재설정할 수 있어요.',
    retryAfterSeconds: CONFIG.mailRetryAfterSeconds,
    retry: { method: 'POST', path: '/auth/email-verification/request' },
    alternative: 'recovery_code',
  };
}
function mailAppUrl(env) {
  const raw = String(env.MAIL_APP_URL ?? 'https://morakmorak.pages.dev').replace(/\/$/, '');
  return /^https:\/\/[^\s]+$/.test(raw) ? raw : 'https://morakmorak.pages.dev';
}
// purpose별 최신 토큰 1개만 유효하게 발급하고 원문 토큰을 돌려준다(해시만 저장).
async function issueEmailToken(db, userId, purpose, ttlMs) {
  const token = randomToken(32);
  const now = Date.now();
  await db.prepare('DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?')
    .bind(userId, purpose).run();
  await db.prepare(
    'INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, purpose, now + ttlMs, now).run();
  return token;
}
// 1회용 소비: 유효하면 user_id, 아니면 null. 쓴 토큰/만료 토큰은 지운다.
async function consumeEmailToken(db, token, purpose) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const hash = await sha256Hex(token);
  const row = await db.prepare(
    'SELECT user_id, expires_at FROM email_tokens WHERE token_hash = ? AND purpose = ?')
    .bind(hash, purpose).first();
  // 없는 토큰(위조/재사용 시도)은 지울 행이 없으므로 DELETE 쓰기를 생략한다.
  if (row) await db.prepare('DELETE FROM email_tokens WHERE token_hash = ?').bind(hash).run();
  if (!row || row.expires_at < Date.now()) return null;
  return row.user_id;
}
// 반환: { status: 'sent'|'failed'|'not_configured'|'rate_limited', retryAfterSeconds }
async function sendVerificationMail(env, db, user, ip = null) {
  if (!mailConfigured(env) || !user.email) return { status: 'not_configured' };
  const reserved = await reserveMailSend(env, db,
    { accountId: user.id, email: user.email.trim().toLowerCase(), ip });
  if (!reserved.ok) return { status: 'rate_limited', retryAfterSeconds: reserved.retryAfterSeconds };
  const token = await issueEmailToken(db, user.id, 'verify', EMAIL_VERIFY_TTL_MS);
  const link = `${mailAppUrl(env)}/?verify_token=${encodeURIComponent(token)}`;
  const sent = await sendMail(env, user.email, '[UnM] 이메일 인증을 완료해 주세요',
    `UnM 이메일 인증 링크예요. 24시간 안에 눌러 주세요.\n\n${link}\n\n본인이 가입한 게 아니면 무시해 주세요.`);
  return { status: sent ? 'sent' : 'failed' };
}
async function sendResetMail(env, db, user, { ip = null, alreadyReserved = false } = {}) {
  if (!mailConfigured(env) || !user.email) return { status: 'not_configured' };
  if (!alreadyReserved) {
    const reserved = await reserveMailSend(env, db,
      { accountId: user.id, email: user.email.trim().toLowerCase(), ip });
    if (!reserved.ok) return { status: 'rate_limited', retryAfterSeconds: reserved.retryAfterSeconds };
  }
  const token = await issueEmailToken(db, user.id, 'reset', EMAIL_RESET_TTL_MS);
  const link = `${mailAppUrl(env)}/?reset_token=${encodeURIComponent(token)}`;
  const sent = await sendMail(env, user.email, '[UnM] 비밀번호 재설정 링크예요',
    `UnM 비밀번호 재설정 링크예요. 1시간 안에 눌러 새 비밀번호를 정해 주세요.\n\n${link}\n\n본인이 요청한 게 아니면 무시해 주세요. 비밀번호는 바뀌지 않아요.`);
  return { status: sent ? 'sent' : 'failed' };
}


async function readJsonBody(request) {
  const len = Number(request.headers.get('Content-Length') ?? 0);
  if (len > MAX_BODY_BYTES) return null;
  const text = await request.text();
  // 문자 수가 아니라 바이트 수로 잰다(한글은 문자당 3바이트).
  if (enc.encode(text).byteLength > MAX_BODY_BYTES) return null;
  if (!text) return {};
  try { return JSON.parse(text); } catch { return null; }
}


// 적용 중인 커스텀 캐릭터 조인 조각. users 테이블 별칭이 u인 쿼리에서만 쓴다.
// 공유 캐릭터가 숨김/삭제됐거나 내 복사본이 지워졌으면 cc_id가 NULL이 되어
// 클라이언트는 프리셋(characterVariant/Color)으로 폴백한다.
const CUSTOM_CHARACTER_JOINS = `
  LEFT JOIN shared_characters sc_applied
    ON u.custom_character_source = 'shared' AND sc_applied.id = u.custom_character_id
   AND sc_applied.status = 'visible'
  LEFT JOIN my_custom_characters mc_applied
    ON u.custom_character_source = 'mine' AND mc_applied.id = u.custom_character_id
   AND mc_applied.owner_id = u.id`;
const CUSTOM_CHARACTER_JOIN_COLUMNS = `
  COALESCE(sc_applied.id, mc_applied.id) AS cc_id,
  COALESCE(sc_applied.name, mc_applied.name) AS cc_name,
  COALESCE(sc_applied.size, mc_applied.size) AS cc_size,
  COALESCE(sc_applied.palette, mc_applied.palette) AS cc_palette,
  COALESCE(sc_applied.pixels, mc_applied.pixels) AS cc_pixels`;
function customCharacterFromRow(row) {
  if (!row || !row.cc_id) return null;
  let palette;
  try { palette = JSON.parse(row.cc_palette); } catch { return null; }
  if (!Array.isArray(palette)) return null;
  return {
    source: row.custom_character_source, id: row.cc_id, name: row.cc_name,
    size: row.cc_size, palette, pixels: row.cc_pixels,
  };
}

const AUTH_PROVIDERS = new Set(['kakao', 'google', 'email']);
function normalizeAuthProvider(v) {
  return AUTH_PROVIDERS.has(v) ? v : null;
}
// 가입 필수 동의: 클라이언트가 화면에서 체크한 문서 버전을 그대로 보내고,
// 서버 현재 버전과 정확히 같을 때만 가입을 허용한다(낡은 화면의 동의로
// 새 약관에 동의한 것으로 기록하지 않는다).
const SIGNUP_PLATFORMS = new Set(['web', 'desktop', 'android']);
function normalizeSignupPlatform(v) {
  return SIGNUP_PLATFORMS.has(v) ? v : null;
}
function hasRequiredConsent(termsVersion, privacyVersion) {
  return termsVersion === TERMS_VERSION && privacyVersion === PRIVACY_VERSION;
}
async function recordRequiredConsent(db, userId, source, platform, agreedAt = Date.now()) {
  await db.prepare(
    `INSERT INTO user_consents
       (user_id, terms_version, privacy_version, agreed_at, signup_source, signup_platform)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, terms_version, privacy_version) DO NOTHING`)
    .bind(userId, TERMS_VERSION, PRIVACY_VERSION, agreedAt, source,
      normalizeSignupPlatform(platform)).run();
}
// 로그인 수단 결정: 세션에 기록된 provider가 우선이고, 구 세션(provider
// NULL)은 비밀번호가 있으면 'email', 없고 소셜 identity가 있으면 그
// provider로 추론한다. 어느 쪽도 없으면 null.
function authProviderOf(row) {
  const explicit = normalizeAuthProvider(row?.auth_provider ?? row?.authProvider);
  if (explicit) return explicit;
  if (row?.pw_hash || row?.has_pw === 1 || row?.has_pw === true) return 'email';
  return normalizeAuthProvider(row?.identity_provider);
}
// 기기 라벨: 클라이언트가 보낸 표시용 이름(X-Device-Label)을 우선하고,
// 없으면 플랫폼/UA에서 거친 분류만 만든다(원문 UA는 저장하지 않는다).
function deviceLabelFromRequest(request) {
  let raw = request?.headers?.get('X-Device-Label') ?? '';
  // 헤더에는 한글을 실을 수 없어 클라이언트는 encodeURIComponent로 보낸다.
  try { raw = decodeURIComponent(raw); } catch { /* 원문 그대로 사용 */ }
  const cleaned = raw.replace(new RegExp(FORBIDDEN_TEXT_RE.source, 'g'), '').trim().slice(0, 40);
  if (cleaned) return cleaned;
  const platform = (request?.headers?.get('X-Platform') ?? '').trim().slice(0, 20);
  if (platform && !FORBIDDEN_TEXT_RE.test(platform)) return platform;
  const ua = request?.headers?.get('User-Agent') ?? '';
  const os = /Android/i.test(ua) ? 'Android'
    : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad'
    : /Windows/i.test(ua) ? 'Windows'
    : /Macintosh|Mac OS/i.test(ua) ? 'Mac'
    : /Linux/i.test(ua) ? 'Linux' : null;
  const browser = /Edg\//i.test(ua) ? 'Edge'
    : /Chrome\//i.test(ua) ? 'Chrome'
    : /Firefox\//i.test(ua) ? 'Firefox'
    : /Safari\//i.test(ua) ? 'Safari' : null;
  if (os && browser) return `${os} · ${browser}`;
  return os ?? browser ?? '알 수 없는 기기';
}
async function createSession(db, userId, provider = null, request = null) {
  const token = randomToken(32);
  const now = Date.now();
  await db.prepare(
    `INSERT INTO sessions (token_hash, user_id, provider, session_id, device_label,
       auth_at, last_seen_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(await sha256Hex(token), userId, normalizeAuthProvider(provider),
      crypto.randomUUID(), deviceLabelFromRequest(request), now, now, now,
      now + SESSION_TTL_MS).run();
  return token;
}
async function authUser(db, request, origin) {
  const token = requestToken(request, origin);
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.id, u.email, u.email_verified_at, u.display_name, u.friend_code, u.status, u.last_active_at,
       u.character_variant, u.character_color, u.activity_share, u.activity_text, u.activity_detail_share, u.activity_detail_text, u.activity_detail_url,
       u.activity_share_default_v2, u.activity_detail_default_v2, u.stats_consent, u.mode,
       u.custom_character_source, u.custom_character_id,
       (u.pw_hash IS NOT NULL) AS has_pw, s.provider AS auth_provider,
       (SELECT i.provider FROM identities i WHERE i.user_id = u.id ORDER BY i.provider LIMIT 1) AS identity_provider,
       ${CUSTOM_CHARACTER_JOIN_COLUMNS}, s.expires_at,
       s.token_hash AS session_token_hash, s.session_id, s.device_label,
       s.auth_at, s.created_at AS session_created_at, s.last_seen_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     ${CUSTOM_CHARACTER_JOINS}
     WHERE s.token_hash = ?`)
    .bind(await sha256Hex(token)).first();
  if (!row || row.expires_at < Date.now() || row.status === 'suspended') return null;
  // 마지막 활동 시각은 그룹 presence(online<15분) 판정용이라 CONFIG 간격
  // (기본 5분)에 한 번만 갱신한다. 폴링이 잦아도 쓰기는 이 간격으로 묶인다.
  // activity_days 통계 upsert는 1시간에 한 번만, 그것도 플랫폼/버전이
  // 실제로 바뀔 때만 쓴다(WHERE 조건으로 무변경 upsert 쓰기 생략).
  const staleMs = row.last_active_at ? Date.now() - row.last_active_at : Infinity;
  if (staleMs > CONFIG.presenceWriteIntervalMs) {
    await db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(Date.now(), row.id).run();
    await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?')
      .bind(Date.now(), row.session_token_hash).run();
    row.last_active_at = Date.now();
    if (staleMs > CONFIG.activityDayWriteIntervalMs) {
      const today = new Date().toISOString().slice(0, 10);
      const platform = (request.headers.get('X-Platform') ?? '').slice(0, 20) || null;
      const version = (request.headers.get('X-App-Version') ?? '').slice(0, 20) || null;
      await db.prepare(
        `INSERT INTO activity_days (user_id, date, platform, app_version) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, date) DO UPDATE SET platform = excluded.platform, app_version = excluded.app_version
         WHERE activity_days.platform IS NOT excluded.platform
            OR activity_days.app_version IS NOT excluded.app_version`)
        .bind(row.id, today, platform, version).run();
    }
  }
  return row;
}
function publicUser(row) {
  const share = row.activity_share === 1;
  const detailShare = row.activity_detail_share === 1;
  return {
    id: row.id, email: row.email ?? null, name: row.display_name, displayName: row.display_name,
    // 이번 세션을 만든 로그인 수단('kakao'|'google'|'email'|null)
    authProvider: authProviderOf(row),
    // 이메일 소유 확인 여부. 미확인도 로그인은 막지 않는다(기존 사용자 보호).
    // 재설정 메일 링크를 밟으면 그 시점에 확인된 것으로 친다.
    emailVerified: Boolean(row.email_verified_at),
    friendCode: row.friend_code,
    characterVariant: row.character_variant ?? 'cushion',
    characterColor: row.character_color ?? '#F3E5C8',
    // 적용 중인 커스텀 캐릭터(없거나 숨김/삭제됐으면 null → 프리셋 사용)
    customCharacter: row.custom_character !== undefined
      ? row.custom_character : customCharacterFromRow(row),
    activityShare: share,
    activity: share ? (row.activity_text ?? null) : null,
    // 본인에게는 눈 토글 선호를 그대로 돌려준다(상위가 꺼져 있어도 유지).
    activityDetailShare: detailShare,
    activityDetail: share && detailShare ? (row.activity_detail_text ?? null) : null,
    activityDetailUrl: share && detailShare ? (row.activity_detail_url ?? null) : null,
    // 세부 기본값은 켜짐(사용자 지시). 상위 공유를 켜기 전 고지에 쓸 문구와
    // 실효 공유 여부를 함께 준다. 숨김(detailShare=false)이면 세부 문구는
    // 서버에 저장되지 않는다.
    activityDetailDefaultOn: true,
    activityDetailNotice: ACTIVITY_DETAIL_NOTICE,
    activityDetailEffectiveShare: share && detailShare,
  };
}
// 다른 사람에게 보여줄 활동: 상위는 공유를 켠 경우에만, 세부는 눈까지
// 뜬 경우에만 텍스트를 내보낸다. 상위가 꺼진 사람의 세부 선호 자체도
// 드러내지 않는다(activityDetailShare는 실효값만).
function sharedActivity(row) {
  const share = row.activity_share === 1;
  const detailShare = share && row.activity_detail_share === 1;
  return {
    activityShare: share,
    activity: share ? (row.activity_text ?? null) : null,
    activityDetailShare: detailShare,
    activityDetail: detailShare ? (row.activity_detail_text ?? null) : null,
    // 링크도 세부와 같은 게이트: 눈이 감기면 링크도 숨긴다.
    activityDetailUrl: detailShare ? (row.activity_detail_url ?? null) : null,
  };
}
async function newFriendCode(db) {
  for (let i = 0; i < 10; i++) {
    const code = 'MORAK-' + randomToken(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();
    const exists = await db.prepare('SELECT id FROM users WHERE friend_code = ?').bind(code).first();
    if (!exists) return code;
  }
  throw new Error('code');
}
async function areFriends(db, a, b) {
  const row = await db.prepare(
    `SELECT status FROM friendships WHERE status = 'accepted' AND
     ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`)
    .bind(a, b, b, a).first();
  return !!row;
}
async function isBlockedEither(db, a, b) {
  const row = await db.prepare(
    'SELECT 1 x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
    .bind(a, b, b, a).first();
  return !!row;
}
async function shareGroup(db, a, b) {
  const row = await db.prepare(
    `SELECT 1 x FROM group_members m1 JOIN group_members m2 ON m2.group_id = m1.group_id
     WHERE m1.user_id = ? AND m2.user_id = ? LIMIT 1`)
    .bind(a, b).first();
  return !!row;
}

// 본인 소유 + 미만료 첨부만 이벤트에 실을 수 있다. 남의 첨부는 존재를 숨긴다(404).
async function myAttachment(db, attachmentId, userId) {
  if (typeof attachmentId !== 'string' || attachmentId.length > 64) return null;
  return db.prepare(
    'SELECT id, owner_id, group_id, recipient_id, expires_at FROM attachments WHERE id = ? AND owner_id = ? AND expires_at > ?')
    .bind(attachmentId, userId, Date.now()).first();
}
// 업로드 본문을 상한까지만 읽는다(Content-Length가 없어도 메모리에 다 올리지 않음).
// 상한 초과면 null.
async function readBodyCapped(request, maxBytes) {
  if (!request.body) {
    const buffer = await request.arrayBuffer();
    return buffer.byteLength > maxBytes ? null : buffer;
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out.buffer;
}
// 계정 삭제 시 본인 첨부는 지우고, 남이 나에게 보낸 첨부는 수신자 연결만 끊는다.
async function purgeUserAttachments(db, userId) {
  await db.prepare('DELETE FROM attachments WHERE owner_id = ?').bind(userId).run();
  await db.prepare('UPDATE attachments SET recipient_id = NULL WHERE recipient_id = ?').bind(userId).run();
}

// ---------- 그룹 ----------
function presenceOf(lastActiveAt, now) {
  if (!lastActiveAt) return 'offline';
  const age = now - lastActiveAt;
  if (age < 15 * 60_000) return 'online';
  if (age < 60 * 60_000) return 'away';
  return 'offline';
}
// 그룹코드: 혼동 문자 뺀 32자 알파벳 12자(60비트), XXXX-XXXX-XXXX 표시.
// 그룹마다 고정이라 평문(invite_code_plain)과 정규화 코드의 해시를 함께
// 저장한다. 해시는 가입 조회용, 평문은 멤버에게만 응답으로 나간다.
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const raw = [...bytes].map((b) => INVITE_ALPHABET[b & 31]).join('');
  return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12);
}
function normalizeInviteCode(code) {
  return String(code).replace(/[\s-]/g, '').toUpperCase();
}
async function inviteCodeHash(code, pepper) {
  return sha256Hex(normalizeInviteCode(code) + '\0' + pepper);
}
async function freshInvite(db, pepper) {
  for (let i = 0; i < 10; i++) {
    const code = newInviteCode();
    const hash = await inviteCodeHash(code, pepper);
    const exists = await db.prepare('SELECT id FROM groups WHERE invite_code_hash = ?').bind(hash).first();
    if (!exists) return { code, hash };
  }
  throw new Error('code');
}
// 실패 누적 잠금(login_attempts 재사용). 키는 PEPPER 해시라 원문 IP/사용자
// 조합이 DB에 남지 않는다. 창이 지나면 카운트가 리셋된다.
async function failureLocked(db, key, maxFails, windowMs) {
  const row = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
    .bind(key).first();
  return !!row && Date.now() - row.window_start < windowMs && row.count >= maxFails;
}
async function recordFailure(db, key, windowMs) {
  const now = Date.now();
  const row = await db.prepare('SELECT window_start FROM login_attempts WHERE key = ?')
    .bind(key).first();
  if (!row || now - row.window_start >= windowMs) {
    await db.prepare(
      'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
      .bind(key, now).run();
  } else {
    await db.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?').bind(key).run();
  }
}
// 도배 제한: 시도를 먼저 기록하고 24시간 창 개수가 상한을 넘으면 거부.
// (거부된 시도도 기록되므로 계속 두드리면 창이 밀리지 않는다)
async function groupAttemptAllowed(db, userId, kind, limit) {
  const now = Date.now();
  await db.prepare('INSERT INTO group_join_attempts (user_id, kind, created_at) VALUES (?, ?, ?)')
    .bind(userId, kind, now).run();
  const row = await db.prepare(
    'SELECT COUNT(*) c FROM group_join_attempts WHERE user_id = ? AND kind = ? AND created_at >= ?')
    .bind(userId, kind, now - 86400_000).first();
  return row.c <= limit;
}
// 내 멤버십과 함께 그룹 행 조회. 비멤버/없는 그룹은 둘 다 null(404로 일관).
async function myGroupRow(db, groupId, userId) {
  return db.prepare(
    `SELECT g.id, g.name, g.owner_id, g.invite_code_hash, g.invite_code_plain,
       g.created_at, g.updated_at, gm.role, gm.visible, gm.joined_at
     FROM groups g JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
     WHERE g.id = ?`)
    .bind(userId, groupId).first();
}
// 고정 그룹코드 보장: 평문이 있으면 그대로, 구 그룹(plain NULL)이면 한
// 번만 새 코드를 생성해 plain+hash를 채우고 만료를 제거한다. 그 뒤로는
// 같은 코드가 계속 고정된다(동시 백필 경합이면 먼저 쓴 쪽 코드를 읽는다).
async function ensureGroupInviteCode(db, pepper, row) {
  if (row.invite_code_plain) return row.invite_code_plain;
  for (let i = 0; i < 10; i++) {
    const invite = await freshInvite(db, pepper);
    let res;
    try {
      res = await db.prepare(
        `UPDATE groups SET invite_code_plain = ?, invite_code_hash = ?,
           invite_expires_at = NULL, updated_at = ?
         WHERE id = ? AND invite_code_plain IS NULL`)
        .bind(invite.code, invite.hash, Date.now(), row.id).run();
    } catch {
      // 해시 유니크 경합 등: 아래 재조회로 확정된 코드가 있는지 본다.
      res = null;
    }
    if (res?.meta?.changes === 1) {
      row.invite_code_plain = invite.code;
      return invite.code;
    }
    const current = await db.prepare('SELECT invite_code_plain FROM groups WHERE id = ?')
      .bind(row.id).first();
    if (current?.invite_code_plain) {
      row.invite_code_plain = current.invite_code_plain;
      return current.invite_code_plain;
    }
    if (!current) return null; // 그룹이 사라짐
  }
  return null;
}
function shapeGroup(row, members, now) {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    role: row.role,
    memberCount: members.length,
    capacity: GROUP_CAPACITY,
    visible: row.visible === 1,
    // 고정 그룹코드 평문(멤버에게만 이 shape가 나간다). 만료는 없다.
    inviteCode: row.invite_code_plain ?? null,
    inviteExpiresAt: null,
    members: members.map((m) => ({
      id: m.id,
      name: m.display_name,
      role: m.role,
      characterVariant: m.character_variant ?? 'cushion',
      characterColor: m.character_color ?? '#F3E5C8',
      customCharacter: customCharacterFromRow(m),
      presence: presenceOf(m.last_active_at, now),
      ...sharedActivity(m),
    })),
  };
}
async function listMyGroups(db, userId, pepper) {
  const rows = (await db.prepare(
    `SELECT g.id, g.name, g.owner_id, g.invite_code_plain, gm.role, gm.visible
     FROM group_members gm JOIN groups g ON g.id = gm.group_id
     WHERE gm.user_id = ? ORDER BY gm.joined_at ASC, gm.rowid ASC`)
    .bind(userId).all()).results;
  if (rows.length === 0) return [];
  // 구 그룹(plain NULL)은 목록 조회 시 한 번만 고정 코드로 백필한다.
  for (const row of rows) await ensureGroupInviteCode(db, pepper, row);
  // 플레이스홀더 개수만 동적(값은 전부 바인딩), 멤버십 상한 20이라 길이 bounded
  const marks = rows.map(() => '?').join(',');
  const members = (await db.prepare(
    `SELECT gm.group_id, gm.role, u.id, u.display_name, u.character_variant,
       u.character_color, u.last_active_at, u.activity_share, u.activity_text, u.activity_detail_share, u.activity_detail_text, u.activity_detail_url,
       u.custom_character_source, ${CUSTOM_CHARACTER_JOIN_COLUMNS}
     FROM group_members gm JOIN users u ON u.id = gm.user_id
     ${CUSTOM_CHARACTER_JOINS}
     WHERE gm.group_id IN (${marks}) ORDER BY gm.joined_at ASC, gm.rowid ASC`)
    .bind(...rows.map((r) => r.id)).all()).results;
  const byGroup = new Map(rows.map((r) => [r.id, []]));
  for (const m of members) byGroup.get(m.group_id)?.push(m);
  const now = Date.now();
  return rows.map((r) => shapeGroup(r, byGroup.get(r.id) ?? [], now));
}
async function myGroup(db, groupId, userId, pepper) {
  const row = await myGroupRow(db, groupId, userId);
  if (!row) return null;
  await ensureGroupInviteCode(db, pepper, row);
  const members = (await db.prepare(
    `SELECT gm.role, u.id, u.display_name, u.character_variant, u.character_color, u.last_active_at,
       u.activity_share, u.activity_text, u.activity_detail_share, u.activity_detail_text, u.activity_detail_url, u.custom_character_source, ${CUSTOM_CHARACTER_JOIN_COLUMNS}
     FROM group_members gm JOIN users u ON u.id = gm.user_id
     ${CUSTOM_CHARACTER_JOINS}
     WHERE gm.group_id = ? ORDER BY gm.joined_at ASC, gm.rowid ASC`)
    .bind(groupId).all()).results;
  return shapeGroup(row, members, Date.now());
}
// clientRequestId 파싱: 없음(null/빈 문자열)은 구버전 클라이언트로 보고 허용,
// 형식이 틀린 값은 조용히 무시하지 않고 400으로 거른다(클라이언트 버그 조기 발견).
function parseClientRequestId(v) {
  if (v === undefined || v === null || v === '') return { ok: true, id: null };
  if (typeof v !== 'string' || !CLIENT_REQUEST_ID_RE.test(v)) return { ok: false, id: null };
  return { ok: true, id: v };
}
// 이벤트 전송 멱등: 같은 발신자+clientRequestId로 이미 저장된 행들.
// 재시도(응답 유실/중복 클릭)는 새 행을 만들지 않고 기존 결과를 돌려준다.
// 같은 키를 다른 대상/본문에 재사용하면 충돌(409)로 거른다.
async function existingEventRequest(db, fromId, clientRequestId) {
  if (!clientRequestId) return [];
  return (await db.prepare(
    `SELECT id, to_id, type, body, group_id, attachment_id FROM events
     WHERE from_id = ? AND client_request_id = ? ORDER BY id ASC`)
    .bind(fromId, clientRequestId).all()).results;
}
function eventRequestMatches(rows, { type, text, attachmentId, groupId = null, toId = null }) {
  if (rows.length === 0) return false;
  return rows.every((r) => r.type === type && (r.body ?? null) === (text ?? null) &&
    (r.attachment_id ?? null) === (attachmentId ?? null) &&
    (r.group_id ?? null) === (groupId ?? null) &&
    (toId === null || r.to_id === toId)) &&
    (toId === null || rows.length === 1);
}
// 이미 처리된 같은 생성 요청의 그룹 id. 키가 있으면 키로, 없으면 짧은 시간 안의
// 본인 소유 동명 그룹으로 찾는다. 방장이 나가 승계되면 owner_id가 바뀌므로,
// 떠난 방장이 같은 키로 재시도하면 새 그룹을 만들 수 있다(남의 그룹을 반환하지 않음).
async function duplicateGroupId(db, userId, clientRequestId, name, now) {
  const row = clientRequestId
    ? await db.prepare('SELECT id FROM groups WHERE owner_id = ? AND client_request_id = ?')
      .bind(userId, clientRequestId).first()
    : await db.prepare(
      `SELECT id FROM groups WHERE owner_id = ? AND name = ? AND created_at >= ?
       ORDER BY created_at DESC LIMIT 1`)
      .bind(userId, name, now - GROUP_CREATE_DEDUPE_WINDOW_MS).first();
  return row?.id ?? null;
}
// 동시 클릭 경합에서는 승자가 그룹 행을 넣은 직후 멤버 행을 넣기 전이라
// myGroup이 잠깐 null일 수 있어 짧게 기다린다(최대 약 1초).
async function waitMyGroup(db, groupId, userId, pepper) {
  for (let i = 0; i < 20; i++) {
    const group = await myGroup(db, groupId, userId, pepper);
    if (group) return group;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}
// 중복 그룹을 반환용으로 확정한다. 멤버 행이 끝내 없는 그룹은 생성 도중
// 중단된 고아 행이므로 정리해 재생성을 허용하고, 그 외(멤버는 있으나 본인이
// 아님)는 null을 돌려 호출부가 409로 거르게 한다.
async function resolveDuplicateGroup(db, userId, groupId, pepper) {
  const group = await waitMyGroup(db, groupId, userId, pepper);
  if (group) return group;
  await db.prepare(
    `DELETE FROM groups WHERE id = ?
     AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = ?)`)
    .bind(groupId, groupId).run();
  return null;
}
// 제한(하루 생성 수/멤버십 상한)에 걸린 요청도, 동시 클릭의 승자가 방금 만든
// 같은 그룹이 있으면 거부 대신 그 그룹을 받아야 한다. 승자의 INSERT가 아직
// 끝나지 않았을 수 있어 중복 그룹이 나타나는지 최대 약 1초 기다린다.
async function waitDuplicateGroup(db, userId, clientRequestId, name, pepper) {
  for (let i = 0; i < 20; i++) {
    const dupId = await duplicateGroupId(db, userId, clientRequestId, name, Date.now());
    if (dupId) {
      const group = await resolveDuplicateGroup(db, userId, dupId, pepper);
      if (group) return group;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}
// 동시 중복 클릭이 생성 시도 기록까지 먼저 남긴 경우, 실제 생성은 1건뿐이므로
// 하루 생성 제한 쿼터를 1건 되돌린다.
async function refundGroupCreateAttempt(db, userId) {
  await db.prepare(
    `DELETE FROM group_join_attempts WHERE id =
       (SELECT MAX(id) FROM group_join_attempts WHERE user_id = ? AND kind = 'create')`)
    .bind(userId).run();
}
async function deleteGroup(db, groupId) {
  // FK ON DELETE SET NULL이 없는 구 DB(ALTER 추가 컬럼)에서도 고아 group_id 방지
  await db.prepare('UPDATE events SET group_id = NULL WHERE group_id = ?').bind(groupId).run();
  // 그룹이 사라지면 멤버의 첨부 다운로드 권한도 함께 사라진다(소유자 사본은 유지)
  await db.prepare('UPDATE attachments SET group_id = NULL WHERE group_id = ?').bind(groupId).run();
  // FK CASCADE에 기대지 않고 명시 삭제한다.
  await db.prepare('DELETE FROM group_bans WHERE group_id = ?').bind(groupId).run();
  await db.prepare('DELETE FROM group_members WHERE group_id = ?').bind(groupId).run();
  await db.prepare('DELETE FROM groups WHERE id = ?').bind(groupId).run();
}
// 방장이 빠질 때(나가기/계정 삭제) 최선임 멤버에게 승계, 혼자면 그룹 삭제.
async function succeedOrDeleteGroup(db, groupId, leavingUserId) {
  const next = await db.prepare(
    `SELECT user_id FROM group_members WHERE group_id = ? AND user_id <> ?
     ORDER BY joined_at ASC, rowid ASC LIMIT 1`)
    .bind(groupId, leavingUserId).first();
  if (!next) {
    await deleteGroup(db, groupId);
    return { deleted: true, newOwnerId: null };
  }
  await db.prepare('UPDATE groups SET owner_id = ?, updated_at = ? WHERE id = ?')
    .bind(next.user_id, Date.now(), groupId).run();
  await db.prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND user_id = ?")
    .bind(groupId, next.user_id).run();
  return { deleted: false, newOwnerId: next.user_id };
}
async function transferOwnedGroups(db, userId) {
  const owned = (await db.prepare('SELECT id FROM groups WHERE owner_id = ?').bind(userId).all()).results;
  for (const g of owned) await succeedOrDeleteGroup(db, g.id, userId);
}

// ---------- 자체 캐릭터 공유 ----------
// 이름 금칙: 욕설/성적 표현 + 운영자 사칭. 공백·구분자를 지운 형태로 검사해
// "시 발", "s i b a l" 같은 우회를 막는다(완전 차단은 아니고 1차 필터).
const CHARACTER_NAME_FORBIDDEN = [
  '시발', '씨발', '시팔', '씨팔', '병신', '개새끼', '개새기', '좆', '존나', '지랄',
  '미친놈', '미친년', '쌍년', '창녀', '보지', '자지', '섹스', '자위', '음란',
  'sibal', 'ssibal', 'byungsin', 'fuck', 'shit', 'bitch', 'asshole', 'dick', 'pussy', 'porn',
  '관리자', '운영자', '모락모락공식', 'admin', 'administrator', 'official', 'system',
];
function validCharacterName(v) {
  if (!validName(v)) return false; // 1-20자 + 꺾쇠/제어/제로폭 문자 금지(닉네임과 동일)
  const normalized = v.trim().toLowerCase().replace(/[\s._\-~!@#$%^&*+=|\\/:;'"()[\]{}<>?,]/g, '');
  return !CHARACTER_NAME_FORBIDDEN.some((w) => normalized.includes(w));
}
// 캐릭터 본문 검증+정규화. 실패 시 null.
// - size: 14|28|56, palette: #RRGGBB 1-36개(대문자 정규화),
// - pixels: 길이 size*size, '.' 또는 팔레트 범위 안 인덱스 문자만, 색칠된 픽셀 1개 이상.
function parseCustomCharacter(body, { forSharing = false } = {}) {
  if (!body || typeof body !== 'object') return null;
  // 개인 사용은 내용 제한 없음(이름 길이/표시 안전 문자만). 금칙어·사칭 검사는
  // 공유판 공개 등록(forSharing)에만 적용한다.
  if (forSharing ? !validCharacterName(body.name) : !validName(body.name)) return null;
  if (!CUSTOM_CHARACTER_SIZES.has(body.size)) return null;
  if (!Array.isArray(body.palette) || body.palette.length < 1 ||
      body.palette.length > CUSTOM_PALETTE_MAX) return null;
  const palette = [];
  for (const color of body.palette) {
    if (typeof color !== 'string' || !CHARACTER_COLOR_RE.test(color)) return null;
    palette.push(color.toUpperCase());
  }
  if (typeof body.pixels !== 'string' || body.pixels.length !== body.size * body.size) return null;
  let colored = 0;
  for (const ch of body.pixels) {
    if (ch === '.') continue;
    const idx = CUSTOM_PIXEL_ALPHABET.indexOf(ch);
    if (idx < 0 || idx >= palette.length) return null;
    colored++;
  }
  if (colored === 0) return null; // 전부 투명한 빈 캐릭터는 등록 불가
  return { name: body.name.trim(), size: body.size, palette, pixels: body.pixels };
}
function parseListPaging(url) {
  const limitRaw = url.searchParams.get('limit');
  const offsetRaw = url.searchParams.get('offset');
  const limit = limitRaw === null ? 30 : Number(limitRaw);
  const offset = offsetRaw === null ? 0 : Number(offsetRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > CHARACTER_LIST_MAX_LIMIT) return null;
  if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) return null;
  return { limit, offset };
}
// 공유 캐릭터 조회 공통 SELECT. liked/favorited는 조회자(meId) 기준.
// 바인딩 순서: liked용 meId, favorited용 meId, 이후 호출부 조건.
const SHARED_CHARACTER_SELECT = `
  SELECT sc.id, sc.owner_id, sc.name, sc.size, sc.palette, sc.pixels, sc.status,
    sc.ai_verdict, sc.ai_reason, sc.moderation_note, sc.reviewed_at,
    sc.created_at, sc.updated_at, u.display_name AS author_name,
    (SELECT COUNT(*) FROM shared_character_likes l
      WHERE l.character_id = sc.id AND l.user_id <> sc.owner_id) AS like_count,
    (SELECT COUNT(*) FROM shared_character_favorites f
      WHERE f.character_id = sc.id AND f.user_id <> sc.owner_id) AS favorite_count,
    (SELECT COUNT(*) FROM shared_character_shares s
      WHERE s.character_id = sc.id AND s.user_id <> sc.owner_id) AS share_count,
    COALESCE((SELECT MAX(created_at) FROM (
        SELECT created_at FROM shared_character_likes
          WHERE character_id = sc.id AND user_id <> sc.owner_id
        UNION ALL
        SELECT created_at FROM shared_character_shares
          WHERE character_id = sc.id AND user_id <> sc.owner_id
      )), sc.created_at) AS achieved_at,
    (SELECT COUNT(*) FROM shared_character_reports r
      WHERE r.character_id = sc.id AND r.status = 'open') AS open_report_count,
    EXISTS (SELECT 1 FROM shared_character_likes l
      WHERE l.character_id = sc.id AND l.user_id = ?) AS liked,
    EXISTS (SELECT 1 FROM shared_character_favorites f
      WHERE f.character_id = sc.id AND f.user_id = ?) AS favorited
  FROM shared_characters sc JOIN users u ON u.id = sc.owner_id`;
// 랭킹·좋아요순 정렬: 좋아요 많은 순 → 공유 수 많은 순 →
// 먼저 현재 기록(좋아요+공유)에 도달한 순(achieved_at = 좋아요/공유
// 이벤트 중 가장 최근 시각, 이벤트가 없으면 등록 시각) → 먼저 등록된 순.
const SHARED_CHARACTER_RANK_ORDER =
  'like_count DESC, share_count DESC, achieved_at ASC, sc.created_at ASC, sc.rowid ASC';
// 공유 수 기록: 다른 사용자가 적용/복사본으로 가져갈 때 1회만 센다.
// 작성자 본인은 제외하고, 같은 사용자의 반복 적용은 PK로 무시된다.
async function recordSharedCharacterShare(db, characterId, ownerId, userId) {
  if (!characterId || ownerId === userId) return;
  await db.prepare(
    `INSERT OR IGNORE INTO shared_character_shares (character_id, user_id, created_at)
     VALUES (?, ?, ?)`)
    .bind(characterId, userId, Date.now()).run();
}
// 공개 노출 조건: visible + 작성자 정상 계정 + 차단 관계 아님(양방향).
// 바인딩: meId, meId.
const SHARED_CHARACTER_PUBLIC_WHERE = `
  sc.status = 'visible' AND u.status = 'active'
  AND NOT EXISTS (SELECT 1 FROM blocks b
    WHERE (b.blocker_id = ? AND b.blocked_id = sc.owner_id)
       OR (b.blocker_id = sc.owner_id AND b.blocked_id = ?))`;
function shapeSharedCharacter(row, meId, rank = null) {
  const mine = row.owner_id === meId;
  return {
    id: row.id, name: row.name, size: row.size,
    palette: JSON.parse(row.palette), pixels: row.pixels,
    author: { id: row.owner_id, name: row.author_name },
    mine,
    likeCount: row.like_count, favoriteCount: row.favorite_count,
    shareCount: row.share_count ?? 0,
    liked: row.liked === 1, favorited: row.favorited === 1,
    rank,
    // 심사 상태/거절 사유/신고 수는 본인에게만 노출(AI 판정은 관리자 전용)
    ...(mine ? {
      status: row.status, openReportCount: row.open_report_count,
      moderationNote: row.moderation_note ?? null,
    } : {}),
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
async function sharedCharacterRow(db, id, meId) {
  return db.prepare(`${SHARED_CHARACTER_SELECT} WHERE sc.id = ?`)
    .bind(meId, meId, id).first();
}
// 공개 상태인 공유 캐릭터만(좋아요/즐겨찾기/신고/적용 대상). 아니면 null → 404.
async function publicSharedCharacterRow(db, id, meId) {
  return db.prepare(`${SHARED_CHARACTER_SELECT} WHERE sc.id = ? AND ${SHARED_CHARACTER_PUBLIC_WHERE}`)
    .bind(meId, meId, id, meId, meId).first();
}
function shapeMyCharacter(row, appliedId = null) {
  return {
    id: row.id, name: row.name, size: row.size,
    palette: JSON.parse(row.palette), pixels: row.pixels,
    sourceSharedCharacterId: row.source_shared_character_id ?? null,
    applied: appliedId !== null && row.id === appliedId,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
// 로그인/교환 응답용: users 행의 참조로 적용 캐릭터를 조회(숨김/삭제면 null).
async function appliedCustomCharacter(db, userRow) {
  if (!userRow.custom_character_id || !userRow.custom_character_source) return null;
  const row = userRow.custom_character_source === 'shared'
    ? await db.prepare(
      `SELECT id, name, size, palette, pixels FROM shared_characters
       WHERE id = ? AND status = 'visible'`).bind(userRow.custom_character_id).first()
    : await db.prepare(
      `SELECT id, name, size, palette, pixels FROM my_custom_characters
       WHERE id = ? AND owner_id = ?`).bind(userRow.custom_character_id, userRow.id).first();
  if (!row) return null;
  return {
    source: userRow.custom_character_source, id: row.id, name: row.name,
    size: row.size, palette: JSON.parse(row.palette), pixels: row.pixels,
  };
}
// 특정 공유 캐릭터를 적용 중인 모든 사용자의 참조 해제(삭제 시).
async function clearAppliedSharedCharacter(db, characterId) {
  await db.prepare(
    `UPDATE users SET custom_character_source = NULL, custom_character_id = NULL
     WHERE custom_character_source = 'shared' AND custom_character_id = ?`)
    .bind(characterId).run();
}
// 계정 삭제 시: 그 계정의 공유/복사본 캐릭터를 적용 중인 참조를 먼저 해제한다
// (행 자체는 FK CASCADE로 지워지지만 참조는 FK가 없어 남기 때문).
async function clearAppliedCharactersOfOwner(db, ownerId) {
  await db.prepare(
    `UPDATE users SET custom_character_source = NULL, custom_character_id = NULL
     WHERE custom_character_source = 'shared' AND custom_character_id IN
       (SELECT id FROM shared_characters WHERE owner_id = ?)`)
    .bind(ownerId).run();
  await db.prepare(
    `UPDATE users SET custom_character_source = NULL, custom_character_id = NULL
     WHERE custom_character_source = 'mine' AND custom_character_id IN
       (SELECT id FROM my_custom_characters WHERE owner_id = ?)`)
    .bind(ownerId).run();
}

// 계정 삭제: FK CASCADE에 기대지 않고 의존 행을 명시적으로 지운다.
// FK가 꺼진 DB/구 스키마에서도 고아 행이 남지 않는 것이 목적이다.
// 감사 로그(audit_log.admin_id)는 책임 추적용이라 남기고 보관기간으로 정리한다.
async function deleteUserExplicit(db, userId) {
  await transferOwnedGroups(db, userId); // 소유 그룹 승계/삭제(멤버·차단 포함 명시 삭제)
  await clearAppliedCharactersOfOwner(db, userId);
  await purgeUserAttachments(db, userId);
  const del = async (sql, ...binds) => { await db.prepare(sql).bind(...binds).run(); };
  // 공유 캐릭터 자식 행(내 캐릭터에 달린 좋아요/즐겨찾기/공유/신고) 먼저
  for (const table of ['shared_character_likes', 'shared_character_favorites',
    'shared_character_shares', 'shared_character_reports']) {
    await del(`DELETE FROM ${table} WHERE character_id IN
      (SELECT id FROM shared_characters WHERE owner_id = ?)`, userId);
  }
  await del('DELETE FROM shared_characters WHERE owner_id = ?', userId);
  await del('DELETE FROM my_custom_characters WHERE owner_id = ?', userId);
  for (const table of ['shared_character_likes', 'shared_character_favorites',
    'shared_character_shares']) {
    await del(`DELETE FROM ${table} WHERE user_id = ?`, userId);
  }
  await del('DELETE FROM shared_character_reports WHERE reporter_id = ?', userId);
  await del('DELETE FROM events WHERE from_id = ? OR to_id = ?', userId, userId);
  await del('DELETE FROM group_bans WHERE user_id = ?', userId);
  await del('UPDATE group_bans SET banned_by = NULL WHERE banned_by = ?', userId);
  await del('DELETE FROM group_members WHERE user_id = ?', userId);
  await del('DELETE FROM group_join_attempts WHERE user_id = ?', userId);
  await del('DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?', userId, userId);
  await del('DELETE FROM share_grants WHERE owner_id = ? OR viewer_id = ?', userId, userId);
  await del('DELETE FROM counts WHERE owner_id = ?', userId);
  await del('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?', userId, userId);
  await del('DELETE FROM reports WHERE reporter_id = ? OR target_id = ?', userId, userId);
  await del('DELETE FROM activity_days WHERE user_id = ?', userId);
  await del('DELETE FROM backups WHERE user_id = ?', userId);
  await del('DELETE FROM email_tokens WHERE user_id = ?', userId);
  await del('DELETE FROM exchange_codes WHERE user_id = ?', userId);
  await del('DELETE FROM user_consents WHERE user_id = ?', userId);
  await del('DELETE FROM identities WHERE user_id = ?', userId);
  await del('DELETE FROM sessions WHERE user_id = ?', userId);
  await del('DELETE FROM users WHERE id = ?', userId);
}

// AI 사전 심사(선택): Workers AI 바인딩(env.AI)이 있을 때만 실행한다.
// 무료 티어(일 10,000 Neurons, 초과 시 오류로 실패해 과금 없음) 안에서 비전
// 모델로 성적/혐오/잔혹 표현을 플래그만 남긴다. 자동 승인/거절은 절대 하지
// 않으며, 바인딩이 없거나 실패하면 'unavailable'로 두고 관리자 큐가 최종
// 판단한다. 심사 통과(관리자 승인) 전에는 어떤 경우에도 공유판에 노출되지 않는다.
// 한계: 도트 그림은 사진 학습 모델이 오탐/미탐하기 쉽고, 모델이 노골적 내용을
// 거부하거나 쿼터가 소진되면 판정 없이 큐로 넘어간다. 상세는 CHARACTER_MODERATION.md.
const CHARACTER_AI_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const CHARACTER_AI_TIMEOUT_MS = 15_000;
async function aiPrescreenCharacter(env, character) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    return { verdict: 'unavailable', reason: 'ai_not_configured' };
  }
  try {
    const image = await renderCharacterPngDataUrl(character);
    const prompt = [
      'You are a content moderator for a pixel-art character gallery used by office workers and families.',
      'Look at the pixel-art image and decide if it contains any of: sexual content, nudity, genitalia,',
      'sexualized body parts or poses, hate symbols, graphic gore, or profanity text.',
      'Cute animals, food, objects, clothed people, and abstract art are fine.',
      'Reply with ONLY a JSON object: {"flagged": true or false, "reason": "short reason in English"}',
    ].join(' ');
    const result = await Promise.race([
      env.AI.run(CHARACTER_AI_MODEL, {
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: image } },
          ],
        }],
        max_tokens: 128,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('ai_timeout')), CHARACTER_AI_TIMEOUT_MS)),
    ]);
    const text = typeof result?.response === 'string' ? result.response : '';
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (typeof parsed.flagged === 'boolean') {
        return {
          verdict: parsed.flagged ? 'flagged' : 'clear',
          reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 200) : null,
        };
      }
    }
    return { verdict: 'unavailable', reason: 'ai_unparseable_response' };
  } catch {
    // 쿼터 소진/모델 오류/라이선스 미동의 등: 판정 없이 관리자 큐로 넘긴다
    return { verdict: 'unavailable', reason: 'ai_error' };
  }
}

// ---------- OAuth (카카오/구글) ----------
function providerConfig(env, provider) {
  if (provider === 'kakao') {
    if (!env.KAKAO_REST_API_KEY) return null;
    return {
      clientId: env.KAKAO_REST_API_KEY,
      clientSecret: env.KAKAO_CLIENT_SECRET || null,
      authUrl: 'https://kauth.kakao.com/oauth/authorize',
      tokenUrl: 'https://kauth.kakao.com/oauth/token',
      scope: 'profile_nickname', // 최소 수집: 닉네임만. 이메일은 받지 않음
    };
  }
  if (provider === 'google') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
    return {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scope: 'openid profile', // 최소 수집: 식별자+이름. 이메일 scope 없음
    };
  }
  return null;
}

async function oauthStart(request, env, provider, origin) {
  const cfg = providerConfig(env, provider);
  if (!cfg) return fail(503, 'provider_not_configured', origin);
  const url = new URL(request.url);
  const redirects = allowedRedirects(env);
  const redirect = url.searchParams.get('redirect') ?? redirects[0];
  if (!redirects.includes(redirect)) return fail(400, 'bad_redirect', origin);
  // 기기 바인딩: 클라이언트가 만든 PKCE challenge를 받아 state→교환코드로
  // 전파한다. 딥링크를 가로챈 다른 기기는 verifier가 없어 교환할 수 없다.
  // 구버전 호환: challenge가 없으면 기존처럼 진행하되, env
  // OAUTH_REQUIRE_DEVICE_CHALLENGE=1이면 바인딩 없는 시작을 거부한다.
  const deviceChallenge = url.searchParams.get('code_challenge');
  const deviceMethod = url.searchParams.get('code_challenge_method');
  if (deviceChallenge !== null &&
      (!/^[A-Za-z0-9_-]{43,128}$/.test(deviceChallenge) ||
       (deviceMethod !== null && deviceMethod !== 'S256'))) {
    return fail(400, 'bad_code_challenge', origin);
  }
  if (!deviceChallenge && env.OAUTH_REQUIRE_DEVICE_CHALLENGE === '1') {
    return fail(400, 'code_challenge_required', origin);
  }
  // 가입 필수 동의: 시작 화면에서 두 항목을 모두 체크한 클라이언트만
  // 버전을 실어 보낸다. 여기서는 형식만 보고 state에 보관하며, 실제
  // 검사·기록은 콜백에서 신규 가입인 경우에만 한다(기존 사용자의
  // 로그인은 동의가 없어도 막지 않는다).
  const consentTermsVersion = url.searchParams.get('consent_terms_version');
  const consentPrivacyVersion = url.searchParams.get('consent_privacy_version');
  const versionOk = (v) => v === null || /^[0-9A-Za-z._-]{1,32}$/.test(v);
  if (!versionOk(consentTermsVersion) || !versionOk(consentPrivacyVersion)) {
    return fail(400, 'bad_consent_version', origin);
  }
  const signupPlatform = normalizeSignupPlatform(url.searchParams.get('platform'));
  const state = randomToken(24);
  const callback = new URL(request.url).origin + `/auth/oauth/${provider}/callback`;
  let verifier = null;
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: callback,
    response_type: 'code',
    scope: cfg.scope,
    state,
  });
  if (provider === 'google') {
    verifier = randomToken(48);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
    params.set('code_challenge', challenge);
    params.set('code_challenge_method', 'S256');
  }
  await env.DB.prepare(
    `INSERT INTO oauth_states
       (state_hash, provider, redirect_uri, code_verifier, device_code_challenge,
        consent_terms_version, consent_privacy_version, signup_platform, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(await sha256Hex(state), provider, redirect, verifier, deviceChallenge,
      consentTermsVersion, consentPrivacyVersion, signupPlatform,
      Date.now() + OAUTH_STATE_TTL_MS).run();
  return Response.redirect(cfg.authUrl + '?' + params.toString(), 302);
}

// 콜백 실패는 JSON 화면 대신 앱으로 돌려보내고, 원인은 서버 로그에만 남긴다.
// 로그에는 제공자 오류 코드만 넣고 키·코드·토큰 값은 절대 넣지 않는다.
function oauthFail(redirect, provider, stage, detail = {}, env = {}) {
  console.error(JSON.stringify({ event: 'oauth_fail', provider, stage, ...detail }));
  const redirects = allowedRedirects(env);
  const target = redirects.includes(redirect) ? redirect : redirects[0];
  const sep = target.includes('?') ? '&' : '?';
  return Response.redirect(target + sep + 'login_error=' + encodeURIComponent(stage), 302);
}

async function oauthCallback(request, env, provider, origin) {
  const cfg = providerConfig(env, provider);
  if (!cfg) return oauthFail(null, provider, 'provider_not_configured', {}, env);
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const providerError = url.searchParams.get('error');
  if (!state || (code && code.length > 500)) return oauthFail(null, provider, 'bad_request', {}, env);
  const stateHash = await sha256Hex(state);
  const saved = await env.DB.prepare(
    `SELECT redirect_uri, code_verifier, device_code_challenge,
       consent_terms_version, consent_privacy_version, signup_platform, expires_at
     FROM oauth_states WHERE state_hash = ? AND provider = ?`)
    .bind(stateHash, provider).first();
  if (saved) await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ?').bind(stateHash).run();
  if (!saved || saved.expires_at < Date.now()) return oauthFail(saved?.redirect_uri, provider, 'bad_state', {}, env);
  if (providerError || !code) {
    return oauthFail(saved.redirect_uri, provider,
      providerError === 'access_denied' ? 'access_denied' : 'provider_error',
      { providerError: String(providerError ?? 'no_code').slice(0, 60) }, env);
  }

  const callback = url.origin + `/auth/oauth/${provider}/callback`;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    redirect_uri: callback,
    code,
  });
  if (cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
  if (saved.code_verifier) body.set('code_verifier', saved.code_verifier);
  const tokenRes = await fetch(cfg.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const tokenJson = await tokenRes.json().catch(() => null);
  if (!tokenRes.ok || !tokenJson?.access_token) {
    return oauthFail(saved.redirect_uri, provider, 'token_exchange', {
      status: tokenRes.status,
      providerError: String(tokenJson?.error ?? 'no_access_token').slice(0, 60),
      // 카카오는 error_code(KOE...)로 원인을 구분한다. 값 자체는 비밀이 아니다.
      providerErrorCode: String(tokenJson?.error_code ?? '').slice(0, 20),
    }, env);
  }
  const accessToken = tokenJson.access_token;

  // 최소 정보만 조회: 식별자 + 닉네임
  let providerUserId = null;
  let nickname = 'UnM 친구';
  if (provider === 'kakao') {
    const meRes = await fetch('https://kapi.kakao.com/v2/user/me', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!meRes.ok) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status }, env);
    const me = await meRes.json().catch(() => null);
    if (!me?.id) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status }, env);
    providerUserId = String(me.id);
    nickname = me.kakao_account?.profile?.nickname || me.properties?.nickname || nickname;
  } else {
    const meRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!meRes.ok) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status }, env);
    const me = await meRes.json().catch(() => null);
    if (!me?.sub) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status }, env);
    providerUserId = String(me.sub);
    nickname = me.name || nickname;
  }
  if (!validName(nickname)) nickname = cleanName(nickname.replace(new RegExp(FORBIDDEN_TEXT_RE.source, 'g'), '')).slice(0, 20) || 'UnM 친구';

  const db = env.DB;
  let identity = await db.prepare(
    'SELECT user_id FROM identities WHERE provider = ? AND provider_user_id = ?')
    .bind(provider, providerUserId).first();
  let userId;
  if (identity) {
    // 기존 계정 로그인: 필수 동의를 소급 강제하지 않고 기록도 새로 만들지 않는다.
    userId = identity.user_id;
  } else {
    // 최초 소셜 가입: 시작 화면에서 체크한 동의가 현재 버전과 같을 때만
    // 계정을 만든다. 체크 UI 없는 구버전 클라이언트의 신규 가입은
    // signup_consent_required로 돌려보내고 계정을 만들지 않는다.
    if (!hasRequiredConsent(saved.consent_terms_version, saved.consent_privacy_version)) {
      return oauthFail(saved.redirect_uri, provider, 'signup_consent_required', {}, env);
    }
    userId = crypto.randomUUID();
    const now = Date.now();
    await db.prepare(
      'INSERT INTO users (id, email, pw_hash, display_name, friend_code, activity_share, activity_share_default_v2, activity_detail_default_v2, created_at) VALUES (?, NULL, NULL, ?, ?, 1, 1, 1, ?)')
      .bind(userId, nickname, await newFriendCode(db), now).run();
    await db.prepare(
      'INSERT INTO identities (provider, provider_user_id, user_id) VALUES (?, ?, ?)')
      .bind(provider, providerUserId, userId).run();
    await recordRequiredConsent(db, userId, provider, saved.signup_platform, now);
  }
  // 토큰을 URL에 직접 싣지 않고 1회용 교환 코드만 전달
  const exchange = randomToken(24);
  await db.prepare('INSERT INTO exchange_codes (code_hash, user_id, provider, device_code_challenge, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(exchange), userId, provider, saved.device_code_challenge ?? null,
      Date.now() + EXCHANGE_TTL_MS).run();
  const sep = saved.redirect_uri.includes('?') ? '&' : '?';
  return Response.redirect(saved.redirect_uri + sep + 'code=' + encodeURIComponent(exchange), 302);
}

// ---------- 메인 핸들러 ----------
export async function handle(request, env) {
  const url = new URL(request.url);
  // CORS 허용 집합은 env로 결정한다(localhost는 ALLOW_LOCALHOST_ORIGINS=1일 때만).
  const origin = { value: request.headers.get('Origin'), allowed: allowedOrigins(env) };
  // Pages /api 프록시 경유 시 원본 IP는 공유 비밀(PROXY_SECRET)이 맞을 때만
  // 믿는다. 직접 호출자가 X-UnM-Client-IP를 위조해 속도 제한을 피하지 못하게.
  const proxyIp = env.PROXY_SECRET &&
    timingSafeEqual(request.headers.get('X-UnM-Proxy-Secret') ?? '', env.PROXY_SECRET)
    ? request.headers.get('X-UnM-Client-IP') : null;
  const ip = proxyIp || request.headers.get('CF-Connecting-IP') || 'unknown';
  const db = env.DB;
  if (!env.PEPPER || env.PEPPER.length < 16) return fail(503, 'server_not_configured', origin);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    return fail(400, 'https_required', origin);
  }
  if (request.method === 'OPTIONS') {
    const h = securityHeaders(origin);
    h['Access-Control-Allow-Methods'] = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';
    h['Access-Control-Allow-Headers'] =
      'Authorization, Content-Type, Range, If-Range, X-File-Name, X-Mime-Type, X-Group-Id, X-Recipient-Id, X-Platform, X-App-Version, X-UnM-Client, X-Session-Cookie';
    h['Access-Control-Expose-Headers'] =
      'Content-Disposition, Content-Length, Content-Range, Accept-Ranges, ETag';
    h['Access-Control-Max-Age'] = '600';
    if (isAllowedOrigin(origin)) h['Access-Control-Allow-Credentials'] = 'true';
    return new Response(null, { status: 204, headers: h });
  }
  const path = url.pathname;
  const method = request.method;
  const isAuthPath = path.startsWith('/auth/');
  if (rateLimited(ip, isAuthPath ? CONFIG.ipRateAuthPerMinute : CONFIG.ipRateGeneralPerMinute,
      isAuthPath ? 'auth' : 'general')) {
    return fail429(origin, 'rate_limited', secondsToNextMinute());
  }

  try {
    if (method === 'GET' && path === '/health') {
      return json(200, { ok: true }, origin, {
        'Vary': 'Origin',
        'Cache-Control': `public, max-age=${CONFIG.cacheHealthSeconds}`,
      });
    }

    if (method === 'GET' && path === '/auth/providers') {
      return json(200, {
        email: true,
        kakao: !!providerConfig(env, 'kakao'),
        google: !!providerConfig(env, 'google'),
        // 메일 연동 여부. false면 인증/재설정 메일 대신 복구 코드가 본선이다.
        emailMail: mailConfigured(env),
      }, origin, {
        // 제공자 구성은 배포/시크릿 변경 때만 바뀐다(개인정보 없음).
        'Vary': 'Origin',
        'Cache-Control': `public, max-age=${CONFIG.cacheProvidersSeconds}, ` +
          `s-maxage=${CONFIG.cacheProvidersSharedSeconds}, stale-while-revalidate=60`,
      });
    }


    if (method === 'GET' && path === '/app-config') {
      const notice = await db.prepare(
        'SELECT id, title, body, created_at FROM notices WHERE active = 1 ORDER BY id DESC LIMIT 1').first();
      const minRaw = Number(env.MIN_VERSION_CODE);
      const minVersionCode = Number.isInteger(minRaw) && minRaw > 0 ? minRaw : 0;
      const latestRaw = Number(env.LATEST_VERSION_CODE);
      const latestKnown = Number.isInteger(latestRaw) && latestRaw > 0;
      if (!latestKnown) {
        // 낡은 기본값을 최신인 척하지 않는다: 0+경고로 두고 클라이언트는
        // latestVersionKnown=false면 업데이트 안내를 띄우지 않는다.
        console.warn(JSON.stringify({ event: 'latest_version_code_unset' }));
      }
      return json(200, {
        minVersionCode,
        latestVersionCode: latestKnown ? Math.max(latestRaw, minVersionCode) : 0,
        latestVersionKnown: latestKnown,
        // 장애·점검 모드: env MAINTENANCE_MODE=1 일 때만 true. 클라이언트는
        // 공지와 함께 점검 배너를 띄우고, 로컬 기능은 막지 않는다.
        maintenance: env.MAINTENANCE_MODE === '1',
        notice: notice ?? null,
      }, origin, {
        // 공지/버전은 공개 정보. 짧게 캐시해 폴링·재실행 시 요청과
        // D1 읽기를 줄이되, 새 공지 반영이 크게 늦지 않게 한다.
        'Vary': 'Origin',
        'Cache-Control': `public, max-age=${CONFIG.cacheNoticeSeconds}, ` +
          `s-maxage=${CONFIG.cacheNoticeSharedSeconds}, stale-while-revalidate=30`,
      });
    }
    if (method === 'GET' && path === '/notices') {
      const rows = await db.prepare(
        'SELECT id, title, body, created_at FROM notices WHERE active = 1 ORDER BY id DESC LIMIT 20').all();
      return json(200, { notices: rows.results }, origin, {
        'Vary': 'Origin',
        'Cache-Control': `public, max-age=${CONFIG.cacheNoticeSeconds}, ` +
          `s-maxage=${CONFIG.cacheNoticeSharedSeconds}, stale-while-revalidate=30`,
      });
    }
    if (method === 'POST' && path === '/auth/reset-password') {
      const body = await readJsonBody(request);
      if (!body || !validEmail(body.email) || !validPassword(body.newPassword) ||
          typeof body.recoveryCode !== 'string' || body.recoveryCode.length > 40) {
        return fail(400, 'invalid_input', origin);
      }
      const email = body.email.trim().toLowerCase();
      const attemptKey = await hashedKey(env, 'reset', email, ip);
      const now = Date.now();
      const attempt = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
        .bind(attemptKey).first();
      if (attempt && now - attempt.window_start < LOGIN_WINDOW_MS && attempt.count >= LOGIN_MAX_FAILS) {
        return fail429(origin, 'login_locked',
          (LOGIN_WINDOW_MS - (now - attempt.window_start)) / 1000,
          '실패가 반복돼 잠시 잠겼어요. 안내된 시간이 지난 뒤 다시 시도해 주세요.');
      }
      const user = await db.prepare('SELECT id, recovery_hash FROM users WHERE email = ?').bind(email).first();
      const codeHash = await recoveryHash(body.recoveryCode, env.PEPPER);
      if (!user || !user.recovery_hash || !timingSafeEqual(codeHash, user.recovery_hash)) {
        if (!attempt || now - attempt.window_start >= LOGIN_WINDOW_MS) {
          await db.prepare(
            'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
            .bind(attemptKey, now).run();
        } else {
          await db.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?').bind(attemptKey).run();
        }
        return fail(401, 'invalid_recovery_code', origin);
      }
      // 재설정 시 복구 코드도 새로 발급하고 기존 세션 전부 폐기
      const newRecovery = newRecoveryCode();
      await db.prepare('UPDATE users SET pw_hash = ?, recovery_hash = ? WHERE id = ?')
        .bind(await hashPassword(body.newPassword, env.PEPPER),
          await recoveryHash(newRecovery, env.PEPPER), user.id).run();
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
      await db.prepare('DELETE FROM email_tokens WHERE user_id = ?').bind(user.id).run();
      await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(attemptKey).run();
      return json(200, { ok: true, recoveryCode: newRecovery }, origin);
    }

    // 이메일 인증 링크 확정(1회용 토큰). 메일 미연동이면 토큰 자체가 없다.
    if (method === 'POST' && path === '/auth/email-verification/confirm') {
      const body = await readJsonBody(request);
      const userId = body ? await consumeEmailToken(db, body.token, 'verify') : null;
      if (!userId) return fail(401, 'invalid_token', origin);
      await db.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?')
        .bind(Date.now(), userId).run();
      return json(200, { ok: true }, origin);
    }

    // 비밀번호 재설정 메일 요청: 계정 존재 여부와 무관하게 항상 같은 202.
    // 실제 발송은 메일 연동 + 계정 존재 + 시간당 상한 안에서만 한다.
    if (method === 'POST' && path === '/auth/password-reset/request') {
      const body = await readJsonBody(request);
      if (body && validEmail(body.email) && mailConfigured(env)) {
        const email = body.email.trim().toLowerCase();
        // 이메일 해시/IP 상한은 계정 유무와 무관하게 센다(없는 주소 도배도
        // 제한). 계정/전역 상한은 실제 발송 대상이 있을 때만 세어, 없는
        // 주소 요청으로 전역 쿼터를 태우는 DoS를 막는다. 어느 경우든
        // 응답은 아래 같은 202다.
        const attempt = await reserveMailSend(env, db,
          { email, ip, includeGlobal: false });
        if (attempt.ok) {
          const user = await db.prepare(
            'SELECT id, email FROM users WHERE email = ? AND pw_hash IS NOT NULL').bind(email).first();
          if (user) {
            const reserved = await reserveMailSend(env, db, { accountId: user.id });
            if (reserved.ok) await sendResetMail(env, db, user, { alreadyReserved: true });
          }
        }
      }
      // 안내 문구도 모두에게 똑같이 준다(계정 존재/제한/발송 실패 비노출).
      return json(202, {
        ok: true,
        message: '가입한 이메일이면 재설정 메일을 보냈어요. 몇 분 안에 안 오면 ' +
          '스팸함을 확인하고, 그래도 없으면 잠시 뒤 다시 요청해 주세요. ' +
          '요청이 너무 잦으면 메일이 나가지 않을 수 있어요. ' +
          '복구 코드가 있으면 메일 없이도 재설정할 수 있어요.',
        alternative: 'recovery_code',
      }, origin);
    }

    // 재설정 링크 확정: 비밀번호 교체 + 복구 코드 재발급 + 전 세션 폐기.
    // 링크를 밟았다는 것 자체가 이메일 소유 확인이라 인증 완료로도 친다.
    if (method === 'POST' && path === '/auth/password-reset/confirm') {
      const body = await readJsonBody(request);
      if (!body || !validPassword(body.newPassword)) return fail(400, 'invalid_input', origin);
      const userId = await consumeEmailToken(db, body.token, 'reset');
      if (!userId) return fail(401, 'invalid_token', origin);
      const recoveryCode = newRecoveryCode();
      await db.prepare(
        'UPDATE users SET pw_hash = ?, recovery_hash = ?, email_verified_at = ? WHERE id = ?')
        .bind(await hashPassword(body.newPassword, env.PEPPER),
          await recoveryHash(recoveryCode, env.PEPPER), Date.now(), userId).run();
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
      await db.prepare('DELETE FROM email_tokens WHERE user_id = ?').bind(userId).run();
      return json(200, { ok: true, recoveryCode }, origin);
    }

    const oauthMatch = path.match(/^\/auth\/oauth\/(kakao|google)\/(start|callback)$/);
    if (method === 'GET' && oauthMatch) {
      return oauthMatch[2] === 'start'
        ? oauthStart(request, env, oauthMatch[1], origin)
        : oauthCallback(request, env, oauthMatch[1], origin);
    }

    if (method === 'POST' && path === '/auth/exchange') {
      const body = await readJsonBody(request);
      if (!body || typeof body.code !== 'string' || body.code.length > 200) return fail(400, 'bad_request', origin);
      const codeHash = await sha256Hex(body.code);
      const row = await db.prepare(
        'SELECT user_id, provider, device_code_challenge, expires_at FROM exchange_codes WHERE code_hash = ?')
        .bind(codeHash).first();
      if (!row) return fail(401, 'invalid_code', origin);
      if (row.expires_at < Date.now()) {
        await db.prepare('DELETE FROM exchange_codes WHERE code_hash = ?').bind(codeHash).run();
        return fail(401, 'invalid_code', origin);
      }
      // 기기 바인딩된 코드는 verifier가 맞는 기기만 교환할 수 있다.
      // 불일치 시 코드는 소비하지 않는다(정상 기기가 만료 전 재시도 가능,
      // verifier는 256비트급이라 추측으로 뚫리지 않는다).
      if (row.device_code_challenge) {
        const verifier = body.codeVerifier ?? body.code_verifier;
        if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) {
          return fail(401, 'invalid_code', origin);
        }
        const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
        if (!timingSafeEqual(challenge, row.device_code_challenge)) {
          return fail(401, 'invalid_code', origin);
        }
      } else if (env.OAUTH_REQUIRE_DEVICE_CHALLENGE === '1') {
        // 바인딩 강제 모드에서는 구버전 무바인딩 코드를 받지 않는다.
        await db.prepare('DELETE FROM exchange_codes WHERE code_hash = ?').bind(codeHash).run();
        return fail(401, 'invalid_code', origin);
      }
      const consumed = await db.prepare('DELETE FROM exchange_codes WHERE code_hash = ?')
        .bind(codeHash).run();
      if (!consumed.meta || consumed.meta.changes === 0) return fail(401, 'invalid_code', origin);
      const user = await db.prepare(`SELECT id, email, email_verified_at, display_name, friend_code, character_variant, character_color, activity_share, activity_share_default_v2, activity_text, activity_detail_share, activity_detail_text, activity_detail_url, custom_character_source, custom_character_id,
          (pw_hash IS NOT NULL) AS has_pw,
          (SELECT i.provider FROM identities i WHERE i.user_id = users.id ORDER BY i.provider LIMIT 1) AS identity_provider
        FROM users WHERE id = ?`)
        .bind(row.user_id).first();
      if (!user) return fail(401, 'invalid_code', origin);
      // 구 교환 코드(provider NULL)는 pw_hash/identity로 추론한다.
      user.auth_provider = normalizeAuthProvider(row.provider) ?? authProviderOf(user);
      user.custom_character = await appliedCustomCharacter(db, user);
      return sessionResponse(200, await createSession(db, user.id, user.auth_provider, request), publicUser(user), origin, request);
    }

    if (method === 'POST' && path === '/auth/register') {
      const body = await readJsonBody(request);
      if (!body || !validEmail(body.email) || !validPassword(body.password) || !validName(body.name)) {
        return fail(400, 'invalid_input', origin);
      }
      // 필수 동의 체크 없이는 가입 불가. 선택 동의(통계/공유)는 여기서 받지 않는다.
      const consent = body.consent;
      if (!consent || consent.termsAgreed !== true || consent.privacyAgreed !== true ||
          !hasRequiredConsent(consent.termsVersion, consent.privacyVersion)) {
        return fail(400, 'signup_consent_required', origin);
      }
      const email = body.email.trim().toLowerCase();
      const exists = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
      if (exists) return fail(409, 'email_taken', origin);
      const id = crypto.randomUUID();
      // 복구 코드: 메일 발송 없이 비밀번호를 재설정하는 수단. 해시만 저장하고
      // 원문은 가입 응답으로 한 번만 보여준다.
      const recoveryCode = newRecoveryCode();
      const now = Date.now();
      await db.prepare(
        'INSERT INTO users (id, email, pw_hash, display_name, friend_code, recovery_hash, activity_share, activity_share_default_v2, activity_detail_default_v2, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1, ?)')
        .bind(id, email, await hashPassword(body.password, env.PEPPER),
          cleanName(body.name), await newFriendCode(db),
          await recoveryHash(recoveryCode, env.PEPPER), now).run();
      await recordRequiredConsent(
        db, id, 'email', request.headers.get('X-Platform'), now);
      const user = { id, email, display_name: cleanName(body.name), friend_code: null, auth_provider: 'email' };
      const saved = await db.prepare('SELECT friend_code FROM users WHERE id = ?').bind(id).first();
      user.friend_code = saved.friend_code;
      // 메일 연동이 있으면 인증 메일을 보낸다. 실패해도 가입은 막지 않는다
      // (설정에서 다시 보내기 가능, 복구 코드는 그대로 유효).
      const mail = await sendVerificationMail(env, db, user, ip);
      return sessionResponse(201, await createSession(db, id, 'email', request), publicUser(user), origin, request,
        {
          recoveryCode,
          verificationEmailSent: mail.status === 'sent',
          verificationEmail: mailGuidance(mail.status, mail.retryAfterSeconds),
        });
    }

    if (method === 'POST' && path === '/auth/login') {
      const body = await readJsonBody(request);
      if (!body || !validEmail(body.email) || typeof body.password !== 'string' || body.password.length > 128) {
        return fail(400, 'invalid_input', origin);
      }
      const email = body.email.trim().toLowerCase();
      const attemptKey = await hashedKey(env, 'login', email, ip);
      const now = Date.now();
      const attempt = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
        .bind(attemptKey).first();
      if (attempt && now - attempt.window_start < LOGIN_WINDOW_MS && attempt.count >= LOGIN_MAX_FAILS) {
        return fail429(origin, 'login_locked',
          (LOGIN_WINDOW_MS - (now - attempt.window_start)) / 1000,
          '실패가 반복돼 잠시 잠겼어요. 안내된 시간이 지난 뒤 다시 시도해 주세요.');
      }
      const user = await db.prepare(
        'SELECT id, email, email_verified_at, pw_hash, display_name, friend_code, status, character_variant, character_color, activity_share, activity_text, activity_detail_share, activity_detail_text, activity_detail_url, custom_character_source, custom_character_id FROM users WHERE email = ?')
        .bind(email).first();
      // 계정 존재 여부를 드러내지 않기 위해 없는 계정도 해시 검증을 수행
      const ok = user
        ? await verifyPassword(body.password, env.PEPPER, user.pw_hash)
        : await verifyPassword(body.password, env.PEPPER,
            'pbkdf2-sha256$v2$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
      if (!ok || !user) {
        if (!attempt || now - attempt.window_start >= LOGIN_WINDOW_MS) {
          await db.prepare(
            'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
            .bind(attemptKey, now).run();
        } else {
          await db.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?')
            .bind(attemptKey).run();
        }
        return fail(401, 'invalid_credentials', origin);
      }
      if (user.status === 'suspended') return fail(403, 'account_suspended', origin);
      // 구 포맷/낮은 반복횟수 해시는 로그인 성공 시점에 v2로 업그레이드한다.
      if (needsPasswordUpgrade(user.pw_hash)) {
        await db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?')
          .bind(await hashPassword(body.password, env.PEPPER), user.id).run();
      }
      user.auth_provider = 'email';
      user.custom_character = await appliedCustomCharacter(db, user);
      if (attempt) {
        await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(attemptKey).run();
      }
      return sessionResponse(200, await createSession(db, user.id, 'email', request), publicUser(user), origin, request);
    }

    // 이하 전부 인증 필요
    const me = await authUser(db, request, origin);
    if (!me) return fail(401, 'unauthorized', origin);

    if (method === 'POST' && path === '/auth/logout') {
      const token = requestToken(request, origin);
      if (token) {
        await db.prepare('DELETE FROM sessions WHERE token_hash = ?')
          .bind(await sha256Hex(token)).run();
      }
      return json(200, { ok: true }, origin, { 'Set-Cookie': clearSessionCookieHeader() });
    }
    if (method === 'GET' && path === '/me') return json(200, { user: publicUser(me) }, origin);

    // 세션 목록/기기별 폐기: 본인 세션만. 토큰 해시는 노출하지 않고
    // session_id(구 세션은 마이그레이션 백필값)로 식별한다.
    if (method === 'GET' && path === '/auth/sessions') {
      const rows = (await db.prepare(
        `SELECT session_id, token_hash, provider, device_label, auth_at,
           last_seen_at, created_at, expires_at
         FROM sessions WHERE user_id = ? AND expires_at > ?
         ORDER BY created_at DESC`).bind(me.id, Date.now()).all()).results;
      return json(200, {
        sessions: rows.map((r) => ({
          id: r.session_id ?? r.token_hash,
          provider: normalizeAuthProvider(r.provider) ?? authProviderOf(me),
          deviceLabel: r.device_label ?? '알 수 없는 기기',
          createdAt: r.created_at,
          lastSeenAt: r.last_seen_at ?? r.created_at,
          authAt: r.auth_at ?? r.created_at,
          expiresAt: r.expires_at,
          current: r.token_hash === me.session_token_hash,
        })),
      }, origin);
    }
    if (method === 'POST' && path === '/auth/sessions/revoke-others') {
      const res = await db.prepare(
        'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
        .bind(me.id, me.session_token_hash).run();
      return json(200, { ok: true, revoked: res.meta?.changes ?? 0 }, origin);
    }
    const sessionOne = path.match(/^\/auth\/sessions\/([A-Za-z0-9-]{8,128})$/);
    if (method === 'DELETE' && sessionOne) {
      const res = await db.prepare(
        'DELETE FROM sessions WHERE user_id = ? AND (session_id = ? OR token_hash = ?)')
        .bind(me.id, sessionOne[1], sessionOne[1]).run();
      if (!res.meta || res.meta.changes === 0) return fail(404, 'not_found', origin);
      return json(200, { ok: true, revoked: true }, origin);
    }

    // 기존 localStorage 토큰을 httpOnly 쿠키로 옮기는 1회 교환(웹 마이그레이션).
    // 새 세션을 쿠키로 발급하고 옛 세션은 폐기해 localStorage에 남은 원문을 무효화한다.
    if (method === 'POST' && path === '/auth/session-cookie') {
      const old = requestToken(request, origin);
      const token = await createSession(db, me.id, authProviderOf(me), request);
      if (old && old !== token) {
        await db.prepare('DELETE FROM sessions WHERE token_hash = ?')
          .bind(await sha256Hex(old)).run();
      }
      return json(200, { ok: true, user: publicUser(me) }, origin,
        { 'Set-Cookie': sessionCookieHeader(token) });
    }

    // 인증 메일 다시 보내기(로그인 상태에서만 — 임의 주소 스팸 방지).
    if (method === 'POST' && path === '/auth/email-verification/request') {
      if (!me.email) return fail(400, 'no_email', origin);
      if (me.email_verified_at) return json(200, { ok: true, alreadyVerified: true }, origin);
      if (!mailConfigured(env)) {
        return json(503, {
          ok: false, error: 'mail_not_configured', ...mailGuidance('not_configured'),
        }, origin);
      }
      const mail = await sendVerificationMail(env, db, me, ip);
      if (mail.status === 'rate_limited') {
        return json(429, {
          ok: false, error: 'mail_rate_limited',
          ...mailGuidance('rate_limited', mail.retryAfterSeconds),
        }, origin, { 'Retry-After': String(mail.retryAfterSeconds ?? CONFIG.mailRetryAfterSeconds) });
      }
      if (mail.status !== 'sent') {
        return json(502, {
          ok: false, error: 'mail_send_failed', ...mailGuidance(mail.status),
        }, origin, { 'Retry-After': String(CONFIG.mailRetryAfterSeconds) });
      }
      return json(200, { ok: true, ...mailGuidance('sent') }, origin);
    }

    // 복구 코드 재발급: 코드를 잃었거나 노출됐을 때 로그인+비밀번호 확인으로 교체.
    // 옛 코드는 즉시 무효가 된다.
    if (method === 'POST' && path === '/auth/recovery-code') {
      const body = await readJsonBody(request);
      const row = await db.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(me.id).first();
      if (!body || typeof body.password !== 'string' || !row?.pw_hash ||
          !(await verifyPassword(body.password, env.PEPPER, row.pw_hash))) {
        return fail(401, 'invalid_credentials', origin);
      }
      const recoveryCode = newRecoveryCode();
      await db.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?')
        .bind(await recoveryHash(recoveryCode, env.PEPPER), me.id).run();
      return json(200, { ok: true, recoveryCode }, origin);
    }

    if (method === 'PUT' && path === '/me/character') {
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object') return fail(400, 'invalid_input', origin);
      const hasPreset = body.variant !== undefined || body.color !== undefined;
      const hasCustom = body.custom !== undefined;
      if (hasPreset === hasCustom) return fail(400, 'invalid_input', origin); // 둘 다/둘 다 없음
      if (hasPreset) {
        if (!CHARACTER_VARIANTS.has(body.variant) ||
            typeof body.color !== 'string' || !CHARACTER_COLOR_RE.test(body.color)) {
          return fail(400, 'invalid_input', origin);
        }
        const color = body.color.toUpperCase();
        // 프리셋을 고르면 커스텀 적용은 해제된다(그룹에도 프리셋이 보인다).
        // 이미 같은 프리셋이고 커스텀도 없으면 쓰기를 생략한다.
        const unchanged = me.character_variant === body.variant &&
          (me.character_color ?? '').toUpperCase() === color &&
          !me.custom_character_source && !me.custom_character_id;
        if (!unchanged) {
          await db.prepare(
            `UPDATE users SET character_variant = ?, character_color = ?,
               custom_character_source = NULL, custom_character_id = NULL WHERE id = ?`)
            .bind(body.variant, color, me.id).run();
        }
        return json(200, {
          ok: true, character: { variant: body.variant, color, custom: null },
        }, origin);
      }
      // 커스텀 적용: { custom: { source: 'shared'|'mine', id } } / 해제: { custom: null }
      if (body.custom === null) {
        if (me.custom_character_source || me.custom_character_id) {
          await db.prepare(
            `UPDATE users SET custom_character_source = NULL, custom_character_id = NULL
             WHERE id = ?`).bind(me.id).run();
        }
        return json(200, {
          ok: true,
          character: {
            variant: me.character_variant ?? 'cushion',
            color: me.character_color ?? '#F3E5C8', custom: null,
          },
        }, origin);
      }
      const custom = body.custom;
      if (!custom || typeof custom !== 'object' ||
          !['shared', 'mine'].includes(custom.source) ||
          typeof custom.id !== 'string' || custom.id.length > 64) {
        return fail(400, 'invalid_input', origin);
      }
      // 공유는 공개 상태만, 내 복사본은 본인 것만 적용 가능(그 외 404)
      const target = custom.source === 'shared'
        ? await publicSharedCharacterRow(db, custom.id, me.id)
        : await db.prepare('SELECT * FROM my_custom_characters WHERE id = ? AND owner_id = ?')
          .bind(custom.id, me.id).first();
      if (!target) return fail(404, 'not_found', origin);
      if (me.custom_character_source !== custom.source ||
          me.custom_character_id !== custom.id) {
        await db.prepare(
          'UPDATE users SET custom_character_source = ?, custom_character_id = ? WHERE id = ?')
          .bind(custom.source, custom.id, me.id).run();
      }
      // 공유 캐릭터 적용은 공유 수로 센다(본인 제외·사용자당 1회).
      if (custom.source === 'shared') {
        await recordSharedCharacterShare(db, target.id, target.owner_id, me.id);
      }
      return json(200, {
        ok: true,
        character: {
          variant: me.character_variant ?? 'cushion',
          color: me.character_color ?? '#F3E5C8',
          custom: {
            source: custom.source, id: target.id, name: target.name, size: target.size,
            palette: JSON.parse(target.palette), pixels: target.pixels,
          },
        },
      }, origin);
    }

    if (method === 'PUT' && path === '/me/profile') {
      const body = await readJsonBody(request);
      if (!body || !validName(body.displayName)) return fail(400, 'invalid_input', origin);
      const displayName = cleanName(body.displayName);
      if (displayName !== me.display_name) {
        await db.prepare('UPDATE users SET display_name = ? WHERE id = ?')
          .bind(displayName, me.id).run();
      }
      // 그룹 멤버/친구/이벤트 from_name은 조회 시점 조인이라 즉시 반영된다.
      return json(200, { ok: true, user: publicUser({ ...me, display_name: displayName }) }, origin);
    }

    if (method === 'PUT' && path === '/me/activity') {
      const body = await readJsonBody(request);
      if (!body || typeof body.share !== 'boolean') return fail(400, 'invalid_input', origin);
      // 세부(눈 토글) 필드는 선택이다. 구버전 클라이언트가 생략하면
      // 눈 선호는 그대로 두고 세부 문구만 비운다(옛 세부 잔존 방지).
      if (body.detailShare !== undefined && typeof body.detailShare !== 'boolean') {
        return fail(400, 'invalid_input', origin);
      }
      const detailShare = body.detailShare ?? (me.activity_detail_share === 1);
      let text = null;
      let detailText = null;
      let detailUrl = null;
      if (body.share) {
        // activity 생략/null/빈 문자열이면 공유는 켜되 문구는 없음
        if (body.activity !== undefined && body.activity !== null &&
            !(typeof body.activity === 'string' && body.activity.trim() === '')) {
          if (!validActivityText(body.activity)) return fail(400, 'invalid_input', origin);
          text = body.activity.trim();
        }
        if (body.detail !== undefined && body.detail !== null &&
            !(typeof body.detail === 'string' && body.detail.trim() === '')) {
          if (!validActivityText(body.detail)) return fail(400, 'invalid_input', origin);
          // 눈이 감겨 있으면 세부 문구는 검증만 하고 저장하지 않는다.
          if (detailShare) detailText = body.detail.trim();
        }
        if (body.detailUrl !== undefined && body.detailUrl !== null &&
            !(typeof body.detailUrl === 'string' && body.detailUrl.trim() === '')) {
          if (!validDetailUrl(body.detailUrl)) return fail(400, 'invalid_input', origin);
          // 링크도 세부와 같은 게이트: 눈이 감기면 저장하지 않는다.
          // 세부 문구가 없으면 링크만으로는 저장하지 않는다.
          if (detailShare && detailText) detailUrl = body.detailUrl.trim();
        }
      }
      // share=false면 상위·세부 문구를 모두 삭제한다(다시 켜도 옛 문구가
      // 되살아나지 않음). 눈 선호(detailShare)는 다음에 켤 때를 위해 남긴다.
      // 활동 문구는 주기적으로 재전송되므로, 전부 같은 값이면 쓰기를 생략한다.
      const unchanged = (me.activity_share === 1) === body.share &&
        (me.activity_text ?? null) === text &&
        (me.activity_detail_share === 1) === detailShare &&
        (me.activity_detail_text ?? null) === detailText &&
        (me.activity_detail_url ?? null) === detailUrl &&
        me.activity_detail_default_v2 === 1 &&
        me.activity_share_default_v2 === 1;
      if (!unchanged) {
        await db.prepare(
          'UPDATE users SET activity_share = ?, activity_text = ?, activity_detail_share = ?, activity_detail_text = ?, activity_detail_url = ?, activity_share_default_v2 = 1, activity_detail_default_v2 = 1 WHERE id = ?')
          .bind(body.share ? 1 : 0, text, detailShare ? 1 : 0, detailText, detailUrl, me.id).run();
      }
      const user = publicUser({
        ...me,
        activity_share: body.share ? 1 : 0, activity_text: text,
        activity_detail_share: detailShare ? 1 : 0, activity_detail_text: detailText,
        activity_detail_url: detailUrl,
      });
      return json(200, {
        ok: true, activityShare: body.share, activity: text,
        activityDetailShare: detailShare, activityDetail: detailText,
        activityDetailUrl: detailUrl,
        // 상위를 켠 응답에는 세부 기본 켜짐 고지를 실어 클라이언트가
        // 켠 직후에도 안내할 수 있게 한다(켜기 전 고지는 GET /me 문구 사용).
        activityDetailDefaultOn: true,
        activityDetailNotice: body.share ? ACTIVITY_DETAIL_NOTICE : null,
        activityDetailEffectiveShare: body.share && detailShare,
        user,
      }, origin);
    }

    if (method === 'GET' && path === '/me/export') {
      const friends = await db.prepare(
        `SELECT u.id, u.display_name FROM friendships f JOIN users u
         ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
         WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'`)
        .bind(me.id, me.id, me.id).all();
      const counts = await db.prepare('SELECT date, count FROM counts WHERE owner_id = ? ORDER BY date')
        .bind(me.id).all();
      const grants = await db.prepare('SELECT viewer_id, enabled FROM share_grants WHERE owner_id = ?')
        .bind(me.id).all();
      const consents = await db.prepare(
        `SELECT terms_version, privacy_version, agreed_at, signup_source, signup_platform
         FROM user_consents WHERE user_id = ? ORDER BY agreed_at ASC`)
        .bind(me.id).all();
      const groups = await listMyGroups(db, me.id, env.PEPPER);
      // 첨부는 메타데이터만 내보낸다(원본 바이트 제외)
      const attachments = await db.prepare(
        `SELECT id, file_name, mime_type, size, group_id, recipient_id, created_at, expires_at
         FROM attachments WHERE owner_id = ? AND expires_at > ? ORDER BY created_at ASC`)
        .bind(me.id, Date.now()).all();
      const myCharacters = await db.prepare(
        'SELECT * FROM my_custom_characters WHERE owner_id = ? ORDER BY created_at ASC')
        .bind(me.id).all();
      const myShared = await db.prepare(
        `${SHARED_CHARACTER_SELECT} WHERE sc.owner_id = ? AND sc.status <> 'deleted'
         ORDER BY sc.created_at ASC`)
        .bind(me.id, me.id, me.id).all();
      const favoriteCharacters = await db.prepare(
        `${SHARED_CHARACTER_SELECT}
         JOIN shared_character_favorites fav ON fav.character_id = sc.id AND fav.user_id = ?
         WHERE ${SHARED_CHARACTER_PUBLIC_WHERE} ORDER BY fav.created_at DESC`)
        .bind(me.id, me.id, me.id, me.id, me.id).all();
      return json(200, {
        user: publicUser(me),
        friends: friends.results,
        counts: counts.results,
        shareGrants: grants.results,
        consents: consents.results,
        groups,
        attachments: attachments.results.map(attachmentMeta),
        myCustomCharacters: myCharacters.results.map((r) => shapeMyCharacter(r)),
        mySharedCharacters: myShared.results.map((r) => shapeSharedCharacter(r, me.id)),
        favoriteCharacters: favoriteCharacters.results.map((r) => shapeSharedCharacter(r, me.id)),
        exportedAt: new Date().toISOString(),
      }, origin);
    }

    if (method === 'DELETE' && path === '/me') {
      const body = await readJsonBody(request);
      const row = await db.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(me.id).first();
      // 이메일 계정은 비밀번호 재확인, 소셜 계정은 확인 문구로 삭제
      if (row?.pw_hash) {
        if (!body || typeof body.password !== 'string' ||
            !(await verifyPassword(body.password, env.PEPPER, row.pw_hash))) {
          return fail(401, 'invalid_credentials', origin);
        }
      } else if (!body || body.confirm !== 'DELETE') {
        return fail(400, 'confirm_required', origin);
      }
      // 소유 그룹 승계 포함, 의존 행 명시 삭제(FK CASCADE 비의존)
      await deleteUserExplicit(db, me.id);
      return json(200, { ok: true, deleted: true }, origin);
    }

    if (method === 'GET' && path === '/friends') {
      const rows = await db.prepare(
        `SELECT u.id, u.display_name, u.activity_share, u.activity_text, u.activity_detail_share, u.activity_detail_text, u.activity_detail_url, f.status,
           CASE WHEN f.requester_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction,
           COALESCE(g.enabled, 0) AS i_share
         FROM friendships f JOIN users u
           ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
         LEFT JOIN share_grants g ON g.owner_id = ? AND g.viewer_id = u.id
         WHERE f.requester_id = ? OR f.addressee_id = ?`)
        .bind(me.id, me.id, me.id, me.id, me.id).all();
      // 활동은 수락된 친구에게만. 대기 중(pending) 상대에게는 공유 여부도 숨긴다.
      const friends = rows.results.map(({
        activity_share, activity_text, activity_detail_share,
        activity_detail_text, activity_detail_url, ...r
      }) => ({
        ...r,
        ...(r.status === 'accepted'
          ? sharedActivity({
            activity_share, activity_text, activity_detail_share,
            activity_detail_text, activity_detail_url,
          })
          : {
            activityShare: false, activity: null,
            activityDetailShare: false, activityDetail: null,
            activityDetailUrl: null,
          }),
      }));
      return json(200, { friends }, origin);
    }

    if (method === 'POST' && path === '/friends/request') {
      const body = await readJsonBody(request);
      if (!body || typeof body.code !== 'string' || body.code.length > 40) return fail(400, 'invalid_input', origin);
      const target = await db.prepare('SELECT id, display_name FROM users WHERE friend_code = ?')
        .bind(body.code.trim().toUpperCase()).first();
      if (!target) return fail(404, 'not_found', origin);
      if (target.id === me.id) return fail(400, 'self', origin);
      const blocked = await db.prepare(
        'SELECT 1 x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
        .bind(me.id, target.id, target.id, me.id).first();
      if (blocked) return fail(403, 'blocked', origin);
      const todayReq = await db.prepare(
        'SELECT COUNT(*) c FROM friendships WHERE requester_id = ? AND created_at >= ?')
        .bind(me.id, Date.now() - 86400_000).first();
      if (todayReq.c >= CONFIG.friendRequestsPerDayMax) {
        return fail429(origin, 'rate_limited', null,
          '하루 친구 요청 상한에 닿았어요. 내일 다시 시도해 주세요.');
      }
      if (await areFriends(db, me.id, target.id)) return json(200, { ok: true, status: 'accepted' }, origin);
      // 상대가 이미 나에게 요청했으면 바로 수락
      const reverse = await db.prepare(
        "SELECT status FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'")
        .bind(target.id, me.id).first();
      if (reverse) {
        await db.prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ?")
          .bind(target.id, me.id).run();
        return json(200, { ok: true, status: 'accepted' }, origin);
      }
      await db.prepare(
        "INSERT INTO friendships (requester_id, addressee_id, status, created_at) VALUES (?, ?, 'pending', ?) ON CONFLICT(requester_id, addressee_id) DO NOTHING")
        .bind(me.id, target.id, Date.now()).run();
      return json(201, { ok: true, status: 'pending', name: target.display_name }, origin);
    }

    const friendAction = path.match(/^\/friends\/([A-Za-z0-9-]{8,64})\/(accept)$/);
    if (method === 'POST' && friendAction) {
      const otherId = friendAction[1];
      const res = await db.prepare(
        "UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'")
        .bind(otherId, me.id).run();
      if (!res.meta || res.meta.changes === 0) return fail(404, 'not_found', origin);
      return json(200, { ok: true, status: 'accepted' }, origin);
    }
    const friendDelete = path.match(/^\/friends\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'DELETE' && friendDelete) {
      const otherId = friendDelete[1];
      await db.prepare(
        'DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)')
        .bind(me.id, otherId, otherId, me.id).run();
      await db.prepare(
        'DELETE FROM share_grants WHERE (owner_id = ? AND viewer_id = ?) OR (owner_id = ? AND viewer_id = ?)')
        .bind(me.id, otherId, otherId, me.id).run();
      return json(200, { ok: true }, origin);
    }

    if (method === 'PUT' && path === '/share') {
      const body = await readJsonBody(request);
      if (!body || typeof body.friendId !== 'string' || typeof body.enabled !== 'boolean') {
        return fail(400, 'invalid_input', origin);
      }
      if (!(await areFriends(db, me.id, body.friendId))) return fail(403, 'not_friends', origin);
      await db.prepare(
        `INSERT INTO share_grants (owner_id, viewer_id, enabled) VALUES (?, ?, ?)
         ON CONFLICT(owner_id, viewer_id) DO UPDATE SET enabled = excluded.enabled
         WHERE share_grants.enabled <> excluded.enabled`)
        .bind(me.id, body.friendId, body.enabled ? 1 : 0).run();
      return json(200, { ok: true, enabled: body.enabled }, origin);
    }

    if (method === 'PUT' && path === '/counts') {
      const body = await readJsonBody(request);
      if (!body || !/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '') ||
          !Number.isInteger(body.count) || body.count < 0 || body.count > 200) {
        return fail(400, 'invalid_input', origin);
      }
      // 공유 동의한 친구가 한 명이라도 있을 때만 저장(동의 없는 업로드 방지)
      const grant = await db.prepare(
        'SELECT viewer_id FROM share_grants WHERE owner_id = ? AND enabled = 1 LIMIT 1')
        .bind(me.id).first();
      if (!grant) return fail(403, 'sharing_off', origin);
      // 같은 개수 재전송이면 updated_at만 바꾸는 쓰기를 생략한다.
      await db.prepare(
        `INSERT INTO counts (owner_id, date, count, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(owner_id, date) DO UPDATE SET count = excluded.count, updated_at = excluded.updated_at
         WHERE counts.count <> excluded.count`)
        .bind(me.id, body.date, body.count, Date.now()).run();
      return json(200, { ok: true }, origin);
    }

    const countRead = path.match(/^\/friends\/([A-Za-z0-9-]{8,64})\/count$/);
    if (method === 'GET' && countRead) {
      const ownerId = countRead[1];
      const date = url.searchParams.get('date') ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, 'invalid_input', origin);
      if (!(await areFriends(db, me.id, ownerId))) return fail(403, 'not_friends', origin);
      // 조회 시점에 공유 동의를 검사 → 공유를 끄면 즉시 차단
      const grant = await db.prepare(
        'SELECT enabled FROM share_grants WHERE owner_id = ? AND viewer_id = ? AND enabled = 1')
        .bind(ownerId, me.id).first();
      if (!grant) return json(200, { shared: false }, origin);
      const row = await db.prepare('SELECT count FROM counts WHERE owner_id = ? AND date = ?')
        .bind(ownerId, date).first();
      return json(200, { shared: true, count: row ? row.count : null }, origin);
    }

    // 파일 첨부 업로드: raw body + 헤더 계약.
    //   POST /attachments, body=파일 바이트 그대로
    //   X-File-Name: encodeURIComponent(파일명), X-Mime-Type: MIME
    //   X-Group-Id 또는 X-Recipient-Id 중 정확히 하나(대상 확정)
    // 업로드만으로는 전송되지 않는다. 이어서 POST /events 또는
    // POST /groups/:id/events 에 {type:'file', attachmentId}로 보낸다.
    if (method === 'POST' && path === '/attachments') {
      const groupId = request.headers.get('X-Group-Id');
      const recipientId = request.headers.get('X-Recipient-Id');
      if (!!groupId === !!recipientId) return fail(400, 'invalid_input', origin);
      const named = sanitizeFileName(request.headers.get('X-File-Name'));
      if (!named) return fail(415, 'unsupported_file_type', origin);
      const declaredMime = (request.headers.get('X-Mime-Type') ??
        request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
      if (declaredMime !== named.mimeType) return fail(415, 'unsupported_file_type', origin);
      // 대상 권한: 그룹이면 멤버(비멤버 404로 존재 숨김),
      // 개인이면 친구 또는 같은 그룹 멤버, 차단 관계 제외.
      if (groupId) {
        if (!(await myGroupRow(db, groupId, me.id))) return fail(404, 'not_found', origin);
      } else {
        if (recipientId === me.id) return fail(400, 'self', origin);
        if (!(await areFriends(db, me.id, recipientId)) &&
            !(await shareGroup(db, me.id, recipientId))) {
          return fail(403, 'not_friends', origin);
        }
        if (await isBlockedEither(db, me.id, recipientId)) return fail(403, 'blocked', origin);
      }
      const declaredLen = Number(request.headers.get('Content-Length') ?? 0);
      if (declaredLen > ATTACHMENT_MAX_BYTES) return fail(413, 'file_too_large', origin);
      const rawBuffer = await readBodyCapped(request, ATTACHMENT_MAX_BYTES);
      if (!rawBuffer) return fail(413, 'file_too_large', origin);
      if (rawBuffer.byteLength === 0) return fail(400, 'invalid_input', origin);
      if (!attachmentContentOk(named.ext, new Uint8Array(rawBuffer))) {
        return fail(415, 'unsupported_file_type', origin);
      }
      // EXIF 등 메타데이터는 저장 전에 서버에서 제거한다(위치 정보 유출 방지).
      // 제거 후 구조가 깨지면 거부한다.
      const stripped = stripImageMetadata(named.ext, new Uint8Array(rawBuffer));
      if (!stripped || stripped.byteLength === 0 ||
          !attachmentContentOk(named.ext, stripped)) {
        return fail(415, 'unsupported_file_type', origin);
      }
      const buffer = stripped.buffer.slice(
        stripped.byteOffset, stripped.byteOffset + stripped.byteLength);
      const now = Date.now();
      const attachmentId = crypto.randomUUID();
      // 사용자 총량(20MB/30개, 미만료 기준)을 단일 문장으로 원자 검증
      const inserted = await db.prepare(
        `INSERT INTO attachments
           (id, owner_id, group_id, recipient_id, file_name, mime_type, size, data, created_at, expires_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM attachments WHERE owner_id = ? AND expires_at > ?) < ?
           AND (SELECT COALESCE(SUM(size), 0) FROM attachments WHERE owner_id = ? AND expires_at > ?) + ? <= ?`)
        .bind(attachmentId, me.id, groupId ?? null, recipientId ?? null,
          named.fileName, named.mimeType, buffer.byteLength, buffer, now, now + ATTACHMENT_TTL_MS,
          me.id, now, ATTACHMENT_USER_MAX_COUNT,
          me.id, now, buffer.byteLength, ATTACHMENT_USER_MAX_BYTES).run();
      if (!inserted.meta || inserted.meta.changes === 0) {
        return fail(413, 'attachment_quota_exceeded', origin);
      }
      return json(201, {
        ok: true,
        attachment: attachmentMeta({
          id: attachmentId, file_name: named.fileName, mime_type: named.mimeType,
          size: buffer.byteLength, group_id: groupId ?? null, recipient_id: recipientId ?? null,
          created_at: now, expires_at: now + ATTACHMENT_TTL_MS,
        }),
      }, origin);
    }

    const attachmentDownload = path.match(/^\/attachments\/([A-Za-z0-9-]{8,64})$/);
    if ((method === 'GET' || method === 'HEAD') && attachmentDownload) {
      const row = await db.prepare(
        `SELECT id, owner_id, group_id, recipient_id, file_name, mime_type, size, data, expires_at
         FROM attachments WHERE id = ?`)
        .bind(attachmentDownload[1]).first();
      // 없거나 만료됐거나 권한이 없으면 전부 404(존재를 드러내지 않음).
      // 권한: 소유자 / 수신자 / 해당 그룹 멤버. 차단 관계면 소유자 외에는 차단.
      let allowed = false;
      if (row && row.expires_at > Date.now()) {
        if (row.owner_id === me.id) allowed = true;
        else if (!(await isBlockedEither(db, me.id, row.owner_id))) {
          if (row.recipient_id === me.id) allowed = true;
          else if (row.group_id && (await myGroupRow(db, row.group_id, me.id))) allowed = true;
        }
      }
      if (!allowed) return fail(404, 'not_found', origin);
      const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data)
        : row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data ?? []);
      const asciiName = row.file_name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_');
      // 영상만 inline으로 내려줘 <video> 재생에 쓸 수 있게 한다.
      // 정확한 Content-Type + nosniff + CSP sandbox라 스크립트 실행 표면은 없다.
      const disposition = row.mime_type.startsWith('video/') ? 'inline' : 'attachment';
      const etag = `"${row.id}-${bytes.byteLength}"`;
      const headers = {
        'Content-Type': row.mime_type === 'text/plain' ? 'text/plain; charset=utf-8' : row.mime_type,
        'Content-Disposition':
          `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
        'Accept-Ranges': 'bytes',
        'ETag': etag,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      };
      if (isAllowedOrigin(origin)) {
        headers['Access-Control-Allow-Origin'] = originValue(origin);
        headers['Vary'] = 'Origin';
        headers['Access-Control-Expose-Headers'] =
          'Content-Disposition, Content-Length, Content-Range, Accept-Ranges, ETag';
      }
      // If-Range가 현재 ETag와 다르면 Range를 무시하고 전체를 보낸다.
      const ifRange = request.headers.get('If-Range');
      const range = ifRange && ifRange !== etag
        ? null : parseRangeHeader(request.headers.get('Range'), bytes.byteLength);
      if (range === 'unsatisfiable') {
        headers['Content-Range'] = `bytes */${bytes.byteLength}`;
        headers['Content-Length'] = '0';
        return new Response(null, { status: 416, headers });
      }
      if (range) {
        const slice = bytes.subarray(range.start, range.end + 1);
        headers['Content-Range'] = `bytes ${range.start}-${range.end}/${bytes.byteLength}`;
        headers['Content-Length'] = String(slice.byteLength);
        return new Response(method === 'HEAD' ? null : slice, { status: 206, headers });
      }
      headers['Content-Length'] = String(bytes.byteLength);
      return new Response(method === 'HEAD' ? null : bytes, { status: 200, headers });
    }

    if (method === 'POST' && path === '/events') {
      const body = await readJsonBody(request);
      if (!body || typeof body.to !== 'string' ||
          !['ball', 'grow', 'chat', 'file'].includes(body.type)) return fail(400, 'invalid_input', origin);
      let text = null;
      if (body.type === 'chat') {
        if (typeof body.body !== 'string' || body.body.trim().length === 0 || body.body.length > 500) {
          return fail(400, 'invalid_input', origin);
        }
        text = body.body;
      }
      if (body.type === 'file' && body.body !== undefined && body.body !== null) {
        // 파일 설명(선택). 없으면 null.
        if (typeof body.body !== 'string' || body.body.length > 500) {
          return fail(400, 'invalid_input', origin);
        }
        text = body.body.trim() === '' ? null : body.body;
      }
      const parsedEventKey = parseClientRequestId(body.clientRequestId);
      if (!parsedEventKey.ok) return fail(400, 'invalid_input', origin);
      const eventRequestId = parsedEventKey.id;
      if (eventRequestId) {
        const existing = await existingEventRequest(db, me.id, eventRequestId);
        if (existing.length > 0) {
          const attachmentId = body.type === 'file' ? (body.attachmentId ?? null) : null;
          if (!eventRequestMatches(existing,
              { type: body.type, text, attachmentId, toId: body.to })) {
            return fail(409, 'client_request_id_conflict', origin);
          }
          return json(200, {
            ok: true, id: existing[0].id, attachmentId: existing[0].attachment_id ?? null,
            deduplicated: true,
          }, origin);
        }
      }
      // 직접 이벤트는 친구이거나 같은 그룹 멤버면 허용(개수 공유 규칙은 친구+동의 그대로)
      if (body.to === me.id ||
          (!(await areFriends(db, me.id, body.to)) && !(await shareGroup(db, me.id, body.to)))) {
        return fail(403, 'not_friends', origin);
      }
      if (await isBlockedEither(db, me.id, body.to)) return fail(403, 'blocked', origin);
      let attachmentId = null;
      if (body.type === 'file') {
        const att = await myAttachment(db, body.attachmentId, me.id);
        if (!att) return fail(404, 'attachment_not_found', origin);
        // 업로드 때 확정한 수신자와 일치해야 한다(그룹 첨부는 그룹 이벤트로만)
        if (att.group_id || att.recipient_id !== body.to) {
          return fail(403, 'attachment_target_mismatch', origin);
        }
        attachmentId = att.id;
      }
      // 채팅 도배 방지: 속도/중복은 인메모리로 먼저 거른다(DB 쓰기 전).
      if (body.type === 'chat') {
        const limited = chatRateCheck(me.id, 'direct:' + body.to, text, Date.now(), false);
        if (limited) {
          return fail429(origin, limited.code, limited.retryAfterSeconds, limited.message);
        }
      }
      const recent = await db.prepare(
        `SELECT COUNT(*) c, MIN(created_at) oldest FROM events
         WHERE from_id = ? AND created_at >= ?`)
        .bind(me.id, Date.now() - 60_000).first();
      if (recent.c >= CONFIG.eventRowsPerMinuteMax) {
        const retry = recent.oldest
          ? (60_000 - (Date.now() - recent.oldest)) / 1000 : 60;
        return fail429(origin, 'rate_limited', retry,
          '메시지를 너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.');
      }
      if (body.type === 'chat') chatRateCheck(me.id, 'direct:' + body.to, text);
      let res;
      try {
        res = await db.prepare(
          'INSERT INTO events (from_id, to_id, type, body, attachment_id, client_request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(me.id, body.to, body.type, text, attachmentId, eventRequestId, Date.now()).run();
      } catch (e) {
        // 동시 재시도 경합: 유니크 인덱스에 걸리면 승자의 행을 반환한다.
        const existing = await existingEventRequest(db, me.id, eventRequestId);
        if (existing.length > 0 && eventRequestMatches(existing,
            { type: body.type, text, attachmentId, toId: body.to })) {
          return json(200, {
            ok: true, id: existing[0].id, attachmentId, deduplicated: true,
          }, origin);
        }
        throw e;
      }
      return json(201, { ok: true, id: res.meta?.last_row_id ?? null, attachmentId }, origin);
    }

    if (method === 'GET' && path === '/events') {
      // since=latest: 첫 폴링 커서 초기화용. 과거 이벤트를 재생하지
      // 않도록 내게 온 이벤트의 최대 id만 돌려준다(내용 없음).
      if (url.searchParams.get('since') === 'latest') {
        const row = await db.prepare(
          'SELECT MAX(id) AS max_id FROM events WHERE to_id = ?',
        ).bind(me.id).first();
        return json(200, { events: [], cursor: row?.max_id ?? 0 }, origin);
      }
      const since = Number(url.searchParams.get('since') ?? 0);
      if (!Number.isInteger(since) || since < 0) return fail(400, 'invalid_input', origin);
      const rows = await db.prepare(
        `SELECT e.id, e.from_id, u.display_name AS from_name, e.type, e.body,
           e.group_id, g.name AS group_name, e.created_at,
           a.id AS att_id, a.file_name AS att_file_name, a.mime_type AS att_mime_type,
           a.size AS att_size, a.group_id AS att_group_id, a.recipient_id AS att_recipient_id,
           a.created_at AS att_created_at, a.expires_at AS att_expires_at
         FROM events e JOIN users u ON u.id = e.from_id
         LEFT JOIN groups g ON g.id = e.group_id
         LEFT JOIN attachments a ON a.id = e.attachment_id AND a.expires_at > ?
         WHERE e.to_id = ? AND e.id > ?
           AND NOT EXISTS (SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = e.from_id)
                OR (b.blocker_id = e.from_id AND b.blocked_id = ?))
         ORDER BY e.id ASC LIMIT 100`)
        .bind(Date.now(), me.id, since, me.id, me.id).all();
      const events = rows.results.map((r) => {
        const { att_id, att_file_name, att_mime_type, att_size, att_group_id,
          att_recipient_id, att_created_at, att_expires_at, ...event } = r;
        return {
          ...event,
          // 만료/삭제된 첨부는 null. 원본은 GET /attachments/:id 로만 받는다.
          attachment: att_id ? attachmentMeta({
            id: att_id, file_name: att_file_name, mime_type: att_mime_type, size: att_size,
            group_id: att_group_id, recipient_id: att_recipient_id,
            created_at: att_created_at, expires_at: att_expires_at,
          }) : null,
        };
      });
      return json(200, { events }, origin);
    }


    // ---------- 그룹 ----------
    // 비멤버에게는 그룹 존재 자체를 숨긴다(전 라우트 404 일관).
    // 멤버이지만 방장이 아닌 경우에만 403 forbidden.
    if (method === 'POST' && path === '/groups') {
      const body = await readJsonBody(request);
      if (!body || !validGroupName(body.name)) return fail(400, 'invalid_input', origin);
      const name = cleanGroupName(body.name);
      const parsedKey = parseClientRequestId(body.clientRequestId);
      if (!parsedKey.ok) return fail(400, 'invalid_input', origin);
      const clientRequestId = parsedKey.id;
      // 멱등 재요청은 하루 생성 제한·멤버십 상한보다 먼저 처리한다:
      // 재시도가 쿼터를 태우거나, 이미 만든 그룹을 상한 때문에 못 받으면 안 된다.
      // 그룹코드는 고정이라 멱등 재요청에도 같은 inviteCode를 돌려준다.
      const dupId = await duplicateGroupId(db, me.id, clientRequestId, name, Date.now());
      if (dupId) {
        const group = await resolveDuplicateGroup(db, me.id, dupId, env.PEPPER);
        if (group) return json(200, { group, inviteCode: group.inviteCode, deduplicated: true }, origin);
        // 고아 행이 정리됐으면 아래에서 새로 만들고, 정리되지 않았으면
        // 아래 원자 INSERT가 0행으로 걸러 409 already_created가 된다.
      }
      if (!(await groupAttemptAllowed(db, me.id, 'create', GROUP_CREATES_PER_DAY))) {
        const group = await waitDuplicateGroup(db, me.id, clientRequestId, name, env.PEPPER);
        if (group) {
          await refundGroupCreateAttempt(db, me.id);
          return json(200, { group, inviteCode: group.inviteCode, deduplicated: true }, origin);
        }
        return fail429(origin, 'rate_limited', null,
          '하루 그룹 생성 상한에 닿았어요. 내일 다시 시도해 주세요.');
      }
      const mine = await db.prepare('SELECT COUNT(*) c FROM group_members WHERE user_id = ?')
        .bind(me.id).first();
      if (mine.c >= GROUP_MEMBERSHIP_LIMIT) {
        const group = await waitDuplicateGroup(db, me.id, clientRequestId, name, env.PEPPER);
        if (group) {
          await refundGroupCreateAttempt(db, me.id);
          return json(200, { group, inviteCode: group.inviteCode, deduplicated: true }, origin);
        }
        return fail(409, 'membership_limit', origin);
      }
      const invite = await freshInvite(db, env.PEPPER);
      const groupId = crypto.randomUUID();
      const now = Date.now();
      // 동시 클릭 경합까지 막는 원자 INSERT: 같은 키(또는 키 없을 때 10초 안
      // 동명 그룹)가 이미 있으면 0행 삽입되고, 그 경우 기존 그룹을 반환한다.
      // (owner_id, client_request_id) 유니크 인덱스가 최종 방어선이다.
      let inserted;
      try {
        inserted = clientRequestId
          ? await db.prepare(
            `INSERT INTO groups (id, name, owner_id, invite_code_hash, invite_code_plain, invite_expires_at,
               client_request_id, created_at, updated_at)
             SELECT ?, ?, ?, ?, ?, NULL, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM groups WHERE owner_id = ? AND client_request_id = ?)`)
            .bind(groupId, name, me.id, invite.hash, invite.code,
              clientRequestId, now, now, me.id, clientRequestId).run()
          : await db.prepare(
            `INSERT INTO groups (id, name, owner_id, invite_code_hash, invite_code_plain, invite_expires_at,
               client_request_id, created_at, updated_at)
             SELECT ?, ?, ?, ?, ?, NULL, NULL, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM groups
               WHERE owner_id = ? AND name = ? AND created_at >= ?)`)
            .bind(groupId, name, me.id, invite.hash, invite.code,
              now, now, me.id, name, now - GROUP_CREATE_DEDUPE_WINDOW_MS).run();
      } catch (e) {
        // 유니크 인덱스에 걸린 경합이면 중복으로 처리하고, 아니면 그대로 던진다.
        const racedId = clientRequestId
          ? await duplicateGroupId(db, me.id, clientRequestId, name, Date.now())
          : null;
        if (!racedId) throw e;
        inserted = { meta: { changes: 0 } };
      }
      if (!inserted.meta || inserted.meta.changes === 0) {
        await refundGroupCreateAttempt(db, me.id);
        const racedId = await duplicateGroupId(db, me.id, clientRequestId, name, Date.now());
        const group = racedId ? await resolveDuplicateGroup(db, me.id, racedId, env.PEPPER) : null;
        if (group) return json(200, { group, inviteCode: group.inviteCode, deduplicated: true }, origin);
        return fail(409, 'already_created', origin);
      }
      // 멤버십 상한과 표시 기본값(표시 2개 미만일 때만 1)을 단일 문장으로 원자 검증
      const joined = await db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, visible, joined_at)
         SELECT ?, ?, 'owner',
           CASE WHEN (SELECT COUNT(*) FROM group_members WHERE user_id = ? AND visible = 1) < ? THEN 1 ELSE 0 END,
           ?
         WHERE (SELECT COUNT(*) FROM group_members WHERE user_id = ?) < ?`)
        .bind(groupId, me.id, me.id, GROUP_VISIBLE_LIMIT, now, me.id, GROUP_MEMBERSHIP_LIMIT).run();
      if (!joined.meta || joined.meta.changes === 0) {
        await db.prepare('DELETE FROM groups WHERE id = ?').bind(groupId).run();
        return fail(409, 'membership_limit', origin);
      }
      return json(201, { group: await myGroup(db, groupId, me.id, env.PEPPER), inviteCode: invite.code }, origin);
    }

    if (method === 'GET' && path === '/groups') {
      return json(200, { groups: await listMyGroups(db, me.id, env.PEPPER) }, origin);
    }

    if (method === 'POST' && path === '/groups/join') {
      const body = await readJsonBody(request);
      if (!body || typeof body.code !== 'string' || body.code.length > 40) {
        return fail(400, 'invalid_input', origin);
      }
      // 그룹코드 추측 방지: 실패 누적 잠금(사용자+IP / IP 단독)을 먼저 본다.
      // 잠긴 동안의 시도는 하루 시도 상한을 소모하지 않는다.
      const joinFailKey = await hashedKey(env, 'group-join', me.id, ip);
      const joinIpFailKey = await hashedKey(env, 'group-join-ip', ip);
      if (await failureLocked(db, joinFailKey, GROUP_JOIN_FAIL_MAX, GROUP_JOIN_FAIL_WINDOW_MS) ||
          await failureLocked(db, joinIpFailKey, GROUP_JOIN_IP_FAIL_MAX, GROUP_JOIN_FAIL_WINDOW_MS)) {
        return fail429(origin, 'join_locked', GROUP_JOIN_FAIL_WINDOW_MS / 1000,
          '그룹코드 입력 실패가 반복돼 잠시 잠겼어요. 최대 15분 뒤 다시 시도해 주세요.');
      }
      const recordJoinFailure = async () => {
        await recordFailure(db, joinFailKey, GROUP_JOIN_FAIL_WINDOW_MS);
        await recordFailure(db, joinIpFailKey, GROUP_JOIN_FAIL_WINDOW_MS);
      };
      if (!(await groupAttemptAllowed(db, me.id, 'join', GROUP_JOIN_ATTEMPTS_PER_DAY))) {
        return fail429(origin, 'rate_limited', null,
          '하루 그룹 가입 시도 상한에 닿았어요. 내일 다시 시도해 주세요.');
      }
      const normalized = normalizeInviteCode(body.code);
      if (!/^[A-Z0-9]{12}$/.test(normalized)) {
        await recordJoinFailure();
        return fail(404, 'invalid_invite', origin);
      }
      const hash = await inviteCodeHash(normalized, env.PEPPER);
      const group = await db.prepare(
        'SELECT id, owner_id FROM groups WHERE invite_code_hash = ?')
        .bind(hash).first();
      if (!group) {
        await recordJoinFailure();
        return fail(404, 'invalid_invite', origin);
      }
      // 그룹코드는 고정이라 만료 검사가 없다(구 그룹의 만료 시각도 무시).
      if (await myGroupRow(db, group.id, me.id)) return fail(409, 'already_member', origin);
      // 강퇴 차단: 방장이 강퇴한 사용자는 같은 고정 코드로 재가입할 수 없다.
      const banned = await db.prepare(
        'SELECT 1 x FROM group_bans WHERE group_id = ? AND user_id = ?')
        .bind(group.id, me.id).first();
      if (banned) return fail(403, 'group_banned', origin);
      // 차단 관계는 방장 기준으로 검사(어느 방향이든)
      if (await isBlockedEither(db, me.id, group.owner_id)) return fail(403, 'blocked', origin);
      const mine = await db.prepare('SELECT COUNT(*) c FROM group_members WHERE user_id = ?')
        .bind(me.id).first();
      if (mine.c >= GROUP_MEMBERSHIP_LIMIT) return fail(409, 'membership_limit', origin);
      const members = await db.prepare('SELECT COUNT(*) c FROM group_members WHERE group_id = ?')
        .bind(group.id).first();
      if (members.c >= GROUP_CAPACITY) return fail(409, 'group_full', origin);
      // 정원/멤버십 상한/중복/초대 유효성을 단일 INSERT...SELECT로 원자 검증
      // (동시 가입이 마지막 자리를 놓고 경합해도 정원 5명을 넘지 않는다)
      const now = Date.now();
      const joined = await db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, visible, joined_at)
         SELECT ?, ?, 'member',
           CASE WHEN (SELECT COUNT(*) FROM group_members WHERE user_id = ? AND visible = 1) < ? THEN 1 ELSE 0 END,
           ?
         WHERE (SELECT COUNT(*) FROM group_members WHERE group_id = ?) < ?
           AND (SELECT COUNT(*) FROM group_members WHERE user_id = ?) < ?
           AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?)
           AND NOT EXISTS (SELECT 1 FROM group_bans WHERE group_id = ? AND user_id = ?)
           AND EXISTS (SELECT 1 FROM groups WHERE id = ? AND invite_code_hash = ?)`)
        .bind(group.id, me.id, me.id, GROUP_VISIBLE_LIMIT, now,
          group.id, GROUP_CAPACITY, me.id, GROUP_MEMBERSHIP_LIMIT,
          group.id, me.id, group.id, me.id, group.id, hash).run();
      if (!joined.meta || joined.meta.changes === 0) {
        // 경합으로 실패한 경우 사유를 다시 진단
        if (await myGroupRow(db, group.id, me.id)) return fail(409, 'already_member', origin);
        const nowBanned = await db.prepare(
          'SELECT 1 x FROM group_bans WHERE group_id = ? AND user_id = ?')
          .bind(group.id, me.id).first();
        if (nowBanned) return fail(403, 'group_banned', origin);
        const nowMembers = await db.prepare('SELECT COUNT(*) c FROM group_members WHERE group_id = ?')
          .bind(group.id).first();
        if (nowMembers.c >= GROUP_CAPACITY) return fail(409, 'group_full', origin);
        const stillValid = await db.prepare(
          'SELECT id FROM groups WHERE id = ? AND invite_code_hash = ?')
          .bind(group.id, hash).first();
        if (!stillValid) return fail(404, 'invalid_invite', origin);
        return fail(409, 'membership_limit', origin);
      }
      // 가입 성공 시 본인 실패 카운트는 지운다(IP 단독 카운트는 남긴다)
      await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(joinFailKey).run();
      return json(201, { group: await myGroup(db, group.id, me.id, env.PEPPER) }, origin);
    }

    // 그룹코드는 고정이라 재발급/폐기가 없다. 구 클라이언트에는 410으로
    // 알리되, 비멤버 404·비방장 403 숨김 규칙은 그대로 유지한다.
    const groupInviteRotate = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/invite\/rotate$/);
    if (method === 'POST' && groupInviteRotate) {
      const row = await myGroupRow(db, groupInviteRotate[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      return fail(410, 'invite_code_fixed', origin);
    }
    const groupInviteRevoke = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/invite$/);
    if (method === 'DELETE' && groupInviteRevoke) {
      const row = await myGroupRow(db, groupInviteRevoke[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      return fail(410, 'invite_code_fixed', origin);
    }

    const groupVisibility = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/visibility$/);
    if (method === 'PUT' && groupVisibility) {
      const body = await readJsonBody(request);
      if (!body || typeof body.visible !== 'boolean') return fail(400, 'invalid_input', origin);
      const row = await myGroupRow(db, groupVisibility[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (!body.visible) {
        if (row.visible !== 0) {
          await db.prepare('UPDATE group_members SET visible = 0 WHERE group_id = ? AND user_id = ?')
            .bind(row.id, me.id).run();
        }
        return json(200, { ok: true, visible: false }, origin);
      }
      if (row.visible === 1) return json(200, { ok: true, visible: true }, origin);
      // 켤 때는 표시 2개 제한을 단일 UPDATE 조건으로 원자 검증
      const res = await db.prepare(
        `UPDATE group_members SET visible = 1 WHERE group_id = ? AND user_id = ?
           AND visible = 0
           AND (SELECT COUNT(*) FROM group_members WHERE user_id = ? AND visible = 1) < ?`)
        .bind(row.id, me.id, me.id, GROUP_VISIBLE_LIMIT).run();
      if (!res.meta || res.meta.changes === 0) return fail(409, 'visible_limit', origin);
      return json(200, { ok: true, visible: true }, origin);
    }

    const groupLeave = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/leave$/);
    if (method === 'POST' && groupLeave) {
      const row = await myGroupRow(db, groupLeave[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id === me.id) {
        const result = await succeedOrDeleteGroup(db, row.id, me.id);
        if (!result.deleted) {
          await db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')
            .bind(row.id, me.id).run();
        }
        return json(200, { ok: true, deleted: result.deleted, newOwnerId: result.newOwnerId }, origin);
      }
      await db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')
        .bind(row.id, me.id).run();
      return json(200, { ok: true, deleted: false, newOwnerId: null }, origin);
    }

    const groupKick = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/members\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'DELETE' && groupKick) {
      const row = await myGroupRow(db, groupKick[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      if (groupKick[2] === me.id) return fail(400, 'self', origin);
      const member = await db.prepare(
        "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ? AND role <> 'owner'")
        .bind(row.id, groupKick[2]).first();
      if (!member) return fail(404, 'not_found', origin);
      // 강퇴와 동시에 재가입 차단을 등록한다(고정 코드 재사용 방지).
      // 차단 해제는 방장 전용 DELETE /groups/:id/bans/:userId.
      await db.prepare(
        `INSERT INTO group_bans (group_id, user_id, banned_by, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(group_id, user_id) DO UPDATE SET banned_by = excluded.banned_by,
           created_at = excluded.created_at`)
        .bind(row.id, groupKick[2], me.id, Date.now()).run();
      await db.prepare(
        "DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND role <> 'owner'")
        .bind(row.id, groupKick[2]).run();
      return json(200, { ok: true, banned: true }, origin);
    }

    // 강퇴 차단 목록/해제: 방장만. 비멤버 404, 멤버 비방장 403.
    const groupBans = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/bans$/);
    if (method === 'GET' && groupBans) {
      const row = await myGroupRow(db, groupBans[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      const rows = (await db.prepare(
        `SELECT b.user_id, u.display_name, b.banned_by, b.created_at
         FROM group_bans b JOIN users u ON u.id = b.user_id
         WHERE b.group_id = ? ORDER BY b.created_at ASC`).bind(row.id).all()).results;
      return json(200, {
        bans: rows.map((r) => ({
          userId: r.user_id, name: r.display_name,
          bannedBy: r.banned_by ?? null, createdAt: r.created_at,
        })),
      }, origin);
    }
    const groupUnban = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/bans\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'DELETE' && groupUnban) {
      const row = await myGroupRow(db, groupUnban[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      const res = await db.prepare(
        'DELETE FROM group_bans WHERE group_id = ? AND user_id = ?')
        .bind(row.id, groupUnban[2]).run();
      if (!res.meta || res.meta.changes === 0) return fail(404, 'not_found', origin);
      return json(200, { ok: true, unbanned: true }, origin);
    }

    const groupEvents = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})\/events$/);
    if (method === 'POST' && groupEvents) {
      const row = await myGroupRow(db, groupEvents[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      const body = await readJsonBody(request);
      if (!body || !['ball', 'grow', 'chat', 'file'].includes(body.type)) return fail(400, 'invalid_input', origin);
      let text = null;
      if (body.type === 'chat') {
        if (typeof body.body !== 'string' || body.body.trim().length === 0 || body.body.length > 500) {
          return fail(400, 'invalid_input', origin);
        }
        text = body.body;
      }
      if (body.type === 'file' && body.body !== undefined && body.body !== null) {
        if (typeof body.body !== 'string' || body.body.length > 500) {
          return fail(400, 'invalid_input', origin);
        }
        text = body.body.trim() === '' ? null : body.body;
      }
      const parsedEventKey = parseClientRequestId(body.clientRequestId);
      if (!parsedEventKey.ok) return fail(400, 'invalid_input', origin);
      const eventRequestId = parsedEventKey.id;
      if (eventRequestId) {
        const existing = await existingEventRequest(db, me.id, eventRequestId);
        if (existing.length > 0) {
          const attachmentId = body.type === 'file' ? (body.attachmentId ?? null) : null;
          if (!eventRequestMatches(existing,
              { type: body.type, text, attachmentId, groupId: row.id })) {
            return fail(409, 'client_request_id_conflict', origin);
          }
          return json(200, {
            ok: true, delivered: existing.length,
            attachmentId: existing[0].attachment_id ?? null, deduplicated: true,
          }, origin);
        }
      }
      let attachmentId = null;
      if (body.type === 'file') {
        const att = await myAttachment(db, body.attachmentId, me.id);
        if (!att) return fail(404, 'attachment_not_found', origin);
        // 업로드 때 확정한 그룹과 일치해야 한다(개인 첨부는 직접 이벤트로만)
        if (att.group_id !== row.id || att.recipient_id) {
          return fail(403, 'attachment_target_mismatch', origin);
        }
        attachmentId = att.id;
      }
      // 채팅 도배 방지(속도/중복, 인메모리) + 행 기준 제한은 직접과 공유.
      if (body.type === 'chat') {
        const limited = chatRateCheck(me.id, 'group:' + row.id, text, Date.now(), false);
        if (limited) {
          return fail429(origin, limited.code, limited.retryAfterSeconds, limited.message);
        }
      }
      const recent = await db.prepare(
        `SELECT COUNT(*) c, MIN(created_at) oldest FROM events
         WHERE from_id = ? AND created_at >= ?`)
        .bind(me.id, Date.now() - 60_000).first();
      if (recent.c >= CONFIG.eventRowsPerMinuteMax) {
        const retry = recent.oldest
          ? (60_000 - (Date.now() - recent.oldest)) / 1000 : 60;
        return fail429(origin, 'rate_limited', retry,
          '메시지를 너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.');
      }
      if (body.type === 'chat') chatRateCheck(me.id, 'group:' + row.id, text);
      // 다른 멤버 전원에게 fan-out(차단 관계인 멤버는 제외), 단일 문장으로 스냅샷 일관성 유지
      let res;
      try {
        res = await db.prepare(
          `INSERT INTO events (from_id, to_id, type, body, group_id, attachment_id, client_request_id, created_at)
           SELECT ?, gm.user_id, ?, ?, ?, ?, ?, ?
           FROM group_members gm
           WHERE gm.group_id = ? AND gm.user_id <> ?
             AND NOT EXISTS (SELECT 1 FROM blocks b
               WHERE (b.blocker_id = ? AND b.blocked_id = gm.user_id)
                  OR (b.blocker_id = gm.user_id AND b.blocked_id = ?))`)
          .bind(me.id, body.type, text, row.id, attachmentId, eventRequestId,
            Date.now(), row.id, me.id, me.id, me.id).run();
      } catch (e) {
        const existing = await existingEventRequest(db, me.id, eventRequestId);
        if (existing.length > 0 && eventRequestMatches(existing,
            { type: body.type, text, attachmentId, groupId: row.id })) {
          return json(200, {
            ok: true, delivered: existing.length, attachmentId, deduplicated: true,
          }, origin);
        }
        throw e;
      }
      return json(201, { ok: true, delivered: res.meta?.changes ?? 0, attachmentId }, origin);
    }

    const groupOne = path.match(/^\/groups\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'PATCH' && groupOne) {
      const body = await readJsonBody(request);
      if (!body || !validGroupName(body.name)) return fail(400, 'invalid_input', origin);
      const row = await myGroupRow(db, groupOne[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      if (cleanGroupName(body.name) !== row.name) {
        await db.prepare('UPDATE groups SET name = ?, updated_at = ? WHERE id = ?')
          .bind(cleanGroupName(body.name), Date.now(), row.id).run();
      }
      return json(200, { group: await myGroup(db, row.id, me.id, env.PEPPER) }, origin);
    }
    if (method === 'DELETE' && groupOne) {
      const row = await myGroupRow(db, groupOne[1], me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) return fail(403, 'forbidden', origin);
      await deleteGroup(db, row.id);
      return json(200, { ok: true, deleted: true }, origin);
    }

    // ---------- 자체 캐릭터 공유 ----------
    // 개인 사용(내 복사본/적용)은 제한·심사 없음. 공유판 등록만 심사 대상이라
    // 등록 직후 status='pending_review'로 비노출 상태이고, 관리자 승인 뒤에야
    // 목록/랭킹/즐겨찾기/적용 대상이 된다. 기준은 CHARACTER_MODERATION.md.
    if (method === 'POST' && path === '/shared-characters') {
      const body = await readJsonBody(request);
      const character = parseCustomCharacter(body, { forSharing: true });
      if (!character) return fail(400, 'invalid_input', origin);
      const paletteJson = JSON.stringify(character.palette);
      // 같은 캐릭터 재등록(중복 클릭 포함)은 기존 행 반환. 거절된 동일 그림도
      // 그대로는 다시 올릴 수 없고 수정해야 한다.
      const duplicate = await db.prepare(
        `SELECT id FROM shared_characters WHERE owner_id = ? AND name = ? AND size = ?
           AND palette = ? AND pixels = ? AND status <> 'deleted' LIMIT 1`)
        .bind(me.id, character.name, character.size, paletteJson, character.pixels).first();
      if (duplicate) {
        const row = await sharedCharacterRow(db, duplicate.id, me.id);
        return json(200, { character: shapeSharedCharacter(row, me.id), duplicate: true }, origin);
      }
      const now = Date.now();
      const daily = await db.prepare(
        'SELECT COUNT(*) c FROM shared_characters WHERE owner_id = ? AND created_at >= ?')
        .bind(me.id, now - 86400_000).first();
      if (daily.c >= SHARED_CHARACTER_DAILY_LIMIT) {
        return fail429(origin, 'daily_character_limit', null,
          '하루 공유 캐릭터 등록 상한에 닿았어요. 내일 다시 시도해 주세요.');
      }
      const total = await db.prepare(
        `SELECT COUNT(*) c FROM shared_characters WHERE owner_id = ? AND status <> 'deleted'`)
        .bind(me.id).first();
      if (total.c >= SHARED_CHARACTER_TOTAL_LIMIT) return fail(409, 'character_limit', origin);
      // 규칙 기반 사전 심사: 이름 금칙(위 검증) + 과거 거절된 동일 그림 플래그.
      // AI 사전 심사는 플래그만 남기고 승인/거절은 관리자가 한다.
      let ai = await aiPrescreenCharacter(env, character);
      if (ai.verdict !== 'flagged') {
        const previouslyRejected = await db.prepare(
          `SELECT id FROM shared_characters WHERE status = 'rejected' AND size = ?
             AND palette = ? AND pixels = ? LIMIT 1`)
          .bind(character.size, paletteJson, character.pixels).first();
        if (previouslyRejected) {
          ai = { verdict: 'flagged', reason: 'previously_rejected_same_pixels' };
        }
      }
      const id = crypto.randomUUID();
      await db.prepare(
        `INSERT INTO shared_characters
           (id, owner_id, name, size, palette, pixels, status, ai_verdict, ai_reason,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?)`)
        .bind(id, me.id, character.name, character.size, paletteJson, character.pixels,
          ai.verdict, ai.reason, now, now).run();
      const row = await sharedCharacterRow(db, id, me.id);
      return json(201, { character: shapeSharedCharacter(row, me.id) }, origin);
    }
    if (method === 'GET' && path === '/shared-characters') {
      const sort = url.searchParams.get('sort') ?? 'latest';
      if (!['latest', 'likes'].includes(sort)) return fail(400, 'invalid_input', origin);
      const paging = parseListPaging(url);
      if (!paging) return fail(400, 'invalid_input', origin);
      const totalRow = await db.prepare(
        `SELECT COUNT(*) c FROM shared_characters sc JOIN users u ON u.id = sc.owner_id
         WHERE ${SHARED_CHARACTER_PUBLIC_WHERE}`)
        .bind(me.id, me.id).first();
      // 랭킹 1~10위: 정렬과 무관하게 좋아요순 상위 10개.
      // 동점은 공유 수 많은 순, 그것도 같으면 먼저 기록에 도달한 순
      // (SHARED_CHARACTER_RANK_ORDER). 목록(characters)의 rank 배지는
      // 기존처럼 1·2·3위만 붙인다.
      const rankingRows = (await db.prepare(
        `${SHARED_CHARACTER_SELECT} WHERE ${SHARED_CHARACTER_PUBLIC_WHERE}
         ORDER BY ${SHARED_CHARACTER_RANK_ORDER} LIMIT 10`)
        .bind(me.id, me.id, me.id, me.id).all()).results;
      const rankById = new Map(rankingRows.slice(0, 3).map((r, i) => [r.id, i + 1]));
      const order = sort === 'likes'
        ? SHARED_CHARACTER_RANK_ORDER
        : 'sc.created_at DESC, sc.rowid DESC';
      const rows = (await db.prepare(
        `${SHARED_CHARACTER_SELECT} WHERE ${SHARED_CHARACTER_PUBLIC_WHERE}
         ORDER BY ${order} LIMIT ? OFFSET ?`)
        .bind(me.id, me.id, me.id, me.id, paging.limit, paging.offset).all()).results;
      const nextOffset = paging.offset + rows.length < totalRow.c
        ? paging.offset + rows.length : null;
      return json(200, {
        characters: rows.map((r) => shapeSharedCharacter(r, me.id, rankById.get(r.id) ?? null)),
        ranking: rankingRows.map((r, i) => shapeSharedCharacter(r, me.id, i + 1)),
        sort, total: totalRow.c, limit: paging.limit, offset: paging.offset, nextOffset,
      }, origin);
    }
    if (method === 'GET' && path === '/me/shared-characters') {
      // 내가 등록한 공유 캐릭터(심사 대기/거절/숨김 포함, 삭제 제외)
      const rows = (await db.prepare(
        `${SHARED_CHARACTER_SELECT} WHERE sc.owner_id = ? AND sc.status <> 'deleted'
         ORDER BY sc.created_at DESC, sc.rowid DESC LIMIT 100`)
        .bind(me.id, me.id, me.id).all()).results;
      return json(200, {
        characters: rows.map((r) => shapeSharedCharacter(r, me.id)),
      }, origin);
    }
    if (method === 'GET' && path === '/me/favorite-characters') {
      const paging = parseListPaging(url);
      if (!paging) return fail(400, 'invalid_input', origin);
      const totalRow = await db.prepare(
        `SELECT COUNT(*) c FROM shared_characters sc JOIN users u ON u.id = sc.owner_id
         JOIN shared_character_favorites fav ON fav.character_id = sc.id AND fav.user_id = ?
         WHERE ${SHARED_CHARACTER_PUBLIC_WHERE}`)
        .bind(me.id, me.id, me.id).first();
      const rows = (await db.prepare(
        `${SHARED_CHARACTER_SELECT}
         JOIN shared_character_favorites fav ON fav.character_id = sc.id AND fav.user_id = ?
         WHERE ${SHARED_CHARACTER_PUBLIC_WHERE}
         ORDER BY fav.created_at DESC, fav.rowid DESC LIMIT ? OFFSET ?`)
        .bind(me.id, me.id, me.id, me.id, me.id, paging.limit, paging.offset).all()).results;
      const nextOffset = paging.offset + rows.length < totalRow.c
        ? paging.offset + rows.length : null;
      return json(200, {
        characters: rows.map((r) => shapeSharedCharacter(r, me.id)),
        total: totalRow.c, limit: paging.limit, offset: paging.offset, nextOffset,
      }, origin);
    }
    const sharedOne = path.match(/^\/shared-characters\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'GET' && sharedOne) {
      const row = await sharedCharacterRow(db, sharedOne[1], me.id);
      if (!row || row.status === 'deleted') return fail(404, 'not_found', origin);
      if (row.owner_id !== me.id) {
        // 본인이 아니면 공개(승인) 상태만 조회 가능. 심사 대기/거절/숨김은 존재를 숨긴다.
        const publicRow = await publicSharedCharacterRow(db, sharedOne[1], me.id);
        if (!publicRow) return fail(404, 'not_found', origin);
        return json(200, { character: shapeSharedCharacter(publicRow, me.id) }, origin);
      }
      return json(200, { character: shapeSharedCharacter(row, me.id) }, origin);
    }
    if (method === 'DELETE' && sharedOne) {
      const row = await sharedCharacterRow(db, sharedOne[1], me.id);
      if (!row || row.owner_id !== me.id || row.status === 'deleted') {
        return fail(404, 'not_found', origin);
      }
      await db.prepare(
        "UPDATE shared_characters SET status = 'deleted', updated_at = ? WHERE id = ?")
        .bind(Date.now(), row.id).run();
      await clearAppliedSharedCharacter(db, row.id);
      return json(200, { ok: true, deleted: true }, origin);
    }
    const sharedAction = path.match(
      /^\/shared-characters\/([A-Za-z0-9-]{8,64})\/(like|favorite|report)$/);
    if (method === 'POST' && sharedAction) {
      const [, characterId, action] = sharedAction;
      const row = await publicSharedCharacterRow(db, characterId, me.id);
      if (!row) return fail(404, 'not_found', origin);
      if (action === 'like') {
        // 본인 좋아요는 랭킹 조작이라 막는다(기존 행도 위 SELECT에서 제외).
        if (row.owner_id === me.id) return fail(400, 'self', origin);
        const removed = await db.prepare(
          'DELETE FROM shared_character_likes WHERE character_id = ? AND user_id = ?')
          .bind(characterId, me.id).run();
        let liked = false;
        if (!removed.meta || removed.meta.changes === 0) {
          const todayLikes = await db.prepare(
            `SELECT COUNT(*) c FROM shared_character_likes
             WHERE user_id = ? AND created_at >= ?`)
            .bind(me.id, Date.now() - 86400_000).first();
          if (todayLikes.c >= CHARACTER_LIKES_PER_DAY_MAX) {
            return fail429(origin, 'rate_limited', null,
              '하루 좋아요 상한에 닿았어요. 내일 다시 눌러 주세요.');
          }
          await db.prepare(
            `INSERT INTO shared_character_likes (character_id, user_id, created_at)
             VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
            .bind(characterId, me.id, Date.now()).run();
          liked = true;
        }
        const count = await db.prepare(
          'SELECT COUNT(*) c FROM shared_character_likes WHERE character_id = ?')
          .bind(characterId).first();
        return json(200, { ok: true, liked, likeCount: count.c }, origin);
      }
      if (action === 'favorite') {
        const removed = await db.prepare(
          'DELETE FROM shared_character_favorites WHERE character_id = ? AND user_id = ?')
          .bind(characterId, me.id).run();
        let favorited = false;
        if (!removed.meta || removed.meta.changes === 0) {
          const mine = await db.prepare(
            'SELECT COUNT(*) c FROM shared_character_favorites WHERE user_id = ?')
            .bind(me.id).first();
          if (mine.c >= CHARACTER_FAVORITE_LIMIT) return fail(409, 'favorite_limit', origin);
          await db.prepare(
            `INSERT INTO shared_character_favorites (character_id, user_id, created_at)
             VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
            .bind(characterId, me.id, Date.now()).run();
          favorited = true;
        }
        const count = await db.prepare(
          'SELECT COUNT(*) c FROM shared_character_favorites WHERE character_id = ?')
          .bind(characterId).first();
        return json(200, { ok: true, favorited, favoriteCount: count.c }, origin);
      }
      // 신고: 본인 캐릭터는 신고 불가(삭제/수정으로 해결)
      if (row.owner_id === me.id) return fail(400, 'self', origin);
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object' ||
          (body.reason !== undefined && body.reason !== null &&
            (typeof body.reason !== 'string' || body.reason.length > 200 ||
              FORBIDDEN_TEXT_RE.test(body.reason)))) {
        return fail(400, 'invalid_input', origin);
      }
      const existing = await db.prepare(
        `SELECT id FROM shared_character_reports
         WHERE character_id = ? AND reporter_id = ? AND status = 'open'`)
        .bind(characterId, me.id).first();
      if (existing) return json(200, { ok: true, alreadyReported: true, hidden: false }, origin);
      const todayReports = await db.prepare(
        `SELECT COUNT(*) c FROM shared_character_reports
         WHERE reporter_id = ? AND created_at >= ?`)
        .bind(me.id, Date.now() - 86400_000).first();
      if (todayReports.c >= CHARACTER_REPORTS_PER_DAY_MAX) {
        return fail429(origin, 'rate_limited', null,
          '하루 신고 상한에 닿았어요. 내일 다시 신고해 주세요.');
      }
      await db.prepare(
        `INSERT INTO shared_character_reports (character_id, reporter_id, reason, created_at)
         VALUES (?, ?, ?, ?)`)
        .bind(characterId, me.id,
          typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null,
          Date.now()).run();
      // 자동 숨김은 가입 후 일정 시간이 지난 신고자만 센다. 갓 만든
      // 다계정 5개로 남의 캐릭터를 숨기는 담합을 막기 위해서다.
      // 신규 계정 신고도 기록되어 관리자 큐(open_report_count)에 보인다.
      const open = await db.prepare(
        `SELECT COUNT(DISTINCT r.reporter_id) c
         FROM shared_character_reports r JOIN users ru ON ru.id = r.reporter_id
         WHERE r.character_id = ? AND r.status = 'open'
           AND ru.created_at <= ?`)
        .bind(characterId,
          Date.now() - CHARACTER_REPORT_AUTO_HIDE_MIN_ACCOUNT_AGE_MS).first();
      let hidden = false;
      if (open.c >= CHARACTER_REPORT_AUTO_HIDE) {
        const res = await db.prepare(
          `UPDATE shared_characters
           SET status = 'hidden', moderation_note = ?, updated_at = ?
           WHERE id = ? AND status = 'visible'`)
          .bind('신고가 누적되어 자동으로 숨김 처리됐어요. 관리자 확인 후 다시 공개될 수 있어요.',
            Date.now(), characterId).run();
        hidden = !!res.meta && res.meta.changes > 0;
      }
      return json(201, { ok: true, hidden }, origin);
    }

    // ---------- 내 커스텀 캐릭터(복사본) ----------
    // 즐겨찾기/공유 캐릭터를 수정한 결과는 본인 복사본으로만 저장된다.
    // 원본과 다른 사용자의 적용 상태에는 영향을 주지 않는다. 심사 없음.
    if (method === 'POST' && path === '/me/custom-characters') {
      const body = await readJsonBody(request);
      const character = parseCustomCharacter(body);
      if (!character) return fail(400, 'invalid_input', origin);
      let sourceId = null;
      let sourceOwnerId = null;
      if (body.sourceSharedCharacterId !== undefined && body.sourceSharedCharacterId !== null) {
        if (typeof body.sourceSharedCharacterId !== 'string' ||
            body.sourceSharedCharacterId.length > 64) {
          return fail(400, 'invalid_input', origin);
        }
        sourceId = body.sourceSharedCharacterId;
        const source = await sharedCharacterRow(db, sourceId, me.id);
        const usable = source && source.status !== 'deleted' &&
          (source.owner_id === me.id ||
            (await publicSharedCharacterRow(db, sourceId, me.id)) !== null);
        if (!usable) return fail(404, 'source_not_found', origin);
        sourceOwnerId = source.owner_id;
      }
      const apply = body.apply === true;
      const paletteJson = JSON.stringify(character.palette);
      const duplicate = await db.prepare(
        `SELECT * FROM my_custom_characters WHERE owner_id = ? AND name = ? AND size = ?
           AND palette = ? AND pixels = ?
           AND COALESCE(source_shared_character_id, '') = COALESCE(?, '') LIMIT 1`)
        .bind(me.id, character.name, character.size, paletteJson, character.pixels, sourceId)
        .first();
      if (duplicate) {
        // 이미 가져간 복사본이어도 공유 수 기록은 PK로 1회만 남는다.
        await recordSharedCharacterShare(db, sourceId, sourceOwnerId, me.id);
        if (apply) {
          await db.prepare(
            `UPDATE users SET custom_character_source = 'mine', custom_character_id = ?
             WHERE id = ?`).bind(duplicate.id, me.id).run();
        }
        return json(200, {
          character: shapeMyCharacter(duplicate, apply ? duplicate.id : null),
          applied: apply, duplicate: true,
        }, origin);
      }
      const total = await db.prepare(
        'SELECT COUNT(*) c FROM my_custom_characters WHERE owner_id = ?')
        .bind(me.id).first();
      if (total.c >= MY_CUSTOM_CHARACTER_LIMIT) return fail(409, 'character_limit', origin);
      const now = Date.now();
      const id = crypto.randomUUID();
      await db.prepare(
        `INSERT INTO my_custom_characters
           (id, owner_id, source_shared_character_id, name, size, palette, pixels,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, me.id, sourceId, character.name, character.size, paletteJson,
          character.pixels, now, now).run();
      // 공유 캐릭터를 복사본으로 가져가면 공유 수로 센다(본인 제외·1회).
      await recordSharedCharacterShare(db, sourceId, sourceOwnerId, me.id);
      if (apply) {
        await db.prepare(
          `UPDATE users SET custom_character_source = 'mine', custom_character_id = ?
           WHERE id = ?`).bind(id, me.id).run();
      }
      const row = await db.prepare('SELECT * FROM my_custom_characters WHERE id = ?')
        .bind(id).first();
      return json(201, {
        character: shapeMyCharacter(row, apply ? id : null), applied: apply,
      }, origin);
    }
    if (method === 'GET' && path === '/me/custom-characters') {
      const appliedId = me.custom_character_source === 'mine' ? me.custom_character_id : null;
      const rows = (await db.prepare(
        `SELECT * FROM my_custom_characters WHERE owner_id = ?
         ORDER BY updated_at DESC, rowid DESC LIMIT 100`)
        .bind(me.id).all()).results;
      return json(200, {
        characters: rows.map((r) => shapeMyCharacter(r, appliedId)),
      }, origin);
    }
    const myCharacterOne = path.match(/^\/me\/custom-characters\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'PUT' && myCharacterOne) {
      const body = await readJsonBody(request);
      const character = parseCustomCharacter(body);
      if (!character) return fail(400, 'invalid_input', origin);
      const row = await db.prepare(
        'SELECT * FROM my_custom_characters WHERE id = ? AND owner_id = ?')
        .bind(myCharacterOne[1], me.id).first();
      if (!row) return fail(404, 'not_found', origin);
      // 출처(source)는 바꾸지 않는다. 적용 중이면 그룹에도 수정본이 바로 반영된다.
      await db.prepare(
        `UPDATE my_custom_characters SET name = ?, size = ?, palette = ?, pixels = ?,
           updated_at = ? WHERE id = ?`)
        .bind(character.name, character.size, JSON.stringify(character.palette),
          character.pixels, Date.now(), row.id).run();
      const updated = await db.prepare('SELECT * FROM my_custom_characters WHERE id = ?')
        .bind(row.id).first();
      const appliedId = me.custom_character_source === 'mine' ? me.custom_character_id : null;
      return json(200, { character: shapeMyCharacter(updated, appliedId) }, origin);
    }
    if (method === 'DELETE' && myCharacterOne) {
      const row = await db.prepare(
        'SELECT id FROM my_custom_characters WHERE id = ? AND owner_id = ?')
        .bind(myCharacterOne[1], me.id).first();
      if (!row) return fail(404, 'not_found', origin);
      await db.prepare('DELETE FROM my_custom_characters WHERE id = ?').bind(row.id).run();
      await db.prepare(
        `UPDATE users SET custom_character_source = NULL, custom_character_id = NULL
         WHERE id = ? AND custom_character_source = 'mine' AND custom_character_id = ?`)
        .bind(me.id, row.id).run();
      return json(200, { ok: true, deleted: true }, origin);
    }

    // ---------- 차단 ----------
    if (method === 'POST' && path === '/blocks') {
      const body = await readJsonBody(request);
      if (!body || typeof body.targetId !== 'string') return fail(400, 'invalid_input', origin);
      if (body.targetId === me.id) return fail(400, 'self', origin);
      const target = await db.prepare('SELECT id FROM users WHERE id = ?').bind(body.targetId).first();
      if (!target) return fail(404, 'not_found', origin);
      await db.prepare(
        'INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .bind(me.id, body.targetId, Date.now()).run();
      // 차단하면 친구 관계와 공유 동의도 함께 끊는다
      await db.prepare(
        'DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)')
        .bind(me.id, body.targetId, body.targetId, me.id).run();
      await db.prepare(
        'DELETE FROM share_grants WHERE (owner_id = ? AND viewer_id = ?) OR (owner_id = ? AND viewer_id = ?)')
        .bind(me.id, body.targetId, body.targetId, me.id).run();
      return json(201, { ok: true }, origin);
    }
    const unblock = path.match(/^\/blocks\/([A-Za-z0-9-]{8,64})$/);
    if (method === 'DELETE' && unblock) {
      await db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
        .bind(me.id, unblock[1]).run();
      return json(200, { ok: true }, origin);
    }
    if (method === 'GET' && path === '/blocks') {
      const rows = await db.prepare(
        `SELECT b.blocked_id AS id, u.display_name FROM blocks b JOIN users u ON u.id = b.blocked_id
         WHERE b.blocker_id = ?`).bind(me.id).all();
      return json(200, { blocks: rows.results }, origin);
    }

    // ---------- 기록 백업/복원 (기기 변경 대비, 본인만, 암호문 저장) ----------
    if (method === 'PUT' && path === '/me/backup') {
      const body = await readJsonBody(request);
      if (!body || typeof body.data !== 'string' || body.data.length > 200_000) {
        return fail(400, 'invalid_input', origin);
      }
      await db.prepare(
        'INSERT INTO backups (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        .bind(me.id, await encryptBackup(env, me.id, body.data), Date.now()).run();
      return json(200, { ok: true }, origin);
    }
    if (method === 'GET' && path === '/me/backup') {
      const row = await db.prepare('SELECT data, updated_at FROM backups WHERE user_id = ?')
        .bind(me.id).first();
      if (!row) return json(200, { data: null }, origin);
      const plain = await decryptBackup(env, me.id, row.data);
      if (plain !== null) {
        return json(200, { data: plain, updatedAt: row.updated_at }, origin);
      }
      if (row.data.startsWith(BACKUP_CIPHER_PREFIX)) {
        // 암호문인데 복호화 실패 = 키가 바뀐 경우. 평문인 척 돌려주지 않는다.
        return fail(500, 'backup_unreadable', origin);
      }
      // 구버전 평문 행: 돌려주면서 암호문으로 지연 마이그레이션한다.
      // 마이그레이션 쓰기가 실패해도 복원 자체는 막지 않는다(다음 조회 재시도).
      try {
        await db.prepare('UPDATE backups SET data = ? WHERE user_id = ?')
          .bind(await encryptBackup(env, me.id, row.data), me.id).run();
      } catch { /* 다음 조회에서 재시도 */ }
      return json(200, { data: row.data, updatedAt: row.updated_at }, origin);
    }
    if (method === 'DELETE' && path === '/me/backup') {
      await db.prepare('DELETE FROM backups WHERE user_id = ?').bind(me.id).run();
      return json(200, { ok: true }, origin);
    }

    // ---------- 오류 수집 (코드만, 개인정보 없음, 통계 동의자) ----------
    if (method === 'POST' && path === '/errors') {
      // 동의 여부는 authUser가 이미 읽어 왔으므로 재조회(D1 읽기)를 생략한다.
      if (me.stats_consent !== 1) return fail(403, 'consent_required', origin);
      const body = await readJsonBody(request);
      if (!body || typeof body.code !== 'string' || !/^[a-z0-9_.-]{1,60}$/i.test(body.code)) {
        return fail(400, 'invalid_input', origin);
      }
      const today = new Date().toISOString().slice(0, 10);
      await db.prepare(
        'INSERT INTO error_daily (date, code, total) VALUES (?, ?, 1) ON CONFLICT(date, code) DO UPDATE SET total = total + 1')
        .bind(today, body.code.toLowerCase()).run();
      return json(200, { ok: true }, origin);
    }

    // ---------- 신고 ----------
    if (method === 'POST' && path === '/reports') {
      const body = await readJsonBody(request);
      if (!body || typeof body.targetId !== 'string' ||
          typeof body.reason !== 'string' || body.reason.trim().length === 0 || body.reason.length > 500) {
        return fail(400, 'invalid_input', origin);
      }
      if (body.targetId === me.id) return fail(400, 'self', origin);
      const target = await db.prepare('SELECT id FROM users WHERE id = ?').bind(body.targetId).first();
      if (!target) return fail(404, 'not_found', origin);
      // 같은 사람이 같은 대상을 반복 신고해 테이블을 채우지 못하게
      // 24시간 안 중복 신고는 기존 신고로 합친다.
      const dup = await db.prepare(
        'SELECT id FROM reports WHERE reporter_id = ? AND target_id = ? AND created_at >= ? LIMIT 1')
        .bind(me.id, body.targetId, Date.now() - 24 * 3600_000).first();
      if (dup) return json(200, { ok: true, duplicate: true }, origin);
      await db.prepare('INSERT INTO reports (reporter_id, target_id, reason, created_at) VALUES (?, ?, ?, ?)')
        .bind(me.id, body.targetId, body.reason.trim(), Date.now()).run();
      return json(201, { ok: true }, origin);
    }

    // ---------- 통계 동의 ----------
    if (method === 'PUT' && path === '/me/stats-consent') {
      const body = await readJsonBody(request);
      if (!body || typeof body.enabled !== 'boolean') return fail(400, 'invalid_input', origin);
      const mode = ['reduce', 'quit', 'messenger'].includes(body.mode) ? body.mode : null;
      const nextMode = body.enabled ? mode : null;
      if ((me.stats_consent === 1) !== body.enabled || (me.mode ?? null) !== nextMode) {
        await db.prepare('UPDATE users SET stats_consent = ?, mode = ? WHERE id = ?')
          .bind(body.enabled ? 1 : 0, nextMode, me.id).run();
      }
      return json(200, { ok: true, enabled: body.enabled }, origin);
    }


    // ---------- 익명 통계 수집 (동의자만, 일별 합계) ----------
    if (method === 'POST' && path === '/analytics') {
      // 동의 여부는 authUser가 이미 읽어 왔으므로 재조회(D1 읽기)를 생략한다.
      if (me.stats_consent !== 1) return fail(403, 'consent_required', origin);
      const body = await readJsonBody(request);
      const allowed = ['plus_record', 'ball_throw', 'grow', 'chat_send', 'settings_open',
        'session_minutes', 'error', 'onboarding_done', 'friend_added', 'pace_on', 'pace_off'];
      if (!body || !Array.isArray(body.events) || body.events.length > 20) return fail(400, 'invalid_input', origin);
      const today = new Date().toISOString().slice(0, 10);
      const seenNames = new Set();
      for (const e of body.events) {
        // 같은 이름 반복으로 합계를 부풀리지 못하게 요청당 이름별 1건만.
        if (!e || !allowed.includes(e.name) || seenNames.has(e.name) ||
            !Number.isInteger(e.count) || e.count < 1 || e.count > 1000) {
          return fail(400, 'invalid_input', origin);
        }
        seenNames.add(e.name);
        await db.prepare(
          'INSERT INTO feature_daily (date, name, total) VALUES (?, ?, ?) ON CONFLICT(date, name) DO UPDATE SET total = total + excluded.total')
          .bind(today, e.name, e.count).run();
      }
      return json(200, { ok: true }, origin);
    }

    // ---------- 어드민 (ADMIN_USER_IDS 시크릿에 든 계정만) ----------
    if (path.startsWith('/admin/')) {
      const adminIds = (env.ADMIN_USER_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!adminIds.includes(me.id)) return fail(403, 'forbidden', origin);
      // 감사 로그는 작업 전에 기록한다(작업 도중 실패해도 시도 기록이 남음).
      const audit = async (action, targetId, detail) => {
        await db.prepare('INSERT INTO audit_log (admin_id, action, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(me.id, action, targetId ?? null, detail ?? null, Date.now()).run();
      };
      // 민감 작업(모든 관리자 변경) 재인증: 마지막 인증 후 15분 안이거나,
      // 요청 본문 password가 맞거나, POST /admin/reauth로 갱신한 경우만.
      // 소셜 전용 계정은 비밀번호가 없어 재로그인(새 세션)이 재인증이다.
      const adminBody = method === 'GET' ? null : await readJsonBody(request);
      const authAt = me.auth_at ?? me.session_created_at ?? 0;
      const recentlyAuthed = () => Date.now() - (me.auth_at ?? authAt) <= CONFIG.adminReauthWindowMs;
      const tryPasswordReauth = async (password) => {
        if (typeof password !== 'string' || !password) return false;
        const row = await db.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(me.id).first();
        if (!row?.pw_hash || !(await verifyPassword(password, env.PEPPER, row.pw_hash))) return false;
        me.auth_at = Date.now();
        await db.prepare('UPDATE sessions SET auth_at = ? WHERE token_hash = ?')
          .bind(me.auth_at, me.session_token_hash).run();
        return true;
      };
      if (method === 'POST' && path === '/admin/reauth') {
        if (recentlyAuthed()) return json(200, { ok: true, authAt: me.auth_at ?? authAt }, origin);
        if (await tryPasswordReauth(adminBody?.password)) {
          return json(200, { ok: true, authAt: me.auth_at }, origin);
        }
        const row = await db.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(me.id).first();
        return json(403, {
          error: row?.pw_hash ? 'reauth_failed' : 'reauth_requires_relogin',
          message: row?.pw_hash
            ? '비밀번호가 맞지 않아요.'
            : '소셜 로그인 계정은 다시 로그인한 뒤 관리자 작업을 해 주세요.',
        }, origin);
      }
      if (method !== 'GET' && !recentlyAuthed() &&
          !(await tryPasswordReauth(adminBody?.password))) {
        return json(403, {
          error: 'reauth_required',
          message: '관리자 작업을 하려면 다시 인증해 주세요.',
          reauth: { method: 'POST', path: '/admin/reauth' },
        }, origin);
      }
      // ---- 관리자 공통 헬퍼 ----
      // 운영 카운트/메타데이터만 다룬다: 채팅 본문·감연 개수는 어떤
      // 관리자 응답에도 넣지 않는다(그룹 이벤트는 개수/시각만).
      const oneCount = async (sql, ...binds) =>
        (await db.prepare(sql).bind(...binds).first())?.c ?? 0;
      const likePattern = (raw) => {
        const q = typeof raw === 'string' ? raw.trim().slice(0, 100) : '';
        return q ? `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%` : null;
      };
      // 변경 사유(선택): 문자열 500자 이하만. 없으면 null.
      const parseAdminReason = (body) => {
        const v = body?.reason;
        if (v === undefined || v === null || v === '') return { ok: true, reason: null };
        if (typeof v !== 'string' || v.length > 500) return { ok: false, reason: null };
        return { ok: true, reason: v.trim() || null };
      };
      const todayUtc = new Date().toISOString().slice(0, 10);
      const todayStartUtc = Date.parse(`${todayUtc}T00:00:00Z`);
      const errorsTodayCount = () => oneCount(
        'SELECT COALESCE(SUM(total),0) c FROM error_daily WHERE date = ?', todayUtc);
      const lastUserBackupAtValue = async () =>
        (await db.prepare('SELECT MAX(updated_at) c FROM backups').first())?.c ?? null;
      // /app-config와 같은 env 해석(읽기 전용). 미설정 latest는 0.
      const adminAppConfig = () => {
        const minRaw = Number(env.MIN_VERSION_CODE);
        const minVersionCode = Number.isInteger(minRaw) && minRaw > 0 ? minRaw : 0;
        const latestRaw = Number(env.LATEST_VERSION_CODE);
        const latestKnown = Number.isInteger(latestRaw) && latestRaw > 0;
        return {
          maintenance: env.MAINTENANCE_MODE === '1',
          minVersionCode,
          latestVersionCode: latestKnown ? Math.max(latestRaw, minVersionCode) : 0,
        };
      };
      const ADMIN_USER_SELECT =
        `SELECT u.id, u.email, u.display_name, u.friend_code, u.status, u.created_at, u.last_active_at,
           (SELECT GROUP_CONCAT(provider) FROM identities i WHERE i.user_id = u.id) AS providers,
           (SELECT COUNT(*) FROM friendships f WHERE f.status = 'accepted'
              AND (f.requester_id = u.id OR f.addressee_id = u.id)) AS friend_count,
           (SELECT COUNT(*) FROM reports r WHERE r.target_id = u.id AND r.status = 'open') AS open_reports,
           (SELECT COUNT(*) FROM group_members gm WHERE gm.user_id = u.id) AS group_count,
           (SELECT COUNT(*) FROM reports r WHERE r.target_id = u.id) AS total_reports,
           (SELECT COUNT(*) FROM shared_characters sc WHERE sc.owner_id = u.id) AS character_count
         FROM users u`;
      const ADMIN_AUDIT_SELECT =
        `SELECT a.id, a.admin_id, au.display_name AS admin_name, a.action, a.target_id,
           a.detail, a.created_at
         FROM audit_log a LEFT JOIN users au ON au.id = a.admin_id`;
      const ADMIN_GROUP_SELECT =
        `SELECT g.id, g.name, g.owner_id, ou.display_name AS owner_name,
           (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
           g.created_at, g.updated_at,
           (SELECT MAX(e.created_at) FROM events e WHERE e.group_id = g.id) AS last_event_at
         FROM groups g LEFT JOIN users ou ON ou.id = g.owner_id`;

      if (method === 'GET' && path === '/admin/overview') {
        // 운영 카운트는 소수 집단 숨김 없이 실수를 준다(통계 화면과 다름).
        const nowMs = Date.now();
        const [openReports, pendingCharacters, signupsToday, activeToday,
          totalUsers, totalGroups, activeGroups7d, errorsToday, lastUserBackupAt,
          recentAudit, signups, versions] = await Promise.all([
          oneCount("SELECT COUNT(*) c FROM reports WHERE status = 'open'"),
          oneCount("SELECT COUNT(*) c FROM shared_characters WHERE status = 'pending_review'"),
          oneCount('SELECT COUNT(*) c FROM users WHERE created_at >= ?', todayStartUtc),
          oneCount('SELECT COUNT(*) c FROM users WHERE last_active_at >= ?', todayStartUtc),
          oneCount('SELECT COUNT(*) c FROM users'),
          oneCount('SELECT COUNT(*) c FROM groups'),
          // 최근 7일 이벤트가 있는 그룹 수만 센다(내용 조회 금지).
          oneCount(
            'SELECT COUNT(DISTINCT group_id) c FROM events WHERE group_id IS NOT NULL AND created_at >= ?',
            nowMs - 7 * 86400_000),
          errorsTodayCount(),
          lastUserBackupAtValue(),
          db.prepare(`${ADMIN_AUDIT_SELECT} ORDER BY a.id DESC LIMIT 5`).all(),
          db.prepare(
            `SELECT date(created_at/1000, 'unixepoch') d, COUNT(*) c FROM users
             WHERE created_at >= ? GROUP BY d ORDER BY d`)
            .bind(todayStartUtc - 6 * 86400_000).all(),
          db.prepare(
            `SELECT app_version, COUNT(DISTINCT user_id) c FROM activity_days
             WHERE date >= date('now','-30 days') AND app_version IS NOT NULL
             GROUP BY app_version ORDER BY c DESC`).all(),
        ]);
        const signupMap = new Map(signups.results.map((r) => [r.d, r.c]));
        const signupsByDay = Array.from({ length: 7 }, (_, i) => {
          const date = new Date(todayStartUtc - (6 - i) * 86400_000).toISOString().slice(0, 10);
          return { date, count: signupMap.get(date) ?? 0 };
        });
        return json(200, {
          openReports, pendingCharacters, signupsToday, activeToday,
          totalUsers, totalGroups, activeGroups7d, errorsToday, lastUserBackupAt,
          recentAudit: recentAudit.results,
          signupsByDay,
          versionDistribution: versions.results.map((r) => ({ version: r.app_version, count: r.c })),
        }, origin);
      }
      if (method === 'GET' && path === '/admin/users') {
        // 최소 메타데이터만: 개수 기록·채팅 내용은 조회하지 않는다
        const filter = url.searchParams.get('filter') ?? 'all';
        if (!['all', 'suspended', 'reported', 'recent'].includes(filter)) {
          return fail(400, 'invalid_input', origin);
        }
        const where = [];
        const binds = [];
        const pattern = likePattern(url.searchParams.get('q'));
        if (pattern) {
          where.push(`(u.display_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\'
            OR u.friend_code LIKE ? ESCAPE '\\')`);
          binds.push(pattern, pattern, pattern);
        }
        if (filter === 'suspended') where.push("u.status = 'suspended'");
        if (filter === 'reported') {
          where.push(`EXISTS (SELECT 1 FROM reports r
            WHERE r.target_id = u.id AND r.status = 'open')`);
        }
        if (filter === 'recent') {
          where.push('u.created_at >= ?');
          binds.push(Date.now() - 7 * 86400_000);
        }
        const rows = await db.prepare(
          `${ADMIN_USER_SELECT}
           ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
           ORDER BY u.created_at DESC LIMIT 200`).bind(...binds).all();
        return json(200, { users: rows.results }, origin);
      }
      const adminUserDetail = path.match(/^\/admin\/users\/([A-Za-z0-9-]{8,64})$/);
      if (method === 'GET' && adminUserDetail) {
        const targetId = adminUserDetail[1];
        const user = await db.prepare(`${ADMIN_USER_SELECT} WHERE u.id = ?`)
          .bind(targetId).first();
        if (!user) return fail(404, 'not_found', origin);
        const [groups, characters, reportsReceived, auditTrail] = await Promise.all([
          db.prepare(
            `SELECT g.id, g.name, gm.role,
               (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS member_count,
               gm.joined_at
             FROM group_members gm JOIN groups g ON g.id = gm.group_id
             WHERE gm.user_id = ? ORDER BY gm.joined_at DESC LIMIT 100`)
            .bind(targetId).all(),
          db.prepare(
            `SELECT sc.id, sc.name, sc.status, sc.created_at,
               (SELECT COUNT(*) FROM shared_character_likes l
                  WHERE l.character_id = sc.id AND l.user_id <> sc.owner_id) AS like_count
             FROM shared_characters sc WHERE sc.owner_id = ?
             ORDER BY sc.created_at DESC LIMIT 100`).bind(targetId).all(),
          db.prepare(
            `SELECT r.id, r.reason, r.status, r.created_at, ru.display_name AS reporter_name
             FROM reports r LEFT JOIN users ru ON ru.id = r.reporter_id
             WHERE r.target_id = ? ORDER BY r.created_at DESC LIMIT 100`)
            .bind(targetId).all(),
          db.prepare(
            `SELECT a.id, a.admin_id, au.display_name AS admin_name, a.action, a.detail, a.created_at
             FROM audit_log a LEFT JOIN users au ON au.id = a.admin_id
             WHERE a.target_id = ? ORDER BY a.id DESC LIMIT 100`).bind(targetId).all(),
        ]);
        return json(200, {
          user,
          groups: groups.results,
          characters: characters.results,
          reportsReceived: reportsReceived.results,
          auditTrail: auditTrail.results,
        }, origin);
      }
      const adminAction = path.match(/^\/admin\/users\/([A-Za-z0-9-]{8,64})\/(suspend|unsuspend|delete)$/);
      if (method === 'POST' && adminAction) {
        const [, targetId, action] = adminAction;
        if (targetId === me.id) return fail(400, 'self', origin);
        const target = await db.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
        if (!target) return fail(404, 'not_found', origin);
        const { ok: reasonOk, reason } = parseAdminReason(adminBody);
        if (!reasonOk) return fail(400, 'invalid_input', origin);
        await audit(action, targetId, reason); // 작업 전 기록
        if (action === 'delete') {
          await deleteUserExplicit(db, targetId);
        } else {
          await db.prepare('UPDATE users SET status = ? WHERE id = ?')
            .bind(action === 'suspend' ? 'suspended' : 'active', targetId).run();
          if (action === 'suspend') {
            await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
          }
        }
        return json(200, { ok: true, action }, origin);
      }
      if (method === 'GET' && path === '/admin/reports') {
        const status = url.searchParams.get('status') ?? 'all';
        if (!['open', 'resolved', 'all'].includes(status)) {
          return fail(400, 'invalid_input', origin);
        }
        const rows = await db.prepare(
          `SELECT r.id, r.reason, r.status, r.created_at,
             r.reporter_id, ru.display_name AS reporter_name,
             tu.id AS target_id, tu.display_name AS target_name,
             (SELECT COUNT(*) FROM reports o
                WHERE o.target_id = r.target_id AND o.status = 'open') AS target_open_reports
           FROM reports r JOIN users ru ON ru.id = r.reporter_id JOIN users tu ON tu.id = r.target_id
           ${status === 'all' ? '' : 'WHERE r.status = ?'}
           ORDER BY r.created_at DESC LIMIT 100`)
          .bind(...(status === 'all' ? [] : [status])).all();
        return json(200, { reports: rows.results }, origin);
      }
      const reportResolve = path.match(/^\/admin\/reports\/(\d+)\/resolve$/);
      if (method === 'POST' && reportResolve) {
        const report = await db.prepare('SELECT id FROM reports WHERE id = ?')
          .bind(Number(reportResolve[1])).first();
        if (!report) return fail(404, 'not_found', origin);
        await audit('resolve_report', null, reportResolve[1]); // 작업 전 기록
        await db.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?")
          .bind(Number(reportResolve[1])).run();
        return json(200, { ok: true }, origin);
      }
      if (method === 'GET' && path === '/admin/audit') {
        const where = [];
        const binds = [];
        const pattern = likePattern(url.searchParams.get('q'));
        if (pattern) {
          where.push(`(a.action LIKE ? ESCAPE '\\' OR a.detail LIKE ? ESCAPE '\\'
            OR a.target_id LIKE ? ESCAPE '\\')`);
          binds.push(pattern, pattern, pattern);
        }
        const actionFilter = url.searchParams.get('action')?.trim().slice(0, 100);
        if (actionFilter) {
          where.push('a.action = ?');
          binds.push(actionFilter);
        }
        const rows = await db.prepare(
          `${ADMIN_AUDIT_SELECT}
           ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
           ORDER BY a.id DESC LIMIT 200`).bind(...binds).all();
        return json(200, { audit: rows.results }, origin);
      }
      if (method === 'GET' && path === '/admin/notices') {
        const rows = await db.prepare(
          'SELECT id, title, body, created_at, active FROM notices ORDER BY id DESC LIMIT 200').all();
        return json(200, {
          notices: rows.results.map((r) => ({ ...r, active: r.active === 1 })),
        }, origin);
      }
      if (method === 'POST' && path === '/admin/notices') {
        const body = adminBody;
        if (!body || typeof body.title !== 'string' || body.title.trim().length === 0 || body.title.length > 100 ||
            typeof body.body !== 'string' || body.body.length > 1000) return fail(400, 'invalid_input', origin);
        await audit('create_notice', null, body.title.trim()); // 작업 전 기록
        const res = await db.prepare('INSERT INTO notices (title, body, created_at) VALUES (?, ?, ?)')
          .bind(body.title.trim(), body.body, Date.now()).run();
        return json(201, { ok: true, id: res.meta?.last_row_id ?? null }, origin);
      }
      const noticeEdit = path.match(/^\/admin\/notices\/(\d+)$/);
      if (method === 'PUT' && noticeEdit) {
        const body = adminBody;
        if (!body || typeof body.title !== 'string' || body.title.trim().length === 0 || body.title.length > 100 ||
            typeof body.body !== 'string' || body.body.length > 1000) return fail(400, 'invalid_input', origin);
        const existing = await db.prepare('SELECT id FROM notices WHERE id = ?')
          .bind(Number(noticeEdit[1])).first();
        if (!existing) return fail(404, 'not_found', origin);
        await audit('update_notice', null, `${noticeEdit[1]}: ${body.title.trim()}`); // 작업 전 기록
        await db.prepare('UPDATE notices SET title = ?, body = ? WHERE id = ?')
          .bind(body.title.trim(), body.body, Number(noticeEdit[1])).run();
        const notice = await db.prepare(
          'SELECT id, title, body, created_at, active FROM notices WHERE id = ?')
          .bind(Number(noticeEdit[1])).first();
        return json(200, { ok: true, notice: { ...notice, active: notice.active === 1 } }, origin);
      }
      const noticeOn = path.match(/^\/admin\/notices\/(\d+)\/activate$/);
      if (method === 'POST' && noticeOn) {
        const existing = await db.prepare('SELECT id FROM notices WHERE id = ?')
          .bind(Number(noticeOn[1])).first();
        if (!existing) return fail(404, 'not_found', origin);
        await audit('activate_notice', null, noticeOn[1]); // 작업 전 기록
        await db.prepare('UPDATE notices SET active = 1 WHERE id = ?').bind(Number(noticeOn[1])).run();
        return json(200, { ok: true }, origin);
      }
      const noticeOff = path.match(/^\/admin\/notices\/(\d+)\/deactivate$/);
      if (method === 'POST' && noticeOff) {
        const existing = await db.prepare('SELECT id FROM notices WHERE id = ?')
          .bind(Number(noticeOff[1])).first();
        if (!existing) return fail(404, 'not_found', origin);
        await audit('deactivate_notice', null, noticeOff[1]); // 작업 전 기록
        await db.prepare('UPDATE notices SET active = 0 WHERE id = ?').bind(Number(noticeOff[1])).run();
        return json(200, { ok: true }, origin);
      }
      // 그룹 운영 조회/조치: 그룹코드·채팅 내용은 주지 않는다.
      if (method === 'GET' && path === '/admin/groups') {
        const pattern = likePattern(url.searchParams.get('q'));
        const rows = await db.prepare(
          `${ADMIN_GROUP_SELECT}
           ${pattern ? `WHERE g.name LIKE ? ESCAPE '\\' OR ou.display_name LIKE ? ESCAPE '\\'
             OR g.id LIKE ? ESCAPE '\\'` : ''}
           ORDER BY (last_event_at IS NULL), last_event_at DESC, g.created_at DESC LIMIT 200`)
          .bind(...(pattern ? [pattern, pattern, pattern] : [])).all();
        return json(200, { groups: rows.results }, origin);
      }
      const adminGroupDetail = path.match(/^\/admin\/groups\/([A-Za-z0-9-]{8,64})$/);
      if (method === 'GET' && adminGroupDetail) {
        const group = await db.prepare(`${ADMIN_GROUP_SELECT} WHERE g.id = ?`)
          .bind(adminGroupDetail[1]).first();
        if (!group) return fail(404, 'not_found', origin);
        const [members, bans] = await Promise.all([
          db.prepare(
            `SELECT gm.user_id, u.display_name, gm.role, gm.joined_at, u.status
             FROM group_members gm JOIN users u ON u.id = gm.user_id
             WHERE gm.group_id = ?
             ORDER BY (gm.role = 'owner') DESC, gm.joined_at ASC`).bind(group.id).all(),
          db.prepare(
            `SELECT b.user_id, u.display_name, b.created_at
             FROM group_bans b JOIN users u ON u.id = b.user_id
             WHERE b.group_id = ? ORDER BY b.created_at ASC`).bind(group.id).all(),
        ]);
        return json(200, { group, members: members.results, bans: bans.results }, origin);
      }
      const adminGroupDissolve = path.match(/^\/admin\/groups\/([A-Za-z0-9-]{8,64})\/dissolve$/);
      if (method === 'POST' && adminGroupDissolve) {
        const group = await db.prepare('SELECT id FROM groups WHERE id = ?')
          .bind(adminGroupDissolve[1]).first();
        if (!group) return fail(404, 'not_found', origin);
        const { ok: reasonOk, reason } = parseAdminReason(adminBody);
        if (!reasonOk) return fail(400, 'invalid_input', origin);
        await audit('dissolve_group', group.id, reason); // 작업 전 기록
        await deleteGroup(db, group.id);
        return json(200, { ok: true }, origin);
      }
      const adminGroupKick = path.match(/^\/admin\/groups\/([A-Za-z0-9-]{8,64})\/kick$/);
      if (method === 'POST' && adminGroupKick) {
        const userId = adminBody?.userId;
        if (typeof userId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(userId)) {
          return fail(400, 'invalid_input', origin);
        }
        const { ok: reasonOk, reason } = parseAdminReason(adminBody);
        if (!reasonOk) return fail(400, 'invalid_input', origin);
        const group = await db.prepare('SELECT id, owner_id FROM groups WHERE id = ?')
          .bind(adminGroupKick[1]).first();
        if (!group) return fail(404, 'not_found', origin);
        // 방장은 강퇴 불가(그룹 해산으로 처리).
        if (group.owner_id === userId) return fail(400, 'owner_cannot_kick', origin);
        const member = await db.prepare(
          "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ? AND role <> 'owner'")
          .bind(group.id, userId).first();
        if (!member) return fail(404, 'not_found', origin);
        await audit('kick_group_member', userId,
          reason ? `group:${group.id} ${reason}` : `group:${group.id}`); // 작업 전 기록
        await db.prepare(
          `INSERT INTO group_bans (group_id, user_id, banned_by, created_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(group_id, user_id) DO UPDATE SET banned_by = excluded.banned_by,
             created_at = excluded.created_at`)
          .bind(group.id, userId, me.id, Date.now()).run();
        await db.prepare(
          "DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND role <> 'owner'")
          .bind(group.id, userId).run();
        return json(200, { ok: true, banned: true }, origin);
      }
      // 자체 캐릭터 심사 큐/모더레이션. 승인 전(pending_review)에는 공유판 비노출.
      const shapeAdminCharacter = (row) => ({
        ...shapeSharedCharacter(row, me.id),
        status: row.status, openReportCount: row.open_report_count,
        moderationNote: row.moderation_note ?? null,
        aiVerdict: row.ai_verdict ?? null, aiReason: row.ai_reason ?? null,
        reviewedAt: row.reviewed_at ?? null,
      });
      if (method === 'GET' && path === '/admin/shared-characters') {
        const status = url.searchParams.get('status') ?? 'pending_review';
        if (!['pending_review', 'visible', 'hidden', 'rejected', 'deleted', 'all'].includes(status)) {
          return fail(400, 'invalid_input', origin);
        }
        const paging = parseListPaging(url);
        if (!paging) return fail(400, 'invalid_input', origin);
        const where = status === 'all' ? "sc.status <> 'deleted'" : 'sc.status = ?';
        const whereBinds = status === 'all' ? [] : [status];
        const totalRow = await db.prepare(
          `SELECT COUNT(*) c FROM shared_characters sc WHERE ${where}`)
          .bind(...whereBinds).first();
        // 심사 큐는 AI 플래그 먼저, 그다음 오래된 순. 나머지는 최신순.
        const order = status === 'pending_review'
          ? "CASE WHEN sc.ai_verdict = 'flagged' THEN 0 ELSE 1 END, sc.created_at ASC, sc.rowid ASC"
          : 'sc.created_at DESC, sc.rowid DESC';
        const rows = (await db.prepare(
          `${SHARED_CHARACTER_SELECT} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
          .bind(me.id, me.id, ...whereBinds, paging.limit, paging.offset).all()).results;
        const nextOffset = paging.offset + rows.length < totalRow.c
          ? paging.offset + rows.length : null;
        return json(200, {
          characters: rows.map(shapeAdminCharacter), status,
          total: totalRow.c, limit: paging.limit, offset: paging.offset, nextOffset,
        }, origin);
      }
      const adminCharacterAction = path.match(
        /^\/admin\/shared-characters\/([A-Za-z0-9-]{8,64})\/(approve|reject|hide|unhide)$/);
      const adminCharacterOne = path.match(/^\/admin\/shared-characters\/([A-Za-z0-9-]{8,64})$/);
      if ((method === 'POST' && adminCharacterAction) ||
          (method === 'DELETE' && adminCharacterOne)) {
        const characterId = (adminCharacterAction ?? adminCharacterOne)[1];
        const action = adminCharacterAction ? adminCharacterAction[2] : 'delete';
        const row = await sharedCharacterRow(db, characterId, me.id);
        if (!row || row.status === 'deleted') return fail(404, 'not_found', origin);
        const body = method === 'POST' ? (adminBody ?? {}) : {};
        if (!body || typeof body !== 'object' ||
            (body.reason !== undefined && body.reason !== null &&
              (typeof body.reason !== 'string' || body.reason.length > 200 ||
                FORBIDDEN_TEXT_RE.test(body.reason)))) {
          return fail(400, 'invalid_input', origin);
        }
        const reason = typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim() : null;
        const now = Date.now();
        const setStatus = async (status, note) => {
          await db.prepare(
            `UPDATE shared_characters SET status = ?, moderation_note = ?,
               reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`)
            .bind(status, note, me.id, now, now, characterId).run();
        };
        await audit(`${action}_character`, characterId, reason); // 작업 전 기록
        if (action === 'approve' || action === 'unhide') {
          const from = action === 'approve'
            ? ['pending_review', 'rejected', 'hidden'] : ['hidden'];
          if (row.status !== 'visible' && !from.includes(row.status)) {
            return fail(409, 'invalid_state', origin);
          }
          if (row.status !== 'visible') {
            await setStatus('visible', null);
            // 승인/숨김 해제 시 기존 신고를 해결 처리해 자동 숨김 카운트를 리셋
            await db.prepare(
              `UPDATE shared_character_reports SET status = 'resolved'
               WHERE character_id = ? AND status = 'open'`).bind(characterId).run();
          }
        } else if (action === 'reject') {
          if (row.status !== 'rejected') {
            await setStatus('rejected', reason ?? '공유 기준에 맞지 않아 공개가 거절됐어요.');
            await clearAppliedSharedCharacter(db, characterId);
          } else if (reason) {
            await setStatus('rejected', reason);
          }
        } else if (action === 'hide') {
          if (row.status !== 'visible' && row.status !== 'hidden') {
            return fail(409, 'invalid_state', origin);
          }
          if (row.status === 'visible') {
            await setStatus('hidden', reason ?? '관리자 확인으로 숨김 처리됐어요.');
          }
        } else { // delete
          await setStatus('deleted', row.moderation_note ?? null);
          await clearAppliedSharedCharacter(db, characterId);
        }
        const updated = await sharedCharacterRow(db, characterId, me.id);
        return json(200, { ok: true, character: shapeAdminCharacter(updated) }, origin);
      }
      // 사용량 프록시 지표: Cloudflare 실측(요청/행 수)은 대시보드·
      // usage-check.mjs가 원본이고, 여기서는 DB에서 셀 수 있는 양만 준다.
      // 한도 대비 비율은 실측이 아니라 규모 감각용이다(OPS.md 5번).
      if (method === 'GET' && path === '/admin/usage') {
        const nowMs = Date.now();
        const dayAgo = nowMs - 86400_000;
        const one = async (sql, ...binds) =>
          (await db.prepare(sql).bind(...binds).first())?.c ?? 0;
        const [users, events24h, attachments, attachmentBytes, backups, groups,
          errorsToday, lastUserBackupAt] =
          await Promise.all([
            one('SELECT COUNT(*) c FROM users'),
            one('SELECT COUNT(*) c FROM events WHERE created_at >= ?', dayAgo),
            one('SELECT COUNT(*) c FROM attachments WHERE expires_at > ?', nowMs),
            one('SELECT COALESCE(SUM(size),0) c FROM attachments WHERE expires_at > ?', nowMs),
            one('SELECT COUNT(*) c FROM backups'),
            one('SELECT COUNT(*) c FROM groups'),
            errorsTodayCount(),
            lastUserBackupAtValue(),
          ]);
        return json(200, {
          users, events24h, attachments, attachmentBytes, backups, groups,
          errorsToday, lastUserBackupAt, appConfig: adminAppConfig(),
          limits: {
            workersRequestsPerDay: CONFIG.freeTier.workersRequestsPerDay,
            d1RowsReadPerDay: CONFIG.freeTier.d1RowsReadPerDay,
            d1RowsWrittenPerDay: CONFIG.freeTier.d1RowsWrittenPerDay,
            d1StorageBytes: CONFIG.freeTier.d1StorageBytes,
          },
          thresholds: {
            warnRatio: CONFIG.freeTier.warnRatio,
            criticalRatio: CONFIG.freeTier.criticalRatio,
          },
          note: '실측 한도 사용량은 Cloudflare 대시보드/usage-check.mjs 기준. 여기는 DB 규모 프록시다.',
        }, origin);
      }
      if (method === 'GET' && path === '/admin/stats') {
        // 익명 집계만. 소수 집단(<5)은 재식별 방지를 위해 숨긴다.
        // 감연 개수 관련 집계(평균 개수/기록 지속/페이스 토글 등)는
        // 관리자 열람 금지라 필드와 쿼리를 모두 두지 않는다.
        const daysParam = url.searchParams.get('days');
        if (daysParam !== null && !['7', '30'].includes(daysParam)) {
          return fail(400, 'invalid_input', origin);
        }
        // 기본(미지정)은 기존 동작: 기능/오류 7일, 가입 30일.
        const periodDays = daysParam === null ? null : Number(daysParam);
        const featureDays = periodDays ?? 7;
        const signupDays = periodDays ?? 30;
        const K = 5;
        const suppress = (n) => (n < K ? null : n);
        const now = Date.now();
        const day = 86400_000;
        const total = await db.prepare('SELECT COUNT(*) c FROM users').first();
        const signups = await db.prepare(
          `SELECT date(created_at/1000, 'unixepoch') d, COUNT(*) c FROM users
           WHERE created_at >= ? GROUP BY d ORDER BY d`).bind(now - signupDays * day).all();
        const active = async (days) => {
          const r = await db.prepare('SELECT COUNT(*) c FROM users WHERE last_active_at >= ?')
            .bind(now - days * day).first();
          return suppress(r.c);
        };
        const modes = await db.prepare(
          `SELECT mode, COUNT(*) c FROM users WHERE stats_consent = 1 AND mode IS NOT NULL GROUP BY mode`).all();
        const cohort = await db.prepare('SELECT COUNT(*) c FROM users WHERE created_at <= ?')
          .bind(now - 7 * day).first();
        const retained = await db.prepare(
          'SELECT COUNT(*) c FROM users WHERE created_at <= ? AND last_active_at >= ?')
          .bind(now - 7 * day, now - 7 * day).first();
        const eventTypes = await db.prepare(
          `SELECT type, COUNT(*) c FROM events WHERE created_at >= ? GROUP BY type`)
          .bind(now - 7 * day).all();
        const retention = async (days) => {
          const cohortR = await db.prepare(
            "SELECT COUNT(*) c FROM users WHERE date(created_at/1000,'unixepoch') <= date('now', ?)")
            .bind('-' + days + ' days').first();
          if (cohortR.c < K) return null;
          const back = await db.prepare(
            `SELECT COUNT(DISTINCT u.id) c FROM users u JOIN activity_days a ON a.user_id = u.id
             WHERE a.date = date(u.created_at/1000,'unixepoch', ?)`).bind('+' + days + ' days').first();
          return Math.round((back.c / cohortR.c) * 1000) / 1000;
        };
        const platforms = await db.prepare(
          `SELECT platform, COUNT(DISTINCT user_id) c FROM activity_days
           WHERE date >= date('now','-30 days') AND platform IS NOT NULL GROUP BY platform`).all();
        const versions = await db.prepare(
          `SELECT app_version, COUNT(DISTINCT user_id) c FROM activity_days
           WHERE date >= date('now','-30 days') AND app_version IS NOT NULL GROUP BY app_version`).all();
        // 감연 개수와 직접 닿는 기능 이름(+1 기록/페이스 토글)은 제외한다.
        const features = await db.prepare(
          `SELECT name, SUM(total) total FROM feature_daily
           WHERE date >= date('now', ?) AND name NOT IN ('plus_record', 'pace_on', 'pace_off')
           GROUP BY name`).bind(`-${featureDays} days`).all();
        const featureUsage = features.results.map((r) => ({
          name: r.name, total: r.total < K ? null : r.total,
        }));
        const errors = (await db.prepare(
          `SELECT code, SUM(total) total FROM error_daily
           WHERE date >= date('now', ?) GROUP BY code`).bind(`-${featureDays} days`).all())
          .results.map((r) => ({ code: r.code, total: r.total < K ? null : r.total }));
        return json(200, {
          days: periodDays,
          totalUsers: suppress(total.c),
          retentionD1: await retention(1),
          retentionD7: await retention(7),
          retentionD14: await retention(14),
          platformDistribution: platforms.results.map((r) => ({ platform: r.platform, count: suppress(r.c) })),
          versionDistribution: versions.results.map((r) => ({ version: r.app_version, count: suppress(r.c) })),
          featureUsage,
          [`featureUsage${featureDays}d`]: featureUsage,
          signupsByDay: signups.results.map((r) => ({ date: r.d, count: suppress(r.c) })),
          dau: await active(1), wau: await active(7), mau: await active(30),
          modeDistribution: modes.results.map((r) => ({ mode: r.mode, count: suppress(r.c) })),
          retention7d: cohort.c < K ? null : Math.round((retained.c / cohort.c) * 1000) / 1000,
          events7d: eventTypes.results.map((r) => ({ type: r.type, count: suppress(r.c) })),
          errors,
          [`errors${featureDays}d`]: errors,
          note: '5명 미만 집단은 재식별 방지를 위해 숨김(null). 감연 개수 관련 집계는 관리자 화면에 표시하지 않음.',
        }, origin);
      }
      return fail(404, 'not_found', origin);
    }

    return fail(404, 'not_found', origin);
  } catch (e) {
    // 내부 오류 상세는 로그에도 비밀번호/토큰이 섞이지 않게 코드만 남긴다
    console.error('internal_error');
    return fail(500, 'internal_error', origin);
  }
}

// 보관 기간 정책: counts 30일, ball/grow 이벤트 7일, 채팅/파일 이벤트 30일,
// 첨부 원본 30일 만료, activity_days 180일, 만료 세션/상태/교환코드, 오래된 로그인 시도,
// 감사 로그 365일, 집계 365/180일, 해결 신고 180일, 대기 친구요청 90일, 비활성 공지 365일
// (CONFIG.retention*).
// 정리 효율: 만료 조건 컬럼에 인덱스가 있다(schema.sql). 삭제는 배치로 나눠
// 한 번의 cron이 하루 쓰기 한도를 다 먹지 않게 하고, 백로그가 남으면
// 다음 cron이 이어서 지운다(CONFIG.cleanup*).
async function deleteExpired(db, table, condition, binds) {
  // table/condition은 아래 고정 목록에서만 온다(사용자 입력 아님).
  for (let batch = 0; batch < CONFIG.cleanupMaxBatchesPerTable; batch++) {
    const res = await db.prepare(
      `DELETE FROM ${table} WHERE rowid IN
         (SELECT rowid FROM ${table} WHERE ${condition} LIMIT ?)`)
      .bind(...binds, CONFIG.cleanupBatchRows).run();
    if (!res.meta || res.meta.changes < CONFIG.cleanupBatchRows) break;
  }
}
export async function cleanup(env) {
  const now = Date.now();
  const day = 86400_000;
  const db = env.DB;
  await deleteExpired(db, 'counts',
    `date < date('now', '-${CONFIG.retentionCountsDays} days')`, []);
  await deleteExpired(db, 'events', "type IN ('ball','grow') AND created_at < ?",
    [now - CONFIG.retentionBallGrowDays * day]);
  await deleteExpired(db, 'events', "type IN ('chat', 'file') AND created_at < ?",
    [now - CONFIG.retentionChatFileDays * day]);
  await deleteExpired(db, 'attachments', 'expires_at < ?', [now]);
  await deleteExpired(db, 'activity_days',
    `date < date('now', '-${CONFIG.retentionActivityDays} days')`, []);
  await deleteExpired(db, 'sessions', 'expires_at < ?', [now]);
  await deleteExpired(db, 'oauth_states', 'expires_at < ?', [now]);
  await deleteExpired(db, 'exchange_codes', 'expires_at < ?', [now]);
  await deleteExpired(db, 'email_tokens', 'expires_at < ?', [now]);
  await deleteExpired(db, 'login_attempts', 'window_start < ?', [now - day]);
  await deleteExpired(db, 'group_join_attempts', 'created_at < ?', [now - day]);
  // 소프트 삭제된 공유 캐릭터는 30일 뒤 물리 삭제(좋아요/즐겨찾기/신고 CASCADE).
  // 적용 참조는 삭제 시점에 이미 해제했고, 남은 고아 참조는 조회 조인이 걸러낸다.
  await deleteExpired(db, 'shared_characters',
    "status = 'deleted' AND updated_at < ?",
    [now - CONFIG.retentionDeletedCharacterDays * day]);
  await deleteExpired(db, 'shared_character_reports',
    "status = 'resolved' AND created_at < ?",
    [now - CONFIG.retentionResolvedReportDays * day]);
  // 보관기간(2026-12-21 감사): 감사 로그/집계/해결 신고/대기 친구요청/
  // 비활성 공지도 무기한 쌓이지 않게 정리한다. 열린 신고와 활성 공지,
  // 그룹 차단(group_bans)은 그룹이 있는 동안 유지한다.
  await deleteExpired(db, 'audit_log', 'created_at < ?',
    [now - CONFIG.retentionAuditLogDays * day]);
  await deleteExpired(db, 'feature_daily',
    `date < date('now', '-${CONFIG.retentionFeatureDailyDays} days')`, []);
  await deleteExpired(db, 'error_daily',
    `date < date('now', '-${CONFIG.retentionErrorDailyDays} days')`, []);
  await deleteExpired(db, 'reports',
    "status = 'resolved' AND created_at < ?",
    [now - CONFIG.retentionResolvedUserReportDays * day]);
  await deleteExpired(db, 'friendships',
    "status = 'pending' AND created_at < ?",
    [now - CONFIG.retentionPendingFriendshipDays * day]);
  await deleteExpired(db, 'notices',
    'active = 0 AND created_at < ?',
    [now - CONFIG.retentionInactiveNoticeDays * day]);
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
  async scheduled(event, env) {
    await cleanup(env);
  },
};
