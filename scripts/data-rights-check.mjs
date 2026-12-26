// 데이터 권리(내보내기·계정 삭제·복구) 경로가 코드·문서에 살아 있는지
// 정적으로 점검한다. 운영 데이터에는 접근하지 않는다(읽기 전용, 로컬 파일만).
// 실행: node scripts/data-rights-check.mjs [--root <경로>]
// 점검 루틴 전체는 OPERATIONS_D.md 3장.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECKS = [
  // [파일, 반드시 있어야 하는 문자열, 설명]
  ['server/worker.js', "path === '/me/export'", '서버 데이터 내보내기 엔드포인트'],
  ['server/worker.js', "method === 'DELETE' && path === '/me'", '서버 계정 삭제 엔드포인트'],
  ['server/worker.js', 'deleteUserExplicit', '계정 삭제 시 의존 행 명시 삭제'],
  ['server/worker.js', "path === '/me/backup'", '기록 백업/복원 엔드포인트'],
  ['app/src/ui/Account.tsx', 'exportData', '웹 내 데이터 내보내기 UI'],
  ['app/src/ui/Account.tsx', 'deleteAccount', '웹 계정 삭제 UI'],
  ['desktop/src/renderer/Account.tsx', 'exportData', '데스크톱 내 데이터 내보내기 UI'],
  ['android/app/src/main/java/com/morakmorak/overlay/Auth.kt', 'fun deleteAccount', 'Android 계정 삭제'],
  ['app/public/account-deletion.html', '계정 삭제', '스토어용 계정 삭제 안내 페이지'],
  ['app/public/privacy.html', '개인정보', '개인정보처리방침 페이지'],
  ['server/backup.mjs', 'AES-256-GCM', '암호화 백업'],
  ['server/restore.mjs', '--dry-run', '복원 dry-run'],
  ['scripts/backup-offsite.mjs', '--check', 'offsite 백업 상태 점검'],
];

export function checkDataRights(root) {
  const problems = [];
  for (const [file, needle, label] of CHECKS) {
    const path = join(root, file);
    if (!existsSync(path)) {
      problems.push(`${label}: 파일 없음 (${file})`);
      continue;
    }
    if (!readFileSync(path, 'utf8').includes(needle)) {
      problems.push(`${label}: '${needle}' 없음 (${file})`);
    }
  }
  return problems;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const rootArg = process.argv.indexOf('--root');
  const root = rootArg >= 0
    ? process.argv[rootArg + 1]
    : join(dirname(fileURLToPath(import.meta.url)), '..');
  const problems = checkDataRights(root);
  if (problems.length > 0) {
    console.error('데이터 권리 경로 점검 실패:');
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log(`데이터 권리 경로 ${CHECKS.length}건 모두 확인 (내보내기·삭제·백업·복원)`);
}
