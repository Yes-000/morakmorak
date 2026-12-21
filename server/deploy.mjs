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
import { readFileSync, readdirSync, existsSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { MIGRATIONS, migrationChecksum } from './migrations.mjs';

const D1_ID = '32c7afbf-2913-4203-a013-88efaf326615';
const SCRIPT = 'morakmorak-api';
const here = new URL('.', import.meta.url).pathname;
const workerSource = readFileSync(join(here, 'worker.js'), 'utf8');
const schema = readFileSync(join(here, 'schema.sql'), 'utf8');

// worker.js가 import하는 lib/*.js 모듈을 함께 올린다(다중 모듈 업로드).
// 모듈 이름은 'lib/<파일명>'이라 worker.js의 './lib/<파일명>' import와
// lib 모듈끼리의 './<파일명>' import가 그대로 해결된다.
const libDir = join(here, 'lib');
const moduleFiles = existsSync(libDir)
  ? readdirSync(libDir).filter((f) => /^[A-Za-z0-9_-]+\.js$/.test(f)).sort()
  : [];
const modules = Object.fromEntries(moduleFiles.map((f) => [
  'lib/' + f, readFileSync(join(libDir, f), 'utf8'),
]));
// 상대 import가 업로드 목록에 없으면 배포 전에 중단한다(깨진 배포 방지).
{
  const available = new Set(['worker.js', ...Object.keys(modules)]);
  const sources = { 'worker.js': workerSource, ...modules };
  for (const [name, src] of Object.entries(sources)) {
    const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
    for (const m of src.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const parts = (dir ? dir + '/' + m[1] : m[1]).split('/');
      const resolved = [];
      for (const p of parts) {
        if (p === '.' || p === '') continue;
        if (p === '..') resolved.pop(); else resolved.push(p);
      }
      if (!available.has(resolved.join('/'))) {
        throw new Error(`deploy aborted: ${name} imports missing module ${m[1]}`);
      }
    }
  }
}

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
  'BACKUP_ENCRYPTION_KEY',
  // 운영 기본값은 localhost CORS 차단/기기 바인딩 선택/메일 전역 상한 250.
  // 로컬 개발·강제 바인딩·상한 조정은 아래 env를 줄 때만 켜진다.
  'ALLOW_LOCALHOST_ORIGINS', 'EXTRA_ALLOWED_ORIGINS',
  'OAUTH_REQUIRE_DEVICE_CHALLENGE', 'MAIL_DAILY_LIMIT']) {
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
const moduleSources = {};
for (const [name, b64] of Object.entries(${JSON.stringify(Object.fromEntries(
  Object.entries(modules).map(([name, src]) => [name, gz(src)])))})) {
  moduleSources[name] = await ungz(b64);
}
const secrets = ${JSON.stringify(secrets)};
// 명명 마이그레이션(migrations.mjs)을 스키마보다 먼저 적용하고 원장
// (schema_migrations)에 체크섬과 함께 기록한다.
// - 이미 적용된 id는 건너뛰되, 체크섬이 다르면 배포 중단(적용된 SQL 수정 금지).
// - 중복 컬럼/이미 존재는 'already_present', 테이블 없음(신규 DB는 뒤의
//   schema.sql이 컬럼까지 만든다)은 'table_absent_schema_creates'로 기록 후 통과.
// - 그 외 오류는 진짜 실패로 보고 배포를 중단한다(깨진 스키마로 worker 교체 방지).
const migrations = ${JSON.stringify(MIGRATIONS)};
const d1Query = async (sql, params = []) => cloudflare.request({method:'POST',
  path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query', body:{sql, params}});
const d1ErrorText = (res) => {
  try { return JSON.stringify(res).slice(0, 1000); } catch { return String(res); }
};
const classifyMigrationError = (text) => {
  if (/duplicate column/i.test(text)) return 'already_present';
  if (/already exists/i.test(text)) return 'already_present';
  if (/no such table/i.test(text)) return 'table_absent_schema_creates';
  return null;
};
{
  const ledger = await d1Query('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL, note TEXT)');
  if (ledger.success === false) throw new Error('schema_migrations create failed: ' + d1ErrorText(ledger));
  const appliedRes = await d1Query('SELECT id, checksum FROM schema_migrations');
  if (appliedRes.success === false) throw new Error('schema_migrations read failed: ' + d1ErrorText(appliedRes));
  const applied = new Map((appliedRes.result?.[0]?.results ?? []).map((r) => [r.id, r.checksum]));
  for (const migration of migrations) {
    const existing = applied.get(migration.id);
    if (existing !== undefined) {
      if (existing !== migration.checksum) {
        throw new Error('migration checksum mismatch: ' + migration.id +
          ' (already-applied migration SQL must not be edited; add a new migration)');
      }
      continue;
    }
    let note = 'applied';
    try {
      const res = await d1Query(migration.sql);
      if (res.success === false) {
        note = classifyMigrationError(d1ErrorText(res));
        if (!note) throw new Error('migration failed: ' + migration.id + ' ' + d1ErrorText(res));
      }
    } catch (e) {
      if (String(e?.message ?? '').startsWith('migration failed:')) throw e;
      note = classifyMigrationError(e?.message ?? e);
      if (!note) throw new Error('migration failed: ' + migration.id + ' ' + String(e?.message ?? e));
    }
    const recorded = await d1Query(
      'INSERT INTO schema_migrations (id, checksum, applied_at, note) VALUES (?, ?, ?, ?)',
      [migration.id, migration.checksum, Date.now(), note]);
    if (recorded.success === false) {
      throw new Error('schema_migrations record failed: ' + migration.id + ' ' + d1ErrorText(recorded));
    }
  }
}
const d1 = await cloudflare.request({method:'POST',
  path:\`/accounts/\${accountId}/d1/database/${D1_ID}/query\`, body:{sql: schema}});
if (d1.success === false) throw new Error('d1 schema failed: ' + JSON.stringify(d1).slice(0, 500));
{
  const schemaChecksum = ${JSON.stringify(migrationChecksum(schema))};
  const recorded = await d1Query(
    'INSERT INTO schema_migrations (id, checksum, applied_at, note) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET checksum = excluded.checksum, ' +
    'applied_at = excluded.applied_at, note = excluded.note',
    ['schema.sql', schemaChecksum, Date.now(), 'schema']);
  if (recorded.success === false) {
    throw new Error('schema_migrations schema record failed: ' + d1ErrorText(recorded));
  }
}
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
for (const [name, src] of Object.entries(moduleSources)) {
  form.append(name, new Blob([src], {type:'application/javascript+module'}), name);
}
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
let out;
try {
  out = execFileSync('/opt/hatch/bin/cloudflare',
    ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
    { encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });
} catch (e) {
  // 명령행 전체(소스·시크릿 포함)를 오류로 찍지 않는다.
  console.error('deploy failed:', String(e.stdout ?? '').slice(0, 2000), String(e.stderr ?? '').slice(0, 500));
  process.exit(1);
}
console.log(out.slice(0, 2000));
if (/isError|\"success\":false|Error:/.test(out)) process.exit(1);
