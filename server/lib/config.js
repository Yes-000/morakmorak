// UnM 서버 한도/제한값과 공용 상수. worker.js에서 분리(동작 변경 없음).
// 값 변경은 여기서만 한다. 배포는 deploy.mjs가 lib/*.js를 함께 올린다.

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
  // 메일 발송 남용 방지(2026-12-21 감사): 계정/이메일 해시/IP 시간당 상한과
  // 전역 일일 상한을 모두 통과해야 실제 발송한다. 재설정 요청은 초과해도
  // 응답이 같은 202라 계정 존재/제한 여부를 드러내지 않는다.
  // 전역 상한 기본 250은 Brevo 무료 하루 300통에 여유를 둔 값이며
  // env MAIL_DAILY_LIMIT로 조정할 수 있다.
  mailSendMaxPerHour: 3, // (구 상수, 이메일 해시 상한과 동일)
  mailPerAccountPerHour: 3,
  mailPerEmailPerHour: 3,
  mailPerIpPerHour: 10,
  mailGlobalPerDay: 250,
  // 관리자 민감 작업 재인증: 마지막 인증(로그인/재인증) 후 이 시간 안이어야 한다.
  adminReauthWindowMs: 15 * 60 * 1000,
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
  // 담합 방지(2026-12-22): 본인 좋아요는 랭킹에서 제외하고, 하루 좋아요/
  // 신고 상한으로 다계정·품앗이 몰표를 늦춘다. 자동 숨김은 가입 후
  // 일정 시간이 지난 신고자만 세어 갓 만든 계정 5개로 숨기는 것을 막는다
  // (신규 계정 신고 자체는 기록되어 관리자 큐에 보인다).
  characterLikesPerDayMax: 100,
  characterReportsPerDayMax: 20,
  characterReportAutoHideMinAccountAgeMs: 24 * 3600 * 1000,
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
  // 보관기간 cleanup(2026-12-21 감사): 감사 로그는 분쟁 확인용으로 길게,
  // 집계/해결 신고/대기 친구요청/비활성 공지는 아래 기간 뒤 정리한다.
  retentionAuditLogDays: 365,
  retentionFeatureDailyDays: 365,
  retentionErrorDailyDays: 180,
  retentionResolvedUserReportDays: 180,
  retentionPendingFriendshipDays: 90,
  retentionInactiveNoticeDays: 365,
});

export const SESSION_TTL_MS = CONFIG.sessionTtlMs;
export const SESSION_COOKIE = 'unm_session';
export const EMAIL_VERIFY_TTL_MS = CONFIG.emailVerifyTtlMs;
export const EMAIL_RESET_TTL_MS = CONFIG.emailResetTtlMs;
export const MAIL_SEND_MAX_PER_HOUR = CONFIG.mailSendMaxPerHour;
export const BACKUP_CIPHER_PREFIX = 'enc:v1:';
export const OAUTH_STATE_TTL_MS = CONFIG.oauthStateTtlMs;
export const EXCHANGE_TTL_MS = CONFIG.exchangeTtlMs;
export const PBKDF2_ITERATIONS = CONFIG.pbkdf2Iterations;
export const LOGIN_MAX_FAILS = CONFIG.loginMaxFails;
export const LOGIN_WINDOW_MS = CONFIG.loginWindowMs;
export const MAX_BODY_BYTES = CONFIG.maxBodyBytes;
export const GROUP_CAPACITY = CONFIG.groupCapacity;
export const GROUP_VISIBLE_LIMIT = CONFIG.groupVisibleLimit;
export const GROUP_MEMBERSHIP_LIMIT = CONFIG.groupMembershipLimit;
export const GROUP_JOIN_ATTEMPTS_PER_DAY = CONFIG.groupJoinAttemptsPerDay;
export const GROUP_CREATES_PER_DAY = CONFIG.groupCreatesPerDay;
export const GROUP_JOIN_FAIL_MAX = CONFIG.groupJoinFailMax;
export const GROUP_JOIN_IP_FAIL_MAX = CONFIG.groupJoinIpFailMax;
export const GROUP_JOIN_FAIL_WINDOW_MS = CONFIG.groupJoinFailWindowMs;
// 그룹 생성 멱등성: 렉으로 인한 중복 클릭/재시도가 그룹을 여러 개 만들지 않게 한다.
// - clientRequestId(생성 의도 1건당 클라이언트가 발급하는 키)가 있으면
//   같은 사용자+같은 키 재요청은 기존 그룹을 반환한다(기간 제한 없음).
// - 키가 없는 구버전 클라이언트는 10초 안에 본인이 만든 동명 그룹이 있으면
//   그 그룹을 반환한다. 의도적인 동명 그룹 2개째를 10초 안에 만드는 경우는
//   사실상 없고, 키를 보내는 클라이언트는 키가 다르면 동명이라도 새로 만든다.
export const GROUP_CREATE_DEDUPE_WINDOW_MS = CONFIG.groupCreateDedupeWindowMs;
export const CLIENT_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const CHARACTER_VARIANTS = new Set([
  'cushion', 'tteok', 'sprout', 'cloud', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy',
]);
export const CHARACTER_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
// 자체 캐릭터 규칙: 그리드 14/28/56 중 선택, 팔레트 최대 36색(#RRGGBB),
// 픽셀은 길이 size*size 문자열로 '.'=투명, '0'-'9','a'-'z'가 팔레트 인덱스 0-35.
export const CUSTOM_CHARACTER_SIZES = new Set([14, 28, 56]);
export const CUSTOM_PALETTE_MAX = CONFIG.customPaletteMax;
export const CUSTOM_PIXEL_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
export const SHARED_CHARACTER_DAILY_LIMIT = CONFIG.sharedCharacterDailyLimit;
export const SHARED_CHARACTER_TOTAL_LIMIT = CONFIG.sharedCharacterTotalLimit;
export const MY_CUSTOM_CHARACTER_LIMIT = CONFIG.myCustomCharacterLimit;
export const CHARACTER_FAVORITE_LIMIT = CONFIG.characterFavoriteLimit;
export const CHARACTER_REPORT_AUTO_HIDE = CONFIG.characterReportAutoHide;
export const CHARACTER_LIKES_PER_DAY_MAX = CONFIG.characterLikesPerDayMax;
export const CHARACTER_REPORTS_PER_DAY_MAX = CONFIG.characterReportsPerDayMax;
export const CHARACTER_REPORT_AUTO_HIDE_MIN_ACCOUNT_AGE_MS =
  CONFIG.characterReportAutoHideMinAccountAgeMs;
export const CHARACTER_LIST_MAX_LIMIT = CONFIG.characterListMaxLimit;
export const ATTACHMENT_MAX_BYTES = CONFIG.attachmentMaxBytes;
export const ATTACHMENT_USER_MAX_BYTES = CONFIG.attachmentUserMaxBytes;
export const ATTACHMENT_USER_MAX_COUNT = CONFIG.attachmentUserMaxCount;
export const ATTACHMENT_TTL_MS = CONFIG.attachmentTtlMs;
// CORS/복귀 주소: 운영 기본값에는 localhost가 없다(2026-12-21 감사).
// 로컬 개발에서만 env ALLOW_LOCALHOST_ORIGINS=1 로 켜고, 추가 운영
// Origin은 env EXTRA_ALLOWED_ORIGINS(쉼표 구분, https만)로 더한다.
export const ALLOWED_ORIGINS = new Set([
  'https://morakmorak.pages.dev',
]);
export const LOCALHOST_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
function localhostAllowed(env) {
  return env?.ALLOW_LOCALHOST_ORIGINS === '1' || env?.ALLOW_LOCALHOST_ORIGINS === 'true';
}
export function allowedOrigins(env) {
  const set = new Set(ALLOWED_ORIGINS);
  if (localhostAllowed(env)) for (const o of LOCALHOST_ORIGINS) set.add(o);
  for (const raw of String(env?.EXTRA_ALLOWED_ORIGINS ?? '').split(',')) {
    const origin = raw.trim();
    // https Origin만 추가 허용한다(경로/와일드카드 금지).
    if (/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(origin)) set.add(origin);
  }
  return set;
}
// 소셜 로그인 후 복귀 주소 allowlist (오픈 리다이렉트 차단)
export const ALLOWED_REDIRECTS = [
  'https://morakmorak.pages.dev/auth-callback',
  'morakmorak://auth',
];
export function allowedRedirects(env) {
  const list = [...ALLOWED_REDIRECTS];
  if (localhostAllowed(env)) list.push('http://localhost:5173/auth-callback');
  return list;
}
// 가입 필수 동의 문서 버전. app/public/terms.html·privacy.html의 시행일과
// 같아야 하고, 클라이언트(웹 api.ts/데스크톱 Account.tsx/Android
// AccountLogic.kt) 상수도 함께 올려야 한다. 서버는 가입 시 이 버전과
// 정확히 같은 동의를 보낸 경우에만 계정을 만들고 user_consents에 기록한다.
export const TERMS_VERSION = '2026-12-21';
export const PRIVACY_VERSION = '2026-12-22';

// 세부 활동 고지 문구: 기본값은 사용자 지시로 켜짐을 유지하되, 상위 활동
// 공유를 켜기 전에 클라이언트가 이 문구를 그대로 보여줄 수 있게 응답에 싣는다.
export const ACTIVITY_DETAIL_NOTICE =
  '활동 공유를 켜면 세부 활동(곡명·영상 제목·링크)도 기본으로 함께 보여요. ' +
  '세부는 눈 토글로 끌 수 있고, 끄면 서버에 저장되지 않아요.';
