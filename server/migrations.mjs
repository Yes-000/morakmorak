// 명명 마이그레이션 목록 (deploy.mjs 전용, Node에서만 읽는다).
// 규칙:
// - id는 한 번 정하면 바꾸지 않는다. 이미 적용된 마이그레이션의 sql을
//   수정하면 체크섬이 달라져 deploy가 중단된다(새 마이그레이션을 추가할 것).
// - schema.sql보다 먼저 적용된다. schema.sql의 CREATE INDEX가 참조하는
//   컬럼은 여기서 ALTER로 먼저 추가해야 기존 DB에서 스키마 적용이 된다.
// - 신규 DB에서는 테이블이 없어 ALTER가 실패하는데, 뒤의 schema.sql이
//   컬럼까지 전부 만들므로 deploy가 'table_absent_schema_creates'로
//   기록하고 넘어간다. 중복 컬럼/이미 존재도 같은 방식으로 기록한다.
//   그 외 오류는 진짜 실패로 보고 배포를 중단한다.
import { createHash } from 'node:crypto';

const DEFS = [
  ['0001_users_status', "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'"],
  ['0002_users_last_active_at', 'ALTER TABLE users ADD COLUMN last_active_at INTEGER'],
  ['0003_users_mode', 'ALTER TABLE users ADD COLUMN mode TEXT'],
  ['0004_users_stats_consent', 'ALTER TABLE users ADD COLUMN stats_consent INTEGER NOT NULL DEFAULT 0'],
  ['0005_users_recovery_hash', 'ALTER TABLE users ADD COLUMN recovery_hash TEXT'],
  ['0006_users_character_variant', "ALTER TABLE users ADD COLUMN character_variant TEXT DEFAULT 'cushion'"],
  ['0007_users_character_color', "ALTER TABLE users ADD COLUMN character_color TEXT DEFAULT '#F3E5C8'"],
  ['0008_events_group_id', 'ALTER TABLE events ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE SET NULL'],
  // 닉네임 동기화/활동 공유/파일 첨부(2026-12-19).
  // activity_share 기본 0이라 기존 사용자는 활동 공유 꺼짐 상태로 시작한다.
  ['0009_users_activity_share', 'ALTER TABLE users ADD COLUMN activity_share INTEGER NOT NULL DEFAULT 0'],
  ['0010_users_activity_text', 'ALTER TABLE users ADD COLUMN activity_text TEXT'],
  // 활동 2단계: 세부(곡명·영상 제목)는 눈 토글, 기본 켜짐(사용자 지시).
  ['0011_users_activity_detail_share', 'ALTER TABLE users ADD COLUMN activity_detail_share INTEGER NOT NULL DEFAULT 1'],
  // 세부 기본값 켜짐 마이그레이션 표시. 기존 행은 0으로 들어오고,
  // 0013 UPDATE가 한 번만 켜짐으로 옮긴 뒤 표시를 1로 남긴다.
  // 이후 사용자가 직접 끈 선택은 표시가 있어 재배포에도 존중된다.
  // 신규 계정은 worker INSERT가 표시를 1로 넣어 기본 켜짐으로 시작한다.
  ['0012_users_activity_detail_default_v2', 'ALTER TABLE users ADD COLUMN activity_detail_default_v2 INTEGER NOT NULL DEFAULT 0'],
  ['0013_activity_detail_default_on', 'UPDATE users SET activity_detail_share = 1, activity_detail_default_v2 = 1 WHERE activity_detail_default_v2 = 0'],
  ['0014_users_activity_detail_text', 'ALTER TABLE users ADD COLUMN activity_detail_text TEXT'],
  ['0015_users_activity_detail_url', 'ALTER TABLE users ADD COLUMN activity_detail_url TEXT'],
  // attachments 테이블은 뒤의 schema.sql이 만들므로 FK 없이 컬럼만 추가한다
  // (신규 DB는 schema.sql의 FK 있는 정의로 생성됨. 고아 id는 조회 JOIN이 걸러낸다).
  ['0016_events_attachment_id', 'ALTER TABLE events ADD COLUMN attachment_id TEXT'],
  // 그룹 생성 멱등 키. schema.sql의 유니크 인덱스보다 먼저 컬럼이 있어야 한다.
  ['0017_groups_client_request_id', 'ALTER TABLE groups ADD COLUMN client_request_id TEXT'],
  // 자체 캐릭터 공유: 적용 참조 컬럼. 새 테이블은 schema.sql이 만든다.
  ['0018_users_custom_character_source', 'ALTER TABLE users ADD COLUMN custom_character_source TEXT'],
  // 이메일 인증: 기존 사용자는 NULL=미확인으로 시작, 로그인 무차단.
  ['0019_users_email_verified_at', 'ALTER TABLE users ADD COLUMN email_verified_at INTEGER'],
  ['0020_users_custom_character_id', 'ALTER TABLE users ADD COLUMN custom_character_id TEXT'],
  // shared_characters가 이미 있는 DB(부분 배포 등)에 심사 컬럼 보강.
  ['0021_shared_characters_ai_verdict', 'ALTER TABLE shared_characters ADD COLUMN ai_verdict TEXT'],
  ['0022_shared_characters_ai_reason', 'ALTER TABLE shared_characters ADD COLUMN ai_reason TEXT'],
  ['0023_shared_characters_moderation_note', 'ALTER TABLE shared_characters ADD COLUMN moderation_note TEXT'],
  ['0024_shared_characters_reviewed_by', 'ALTER TABLE shared_characters ADD COLUMN reviewed_by TEXT'],
  ['0025_shared_characters_reviewed_at', 'ALTER TABLE shared_characters ADD COLUMN reviewed_at INTEGER'],
  // 로그인 수단 표시 + 고정 그룹코드.
  // sessions.provider가 NULL인 구 세션은 worker가 pw_hash/identity로 추론한다.
  ['0026_sessions_provider', 'ALTER TABLE sessions ADD COLUMN provider TEXT'],
  ['0027_exchange_codes_provider', 'ALTER TABLE exchange_codes ADD COLUMN provider TEXT'],
  // invite_code_plain이 NULL인 구 그룹은 목록 조회 시 worker가 한 번만
  // 새 고정 코드를 생성해 plain+hash를 채우고 만료를 제거한다.
  ['0028_groups_invite_code_plain', 'ALTER TABLE groups ADD COLUMN invite_code_plain TEXT'],
  // ---- 2026-12-21 감사 ----
  // 세션 목록/기기별 폐기/관리자 재인증
  ['0029_sessions_session_id', 'ALTER TABLE sessions ADD COLUMN session_id TEXT'],
  ['0030_sessions_device_label', 'ALTER TABLE sessions ADD COLUMN device_label TEXT'],
  ['0031_sessions_auth_at', 'ALTER TABLE sessions ADD COLUMN auth_at INTEGER'],
  ['0032_sessions_last_seen_at', 'ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER'],
  // 구 세션은 토큰 해시를 공개 식별자로 백필한다(schema.sql 유니크 인덱스 전).
  ['0033_sessions_session_id_backfill', 'UPDATE sessions SET session_id = token_hash WHERE session_id IS NULL'],
  // 딥링크 교환코드 기기 바인딩
  ['0034_oauth_states_device_code_challenge', 'ALTER TABLE oauth_states ADD COLUMN device_code_challenge TEXT'],
  ['0035_exchange_codes_device_code_challenge', 'ALTER TABLE exchange_codes ADD COLUMN device_code_challenge TEXT'],
  // 채팅 이벤트 clientRequestId 멱등
  ['0036_events_client_request_id', 'ALTER TABLE events ADD COLUMN client_request_id TEXT'],
  // 강퇴 재가입 차단 (schema.sql에도 같은 정의가 있어 신규 DB는 그쪽이 만든다)
  ['0037_group_bans_table', `CREATE TABLE IF NOT EXISTS group_bans (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    banned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, user_id)
  )`],
  // 가입 필수 동의 기록 (schema.sql에도 같은 정의가 있어 신규 DB는 그쪽이 만든다).
  // 기존 사용자는 행 없이 시작하며 소급 동의를 강제하지 않는다.
  ['0038_user_consents_table', `CREATE TABLE IF NOT EXISTS user_consents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    terms_version TEXT NOT NULL,
    privacy_version TEXT NOT NULL,
    agreed_at INTEGER NOT NULL,
    signup_source TEXT NOT NULL,
    signup_platform TEXT,
    UNIQUE (user_id, terms_version, privacy_version)
  )`],
  // 소셜 가입 동의는 OAuth 시작 화면 체크를 state에 실어 콜백까지 전파한다.
  ['0039_oauth_states_consent_terms_version', 'ALTER TABLE oauth_states ADD COLUMN consent_terms_version TEXT'],
  ['0040_oauth_states_consent_privacy_version', 'ALTER TABLE oauth_states ADD COLUMN consent_privacy_version TEXT'],
  ['0041_oauth_states_signup_platform', 'ALTER TABLE oauth_states ADD COLUMN signup_platform TEXT'],
  // 상위 활동 공유 기본 켜짐(사용자 지시 2026-12-25). 기존 행은 표시 0으로
  // 들어오고 0043이 한 번만 켜짐으로 옮긴다. 이후 직접 끈 선택은 존중.
  ['0042_users_activity_share_default_v2', 'ALTER TABLE users ADD COLUMN activity_share_default_v2 INTEGER NOT NULL DEFAULT 0'],
  ['0043_activity_share_default_on', 'UPDATE users SET activity_share = 1, activity_share_default_v2 = 1 WHERE activity_share_default_v2 = 0'],
];

export function migrationChecksum(sql) {
  return createHash('sha256').update(sql).digest('hex');
}

export const MIGRATIONS = DEFS.map(([id, sql]) => ({
  id,
  sql,
  checksum: migrationChecksum(sql),
}));

// 마이그레이션 실행 오류 분류: 중복 컬럼/이미 존재/테이블 없음(신규 DB,
// schema.sql이 만든다)만 기록 후 통과시키고, 나머지는 진짜 실패다.
export function classifyMigrationError(message) {
  const text = String(message ?? '');
  if (/duplicate column/i.test(text)) return 'already_present';
  if (/already exists/i.test(text)) return 'already_present';
  if (/no such table/i.test(text)) return 'table_absent_schema_creates';
  return null;
}
