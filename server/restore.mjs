#!/usr/bin/env node
// D1 백업 복원: backup.mjs 덤프(암호화 .json.enc / 평문)를 D1에 넣는다.
//
// 사용법:
//   node server/restore.mjs <백업파일> --dry-run        # 테이블/행 수만 확인
//   node server/restore.mjs <백업파일> --yes            # 실제 복원(빈 DB 전제)
//   node server/restore.mjs <백업파일> --yes --replace  # INSERT OR REPLACE
//   node server/restore.mjs <백업파일> --yes --apply-schema
//        # schema.sql을 먼저 적용한 뒤 복원(새 D1 복구 시)
// 대상 DB는 env D1_ID(기본 운영 DB)다. 운영 DB에 --yes를 붙이기 전에
// 반드시 --dry-run과 대상 확인을 거칠 것. 복원 리허설은 임시 D1_ID로 한다.
// 패스프레이즈는 backup.mjs와 같은 출처(env/파일)에서 읽는다.
// 첨부 BLOB는 덤프 인코딩 그대로 넣는다. 리허설 때 첨부 1건을 실제로
// 내려받아 바이트가 같은지 확인할 것(OPS.md 3번).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { decryptBackupText, loadBackupPassphrase, orderTables } from './backup-lib.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node server/restore.mjs <backup-file> [--dry-run | --yes] [--replace] [--apply-schema]');
  process.exit(1);
}
const dryRun = args.includes('--dry-run');
if (!dryRun && !args.includes('--yes')) {
  console.error('refusing to restore without --yes (use --dry-run to inspect first)');
  process.exit(1);
}
const replace = args.includes('--replace');
const applySchema = args.includes('--apply-schema');

const fileText = readFileSync(file, 'utf8');
const plainText = decryptBackupText(fileText, loadBackupPassphrase());
const parsed = JSON.parse(plainText);
// v2 포맷({format, tablesOrder, data})과 구 평문 포맷({테이블: 행[]}) 모두 허용
const data = parsed?.format === 'unm-backup-v2' ? parsed.data : parsed;
if (!data || typeof data !== 'object') throw new Error('backup data not found');
const { ordered, unknown } = orderTables(
  (parsed?.tablesOrder ?? Object.keys(data)).filter((t) => t in data));
if (unknown.length > 0) {
  console.warn('warning: tables not in known FK order (restored last):', unknown.join(', '));
}
for (const t of ordered) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t) || !Array.isArray(data[t])) {
    throw new Error('invalid table in backup: ' + t);
  }
}
console.log('backup tables:', ordered.map((t) => `${t}=${data[t].length}`).join(' '));
if (dryRun) {
  console.log('dry-run: nothing restored');
  process.exit(0);
}

const D1_ID = process.env.D1_ID ?? '32c7afbf-2913-4203-a013-88efaf326615';
const schema = applySchema
  ? readFileSync(new URL('./schema.sql', import.meta.url), 'utf8') : null;
const payload = JSON.stringify({ ordered, data, replace, schema });
const code = `
const payload = ${payload};
const d1Query = async (sql, params = []) => cloudflare.request({method:'POST',
  path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query', body:{sql, params}});
if (payload.schema) {
  const res = await d1Query(payload.schema);
  if (res.success === false) throw new Error('schema apply failed: ' + JSON.stringify(res).slice(0, 500));
}
const summary = {};
for (const table of payload.ordered) {
  const rows = payload.data[table];
  summary[table] = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const columns = Object.keys(chunk[0]).filter((c) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c));
    if (columns.length === 0) continue;
    const verb = payload.replace ? 'INSERT OR REPLACE' : 'INSERT';
    const placeholders = chunk.map(() => '(' + columns.map(() => '?').join(',') + ')').join(',');
    const sql = verb + ' INTO "' + table + '" (' +
      columns.map((c) => '"' + c + '"').join(',') + ') VALUES ' + placeholders;
    const params = chunk.flatMap((row) => columns.map((c) => row[c] ?? null));
    const res = await d1Query(sql, params);
    if (res.success === false) {
      throw new Error('restore failed: ' + table + ' ' + JSON.stringify(res).slice(0, 500));
    }
    summary[table] += chunk.length;
  }
}
return 'RESTORED ' + JSON.stringify(summary);
`;
const out = execFileSync('/opt/hatch/bin/cloudflare',
  ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
  { encoding: 'utf8', timeout: 600_000, maxBuffer: 256 * 1024 * 1024 });
console.log(out.slice(0, 2000));
