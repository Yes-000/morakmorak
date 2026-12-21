#!/usr/bin/env node
// D1 백업: 전 테이블(sqlite_master 동적 발견)을 덤프한다.
// 기본은 AES-256-GCM 암호화 파일(.json.enc)이다. 패스프레이즈는
// env BACKUP_PASSPHRASE 또는 ~/.morakmorak-backup-passphrase(600)에서 읽고,
// 없으면 평문으로 조용히 떨어지지 않고 중단한다(--plain 명시 시에만 평문).
//
// 사용법:
//   node server/backup.mjs [--out <파일>] [--dir <디렉터리>] [--keep <개수>] [--plain]
//   기본 출력: ~/morakmorak-backup-YYYYMMDD-HHmm.json.enc (권한 600)
//   --keep 기본 14: 같은 디렉터리의 오래된 백업을 정리한다(0이면 정리 안 함).
// 복원: server/restore.mjs 참고. 절차/cron 예시는 server/OPS.md 3번.
// 주의: 세션/토큰 해시 등 전 테이블이 들어가므로 암호화 파일이라도
// 개인정보로 취급한다. backups.data는 자체 암호문이라 같은 PEPPER
// (또는 BACKUP_ENCRYPTION_KEY)가 있어야 복원 후 읽힌다.
// attachments.data(BLOB)는 D1 API가 돌려주는 인코딩 그대로 저장된다.
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  encryptBackupText, loadBackupPassphrase, orderTables, pruneBackups,
} from './backup-lib.mjs';

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}
const plain = args.includes('--plain');
const keepRaw = argValue('--keep');
const keep = keepRaw === null ? 14 : Number(keepRaw);
if (!Number.isInteger(keep) || keep < 0) {
  console.error('--keep must be a non-negative integer');
  process.exit(1);
}
const passphrase = plain ? null : loadBackupPassphrase();
if (!plain && !passphrase) {
  console.error(
    'backup passphrase not found: set BACKUP_PASSPHRASE or create ' +
    '~/.morakmorak-backup-passphrase (chmod 600, at least 12 chars). ' +
    'Use --plain only if you intentionally want an unencrypted dump.');
  process.exit(1);
}

const D1_ID = process.env.D1_ID ?? '32c7afbf-2913-4203-a013-88efaf326615';
const code = `
const listed = await cloudflare.request({method:'POST',
  path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query',
  body:{sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"}});
if (listed.success === false) throw new Error('table list failed: ' + JSON.stringify(listed).slice(0, 500));
// D1 내부 테이블(_cf_KV 등)은 읽으면 SQLITE_AUTH로 막히고 복원 대상도
// 아니므로 제외한다(2026-12-21 첫 자동 백업에서 실제로 막힌 원인).
const tables = (listed.result?.[0]?.results ?? []).map((r) => r.name)
  .filter((name) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !name.startsWith('_cf_'));
const dump = {};
for (const t of tables) {
  const r = await cloudflare.request({method:'POST',
    path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query',
    body:{sql: 'SELECT * FROM "' + t + '"'}});
  if (r.success === false) throw new Error('dump failed: ' + t);
  dump[t] = r.result?.[0]?.results ?? [];
}
return JSON.stringify(dump);
`;
const out = execFileSync('/opt/hatch/bin/cloudflare',
  ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
  { encoding: 'utf8', timeout: 600_000, maxBuffer: 256 * 1024 * 1024 });
// cloudflare CLI는 API 오류를 종료 코드 0 + 평문으로 낼 수 있다.
// JSON 파싱 오류로 원인을 가리지 않고 원문 앞부분을 그대로 드러낸다
// (덤프 데이터가 아니라 오류 메시지이므로 출력해도 된다).
let parsed;
try { parsed = JSON.parse(out); } catch {
  console.error('backup failed: cloudflare CLI returned non-JSON:', out.slice(0, 500));
  process.exit(1);
}
const data = JSON.parse(parsed.content[0].text);
const { ordered, unknown } = orderTables(Object.keys(data));
if (unknown.length > 0) {
  console.warn('warning: tables not in known FK order (appended last):', unknown.join(', '));
}
const dump = {
  format: 'unm-backup-v2',
  createdAt: new Date().toISOString(),
  tablesOrder: ordered,
  data: Object.fromEntries(ordered.map((t) => [t, data[t] ?? []])),
};
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const dir = argValue('--dir') ?? homedir();
let positional = null;
for (let i = 0; i < args.length; i++) {
  if (['--out', '--dir', '--keep'].includes(args[i])) { i++; continue; }
  if (!args[i].startsWith('--')) { positional = args[i]; break; }
}
const target = argValue('--out') ?? positional
  ?? join(dir, `morakmorak-backup-${stamp}.json${plain ? '' : '.enc'}`);
const text = plain ? JSON.stringify(dump) : encryptBackupText(JSON.stringify(dump), passphrase);
writeFileSync(target, text, { mode: 0o600 });
console.log('backup saved:', target, plain ? '(PLAIN - unencrypted!)' : '(aes-256-gcm)',
  ordered.map((t) => `${t}=${dump.data[t].length}`).join(' '));
if (keep > 0) {
  const removed = pruneBackups(dirname(target), keep);
  if (removed.length > 0) console.log('pruned old backups:', removed.join(', '));
}
