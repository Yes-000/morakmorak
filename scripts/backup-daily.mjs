#!/usr/bin/env node
// 매일 자동 백업 래퍼 (Muse cron `unm-daily-backup`이 실행).
// 1) server/backup.mjs로 AES-256-GCM 암호화 덤프를 ~/morakmorak-backups/에 만든다
//    (패스프레이즈 값·보관 위치는 출력·기록하지 않는다).
// 2) 방금 만든 파일을 restore.mjs --dry-run으로 복호화해 테이블/행 수만 검증한다
//    (평문은 파일로 쓰지 않고 출력도 하지 않는다).
// 3) 결과를 ~/morakmorak-backups/backup.log(600)에 남기고, 실패하면
//    scripts/alert.mjs 채널(설정된 경우)로 알리고 종료 코드 2를 낸다.
// 컴퓨터 밖 사본: env UNM_BACKUP_OFFSITE_DIR가 있으면 암호화 파일을 그곳에도
// 복사하고 크기+SHA-256으로 검증한다(scripts/backup-offsite.mjs, 오래된
// 복사본도 같은 개수만 남긴다). 없으면 이 컴퓨터에만 남으므로 OPS.md 3번
// 절차대로 사용자가 주기적으로 밖으로 복사해야 한다.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync, existsSync, mkdirSync, readdirSync, statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendAlert } from './alert.mjs';
import { copyOffsite } from './backup-offsite.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = process.env.UNM_BACKUP_DIR ?? join(homedir(), 'morakmorak-backups');
const keep = process.env.UNM_BACKUP_KEEP ?? '14';
mkdirSync(dir, { recursive: true, mode: 0o700 });
const logPath = join(dir, 'backup.log');

function log(line) {
  const stamped = `${new Date().toISOString()} ${line}`;
  console.log(stamped);
  appendFileSync(logPath, stamped + '\n', { mode: 0o600 });
}

function run(args) {
  return spawnSync(process.execPath, args, {
    cwd: root, encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024,
  });
}

async function fail(stage, detail) {
  log(`FAIL ${stage}: ${String(detail).slice(0, 500)}`);
  await sendAlert('[UnM] 자동 백업 실패', `${stage}: ${String(detail).slice(0, 500)}`)
    .catch(() => []);
  process.exit(2);
}

const backup = run(['server/backup.mjs', '--dir', dir, '--keep', keep]);
if (backup.status !== 0) {
  await fail('backup', backup.stderr || backup.stdout || `exit ${backup.status}`);
}
const savedLine = (backup.stdout || '').split('\n').find((l) => l.startsWith('backup saved:'));
log(savedLine ?? 'backup saved (path line missing)');

// 가장 최근 암호화 백업을 골라 복호화 검증(dry-run: 행 수만 출력됨)
const newest = readdirSync(dir)
  .filter((n) => /^morakmorak-backup-.*\.json\.enc$/.test(n))
  .map((n) => ({ n, mtime: statSync(join(dir, n)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime)[0];
if (!newest) await fail('verify', 'no encrypted backup file found after backup');
const file = join(dir, newest.n);
const { size, mode } = statSync(file);
if ((mode & 0o777) !== 0o600) await fail('verify', `backup file mode ${(mode & 0o777).toString(8)} != 600`);
const dry = run(['server/restore.mjs', file, '--dry-run']);
if (dry.status !== 0) {
  await fail('verify-decrypt', dry.stderr || dry.stdout || `exit ${dry.status}`);
}
log(`verified decrypt+dry-run: ${newest.n} ${size} bytes mode 600`);
log((dry.stdout || '').trim().replace(/\n/g, ' | '));

const offsite = process.env.UNM_BACKUP_OFFSITE_DIR;
if (offsite) {
  if (!existsSync(offsite)) await fail('offsite', `UNM_BACKUP_OFFSITE_DIR not found: ${offsite}`);
  try {
    const r = copyOffsite(file, offsite, { keep: Number(keep) });
    log(`offsite copy verified: ${r.dest} sha256 ${r.sha256.slice(0, 12)}…` +
      (r.sameDevice ? ' (warning: same filesystem as source)' : '') +
      (r.pruned.length ? ` pruned ${r.pruned.length}` : ''));
  } catch (e) {
    await fail('offsite', e?.message ?? e);
  }
} else {
  log('offsite copy: not configured (UNM_BACKUP_OFFSITE_DIR unset) - copy manually per OPS.md 3');
}
log('OK daily backup complete');
