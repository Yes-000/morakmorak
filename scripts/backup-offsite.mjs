#!/usr/bin/env node
// 암호화 백업의 컴퓨터 밖(offsite) 복사 — 자동화 가능한 부분.
//
// 매일 백업(scripts/backup-daily.mjs)이 이 모듈의 copyOffsite()를 쓰고,
// 수동 복사/상태 확인은 이 파일을 직접 실행한다:
//   UNM_BACKUP_OFFSITE_DIR=<동기화 폴더/마운트 경로> node scripts/backup-offsite.mjs
//   node scripts/backup-offsite.mjs --to <경로> [--keep 14] [--from <백업 디렉터리>]
//   node scripts/backup-offsite.mjs --check [--max-age-hours 48]
//     최신 로컬 백업 나이와 offsite 복사본 나이를 보고한다.
//     종료 코드: 0=정상, 1=offsite 미설정/복사본 없음/오래됨, 2=오류
//
// 안전 규칙:
// - 암호화 파일(.json.enc)만 복사한다. 평문(.json)은 거부한다.
// - 임시 파일로 복사 → 크기+SHA-256 대조 → rename으로 확정한다.
//   중간에 끊겨도 반쪽 파일이 최신 복사본으로 남지 않는다.
// - 목적지가 백업 디렉터리 안/자체면 거부한다(같은 곳 복사 방지).
// - 목적지와 원본이 같은 파일시스템(dev)이면 경고한다. 동기화 폴더는
//   같은 dev여도 밖으로 나가지만, 그 판단은 사람이 한다.
// - 패스프레이즈는 다루지 않는다. 복사 대상은 암호문뿐이고, 패스프레이즈
//   보관 위치는 문서·로그에 적지 않는다(server/OPS.md 3번).
import { createHash } from 'node:crypto';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync,
  renameSync, statSync, unlinkSync, readFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BACKUP_RE = /^morakmorak-backup-.*\.json\.enc$/;

export function listBackups(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => BACKUP_RE.test(n))
    .map((n) => {
      const st = statSync(join(dir, n));
      return { name: n, path: join(dir, n), mtimeMs: st.mtimeMs, size: st.size };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

// 암호화 백업 1개를 offsite 디렉터리로 복사하고 검증한 뒤 오래된 복사본을 정리한다.
export function copyOffsite(file, offsiteDir, { keep = 14 } = {}) {
  const name = basename(file);
  if (!BACKUP_RE.test(name)) {
    throw new Error(`offsite copy refused: not an encrypted backup (.json.enc): ${name}`);
  }
  if (!existsSync(file)) throw new Error(`offsite copy refused: source not found: ${file}`);
  const srcDir = resolve(file, '..');
  const destDir = resolve(offsiteDir);
  if (destDir === srcDir || destDir.startsWith(srcDir + sep)) {
    throw new Error('offsite copy refused: destination is inside the backup directory');
  }
  mkdirSync(destDir, { recursive: true, mode: 0o700 });
  const sameDevice = statSync(srcDir).dev === statSync(destDir).dev;
  const dest = join(destDir, name);
  const tmp = join(destDir, `.${name}.tmp-${process.pid}`);
  try {
    copyFileSync(file, tmp);
    chmodSync(tmp, 0o600);
    const srcHash = sha256File(file);
    if (statSync(tmp).size !== statSync(file).size || sha256File(tmp) !== srcHash) {
      throw new Error('offsite copy verification failed (size/sha256 mismatch)');
    }
    renameSync(tmp, dest);
    chmodSync(dest, 0o600);
    const pruned = [];
    if (Number.isInteger(keep) && keep >= 1) {
      for (const old of listBackups(destDir).slice(keep)) {
        unlinkSync(old.path);
        pruned.push(old.name);
      }
    }
    return { dest, name, size: statSync(dest).size, sha256: srcHash, sameDevice, pruned };
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* 이미 없음 */ }
    throw e;
  }
}

export function backupStatus({ dir, offsiteDir, maxAgeHours = 48, now = Date.now() }) {
  const local = listBackups(dir)[0] ?? null;
  const offsite = offsiteDir ? (listBackups(offsiteDir)[0] ?? null) : null;
  const ageHours = (f) => (f ? (now - f.mtimeMs) / 3_600_000 : null);
  const problems = [];
  if (!local) problems.push('로컬 암호화 백업이 없음');
  else if (ageHours(local) > maxAgeHours) problems.push(`최신 로컬 백업이 ${maxAgeHours}시간보다 오래됨`);
  if (!offsiteDir) problems.push('offsite 미설정(UNM_BACKUP_OFFSITE_DIR 없음) — 수동 복사 필요');
  else if (!offsite) problems.push('offsite 복사본이 없음');
  else if (ageHours(offsite) > maxAgeHours) problems.push(`최신 offsite 복사본이 ${maxAgeHours}시간보다 오래됨`);
  else if (local && offsite.name !== local.name) problems.push('offsite 최신본이 로컬 최신본과 다름');
  return { local, offsite, localAgeHours: ageHours(local), offsiteAgeHours: ageHours(offsite), problems };
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}

function main() {
  const dir = argValue('--from') ?? process.env.UNM_BACKUP_DIR ?? join(homedir(), 'morakmorak-backups');
  const offsiteDir = argValue('--to') ?? process.env.UNM_BACKUP_OFFSITE_DIR ?? null;
  const keep = Number(argValue('--keep') ?? process.env.UNM_BACKUP_KEEP ?? '14');
  if (process.argv.includes('--check')) {
    const maxAgeHours = Number(argValue('--max-age-hours') ?? '48');
    const s = backupStatus({ dir, offsiteDir, maxAgeHours });
    const fmt = (f, age) => (f ? `${f.name} (${f.size} bytes, ${age.toFixed(1)}시간 전)` : '없음');
    console.log(`로컬 최신: ${fmt(s.local, s.localAgeHours)}`);
    console.log(`offsite 최신: ${offsiteDir ? fmt(s.offsite, s.offsiteAgeHours) : '미설정'}`);
    if (s.problems.length) {
      for (const p of s.problems) console.log(`[주의] ${p}`);
      process.exit(1);
    }
    console.log('[정상] 로컬·offsite 백업 모두 최신 범위 안');
    return;
  }
  if (!offsiteDir) {
    console.error('offsite 목적지가 없어요. UNM_BACKUP_OFFSITE_DIR를 설정하거나 --to <경로>를 주세요. 절차는 server/OPS.md 3번.');
    process.exit(2);
  }
  const newest = listBackups(dir)[0];
  if (!newest) {
    console.error(`복사할 암호화 백업이 없어요: ${dir}`);
    process.exit(2);
  }
  const r = copyOffsite(newest.path, offsiteDir, { keep });
  console.log(`offsite copy verified: ${r.dest} (${r.size} bytes, sha256 ${r.sha256.slice(0, 12)}…)`);
  if (r.sameDevice) {
    console.log('[주의] 목적지가 원본과 같은 파일시스템이에요. 동기화 폴더가 아니면 컴퓨터 밖 사본이 아닙니다.');
  }
  if (r.pruned.length) console.log(`offsite 오래된 복사본 정리: ${r.pruned.length}개`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(String(e?.message ?? e));
    process.exit(2);
  }
}
