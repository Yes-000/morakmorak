// UnM 계정·동기화 서버 (Cloudflare Workers + D1, 무료 티어).
//
// 보안 원칙
// - 비밀번호: PBKDF2-SHA256 100,000회(Workers WebCrypto 상한) + 사용자별 salt
//   + 서버 시크릿 PEPPER. 평문/원문 토큰은 DB에 저장하지 않는다(해시만).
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
// - 개수 기록은 기본 비공개. 친구별 share_grants 동의가 있을 때만 조회 가능.
//   공유를 끄면 즉시 차단된다(조회 시점에 검사).
// - 캐릭터 위치/드래그는 서버로 보내지 않는다(로컬 전용).
// - 그룹(정원 5명, 표시 최대 2개): 그룹코드는 그룹마다 고정(만료·재발급·폐기 없음),
//   비멤버에게는 그룹 존재를 숨기고(404), 개수 공유는 그룹이어도 친구+동의만.
//   생성은 clientRequestId 멱등 키(없으면 10초 안 동명)로 중복 클릭을 막는다.
// - 닉네임은 users.display_name 단일 원본. 그룹 멤버/친구/이벤트 from_name은
//   전부 조회 시점 조인이라 PUT /me/profile 한 번으로 모든 표면에 반영된다.
// - 활동은 2단계다. 상위(activity_share 기본 꺼짐, activity_text 예:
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
// - 한도/제한값은 파일 상단 CONFIG 객체에 모았다(유료 전환 시 값만 변경).
// - 공개 응답(health/providers/app-config/notices)만 짧은 캐시 헤더를
//   주고, 개인 응답과 첨부 다운로드는 no-store를 유지한다.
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
//   PROXY_SECRET         선택. Pages /api 프록시가 원본 IP를 서명해 넘길 때
//                        쓰는 공유 비밀. 없으면 프록시 경유 요청의 IP 속도
//                        제한이 프록시 IP 기준으로 뭉칠 수 있다(OPS.md).
// 바인딩: DB (D1)

// ---------- 한도/제한값 CONFIG ----------
// 무료 티어 보호용 상한을 한곳에 모았다. 유료 전환 시 이 객체의 값만
// 올리면 된다(코드 곳곳의 매직 넘버를 찾지 않는다). 아래 개별 상수는
// 기존 코드가 쓰는 이름이라 CONFIG 값을 가리키는 별칭으로만 남긴다.
export const CONFIG = Object.freeze({
  // Cloudflare 무료 티어 한도(어드민 사용량 표시·경고 임계 기준).
  // usage-check.mjs의 LIMITS와 같은 값이어야 한다.
  freeTier: Object.freeze({
    workersRequestsPerDay: 100_000,
    d1RowsReadPerDay: 5_000_000,
    d1RowsWrittenPerDay: 100_000,
    d1StorageBytes: 5 * 1024 * 1024 * 1024,
    warnRatio: 0.7,
    criticalRatio: 0.9,
  }),
  sessionTtlMs: 30 * 24 * 3600 * 1000,
  emailVerifyTtlMs: 24 * 3600 * 1000,
  emailResetTtlMs: 3600 * 1000,
  // 메일 발송 남용 방지: 같은 이메일+IP에서 1시간에 3회까지만 실제 발송.
  // 초과해도 응답은 같은 202라 계정 존재/제한 여부를 드러내지 않는다.
  mailSendMaxPerHour: 3,
  mailSendTimeoutMs: 5000,
  mailSendRetries: 1, // 일시 오류(네트워크/5xx)만 1회 재시도, 4xx는 재시도 없음
  mailRetryAfterSeconds: 60, // 발송 실패 안내 문구의 재시도 간격
  oauthStateTtlMs: 10 * 60 * 1000,
  exchangeTtlMs: 2 * 60 * 1000,
  pbkdf2Iterations: 100_000, // Workers WebCrypto 상한
  loginMaxFails: 10,
  loginWindowMs: 15 * 60 * 1000,
  maxBodyBytes: 256 * 1024,
  // IP 기준 분당 요청 상한(인메모리, isolate 단위 완화책)
  ipRateAuthPerMinute: 30,
  ipRateGeneralPerMinute: 240,
  // 채팅 도배 방지(사용자별, 인메모리 슬라이딩 윈도).
  // 같은 대상에게 짧은 시간 안 같은 본문 재전송은 중복으로 막는다.
  chatBurstMax: 8,
  chatBurstWindowMs: 10_000,
  chatPerMinuteMax: 30,
  chatDuplicateWindowMs: 5_000,
  // 이벤트 행 기준 분당 상한(DB 카운트, 그룹 fan-out 행 포함). 직접/그룹 공유.
  eventRowsPerMinuteMax: 30,
  friendRequestsPerDayMax: 20,
  // presence heartbeat 쓰기 간격: online 판정(15분)보다 충분히 짧게 유지
  presenceWriteIntervalMs: 300_000,
  activityDayWriteIntervalMs: 3600_000,
  // 그룹 규칙: 정원 5명(방장 포함), 화면 표시 그룹 사용자당 최대 2개,
  // 전체 멤버십 상한 20, 그룹코드는 고정(만료 없음).
  groupCapacity: 5,
  groupVisibleLimit: 2,
  groupMembershipLimit: 20,
  groupJoinAttemptsPerDay: 20,
  groupCreatesPerDay: 5,
  // 그룹코드 추측 방지: 실패만 센다(성공/이미 멤버/정원 초과는 코드가 맞은
  // 경우라 세지 않음). 사용자+IP는 10회, 같은 IP의 다계정 공격은 IP 단독
  // 30회에서 15분 창 동안 잠근다. 사무실 공유 IP의 정상 오타로는 닿기 어려운 값.
  groupJoinFailMax: 10,
  groupJoinIpFailMax: 30,
  groupJoinFailWindowMs: 15 * 60 * 1000,
  groupCreateDedupeWindowMs: 10_000,
  // 자체 캐릭터: 공유판 등록만 심사 대상이라 하루/총량 상한이 있다.
  customPaletteMax: 36,
  sharedCharacterDailyLimit: 5,   // 24시간 창, 삭제한 등록도 포함(우회 방지)
  sharedCharacterTotalLimit: 30,  // 삭제되지 않은 공유 캐릭터 상한
  myCustomCharacterLimit: 50,     // 내 복사본 상한
  characterFavoriteLimit: 100,
  characterReportAutoHide: 5,     // 서로 다른 신고자 누적 시 자동 숨김
  characterListMaxLimit: 50,
  // 파일 첨부 상한 (D1 무료 티어 보호). D1 행/BLOB 상한이 2,000,000바이트라
  // 메타데이터 행 오버헤드를 빼고 1,990,000바이트까지만 받는다(약 2MB).
  attachmentMaxBytes: 1_990_000,
  attachmentUserMaxBytes: 20 * 1024 * 1024,
  attachmentUserMaxCount: 30,
  attachmentTtlMs: 30 * 24 * 3600 * 1000,
  // 공개(개인정보 없음) 응답 캐시. 개인 응답은 no-store 유지.
  cacheHealthSeconds: 5,
  cacheProvidersSeconds: 60,
  cacheProvidersSharedSeconds: 300,
  cacheNoticeSeconds: 30,
  cacheNoticeSharedSeconds: 60,
  // 만료 데이터 정리: 한 번에 지우는 행 수와 테이블당 최대 배치.
  // 백로그가 커도 하루 쓰기 한도를 정리 작업이 다 먹지 않게 나눠 지운다.
  cleanupBatchRows: 5_000,
  cleanupMaxBatchesPerTable: 10,
  retentionCountsDays: 30,
  retentionBallGrowDays: 7,
  retentionChatFileDays: 30,
  retentionActivityDays: 180,
  retentionDeletedCharacterDays: 30,
  retentionResolvedReportDays: 180,
});

const SESSION_TTL_MS = CONFIG.sessionTtlMs;
const SESSION_COOKIE = 'unm_session';
const EMAIL_VERIFY_TTL_MS = CONFIG.emailVerifyTtlMs;
const EMAIL_RESET_TTL_MS = CONFIG.emailResetTtlMs;
const MAIL_SEND_MAX_PER_HOUR = CONFIG.mailSendMaxPerHour;
const BACKUP_CIPHER_PREFIX = 'enc:v1:';
const OAUTH_STATE_TTL_MS = CONFIG.oauthStateTtlMs;
const EXCHANGE_TTL_MS = CONFIG.exchangeTtlMs;
const PBKDF2_ITERATIONS = CONFIG.pbkdf2Iterations;
const LOGIN_MAX_FAILS = CONFIG.loginMaxFails;
const LOGIN_WINDOW_MS = CONFIG.loginWindowMs;
const MAX_BODY_BYTES = CONFIG.maxBodyBytes;
const GROUP_CAPACITY = CONFIG.groupCapacity;
const GROUP_VISIBLE_LIMIT = CONFIG.groupVisibleLimit;
const GROUP_MEMBERSHIP_LIMIT = CONFIG.groupMembershipLimit;
const GROUP_JOIN_ATTEMPTS_PER_DAY = CONFIG.groupJoinAttemptsPerDay;
const GROUP_CREATES_PER_DAY = CONFIG.groupCreatesPerDay;
const GROUP_JOIN_FAIL_MAX = CONFIG.groupJoinFailMax;
const GROUP_JOIN_IP_FAIL_MAX = CONFIG.groupJoinIpFailMax;
const GROUP_JOIN_FAIL_WINDOW_MS = CONFIG.groupJoinFailWindowMs;
// 그룹 생성 멱등성: 렉으로 인한 중복 클릭/재시도가 그룹을 여러 개 만들지 않게 한다.
// - clientRequestId(생성 의도 1건당 클라이언트가 발급하는 키)가 있으면
//   같은 사용자+같은 키 재요청은 기존 그룹을 반환한다(기간 제한 없음).
// - 키가 없는 구버전 클라이언트는 10초 안에 본인이 만든 동명 그룹이 있으면
//   그 그룹을 반환한다. 의도적인 동명 그룹 2개째를 10초 안에 만드는 경우는
//   사실상 없고, 키를 보내는 클라이언트는 키가 다르면 동명이라도 새로 만든다.
const GROUP_CREATE_DEDUPE_WINDOW_MS = CONFIG.groupCreateDedupeWindowMs;
const CLIENT_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CHARACTER_VARIANTS = new Set([
  'cushion', 'tteok', 'sprout', 'cloud', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy',
]);
const CHARACTER_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
// 자체 캐릭터 규칙: 그리드 14/28/56 중 선택, 팔레트 최대 36색(#RRGGBB),
// 픽셀은 길이 size*size 문자열로 '.'=투명, '0'-'9','a'-'z'가 팔레트 인덱스 0-35.
const CUSTOM_CHARACTER_SIZES = new Set([14, 28, 56]);
const CUSTOM_PALETTE_MAX = CONFIG.customPaletteMax;
const CUSTOM_PIXEL_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
const SHARED_CHARACTER_DAILY_LIMIT = CONFIG.sharedCharacterDailyLimit;
const SHARED_CHARACTER_TOTAL_LIMIT = CONFIG.sharedCharacterTotalLimit;
const MY_CUSTOM_CHARACTER_LIMIT = CONFIG.myCustomCharacterLimit;
const CHARACTER_FAVORITE_LIMIT = CONFIG.characterFavoriteLimit;
const CHARACTER_REPORT_AUTO_HIDE = CONFIG.characterReportAutoHide;
const CHARACTER_LIST_MAX_LIMIT = CONFIG.characterListMaxLimit;
const ATTACHMENT_MAX_BYTES = CONFIG.attachmentMaxBytes;
const ATTACHMENT_USER_MAX_BYTES = CONFIG.attachmentUserMaxBytes;
const ATTACHMENT_USER_MAX_COUNT = CONFIG.attachmentUserMaxCount;
const ATTACHMENT_TTL_MS = CONFIG.attachmentTtlMs;
const ALLOWED_ORIGINS = new Set([
  'https://morakmorak.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);
// 소셜 로그인 후 복귀 주소 allowlist (오픈 리다이렉트 차단)
const ALLOWED_REDIRECTS = [
  'https://morakmorak.pages.dev/auth-callback',
  'morakmorak://auth',
  'http://localhost:5173/auth-callback',
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function randomToken(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashPassword(password, pepper, saltB64) {
  const salt = saltB64 ? fromB64url(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(password + '\0' + pepper), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${b64url(salt)}$${b64url(bits)}`;
}
async function verifyPassword(password, pepper, stored) {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const candidate = await hashPassword(password, pepper, parts[2]);
  return timingSafeEqual(candidate, stored);
}

// 복구 코드: 헷갈리는 문자(0/O, 1/I/L)를 뺀 20자(약 99비트)를 4자씩 끊어
// 보여준다. 저장은 정규화(하이픈/공백 제거, 대문자)한 값의 해시만.
// 구버전 16자 코드도 정규화가 같아 그대로 동작한다.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  let raw = '';
  while (raw.length < 20) {
    // 248=31*8 이상 바이트는 버려 모듈로 편향을 없앤다.
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && raw.length < 20) raw += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length];
    }
  }
  return raw.replace(/(.{4})(?=.)/g, '$1-');
}
function normalizeRecoveryCode(v) {
  return String(v).replace(/[\s-]/g, '').toUpperCase();
}
async function recoveryHash(code, pepper) {
  return sha256Hex(normalizeRecoveryCode(code) + '\0' + pepper);
}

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
function mailGuidance(status) {
  if (status === 'sent') {
    return {
      sent: true, status,
      message: '메일을 보냈어요. 몇 분 안에 안 오면 스팸함을 확인해 주세요.',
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
// 반환: 'sent' | 'failed' | 'not_configured' (안내 문구 구분용)
async function sendVerificationMail(env, db, user) {
  if (!mailConfigured(env) || !user.email) return 'not_configured';
  const token = await issueEmailToken(db, user.id, 'verify', EMAIL_VERIFY_TTL_MS);
  const link = `${mailAppUrl(env)}/?verify_token=${encodeURIComponent(token)}`;
  const sent = await sendMail(env, user.email, '[UnM] 이메일 인증을 완료해 주세요',
    `UnM 이메일 인증 링크예요. 24시간 안에 눌러 주세요.\n\n${link}\n\n본인이 가입한 게 아니면 무시해 주세요.`);
  return sent ? 'sent' : 'failed';
}
async function sendResetMail(env, db, user) {
  if (!mailConfigured(env) || !user.email) return 'not_configured';
  const token = await issueEmailToken(db, user.id, 'reset', EMAIL_RESET_TTL_MS);
  const link = `${mailAppUrl(env)}/?reset_token=${encodeURIComponent(token)}`;
  const sent = await sendMail(env, user.email, '[UnM] 비밀번호 재설정 링크예요',
    `UnM 비밀번호 재설정 링크예요. 1시간 안에 눌러 새 비밀번호를 정해 주세요.\n\n${link}\n\n본인이 요청한 게 아니면 무시해 주세요. 비밀번호는 바뀌지 않아요.`);
  return sent ? 'sent' : 'failed';
}

// ---------- 기록 백업 암호화 (AES-256-GCM, 사용자 id를 AAD로 묶음) ----------
async function backupKey(env) {
  const material = env.BACKUP_ENCRYPTION_KEY || env.PEPPER;
  const digest = await crypto.subtle.digest('SHA-256', enc.encode('unm-backup-v1\0' + material));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encryptBackup(env, userId, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(userId) },
    await backupKey(env), enc.encode(plain));
  return BACKUP_CIPHER_PREFIX + b64url(iv) + ':' + b64url(ct);
}
// 암호문이 아니면 null(구버전 평문으로 취급). 복호화 실패도 null이라
// 호출 쪽이 평문 마이그레이션과 키 교체 사고를 구분해야 한다.
async function decryptBackup(env, userId, stored) {
  if (!stored.startsWith(BACKUP_CIPHER_PREFIX)) return null;
  const parts = stored.slice(BACKUP_CIPHER_PREFIX.length).split(':');
  if (parts.length !== 2) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64url(parts[0]), additionalData: enc.encode(userId) },
      await backupKey(env), fromB64url(parts[1]));
    return dec.decode(pt);
  } catch { return null; }
}

// ---------- 웹 세션 쿠키 ----------
function sessionCookieHeader(token) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; ` +
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}
function clearSessionCookieHeader() {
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
function requestToken(request, origin) {
  const header = request.headers.get('Authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token.length >= 20 && token.length <= 200 ? token : null;
  }
  if (request.headers.get('X-UnM-Client') || (origin && ALLOWED_ORIGINS.has(origin))) {
    return cookieToken(request);
  }
  return null;
}
function wantsSessionCookie(request) {
  return request.headers.get('X-Session-Cookie') === '1';
}
// 로그인 응답: 쿠키를 원하는 웹 클라이언트에게는 토큰 원문을 본문에 싣지
// 않는다(JS가 읽을 수 있는 곳에 토큰이 남지 않게). 앱/데스크톱은 기존대로.
function sessionResponse(status, token, user, origin, request, extra = {}) {
  if (wantsSessionCookie(request)) {
    return json(status, { user, ...extra }, origin,
      { 'Set-Cookie': sessionCookieHeader(token) });
  }
  return json(status, { token, user, ...extra }, origin);
}

function securityHeaders(origin) {
  const h = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Vary'] = 'Origin';
  }
  return h;
}
function json(status, body, origin, extraHeaders) {
  const headers = securityHeaders(origin);
  if (extraHeaders) Object.assign(headers, extraHeaders);
  return new Response(JSON.stringify(body), { status, headers });
}
function fail(status, code, origin) {
  // 내부 정보 없는 고정 오류 코드만 반환
  return json(status, { error: code }, origin);
}
// 429는 재시도 안내를 함께 준다: Retry-After 헤더 + 본문 retryAfterSeconds/
// message. 클라이언트는 이 값으로 카운트다운/안내를 띄우면 된다.
function fail429(origin, code, retryAfterSeconds, message) {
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

// isolate 단위 속도 제한 (완화책. 분산 공격의 완전 차단은 아님)
const rateBuckets = new Map();
function rateLimited(ip, limitPerMinute, scope = 'general') {
  const now = Date.now();
  const windowStart = Math.floor(now / 60000);
  // 인증/일반 버킷을 분리한다(일반 요청이 로그인 상한을 갉아먹지 않게).
  const key = scope + ':' + ip + ':' + windowStart;
  const count = (rateBuckets.get(key) ?? 0) + 1;
  rateBuckets.set(key, count);
  if (rateBuckets.size > 10000) {
    // 전체를 비우면 공격자가 버킷을 리셋할 수 있어 지난 분 버킷만 지운다.
    for (const k of rateBuckets.keys()) {
      if (!k.endsWith(':' + windowStart)) rateBuckets.delete(k);
    }
  }
  return count > limitPerMinute;
}
// 다음 분 창까지 남은 초(IP 제한 429 안내용)
function secondsToNextMinute(now = Date.now()) {
  return Math.max(1, Math.ceil((60000 - (now % 60000)) / 1000));
}

// 채팅 도배 방지(사용자별 인메모리 슬라이딩 윈도, isolate 단위 완화책이라
// DB 행 기준 상한과 함께 쓴다). 본문 원문은 메모리에 남기지 않고 해시만 둔다.
const chatSendLog = new Map(); // userId -> [전송 시각...] (최근 1분)
const chatDuplicateLog = new Map(); // userId|대상|본문해시 -> 마지막 전송 시각
function chatBodyHash(text) {
  // FNV-1a 64비트 + 길이. 중복 판정 전용이라 암호학적 강도는 필요 없다.
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return text.length + ':' + h.toString(36);
}
// 통과하면 null, 막히면 {code, retryAfterSeconds, message}.
// record=false면 검사만 한다(DB 행 제한까지 통과한 뒤 record=true로 다시
// 불러 기록한다 — 전송되지 않은 메시지가 중복 기록에 남지 않게).
function chatRateCheck(userId, targetKey, body, now = Date.now(), record = true) {
  const normalized = String(body).trim().replace(/\s+/g, ' ');
  const dupKey = userId + '|' + targetKey + '|' + chatBodyHash(normalized);
  const lastDup = chatDuplicateLog.get(dupKey);
  if (lastDup && now - lastDup < CONFIG.chatDuplicateWindowMs) {
    const retry = (CONFIG.chatDuplicateWindowMs - (now - lastDup)) / 1000;
    return {
      code: 'duplicate_message', retryAfterSeconds: retry,
      message: '같은 메시지를 너무 빨리 다시 보냈어요. 잠시 뒤에 보내 주세요.',
    };
  }
  const log = (chatSendLog.get(userId) ?? []).filter((t) => now - t < 60_000);
  const burst = log.filter((t) => now - t < CONFIG.chatBurstWindowMs);
  if (burst.length >= CONFIG.chatBurstMax) {
    const retry = (CONFIG.chatBurstWindowMs - (now - burst[0])) / 1000;
    return {
      code: 'chat_rate_limited', retryAfterSeconds: retry,
      message: '메시지를 너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.',
    };
  }
  if (log.length >= CONFIG.chatPerMinuteMax) {
    const retry = (60_000 - (now - log[0])) / 1000;
    return {
      code: 'chat_rate_limited', retryAfterSeconds: retry,
      message: '1분에 보낼 수 있는 메시지를 넘었어요. 잠시 뒤에 다시 보내 주세요.',
    };
  }
  if (!record) return null;
  log.push(now);
  chatSendLog.set(userId, log);
  chatDuplicateLog.set(dupKey, now);
  // 오래된 항목 정리(맵이 무한히 크지 않게, 가끔만)
  if (chatDuplicateLog.size > 10000) {
    for (const [k, t] of chatDuplicateLog) {
      if (now - t >= CONFIG.chatDuplicateWindowMs) chatDuplicateLog.delete(k);
    }
  }
  if (chatSendLog.size > 10000) {
    for (const [k, times] of chatSendLog) {
      if (!times.length || now - times[times.length - 1] >= 60_000) chatSendLog.delete(k);
    }
  }
  return null;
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

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
function validEmail(v) { return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v); }
function validPassword(v) { return typeof v === 'string' && v.length >= 8 && v.length <= 128; }
// 닉네임/활동 문구 공통 금칙: 꺾쇠, 제어문자(줄바꿈·탭 포함), DEL/C1,
// 양방향 제어·제로폭 문자(표시 위장 방지).
const FORBIDDEN_TEXT_RE = /[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
function validName(v) {
  if (typeof v !== 'string' || FORBIDDEN_TEXT_RE.test(v)) return false;
  const len = [...v.trim()].length;
  return len >= 1 && len <= 20;
}
function cleanName(v) { return String(v).trim(); }
function validActivityText(v) {
  if (typeof v !== 'string' || FORBIDDEN_TEXT_RE.test(v)) return false;
  const len = [...v.trim()].length;
  return len >= 1 && len <= 40;
}
// 세부 링크: http/https만, 자격증명 포함 주소·공백·금칙문자 금지.
function validDetailUrl(v) {
  if (typeof v !== 'string' || v.length > 500 || FORBIDDEN_TEXT_RE.test(v)) return false;
  try {
    const url = new URL(v.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username && !url.password && url.hostname.includes('.');
  } catch { return false; }
}
function validGroupName(v) {
  return typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 30 &&
    !FORBIDDEN_TEXT_RE.test(v);
}
function cleanGroupName(v) { return String(v).trim().slice(0, 30); }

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
// 로그인 수단 결정: 세션에 기록된 provider가 우선이고, 구 세션(provider
// NULL)은 비밀번호가 있으면 'email', 없고 소셜 identity가 있으면 그
// provider로 추론한다. 어느 쪽도 없으면 null.
function authProviderOf(row) {
  const explicit = normalizeAuthProvider(row?.auth_provider ?? row?.authProvider);
  if (explicit) return explicit;
  if (row?.pw_hash || row?.has_pw === 1 || row?.has_pw === true) return 'email';
  return normalizeAuthProvider(row?.identity_provider);
}
async function createSession(db, userId, provider = null) {
  const token = randomToken(32);
  const now = Date.now();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, provider, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, normalizeAuthProvider(provider), now, now + SESSION_TTL_MS).run();
  return token;
}
async function authUser(db, request, origin) {
  const token = requestToken(request, origin);
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.id, u.email, u.email_verified_at, u.display_name, u.friend_code, u.status, u.last_active_at,
       u.character_variant, u.character_color, u.activity_share, u.activity_text, u.activity_detail_share, u.activity_detail_text, u.activity_detail_url,
       u.activity_detail_default_v2, u.stats_consent, u.mode,
       u.custom_character_source, u.custom_character_id,
       (u.pw_hash IS NOT NULL) AS has_pw, s.provider AS auth_provider,
       (SELECT i.provider FROM identities i WHERE i.user_id = u.id ORDER BY i.provider LIMIT 1) AS identity_provider,
       ${CUSTOM_CHARACTER_JOIN_COLUMNS}, s.expires_at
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

// ---------- 파일 첨부 ----------
// 허용 확장자 → MIME. svg/html/js/실행파일/zip 등은 목록에 없어 전부 차단된다.
const ATTACHMENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};
function sanitizeFileName(raw) {
  if (typeof raw !== 'string') return null;
  let name = raw;
  // 헤더에는 한글을 실을 수 없어 클라이언트는 encodeURIComponent로 보낸다.
  try { name = decodeURIComponent(name); } catch { /* 원문 그대로 사용 */ }
  name = name.split(/[\\/]/).pop() ?? '';
  name = name.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim().replace(/^\.+/, '');
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return null;
  // 이중 확장자 위장 방지: 본문 쪽 점은 밑줄로 바꾼다 (evil.exe.png → evil_exe.png)
  let stem = name.slice(0, dot).replace(/\./g, '_').trim();
  const ext = name.slice(dot + 1).toLowerCase();
  if (!stem || !ATTACHMENT_TYPES[ext]) return null;
  stem = [...stem].slice(0, 100).join('');
  return { fileName: stem + '.' + ext, ext, mimeType: ATTACHMENT_TYPES[ext] };
}
function startsWithBytes(bytes, sig, offset = 0) {
  if (bytes.length < offset + sig.length) return false;
  return sig.every((b, i) => bytes[offset + i] === b);
}
function asciiAt(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}
// 파일 끝(endIndex) 뒤에 0 패딩 외의 바이트가 붙어 있으면 폴리글롯
// (이미지 뒤에 ZIP/스크립트를 숨긴 파일)으로 본다.
function trailingPaddingOnly(bytes, endIndex) {
  for (let i = endIndex; i < bytes.length; i++) if (bytes[i] !== 0) return false;
  return true;
}
// JPEG 세그먼트 구조를 따라가 EOI(FF D9) 위치를 반환한다. 구조가 깨지면 -1.
// SOS 뒤 엔트로피 데이터에서는 FF 00(이스케이프)과 재시작 마커를 건너뛴다.
function jpegEoiIndex(bytes) {
  let pos = 2; // SOI(FF D8) 다음
  while (pos + 1 < bytes.length) {
    if (bytes[pos] !== 0xff) return -1;
    let marker = bytes[pos + 1];
    while (marker === 0xff && pos + 2 < bytes.length) { pos++; marker = bytes[pos + 1]; }
    if (marker === 0xd9) return pos;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { pos += 2; continue; }
    if (pos + 3 >= bytes.length) return -1;
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > bytes.length) return -1;
    pos += 2 + segLen;
    if (marker !== 0xda) continue; // SOS가 아니면 다음 세그먼트
    // 엔트로피 데이터 스캔: 다음 마커가 나올 때까지
    while (pos + 1 < bytes.length) {
      if (bytes[pos] !== 0xff) { pos++; continue; }
      const next = bytes[pos + 1];
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { pos += 2; continue; }
      break; // 마커 시작 → 바깥 루프에서 처리
    }
  }
  return -1;
}
// MP4/MOV(ISO BMFF): 최상위 박스를 파일 끝까지 걸어 구조가 정확히 맞아야 한다.
// 첫 박스는 ftyp이고 major brand가 확장자와 맞아야 하며(mp4=일반 브랜드,
// mov=QuickTime 'qt  '), moov와 mdat가 있어야 한다. 뒤에 붙인 ZIP/스크립트는
// 박스 타입/크기가 맞지 않아 거부된다(폴리글롯 차단).
const MP4_BRANDS = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso8', 'avc1', 'mp41', 'mp42',
  'dash', 'M4V ', 'M4VH', 'M4VP', '3gp4', '3gp5', '3gp6', '3g2a', '3g2b',
]);
const BMFF_TOP_BOXES = new Set([
  'ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid', 'styp',
  'sidx', 'moof', 'mfra', 'udta', 'meta',
]);
function u32be(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}
function bmffOk(ext, bytes) {
  let pos = 0;
  let first = true;
  let brand = null;
  let hasMoov = false;
  let hasMdat = false;
  while (pos < bytes.length) {
    // 박스 뒤 0 패딩만 허용(박스 크기 첫 바이트도 0이라 전부 0인지로 판정)
    if (pos > 0 && trailingPaddingOnly(bytes, pos)) break;
    if (pos + 8 > bytes.length) return false;
    let size = u32be(bytes, pos);
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    if (!BMFF_TOP_BOXES.has(type)) return false;
    let header = 8;
    if (size === 1) { // 64비트 largesize
      if (pos + 16 > bytes.length || u32be(bytes, pos + 8) !== 0) return false;
      size = u32be(bytes, pos + 12);
      header = 16;
    } else if (size === 0) {
      size = bytes.length - pos; // 파일 끝까지(마지막 박스만 가능)
    }
    if (size < header || pos + size > bytes.length) return false;
    if (first) {
      if (type !== 'ftyp' || size < 16) return false;
      brand = String.fromCharCode(bytes[pos + 8], bytes[pos + 9], bytes[pos + 10], bytes[pos + 11]);
    }
    if (type === 'moov') hasMoov = true;
    if (type === 'mdat') hasMdat = true;
    pos += size;
    first = false;
  }
  if (!hasMoov || !hasMdat || !trailingPaddingOnly(bytes, pos)) return false;
  return ext === 'mov' ? brand === 'qt  ' : MP4_BRANDS.has(brand);
}
// WebM(EBML): EBML 헤더의 DocType가 'webm'이어야 하고(matroska 거부),
// Segment 자식 요소(Info/Tracks/Cluster 등)를 끝까지 걸어 구조를 확인한다.
// MediaRecorder처럼 Segment/Cluster 크기가 unknown인 파일도 자식을 걸어
// 검증하므로, 뒤에 붙인 ZIP/스크립트는 알 수 없는 요소로 거부된다.
function ebmlHeader(bytes, pos, end) {
  if (pos >= end || bytes[pos] === 0) return null;
  let idLen = 1;
  while (idLen <= 4 && !(bytes[pos] >> (8 - idLen) & 1)) idLen++;
  if (idLen > 4 || pos + idLen > end) return null;
  let id = 0;
  for (let i = 0; i < idLen; i++) id = id * 256 + bytes[pos + i];
  const sizePos = pos + idLen;
  if (sizePos >= end || bytes[sizePos] === 0) return null;
  let sizeLen = 1;
  while (sizeLen <= 8 && !(bytes[sizePos] >> (8 - sizeLen) & 1)) sizeLen++;
  if (sizeLen > 8 || sizePos + sizeLen > end) return null;
  let size = bytes[sizePos] & (0xff >> sizeLen);
  let unknown = size === (0xff >> sizeLen);
  for (let i = 1; i < sizeLen; i++) {
    size = size * 256 + bytes[sizePos + i];
    if (bytes[sizePos + i] !== 0xff) unknown = false;
  }
  return { id, size: unknown ? -1 : size, dataPos: sizePos + sizeLen };
}
const EBML_SEGMENT_CHILDREN = new Set([
  0x114d9b74, // SeekHead
  0x1549a966, // Info
  0x1654ae6b, // Tracks
  0x1f43b675, // Cluster
  0x1c53bb6b, // Cues
  0x1941a469, // Attachments
  0x1043a770, // Chapters
  0x1254c367, // Tags
  0xec, // Void
  0xbf, // CRC-32
]);
const EBML_CLUSTER_CHILDREN = new Set([
  0xe7, // Timestamp
  0xa3, // SimpleBlock
  0xa0, // BlockGroup
  0xa7, // Position
  0xab, // PrevSize
  0xec, // Void
  0xbf, // CRC-32
]);
function webmOk(bytes) {
  const end = bytes.length;
  const head = ebmlHeader(bytes, 0, end);
  if (!head || head.id !== 0x1a45dfa3 || head.size < 0) return false;
  const headEnd = head.dataPos + head.size;
  if (headEnd > end) return false;
  let docType = null;
  let pos = head.dataPos;
  while (pos < headEnd) {
    const child = ebmlHeader(bytes, pos, headEnd);
    if (!child || child.size < 0 || child.dataPos + child.size > headEnd) return false;
    if (child.id === 0x4282) { // DocType
      docType = dec.decode(bytes.subarray(child.dataPos, child.dataPos + child.size));
    }
    pos = child.dataPos + child.size;
  }
  if (pos !== headEnd || docType !== 'webm') return false;
  const segment = ebmlHeader(bytes, headEnd, end);
  if (!segment || segment.id !== 0x18538067) return false;
  const segEnd = segment.size < 0 ? end : segment.dataPos + segment.size;
  if (segEnd > end) return false;
  let hasTracks = false;
  let hasCluster = false;
  pos = segment.dataPos;
  while (pos < segEnd) {
    const el = ebmlHeader(bytes, pos, segEnd);
    if (!el || !EBML_SEGMENT_CHILDREN.has(el.id)) return false;
    if (el.id === 0x1654ae6b) hasTracks = true;
    if (el.id === 0x1f43b675) {
      hasCluster = true;
      if (el.size >= 0) {
        if (el.dataPos + el.size > segEnd) return false;
        pos = el.dataPos + el.size;
        continue;
      }
      // unknown 크기 Cluster: 자식을 걷다가 Segment 수준 요소가 나오면 종료
      let cpos = el.dataPos;
      while (cpos < segEnd) {
        const child = ebmlHeader(bytes, cpos, segEnd);
        if (!child) return false;
        if (EBML_SEGMENT_CHILDREN.has(child.id) && !EBML_CLUSTER_CHILDREN.has(child.id)) break;
        if (!EBML_CLUSTER_CHILDREN.has(child.id) || child.size < 0 ||
            child.dataPos + child.size > segEnd) return false;
        cpos = child.dataPos + child.size;
      }
      pos = cpos;
      continue;
    }
    if (el.size < 0 || el.dataPos + el.size > segEnd) return false;
    pos = el.dataPos + el.size;
  }
  return pos === segEnd && hasTracks && hasCluster && trailingPaddingOnly(bytes, segEnd);
}
// 확장자/MIME과 실제 내용이 일치하는지 매직바이트로 검증한다.
// 머리말 시그니처만이 아니라 꼬리 구조(IEND/EOI/트레일러/RIFF 크기/%%EOF)까지
// 확인해, 정상 파일 뒤에 다른 형식을 붙인 폴리글롯 위장을 차단한다.
function attachmentContentOk(ext, bytes) {
  // 실행파일/아카이브 시그니처는 어떤 확장자로 위장해도 차단
  if (startsWithBytes(bytes, [0x4d, 0x5a]) || // MZ (Windows 실행파일)
      startsWithBytes(bytes, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
      startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) || // ZIP 계열
      startsWithBytes(bytes, [0x1f, 0x8b]) || // gzip
      startsWithBytes(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) || // 7z
      startsWithBytes(bytes, [0x52, 0x61, 0x72, 0x21])) return false; // Rar!
  switch (ext) {
    case 'png': {
      if (!startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return false;
      // 첫 청크는 반드시 IHDR(길이 13)여야 한다
      if (!startsWithBytes(bytes, [0x00, 0x00, 0x00, 0x0d], 8) || !asciiAt(bytes, 12, 'IHDR')) return false;
      // IEND 청크(길이 0 + 'IEND' + CRC)로 끝나야 하고 뒤에 붙은 바이트 금지
      const iend = [0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
      for (let i = bytes.length - iend.length; i >= 33; i--) {
        if (startsWithBytes(bytes, iend, i)) return trailingPaddingOnly(bytes, i + iend.length);
      }
      return false;
    }
    case 'jpg':
    case 'jpeg': {
      if (!startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return false;
      // 세그먼트를 파싱해 진짜 EOI 위치를 찾는다(EXIF 썸네일 속 EOI와 구분).
      // 모션포토처럼 EOI 뒤에 영상이 붙은 파일은 허용하되, 뒤쪽이
      // ZIP/실행파일 시그니처로 시작하면 폴리글롯으로 차단한다.
      const eoi = jpegEoiIndex(bytes);
      if (eoi < 0) return false;
      const tail = bytes.subarray(eoi + 2);
      let j = 0;
      while (j < tail.length && tail[j] === 0) j++;
      if (j === tail.length) return true;
      const rest = tail.subarray(j);
      return !startsWithBytes(rest, [0x50, 0x4b, 0x03, 0x04]) &&
        !startsWithBytes(rest, [0x4d, 0x5a]) &&
        !startsWithBytes(rest, [0x7f, 0x45, 0x4c, 0x46]);
    }
    case 'gif': {
      if (!asciiAt(bytes, 0, 'GIF87a') && !asciiAt(bytes, 0, 'GIF89a')) return false;
      // 트레일러(0x3B)로 끝나야 한다. 뒤에 ZIP을 붙인 GIFAR 차단.
      let end = bytes.length;
      while (end > 0 && bytes[end - 1] === 0) end--;
      return end > 13 && bytes[end - 1] === 0x3b;
    }
    case 'webp': {
      if (!asciiAt(bytes, 0, 'RIFF') || !asciiAt(bytes, 8, 'WEBP')) return false;
      // RIFF 크기 필드(리틀엔디언)가 실제 길이와 맞아야 한다
      const riffSize = bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24);
      const riffEnd = 8 + riffSize;
      return riffEnd >= 12 && riffEnd <= bytes.length && trailingPaddingOnly(bytes, riffEnd);
    }
    case 'pdf': {
      if (!asciiAt(bytes, 0, '%PDF-')) return false;
      // %%EOF 마커가 파일 끝부분(마지막 1KB)에 있어야 한다
      const tail = dec.decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
      return tail.includes('%%EOF');
    }
    case 'txt': {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return false; }
      // NUL/제어문자(탭·줄바꿈 제외)가 있으면 바이너리로 본다
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return false;
      // HTML/SVG/XML/스크립트로 위장한 txt 차단 (다운로드는 attachment지만 이중 방어)
      const head = text.replace(/^\ufeff/, '').trimStart().slice(0, 512).toLowerCase();
      if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<svg') ||
          head.startsWith('<?xml') || head.startsWith('<script') || head.startsWith('#!')) return false;
      return true;
    }
    case 'mp4':
    case 'mov': return bmffOk(ext, bytes);
    case 'webm': return webmOk(bytes);
    default: return false;
  }
}
// 단일 Range만 지원한다(영상 재생/탐색용). 다중 Range·형식 오류는
// RFC 9110대로 헤더를 무시하고 전체 응답(null), 범위 밖은 'unsatisfiable'(416).
function parseRangeHeader(header, total) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === '' && match[2] === '')) return null;
  if (total === 0) return 'unsatisfiable';
  if (match[1] === '') { // suffix: 마지막 N바이트
    const suffix = Number(match[2]);
    if (suffix === 0) return 'unsatisfiable';
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(match[1]);
  if (start >= total) return 'unsatisfiable';
  const end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
  if (end < start) return null;
  return { start, end };
}
function attachmentMeta(row) {
  return {
    id: row.id, fileName: row.file_name, mimeType: row.mime_type, size: row.size,
    groupId: row.group_id ?? null, recipientId: row.recipient_id ?? null,
    createdAt: row.created_at, expiresAt: row.expires_at,
  };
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
    (SELECT COUNT(*) FROM shared_character_likes l WHERE l.character_id = sc.id) AS like_count,
    (SELECT COUNT(*) FROM shared_character_favorites f WHERE f.character_id = sc.id) AS favorite_count,
    (SELECT COUNT(*) FROM shared_character_shares s WHERE s.character_id = sc.id) AS share_count,
    COALESCE((SELECT MAX(created_at) FROM (
        SELECT created_at FROM shared_character_likes WHERE character_id = sc.id
        UNION ALL
        SELECT created_at FROM shared_character_shares WHERE character_id = sc.id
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

// AI 사전 심사(선택): Workers AI 바인딩(env.AI)이 있을 때만 실행한다.
// 무료 티어(일 10,000 Neurons, 초과 시 오류로 실패해 과금 없음) 안에서 비전
// 모델로 성적/혐오/잔혹 표현을 플래그만 남긴다. 자동 승인/거절은 절대 하지
// 않으며, 바인딩이 없거나 실패하면 'unavailable'로 두고 관리자 큐가 최종
// 판단한다. 심사 통과(관리자 승인) 전에는 어떤 경우에도 공유판에 노출되지 않는다.
// 한계: 도트 그림은 사진 학습 모델이 오탐/미탐하기 쉽고, 모델이 노골적 내용을
// 거부하거나 쿼터가 소진되면 판정 없이 큐로 넘어간다. 상세는 CHARACTER_MODERATION.md.
const CHARACTER_AI_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const CHARACTER_AI_TIMEOUT_MS = 15_000;
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(enc.encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
// 픽셀 데이터를 흰 배경 PNG(224px, 최근접 확대)로 렌더링해 비전 모델에 넘긴다.
async function renderCharacterPngDataUrl({ size, palette, pixels }) {
  const scale = Math.max(1, Math.floor(224 / size));
  const dim = size * scale;
  const rgb = palette.map((hex) => [
    parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
  ]);
  const raw = new Uint8Array(dim * (1 + dim * 3));
  let pos = 0;
  for (let y = 0; y < dim; y++) {
    raw[pos++] = 0; // 필터 없음
    const srcY = Math.floor(y / scale);
    for (let x = 0; x < dim; x++) {
      const ch = pixels[srcY * size + Math.floor(x / scale)];
      const [r, g, b] = ch === '.' ? [255, 255, 255] : rgb[CUSTOM_PIXEL_ALPHABET.indexOf(ch)];
      raw[pos++] = r; raw[pos++] = g; raw[pos++] = b;
    }
  }
  const compressed = new Uint8Array(await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, dim); ihdrView.setUint32(4, dim);
  ihdr[8] = 8; ihdr[9] = 2; // 8비트 RGB
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk('IHDR', ihdr), ...pngChunk('IDAT', compressed), ...pngChunk('IEND', new Uint8Array(0)),
  ]);
  let bin = '';
  for (let i = 0; i < png.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, png.subarray(i, i + 0x8000));
  }
  return 'data:image/png;base64,' + btoa(bin);
}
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
  const redirect = url.searchParams.get('redirect') ?? ALLOWED_REDIRECTS[0];
  if (!ALLOWED_REDIRECTS.includes(redirect)) return fail(400, 'bad_redirect', origin);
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
    'INSERT INTO oauth_states (state_hash, provider, redirect_uri, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(state), provider, redirect, verifier, Date.now() + OAUTH_STATE_TTL_MS).run();
  return Response.redirect(cfg.authUrl + '?' + params.toString(), 302);
}

// 콜백 실패는 JSON 화면 대신 앱으로 돌려보내고, 원인은 서버 로그에만 남긴다.
// 로그에는 제공자 오류 코드만 넣고 키·코드·토큰 값은 절대 넣지 않는다.
function oauthFail(redirect, provider, stage, detail = {}) {
  console.error(JSON.stringify({ event: 'oauth_fail', provider, stage, ...detail }));
  const target = ALLOWED_REDIRECTS.includes(redirect) ? redirect : ALLOWED_REDIRECTS[0];
  const sep = target.includes('?') ? '&' : '?';
  return Response.redirect(target + sep + 'login_error=' + encodeURIComponent(stage), 302);
}

async function oauthCallback(request, env, provider, origin) {
  const cfg = providerConfig(env, provider);
  if (!cfg) return oauthFail(null, provider, 'provider_not_configured');
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const providerError = url.searchParams.get('error');
  if (!state || (code && code.length > 500)) return oauthFail(null, provider, 'bad_request');
  const stateHash = await sha256Hex(state);
  const saved = await env.DB.prepare(
    'SELECT redirect_uri, code_verifier, expires_at FROM oauth_states WHERE state_hash = ? AND provider = ?')
    .bind(stateHash, provider).first();
  if (saved) await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ?').bind(stateHash).run();
  if (!saved || saved.expires_at < Date.now()) return oauthFail(saved?.redirect_uri, provider, 'bad_state');
  if (providerError || !code) {
    return oauthFail(saved.redirect_uri, provider,
      providerError === 'access_denied' ? 'access_denied' : 'provider_error',
      { providerError: String(providerError ?? 'no_code').slice(0, 60) });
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
    });
  }
  const accessToken = tokenJson.access_token;

  // 최소 정보만 조회: 식별자 + 닉네임
  let providerUserId = null;
  let nickname = 'UnM 친구';
  if (provider === 'kakao') {
    const meRes = await fetch('https://kapi.kakao.com/v2/user/me', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!meRes.ok) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status });
    const me = await meRes.json().catch(() => null);
    if (!me?.id) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status });
    providerUserId = String(me.id);
    nickname = me.kakao_account?.profile?.nickname || me.properties?.nickname || nickname;
  } else {
    const meRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!meRes.ok) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status });
    const me = await meRes.json().catch(() => null);
    if (!me?.sub) return oauthFail(saved.redirect_uri, provider, 'profile_fetch', { status: meRes.status });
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
    userId = identity.user_id;
  } else {
    userId = crypto.randomUUID();
    await db.prepare(
      'INSERT INTO users (id, email, pw_hash, display_name, friend_code, activity_detail_default_v2, created_at) VALUES (?, NULL, NULL, ?, ?, 1, ?)')
      .bind(userId, nickname, await newFriendCode(db), Date.now()).run();
    await db.prepare(
      'INSERT INTO identities (provider, provider_user_id, user_id) VALUES (?, ?, ?)')
      .bind(provider, providerUserId, userId).run();
  }
  // 토큰을 URL에 직접 싣지 않고 1회용 교환 코드만 전달
  const exchange = randomToken(24);
  await db.prepare('INSERT INTO exchange_codes (code_hash, user_id, provider, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(exchange), userId, provider, Date.now() + EXCHANGE_TTL_MS).run();
  const sep = saved.redirect_uri.includes('?') ? '&' : '?';
  return Response.redirect(saved.redirect_uri + sep + 'code=' + encodeURIComponent(exchange), 302);
}

// ---------- 메인 핸들러 ----------
export async function handle(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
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
    if (origin && ALLOWED_ORIGINS.has(origin)) h['Access-Control-Allow-Credentials'] = 'true';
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
      return json(200, {
        minVersionCode: Number(env.MIN_VERSION_CODE ?? 0),
        latestVersionCode: Number(env.LATEST_VERSION_CODE ?? 46),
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
      const attemptKey = await sha256Hex('reset|' + email + '|' + ip);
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
        const key = await sha256Hex('mail-reset|' + email + '|' + ip);
        const now = Date.now();
        const attempt = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?')
          .bind(key).first();
        const inWindow = attempt && now - attempt.window_start < 3600_000;
        if (!inWindow || attempt.count < MAIL_SEND_MAX_PER_HOUR) {
          if (!inWindow) {
            await db.prepare(
              'INSERT INTO login_attempts (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start')
              .bind(key, now).run();
          } else {
            await db.prepare('UPDATE login_attempts SET count = count + 1 WHERE key = ?').bind(key).run();
          }
          const user = await db.prepare(
            'SELECT id, email FROM users WHERE email = ? AND pw_hash IS NOT NULL').bind(email).first();
          if (user) await sendResetMail(env, db, user);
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
      const row = await db.prepare('SELECT user_id, provider, expires_at FROM exchange_codes WHERE code_hash = ?')
        .bind(codeHash).first();
      if (row) await db.prepare('DELETE FROM exchange_codes WHERE code_hash = ?').bind(codeHash).run();
      if (!row || row.expires_at < Date.now()) return fail(401, 'invalid_code', origin);
      const user = await db.prepare(`SELECT id, email, email_verified_at, display_name, friend_code, character_variant, character_color, activity_share, activity_text, activity_detail_share, activity_detail_text, activity_detail_url, custom_character_source, custom_character_id,
          (pw_hash IS NOT NULL) AS has_pw,
          (SELECT i.provider FROM identities i WHERE i.user_id = users.id ORDER BY i.provider LIMIT 1) AS identity_provider
        FROM users WHERE id = ?`)
        .bind(row.user_id).first();
      if (!user) return fail(401, 'invalid_code', origin);
      // 구 교환 코드(provider NULL)는 pw_hash/identity로 추론한다.
      user.auth_provider = normalizeAuthProvider(row.provider) ?? authProviderOf(user);
      user.custom_character = await appliedCustomCharacter(db, user);
      return sessionResponse(200, await createSession(db, user.id, user.auth_provider), publicUser(user), origin, request);
    }

    if (method === 'POST' && path === '/auth/register') {
      const body = await readJsonBody(request);
      if (!body || !validEmail(body.email) || !validPassword(body.password) || !validName(body.name)) {
        return fail(400, 'invalid_input', origin);
      }
      const email = body.email.trim().toLowerCase();
      const exists = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
      if (exists) return fail(409, 'email_taken', origin);
      const id = crypto.randomUUID();
      // 복구 코드: 메일 발송 없이 비밀번호를 재설정하는 수단. 해시만 저장하고
      // 원문은 가입 응답으로 한 번만 보여준다.
      const recoveryCode = newRecoveryCode();
      await db.prepare(
        'INSERT INTO users (id, email, pw_hash, display_name, friend_code, recovery_hash, activity_detail_default_v2, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
        .bind(id, email, await hashPassword(body.password, env.PEPPER),
          cleanName(body.name), await newFriendCode(db),
          await recoveryHash(recoveryCode, env.PEPPER), Date.now()).run();
      const user = { id, email, display_name: cleanName(body.name), friend_code: null, auth_provider: 'email' };
      const saved = await db.prepare('SELECT friend_code FROM users WHERE id = ?').bind(id).first();
      user.friend_code = saved.friend_code;
      // 메일 연동이 있으면 인증 메일을 보낸다. 실패해도 가입은 막지 않는다
      // (설정에서 다시 보내기 가능, 복구 코드는 그대로 유효).
      const mailStatus = await sendVerificationMail(env, db, user);
      return sessionResponse(201, await createSession(db, id, 'email'), publicUser(user), origin, request,
        {
          recoveryCode,
          verificationEmailSent: mailStatus === 'sent',
          verificationEmail: mailGuidance(mailStatus),
        });
    }

    if (method === 'POST' && path === '/auth/login') {
      const body = await readJsonBody(request);
      if (!body || !validEmail(body.email) || typeof body.password !== 'string' || body.password.length > 128) {
        return fail(400, 'invalid_input', origin);
      }
      const email = body.email.trim().toLowerCase();
      const attemptKey = await sha256Hex(email + '|' + ip);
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
            'pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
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
      user.auth_provider = 'email';
      user.custom_character = await appliedCustomCharacter(db, user);
      if (attempt) {
        await db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(attemptKey).run();
      }
      return sessionResponse(200, await createSession(db, user.id, 'email'), publicUser(user), origin, request);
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

    // 기존 localStorage 토큰을 httpOnly 쿠키로 옮기는 1회 교환(웹 마이그레이션).
    // 새 세션을 쿠키로 발급하고 옛 세션은 폐기해 localStorage에 남은 원문을 무효화한다.
    if (method === 'POST' && path === '/auth/session-cookie') {
      const old = requestToken(request, origin);
      const token = await createSession(db, me.id, authProviderOf(me));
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
      const mailStatus = await sendVerificationMail(env, db, me);
      if (mailStatus !== 'sent') {
        return json(502, {
          ok: false, error: 'mail_send_failed', ...mailGuidance(mailStatus),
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
        me.activity_detail_default_v2 === 1;
      if (!unchanged) {
        await db.prepare(
          'UPDATE users SET activity_share = ?, activity_text = ?, activity_detail_share = ?, activity_detail_text = ?, activity_detail_url = ?, activity_detail_default_v2 = 1 WHERE id = ?')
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
        activityDetailUrl: detailUrl, user,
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
      // 소유 그룹은 최선임 멤버에게 승계(혼자면 삭제)한 뒤 계정 삭제
      await transferOwnedGroups(db, me.id);
      await clearAppliedCharactersOfOwner(db, me.id);
      await purgeUserAttachments(db, me.id);
      await db.prepare('DELETE FROM users WHERE id = ?').bind(me.id).run();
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
      const buffer = await readBodyCapped(request, ATTACHMENT_MAX_BYTES);
      if (!buffer) return fail(413, 'file_too_large', origin);
      if (buffer.byteLength === 0) return fail(400, 'invalid_input', origin);
      if (!attachmentContentOk(named.ext, new Uint8Array(buffer))) {
        return fail(415, 'unsupported_file_type', origin);
      }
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
      if (origin && ALLOWED_ORIGINS.has(origin)) {
        headers['Access-Control-Allow-Origin'] = origin;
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
      const res = await db.prepare(
        'INSERT INTO events (from_id, to_id, type, body, attachment_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(me.id, body.to, body.type, text, attachmentId, Date.now()).run();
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
      const joinFailKey = await sha256Hex('group-join|' + me.id + '|' + ip + '\0' + env.PEPPER);
      const joinIpFailKey = await sha256Hex('group-join-ip|' + ip + '\0' + env.PEPPER);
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
           AND EXISTS (SELECT 1 FROM groups WHERE id = ? AND invite_code_hash = ?)`)
        .bind(group.id, me.id, me.id, GROUP_VISIBLE_LIMIT, now,
          group.id, GROUP_CAPACITY, me.id, GROUP_MEMBERSHIP_LIMIT,
          group.id, me.id, group.id, hash).run();
      if (!joined.meta || joined.meta.changes === 0) {
        // 경합으로 실패한 경우 사유를 다시 진단
        if (await myGroupRow(db, group.id, me.id)) return fail(409, 'already_member', origin);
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
      const res = await db.prepare(
        "DELETE FROM group_members WHERE group_id = ? AND user_id = ? AND role <> 'owner'")
        .bind(row.id, groupKick[2]).run();
      if (!res.meta || res.meta.changes === 0) return fail(404, 'not_found', origin);
      return json(200, { ok: true }, origin);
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
      const res = await db.prepare(
        `INSERT INTO events (from_id, to_id, type, body, group_id, attachment_id, created_at)
         SELECT ?, gm.user_id, ?, ?, ?, ?, ?
         FROM group_members gm
         WHERE gm.group_id = ? AND gm.user_id <> ?
           AND NOT EXISTS (SELECT 1 FROM blocks b
             WHERE (b.blocker_id = ? AND b.blocked_id = gm.user_id)
                OR (b.blocker_id = gm.user_id AND b.blocked_id = ?))`)
        .bind(me.id, body.type, text, row.id, attachmentId, Date.now(), row.id, me.id, me.id, me.id).run();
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
        const removed = await db.prepare(
          'DELETE FROM shared_character_likes WHERE character_id = ? AND user_id = ?')
          .bind(characterId, me.id).run();
        let liked = false;
        if (!removed.meta || removed.meta.changes === 0) {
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
      await db.prepare(
        `INSERT INTO shared_character_reports (character_id, reporter_id, reason, created_at)
         VALUES (?, ?, ?, ?)`)
        .bind(characterId, me.id,
          typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null,
          Date.now()).run();
      const open = await db.prepare(
        `SELECT COUNT(DISTINCT reporter_id) c FROM shared_character_reports
         WHERE character_id = ? AND status = 'open'`)
        .bind(characterId).first();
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
      const audit = async (action, targetId, detail) => {
        await db.prepare('INSERT INTO audit_log (admin_id, action, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(me.id, action, targetId ?? null, detail ?? null, Date.now()).run();
      };
      if (method === 'GET' && path === '/admin/users') {
        // 최소 메타데이터만: 개수 기록·채팅 내용은 조회하지 않는다
        const rows = await db.prepare(
          `SELECT u.id, u.email, u.display_name, u.friend_code, u.status, u.created_at, u.last_active_at,
             (SELECT GROUP_CONCAT(provider) FROM identities i WHERE i.user_id = u.id) AS providers,
             (SELECT COUNT(*) FROM friendships f WHERE f.status = 'accepted'
                AND (f.requester_id = u.id OR f.addressee_id = u.id)) AS friend_count,
             (SELECT COUNT(*) FROM reports r WHERE r.target_id = u.id AND r.status = 'open') AS open_reports
           FROM users u ORDER BY u.created_at DESC LIMIT 200`).all();
        return json(200, { users: rows.results }, origin);
      }
      const adminAction = path.match(/^\/admin\/users\/([A-Za-z0-9-]{8,64})\/(suspend|unsuspend|delete)$/);
      if (method === 'POST' && adminAction) {
        const [, targetId, action] = adminAction;
        if (targetId === me.id) return fail(400, 'self', origin);
        const target = await db.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
        if (!target) return fail(404, 'not_found', origin);
        if (action === 'delete') {
          await transferOwnedGroups(db, targetId);
          await clearAppliedCharactersOfOwner(db, targetId);
          await purgeUserAttachments(db, targetId);
          await db.prepare('DELETE FROM users WHERE id = ?').bind(targetId).run();
        } else {
          await db.prepare('UPDATE users SET status = ? WHERE id = ?')
            .bind(action === 'suspend' ? 'suspended' : 'active', targetId).run();
          if (action === 'suspend') {
            await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
          }
        }
        await audit(action, targetId, null);
        return json(200, { ok: true, action }, origin);
      }
      if (method === 'GET' && path === '/admin/reports') {
        const rows = await db.prepare(
          `SELECT r.id, r.reason, r.status, r.created_at,
             ru.display_name AS reporter_name, tu.id AS target_id, tu.display_name AS target_name
           FROM reports r JOIN users ru ON ru.id = r.reporter_id JOIN users tu ON tu.id = r.target_id
           ORDER BY r.created_at DESC LIMIT 100`).all();
        return json(200, { reports: rows.results }, origin);
      }
      const reportResolve = path.match(/^\/admin\/reports\/(\d+)\/resolve$/);
      if (method === 'POST' && reportResolve) {
        const res = await db.prepare("UPDATE reports SET status = 'resolved' WHERE id = ?")
          .bind(Number(reportResolve[1])).run();
        if (!res.meta || res.meta.changes === 0) return fail(404, 'not_found', origin);
        await audit('resolve_report', null, reportResolve[1]);
        return json(200, { ok: true }, origin);
      }
      if (method === 'GET' && path === '/admin/audit') {
        const rows = await db.prepare(
          'SELECT id, admin_id, action, target_id, detail, created_at FROM audit_log ORDER BY id DESC LIMIT 100').all();
        return json(200, { audit: rows.results }, origin);
      }
      if (method === 'POST' && path === '/admin/notices') {
        const body = await readJsonBody(request);
        if (!body || typeof body.title !== 'string' || body.title.trim().length === 0 || body.title.length > 100 ||
            typeof body.body !== 'string' || body.body.length > 1000) return fail(400, 'invalid_input', origin);
        const res = await db.prepare('INSERT INTO notices (title, body, created_at) VALUES (?, ?, ?)')
          .bind(body.title.trim(), body.body, Date.now()).run();
        await audit('create_notice', null, body.title.trim());
        return json(201, { ok: true, id: res.meta?.last_row_id ?? null }, origin);
      }
      const noticeOff = path.match(/^\/admin\/notices\/(\d+)\/deactivate$/);
      if (method === 'POST' && noticeOff) {
        await db.prepare('UPDATE notices SET active = 0 WHERE id = ?').bind(Number(noticeOff[1])).run();
        await audit('deactivate_notice', null, noticeOff[1]);
        return json(200, { ok: true }, origin);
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
        const body = method === 'POST' ? await readJsonBody(request) : {};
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
        await audit(`${action}_character`, characterId, reason);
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
        const [users, events24h, attachments, attachmentBytes, backups, groups] =
          await Promise.all([
            one('SELECT COUNT(*) c FROM users'),
            one('SELECT COUNT(*) c FROM events WHERE created_at >= ?', dayAgo),
            one('SELECT COUNT(*) c FROM attachments WHERE expires_at > ?', nowMs),
            one('SELECT COALESCE(SUM(size),0) c FROM attachments WHERE expires_at > ?', nowMs),
            one('SELECT COUNT(*) c FROM backups'),
            one('SELECT COUNT(*) c FROM groups'),
          ]);
        return json(200, {
          users, events24h, attachments, attachmentBytes, backups, groups,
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
        const K = 5;
        const suppress = (n) => (n < K ? null : n);
        const now = Date.now();
        const day = 86400_000;
        const total = await db.prepare('SELECT COUNT(*) c FROM users').first();
        const signups = await db.prepare(
          `SELECT date(created_at/1000, 'unixepoch') d, COUNT(*) c FROM users
           WHERE created_at >= ? GROUP BY d ORDER BY d`).bind(now - 30 * day).all();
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
        const avgCounts = await db.prepare(
          `SELECT date, AVG(count) avg, COUNT(DISTINCT owner_id) owners FROM counts
           WHERE date >= date('now', '-30 days') GROUP BY date ORDER BY date`).all();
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
        const features = await db.prepare(
          `SELECT name, SUM(total) total FROM feature_daily
           WHERE date >= date('now','-7 days') GROUP BY name`).all();
        const streaks = await db.prepare(
          `SELECT COUNT(*) users_with_counts, AVG(days) avg_days FROM (
             SELECT owner_id, COUNT(DISTINCT date) days FROM counts GROUP BY owner_id)`).first();
        return json(200, {
          totalUsers: suppress(total.c),
          retentionD1: await retention(1),
          retentionD7: await retention(7),
          retentionD14: await retention(14),
          platformDistribution: platforms.results.map((r) => ({ platform: r.platform, count: suppress(r.c) })),
          versionDistribution: versions.results.map((r) => ({ version: r.app_version, count: suppress(r.c) })),
          featureUsage7d: features.results.map((r) => ({ name: r.name, total: r.total < K ? null : r.total })),
          recordStreak: streaks.users_with_counts < K ? null
            : { users: streaks.users_with_counts, avgRecordedDays: Math.round(streaks.avg_days * 10) / 10 },
          signupsByDay: signups.results.map((r) => ({ date: r.d, count: suppress(r.c) })),
          dau: await active(1), wau: await active(7), mau: await active(30),
          modeDistribution: modes.results.map((r) => ({ mode: r.mode, count: suppress(r.c) })),
          retention7d: cohort.c < K ? null : Math.round((retained.c / cohort.c) * 1000) / 1000,
          avgCountByDay: avgCounts.results.map((r) => ({
            date: r.date, avg: r.owners < K ? null : Math.round(r.avg * 100) / 100,
          })),
          events7d: eventTypes.results.map((r) => ({ type: r.type, count: suppress(r.c) })),
          errors7d: (await db.prepare(
            `SELECT code, SUM(total) total FROM error_daily WHERE date >= date('now','-7 days') GROUP BY code`).all())
            .results.map((r) => ({ code: r.code, total: r.total < K ? null : r.total })),
          paceToggle: await (async () => {
            const rows = await db.prepare(
              `SELECT name, SUM(total) total FROM feature_daily
               WHERE name IN ('pace_on','pace_off') AND date >= date('now','-14 days') GROUP BY name`).all();
            const on = rows.results.find((r) => r.name === 'pace_on')?.total ?? 0;
            const off = rows.results.find((r) => r.name === 'pace_off')?.total ?? 0;
            return on + off < K ? null : { on, off, offRatio: Math.round((off / (on + off)) * 1000) / 1000 };
          })(),
          note: '5명 미만 집단은 재식별 방지를 위해 숨김(null). 평균 개수는 공유 동의자 기준이라 전체 평균이 아님.',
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
// 첨부 원본 30일 만료, activity_days 180일, 만료 세션/상태/교환코드, 오래된 로그인 시도.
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
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
  async scheduled(event, env) {
    await cleanup(env);
  },
};
