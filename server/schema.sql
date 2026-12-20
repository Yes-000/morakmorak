-- 모락모락 계정 서버 스키마 (Cloudflare D1)
-- 최소 수집: 이메일(또는 소셜 식별자), 닉네임, 친구 관계, 동의한 공유 개수, 이벤트.
-- 캐릭터 위치/드래그는 서버에 저장하지 않는다(로컬 전용).
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,               -- 소셜 전용 계정은 NULL
  pw_hash TEXT,                    -- pbkdf2-sha256$100000$salt$digest (평문 금지)
  display_name TEXT NOT NULL,
  friend_code TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'suspended'
  last_active_at INTEGER,
  mode TEXT,                       -- 통계 동의 시에만 (reduce|quit|messenger)
  stats_consent INTEGER NOT NULL DEFAULT 0,
  recovery_hash TEXT,              -- 비밀번호 복구 코드 해시
  character_variant TEXT DEFAULT 'cushion', -- cushion|tteok|sprout|cloud|bun|pudding|potato|chestnut
  character_color TEXT DEFAULT '#F3E5C8',   -- #RRGGBB
  custom_character_source TEXT,            -- 적용 중인 커스텀 캐릭터 출처: 'shared' | 'mine' | NULL(프리셋)
  custom_character_id TEXT,                -- shared_characters.id 또는 my_custom_characters.id (출처와 쌍)
  activity_share INTEGER NOT NULL DEFAULT 0, -- 상위 활동 공유 동의(기본 꺼짐). 1일 때만 activity_text 노출
  activity_text TEXT,                      -- 상위 활동(예: Chrome 하는 중) 최대 40자. 공유를 끄면 NULL로 삭제
  activity_detail_share INTEGER NOT NULL DEFAULT 1, -- 세부 활동 보이기(눈 토글, 기본 켜짐). 1일 때만 세부 노출·저장
  activity_detail_default_v2 INTEGER NOT NULL DEFAULT 1, -- 세부 기본값 켜짐 마이그레이션 완료 표시(신규 계정은 완료 상태)
  activity_detail_text TEXT,               -- 세부 활동(곡명·영상 제목 등) 최대 40자. 숨김이면 저장하지 않고 NULL
  activity_detail_url TEXT,                -- 세부 링크(http/https, 최대 500자). 세부와 같은 눈 토글 게이트
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,          -- 'kakao' | 'google'
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, provider_user_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,     -- 토큰 원문은 저장하지 않는다
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,            -- sha256(email|ip)
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,      -- 클라이언트 복귀 주소(allowlist 검증됨)
  code_verifier TEXT,              -- PKCE (google)
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS exchange_codes (
  code_hash TEXT PRIMARY KEY,      -- 소셜 로그인 후 1회용 교환 코드
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friendships (
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,            -- 'pending' | 'accepted'
  created_at INTEGER NOT NULL,
  PRIMARY KEY (requester_id, addressee_id)
);
-- 개수 공유 동의: owner가 viewer에게 보여주기로 한 경우에만 행이 enabled=1
CREATE TABLE IF NOT EXISTS share_grants (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, viewer_id)
);
-- 공유 동의한 사용자의 오늘 개수만 올라온다(시각 목록은 올리지 않음)
CREATE TABLE IF NOT EXISTS counts (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  count INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, date)
);
-- 그룹: 정원 5명(방장 포함). 초대 코드는 해시만 저장하고 7일 만료.
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id), -- 승계/삭제는 worker가 처리(계정 삭제 시 CASCADE로 그룹이 사라지지 않게)
  invite_code_hash TEXT,           -- sha256(정규화 코드 + PEPPER), 평문 미저장, 폐기 시 NULL
  invite_expires_at INTEGER,
  client_request_id TEXT,          -- 생성 멱등 키(클라이언트 발급). 키 없는 구버전은 NULL
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_invite_hash ON groups(invite_code_hash);
-- 같은 방장+같은 멱등 키로는 그룹 1개만(NULL끼리는 유니크 충돌 없음)
CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_owner_client_request ON groups(owner_id, client_request_id);
CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member', -- 'owner' | 'member'
  visible INTEGER NOT NULL DEFAULT 1,  -- 화면 표시 여부(사용자당 최대 2개)
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id, visible);
-- 그룹 가입/생성 도배 제한용 시도 기록(24시간 창, cleanup이 정리)
CREATE TABLE IF NOT EXISTS group_join_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'join', -- 'join' | 'create'
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_attempts ON group_join_attempts(user_id, kind, created_at);
-- 파일 첨부: 무료 D1 BLOB 저장. 1개 최대 약 2MB(1,990,000바이트, D1 행 상한 2,000,000),
-- 사용자 총 20MB/30개, 30일 만료. 허용 png/jpeg/gif/webp/pdf/txt만(검증은 worker).
-- group_id/recipient_id 중 정확히 하나만 채운다(업로드 시점에 대상 확정).
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
  recipient_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,         -- sanitize된 파일명
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL      -- created_at + 30일, cleanup이 삭제
);
CREATE INDEX IF NOT EXISTS idx_attachments_owner ON attachments(owner_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_attachments_expires ON attachments(expires_at);
CREATE INDEX IF NOT EXISTS idx_attachments_group ON attachments(group_id);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,              -- 'ball' | 'grow' | 'chat' | 'file'
  body TEXT,
  group_id TEXT REFERENCES groups(id) ON DELETE SET NULL, -- 그룹 이벤트면 그룹 id, 직접 이벤트면 NULL
  attachment_id TEXT REFERENCES attachments(id) ON DELETE SET NULL, -- type='file'일 때만
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_to ON events(to_id, id);
CREATE INDEX IF NOT EXISTS idx_events_group ON events(group_id);
CREATE INDEX IF NOT EXISTS idx_events_attachment ON events(attachment_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
-- 분석용: 사용자별 활동 날짜(재방문율 계산용 최소 메타데이터)
CREATE TABLE IF NOT EXISTS activity_days (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  platform TEXT,
  app_version TEXT,
  PRIMARY KEY (user_id, date)
);
-- 기능 사용/오류는 사용자 식별 없이 일별 합계만 (통계 동의자만 전송)
CREATE TABLE IF NOT EXISTS feature_daily (
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, name)
);
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS backups (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS error_daily (
  date TEXT NOT NULL,
  code TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, code)
);
-- 자체(커스텀) 캐릭터 공유: 도트 그리드 + 팔레트 인덱스 픽셀 문자열.
-- size는 14|28|56, palette는 #RRGGBB JSON 배열(최대 36색),
-- pixels는 길이 size*size 문자열('.'=투명, '0'-'9','a'-'z'=팔레트 인덱스 0-35).
-- status: 'pending_review'(심사 대기, 공유판 비노출) | 'visible'(승인돼 공개)
--   | 'hidden'(신고 누적 자동/관리자 숨김) | 'rejected'(심사 거절)
--   | 'deleted'(소프트 삭제, 등록 횟수 제한 우회 방지용으로 행을 남기고
--     cleanup이 30일 뒤 물리 삭제).
-- 개인 사용(my_custom_characters)은 심사 대상이 아니고, 공유판 공개만 심사한다.
-- 기준/절차는 CHARACTER_MODERATION.md 참고.
CREATE TABLE IF NOT EXISTS shared_characters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  palette TEXT NOT NULL,           -- JSON 배열 문자열
  pixels TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  ai_verdict TEXT,                 -- 'clear' | 'flagged' | 'unavailable' | NULL(미실행)
  ai_reason TEXT,                  -- AI 사전 심사 사유(관리자만 조회, 자동 승인/거절 없음)
  moderation_note TEXT,            -- 관리자 거절/숨김 사유(작성자에게 노출)
  reviewed_by TEXT,                -- 마지막 심사 관리자 user id
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shared_characters_status_created
  ON shared_characters(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shared_characters_owner
  ON shared_characters(owner_id, created_at DESC);
CREATE TABLE IF NOT EXISTS shared_character_likes (
  character_id TEXT NOT NULL REFERENCES shared_characters(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_shared_character_likes_user
  ON shared_character_likes(user_id);
CREATE TABLE IF NOT EXISTS shared_character_favorites (
  character_id TEXT NOT NULL REFERENCES shared_characters(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_shared_character_favorites_user
  ON shared_character_favorites(user_id, created_at DESC);
-- 공유 수(랭킹 동점 기준): 다른 사용자가 그 캐릭터를 적용하거나 복사본으로
-- 가져간 기록. 사용자당 캐릭터당 1회만 세고(PK), 작성자 본인은 기록하지 않는다.
CREATE TABLE IF NOT EXISTS shared_character_shares (
  character_id TEXT NOT NULL REFERENCES shared_characters(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_shared_character_shares_user
  ON shared_character_shares(user_id);
-- 캐릭터 신고: 사용자당 캐릭터 1건(미해결 기준). 서로 다른 신고자 5명 누적 시 자동 숨김.
-- 관리자 숨김 해제 시 기존 신고를 resolved로 바꿔 카운트를 리셋하고 재신고도 허용한다.
CREATE TABLE IF NOT EXISTS shared_character_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id TEXT NOT NULL REFERENCES shared_characters(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'resolved'
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_character_reports_open_unique
  ON shared_character_reports(character_id, reporter_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_shared_character_reports_character
  ON shared_character_reports(character_id, status);
-- 내 커스텀 캐릭터 복사본: 즐겨찾기/공유 캐릭터를 수정한 결과는 여기에만 저장되어
-- 원본과 다른 사용자에게 영향을 주지 않는다. source는 출처 표시용(원본 삭제돼도 유지).
CREATE TABLE IF NOT EXISTS my_custom_characters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_shared_character_id TEXT,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  palette TEXT NOT NULL,
  pixels TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_my_custom_characters_owner
  ON my_custom_characters(owner_id, created_at DESC);
