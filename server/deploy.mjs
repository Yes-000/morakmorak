#!/usr/bin/env node
// 모락모락 API 서버 배포: D1 스키마 적용 + Worker 업로드.
// PEPPER는 ~/.morakmorak-pepper (600) 에 보관하고 레포에는 넣지 않는다.
// 카카오/구글 키는 환경변수로 주면 시크릿 바인딩으로 함께 올라간다:
//   KAKAO_REST_API_KEY=... KAKAO_CLIENT_SECRET=... \
//   GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... node server/deploy.mjs
// 자체 캐릭터 AI 사전 심사(선택): ENABLE_WORKERS_AI=1 로 배포하면 Workers AI
// 바인딩(env.AI)이 붙는다. 무료 티어(일 10,000 Neurons, 초과 시 오류로 실패해
// 과금 없음) 안에서만 동작하고, 없으면 관리자 승인 큐만으로 심사한다.
// 최초 1회는 Cloudflare 대시보드에서 Workers AI 활성화 + 모델 라이선스 동의가
// 필요할 수 있다(CHARACTER_MODERATION.md). 한 번 붙은 AI 바인딩은
// keep_bindings로 이후 배포에서도 유지된다.
import { readFileSync, existsSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const D1_ID = '32c7afbf-2913-4203-a013-88efaf326615';
const SCRIPT = 'morakmorak-api';
const here = new URL('.', import.meta.url).pathname;
const workerSource = readFileSync(join(here, 'worker.js'), 'utf8');
const schema = readFileSync(join(here, 'schema.sql'), 'utf8');

const pepperPath = join(homedir(), '.morakmorak-pepper');
if (!existsSync(pepperPath)) {
  writeFileSync(pepperPath, randomBytes(32).toString('base64url'));
  chmodSync(pepperPath, 0o600);
}
const pepper = readFileSync(pepperPath, 'utf8').trim();

// Pages /api 프록시와 공유하는 비밀(선택). 파일이 있을 때만 서버에 등록하고,
// 같은 값을 Pages 프로젝트 환경변수 UNM_PROXY_SECRET에도 넣어야 한다(OPS.md).
// 없으면 프록시 경유 요청의 IP 속도 제한이 뭉칠 수 있다.
const proxySecretPath = join(homedir(), '.morakmorak-proxy-secret');
const proxySecret = process.env.PROXY_SECRET ||
  (existsSync(proxySecretPath) ? readFileSync(proxySecretPath, 'utf8').trim() : '');

const secrets = { PEPPER: pepper, ...(proxySecret ? { PROXY_SECRET: proxySecret } : {}) };
for (const key of ['KAKAO_REST_API_KEY', 'KAKAO_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'ADMIN_USER_IDS', 'MIN_VERSION_CODE', 'LATEST_VERSION_CODE',
  // 메일 연동(선택): 둘 다 있어야 발송. MAIL_APP_URL은 링크 기준 주소.
  'BREVO_API_KEY', 'RESEND_API_KEY', 'MAIL_FROM', 'MAIL_APP_URL',
  // 백업 암호화 전용 키(선택, 없으면 PEPPER 유도). 바꾸면 기존 백업 복호화 불가.
  'BACKUP_ENCRYPTION_KEY']) {
  if (process.env[key]) secrets[key] = process.env[key];
}

const gz = (text) => gzipSync(Buffer.from(text, 'utf8')).toString('base64');
const code = `
const ungz = async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
};
const schema = await ungz(${JSON.stringify(gz(schema))});
const source = await ungz(${JSON.stringify(gz(workerSource))});
const secrets = ${JSON.stringify(secrets)};
// 기존 DB 마이그레이션을 스키마보다 먼저 적용한다.
// - schema.sql의 CREATE INDEX idx_events_group는 events.group_id 컬럼이 있어야 하므로,
//   기존 DB에서는 ALTER로 컬럼을 먼저 추가해야 스키마 적용이 실패하지 않는다.
// - 신규 DB에서는 테이블이 없어 ALTER가 실패하지만 무시하고, 뒤의 스키마가 전부 만든다.
// - 이미 적용된 ALTER(중복 컬럼)도 오류를 무시해 멱등하게 재실행할 수 있다.
for (const sql of [
  "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'",
  'ALTER TABLE users ADD COLUMN last_active_at INTEGER',
  'ALTER TABLE users ADD COLUMN mode TEXT',
  'ALTER TABLE users ADD COLUMN stats_consent INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN recovery_hash TEXT',
  "ALTER TABLE users ADD COLUMN character_variant TEXT DEFAULT 'cushion'",
  "ALTER TABLE users ADD COLUMN character_color TEXT DEFAULT '#F3E5C8'",
  'ALTER TABLE events ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE SET NULL',
  // 닉네임 동기화/활동 공유/파일 첨부(2026-12-19). 전부 멱등: 이미 있으면 오류 무시.
  // activity_share 기본 0이라 기존 사용자는 활동 공유 꺼짐 상태로 시작한다.
  'ALTER TABLE users ADD COLUMN activity_share INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN activity_text TEXT',
  // 활동 2단계(2026-12-19): 세부(곡명·영상 제목)는 눈 토글.
  // 기본값은 2026-12-20에 숨김→켜짐으로 바뀌었다(아래 마이그레이션).
  'ALTER TABLE users ADD COLUMN activity_detail_share INTEGER NOT NULL DEFAULT 1',
  // 세부 기본값 켜짐 마이그레이션 표시. 기존 행은 0으로 들어오고,
  // 아래 UPDATE가 한 번만 켜짐으로 옮긴 뒤 표시를 1로 남긴다.
  // 이후 사용자가 직접 끈 선택은 표시가 있어 재배포에도 존중된다.
  // 신규 계정은 worker INSERT가 표시를 1로 넣어 기본 켜짐으로 시작한다.
  'ALTER TABLE users ADD COLUMN activity_detail_default_v2 INTEGER NOT NULL DEFAULT 0',
  'UPDATE users SET activity_detail_share = 1, activity_detail_default_v2 = 1 WHERE activity_detail_default_v2 = 0',
  'ALTER TABLE users ADD COLUMN activity_detail_text TEXT',
  'ALTER TABLE users ADD COLUMN activity_detail_url TEXT',
  // attachments 테이블은 뒤의 schema.sql이 만들므로 FK 없이 컬럼만 추가한다
  // (신규 DB는 schema.sql의 FK 있는 정의로 생성됨. 고아 id는 조회 JOIN이 걸러낸다).
  'ALTER TABLE events ADD COLUMN attachment_id TEXT',
  // 그룹 생성 멱등 키(2026-12-19). schema.sql의 유니크 인덱스보다 먼저 컬럼이 있어야 한다.
  'ALTER TABLE groups ADD COLUMN client_request_id TEXT',
  // 자체 캐릭터 공유(2026-12-19): 적용 참조 컬럼. 새 테이블(shared_characters 등)은
  // 뒤의 schema.sql CREATE TABLE IF NOT EXISTS가 만든다.
  'ALTER TABLE users ADD COLUMN custom_character_source TEXT',
  // 이메일 인증(2026-12-20): 기존 사용자는 NULL=미확인으로 시작, 로그인 무차단.
  // email_tokens 테이블은 schema.sql이 만든다.
  'ALTER TABLE users ADD COLUMN email_verified_at INTEGER',
  'ALTER TABLE users ADD COLUMN custom_character_id TEXT',
  // shared_characters가 이미 있는 DB(부분 배포 등)에 심사 컬럼 보강.
  // 테이블이 아직 없으면 실패하지만 무시되고 schema.sql이 전부 만든다.
  'ALTER TABLE shared_characters ADD COLUMN ai_verdict TEXT',
  'ALTER TABLE shared_characters ADD COLUMN ai_reason TEXT',
  'ALTER TABLE shared_characters ADD COLUMN moderation_note TEXT',
  'ALTER TABLE shared_characters ADD COLUMN reviewed_by TEXT',
  'ALTER TABLE shared_characters ADD COLUMN reviewed_at INTEGER',
  // 로그인 수단 표시 + 고정 그룹코드(2026-12-20). 전부 멱등: 이미 있으면 오류 무시.
  // sessions.provider가 NULL인 구 세션은 worker가 pw_hash/identity로 추론한다.
  'ALTER TABLE sessions ADD COLUMN provider TEXT',
  'ALTER TABLE exchange_codes ADD COLUMN provider TEXT',
  // invite_code_plain이 NULL인 구 그룹은 목록 조회 시 worker가 한 번만
  // 새 고정 코드를 생성해 plain+hash를 채우고 만료를 제거한다.
  'ALTER TABLE groups ADD COLUMN invite_code_plain TEXT',
]) { try { await cloudflare.request({method:'POST', path:'/accounts/' + accountId + '/d1/database/32c7afbf-2913-4203-a013-88efaf326615/query', body:{sql}}); } catch(e) {} }
const d1 = await cloudflare.request({method:'POST',
  path:\`/accounts/\${accountId}/d1/database/${D1_ID}/query\`, body:{sql: schema}});
if (d1.success === false) throw new Error('d1 schema failed: ' + JSON.stringify(d1).slice(0, 500));
const bindings = [{type:'d1', name:'DB', id:'${D1_ID}'}];
for (const [name, text] of Object.entries(secrets)) bindings.push({type:'secret_text', name, text});
if (${JSON.stringify(process.env.ENABLE_WORKERS_AI === '1')}) bindings.push({type:'ai', name:'AI'});
const form = new FormData();
// keep_bindings: 환경변수로 주지 않은 기존 secret_text(카카오/구글 키 등)를
// 대시보드에 있던 그대로 유지한다. bindings에 실은 값만 덮어쓴다.
form.append('metadata', new Blob([JSON.stringify({
  main_module: 'worker.js', compatibility_date: '2026-12-01', bindings,
  keep_bindings: ['secret_text', 'ai'],
  // Workers Logs 저장 활성화: oauth_fail 등 console.error를 사후 조회 가능하게.
  observability: { enabled: true, head_sampling_rate: 1, redact_query_string: true },
})], {type:'application/json'}));
form.append('worker.js', new Blob([source], {type:'application/javascript+module'}), 'worker.js');
const up = await cloudflare.request({method:'PUT',
  path:\`/accounts/\${accountId}/workers/scripts/${SCRIPT}\`, body: form});
if (up.success === false) throw new Error('worker upload failed: ' + JSON.stringify(up).slice(0, 800));
const sub = await cloudflare.request({method:'POST',
  path:\`/accounts/\${accountId}/workers/scripts/${SCRIPT}/subdomain\`, body:{enabled:true}});
// 보관 기간 자동 삭제 cron (매일 03:00 UTC)
let cron = null;
try {
  const c = await cloudflare.request({method:'PUT',
    path:'/accounts/' + accountId + '/workers/scripts/morakmorak-api/schedules',
    body:[{cron:'0 3 * * *'}]});
  cron = c.success;
} catch(e) { cron = 'ERR'; }
return 'DEPLOYED ' + JSON.stringify({d1: d1.success, worker: up.success, subdomain: sub.success, cron});
`;
const out = execFileSync('/opt/hatch/bin/cloudflare',
  ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
  { encoding: 'utf8', timeout: 600_000 });
console.log(out.slice(0, 2000));
