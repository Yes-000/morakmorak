#!/usr/bin/env node
// 관리자(ADMIN_USER_IDS) 지정 도우미.
//
// 사용법:
//   node server/admin.mjs list
//     최근 가입 계정 목록(id/닉네임/이메일/가입일)을 보여준다. 본인 계정 확인용.
//   node server/admin.mjs set <사용자ID> [<사용자ID> ...]
//     해당 계정이 실제로 있는지 D1에서 확인한 뒤, 배포 명령을 출력한다.
//     --deploy를 붙이면 그 명령을 바로 실행한다.
//
// 주의:
// - ADMIN_USER_IDS는 시크릿이라 현재 값을 읽어올 수 없다. set에 적은 ID 목록이
//   기존 관리자 목록을 통째로 교체하므로, 기존 관리자가 있으면 함께 적어야 한다.
// - 실제 등록은 본인 계정으로 로그인해 본인 ID인지 확인한 뒤에만 한다.
//   (앱 설정 > 계정에서 내 사용자 ID 확인, 또는 list에서 닉네임/이메일 대조)
// - 관리자도 개수 기록·채팅 원본은 볼 수 없다. 모든 관리자 행동은 감사 로그에 남는다.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const D1_ID = process.env.D1_ID ?? '32c7afbf-2913-4203-a013-88efaf326615';
const here = dirname(fileURLToPath(import.meta.url));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function d1Query(sql, params = []) {
  const code = `
const r = await cloudflare.request({method:'POST',
  path:'/accounts/' + accountId + '/d1/database/${D1_ID}/query',
  body:{sql: ${JSON.stringify(sql)}, params: ${JSON.stringify(params)}}});
if (r.success === false) throw new Error('d1 query failed: ' + JSON.stringify(r).slice(0, 500));
return JSON.stringify(r.result?.[0]?.results ?? []);
`;
  const out = execFileSync('/opt/hatch/bin/cloudflare',
    ['execute', '--arguments-json', JSON.stringify({ code: 'async()=>{' + code + '}' })],
    { encoding: 'utf8', timeout: 120_000 });
  return JSON.parse(JSON.parse(out).content[0].text);
}

const [command, ...args] = process.argv.slice(2);

if (command === 'list') {
  const rows = d1Query(
    'SELECT id, display_name, email, status, created_at FROM users ORDER BY created_at DESC LIMIT 30');
  if (!rows.length) { console.log('가입한 계정이 없습니다.'); process.exit(0); }
  for (const r of rows) {
    const when = new Date(r.created_at).toISOString().slice(0, 10);
    console.log(`${r.id}  ${r.display_name}  ${r.email ?? '(소셜 로그인)'}  ${r.status}  가입 ${when}`);
  }
  console.log('\n본인 계정을 확인한 뒤: node server/admin.mjs set <사용자ID> --deploy');
} else if (command === 'set') {
  const deploy = args.includes('--deploy');
  const ids = args.filter((a) => a !== '--deploy');
  if (!ids.length || ids.some((id) => !UUID_RE.test(id))) {
    console.error('사용법: node server/admin.mjs set <사용자ID(UUID)> [추가ID...] [--deploy]');
    process.exit(1);
  }
  for (const id of ids) {
    const rows = d1Query('SELECT id, display_name, email, status FROM users WHERE id = ?', [id]);
    if (!rows.length) {
      console.error(`계정을 찾을 수 없습니다: ${id} (등록 중단)`);
      process.exit(1);
    }
    const r = rows[0];
    console.log(`확인: ${r.id}  ${r.display_name}  ${r.email ?? '(소셜 로그인)'}  ${r.status}`);
    if (r.status !== 'active') {
      console.error('정지된 계정은 관리자로 지정하지 않습니다. (등록 중단)');
      process.exit(1);
    }
  }
  const value = ids.join(',');
  if (!deploy) {
    console.log('\n아래 명령으로 등록하세요 (기존 관리자가 있으면 ID를 함께 적어야 유지됩니다):');
    console.log(`ADMIN_USER_IDS=${value} node server/deploy.mjs`);
  } else {
    console.log('\nADMIN_USER_IDS를 등록하고 재배포합니다…');
    execFileSync('node', [join(here, 'deploy.mjs')], {
      stdio: 'inherit',
      env: { ...process.env, ADMIN_USER_IDS: value },
      timeout: 600_000,
    });
    console.log('완료. 앱에서 다시 로그인하면 어드민 화면에 접근할 수 있습니다.');
  }
} else {
  console.log('사용법:');
  console.log('  node server/admin.mjs list');
  console.log('  node server/admin.mjs set <사용자ID> [추가ID...] [--deploy]');
  process.exit(command ? 1 : 0);
}
