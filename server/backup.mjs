#!/usr/bin/env node
// D1 백업: 전 테이블을 JSON으로 덤프한다. 사용법: node server/backup.mjs [출력파일]
// 기본 출력: ~/morakmorak-backup-YYYYMMDD-HHmm.json (레포 밖, 개인정보 포함 주의)
// 복구: 새 D1에 schema.sql 적용 후 아래 TABLES 순서(FK 안전 순서)대로 행을
// INSERT 하면 된다. 리허설 절차는 server/OPS.md 참고.
// D1 자체도 무료 티어에서 7일 Time Travel 복원을 제공한다.
// 주의: backups.data는 AES-GCM 암호문이라 덤프에도 암호문만 실린다.
// 복원 후 백업을 읽으려면 같은 PEPPER(또는 BACKUP_ENCRYPTION_KEY)가 필요하다.
// attachments.data(BLOB)는 D1 API가 돌려주는 인코딩 그대로 저장된다.
// 복구 리허설 때 첨부 1건을 실제로 내려받아 바이트가 같은지 확인할 것.
// 첨부는 30일 만료라, 복구가 급하면 첨부만 건너뛰고 나머지를 먼저 살려도 된다.
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const D1_ID = process.env.D1_ID ?? '32c7afbf-2913-4203-a013-88efaf326615';
// FK 안전 순서: users → groups → group_members/attachments → events 순으로
// 복원해야 참조가 깨지지 않는다.
const TABLES = ['users', 'identities', 'groups', 'group_members', 'friendships',
  'share_grants', 'counts', 'attachments', 'events', 'reports', 'blocks',
  'shared_characters', 'my_custom_characters', 'shared_character_likes',
  'shared_character_favorites', 'shared_character_reports',
  'notices', 'backups', 'activity_days', 'feature_daily', 'error_daily', 'audit_log'];
// sessions/oauth_states/exchange_codes/email_tokens/login_attempts/group_join_attempts는
// 복구 불필요(재로그인/시간 경과로 해결)

const code = `
const tables = ${JSON.stringify(TABLES)};
const dump = {};
for (const t of tables) {
  const r = await cloudflare.request({method:'POST',
    path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query',
    body:{sql: 'SELECT * FROM ' + t}});
  dump[t] = r.result?.[0]?.results ?? [];
}
return JSON.stringify(dump);
`;
const out = execFileSync('/opt/hatch/bin/cloudflare',
  ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
  { encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
const parsed = JSON.parse(out);
const dumpText = parsed.content[0].text;
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const target = process.argv[2] ?? join(homedir(), `morakmorak-backup-${stamp}.json`);
writeFileSync(target, dumpText, { mode: 0o600 });
const dump = JSON.parse(dumpText);
console.log('backup saved:', target,
  Object.entries(dump).map(([t, rows]) => `${t}=${rows.length}`).join(' '));
