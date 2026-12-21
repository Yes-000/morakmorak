#!/usr/bin/env node
// npm audit 정기 점검 (app/desktop). Muse cron `unm-weekly-npm-audit`와
// .github/workflows/audit.yml(주간 schedule)이 같은 스크립트를 쓴다.
//
// 사용법: node scripts/npm-audit.mjs [--level high] [--json]
// 종료 코드: 0=기준 이상 취약점 없음, 1=취약점 있음,
//            2=점검 자체 실패(통과로 치지 않는다)
// 기본 기준은 high. moderate 이하는 출력만 하고 실패로 만들지 않는다
// (dev 전용 전이 의존성 소음으로 게이트가 무력화되는 것을 막기 위함).
// 자동 수정(npm audit fix)은 하지 않는다: 락파일 변경은 사람이 diff를 보고
// 테스트와 함께 반영한다.
//
// 레지스트리 정책으로 audit 엔드포인트가 막힌 환경(이 컴퓨터에서 실제로
// 403 policy_denied, 2026-12-21)에서는 OSV 공개 DB(api.osv.dev)에
// package-lock의 패키지명/버전만 조회해 폴백한다. OSV 폴백은 심각도를
// 등급화하지 않으므로 취약점이 1건이라도 있으면 1로 실패한다.
// GitHub Actions에서는 npm audit가 그대로 동작해 high 기준 게이트가 된다.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LEVELS = ['info', 'low', 'moderate', 'high', 'critical'];
const args = process.argv.slice(2);
const levelIdx = args.indexOf('--level');
const level = levelIdx >= 0 ? args[levelIdx + 1] : 'high';
if (!LEVELS.includes(level)) {
  console.error(`--level must be one of ${LEVELS.join('/')}`);
  process.exit(2);
}
const root = fileURLToPath(new URL('..', import.meta.url));

async function osvFallback(target) {
  const lock = JSON.parse(readFileSync(`${root}${target}/package-lock.json`, 'utf8'));
  const pkgs = new Map();
  for (const [path, info] of Object.entries(lock.packages ?? {})) {
    if (!path.includes('node_modules/') || !info.version) continue;
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    pkgs.set(`${name}@${info.version}`, { name, version: info.version, dev: info.dev === true });
  }
  const pkgList = [...pkgs.values()];
  const queries = pkgList.map((p) => ({
    package: { name: p.name, ecosystem: 'npm' }, version: p.version,
  }));
  const found = [];
  for (let i = 0; i < queries.length; i += 500) {
    const res = await fetch('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: queries.slice(i, i + 500) }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`OSV HTTP ${res.status}`);
    const data = await res.json();
    (data.results ?? []).forEach((result, j) => {
      const pkg = pkgList[i + j];
      for (const vuln of result.vulns ?? []) {
        found.push({ ...pkg, id: vuln.id });
      }
    });
  }
  return { total: queries.length, found };
}

let worst = 0; // 0 ok, 1 vuln, 2 check failed
for (const target of ['app', 'desktop']) {
  const res = spawnSync('npm', ['audit', '--json'], {
    cwd: `${root}${target}`, encoding: 'utf8',
    timeout: 300_000, maxBuffer: 64 * 1024 * 1024,
  });
  let report = null;
  try { report = JSON.parse(res.stdout || ''); } catch { /* OSV fallback below */ }
  const vulns = report?.metadata?.vulnerabilities;
  if (!vulns) {
    console.error(`[폴백] ${target}: npm audit 불가(exit ${res.status}), OSV로 조회한다`);
    try {
      const { total, found } = await osvFallback(target);
      const prod = found.filter((f) => !f.dev).length;
      console.log(`${found.length > 0 ? '[취약]' : '[정상]'} ${target} (OSV): 패키지 ${total}개 중 취약 ${found.length}건 (프로덕션 의존성 ${prod}건, 나머지 dev)`);
      if (args.includes('--json')) {
        for (const f of found) console.log(`  - ${f.name}@${f.version} ${f.id}${f.dev ? ' (dev)' : ''}`);
      }
      if (found.length > 0 && worst === 0) worst = 1;
    } catch (e) {
      console.error(`[실패] ${target}: OSV 폴백도 실패: ${String(e?.message ?? e).slice(0, 200)}`);
      worst = 2;
    }
    continue;
  }
  const counts = LEVELS.map((l) => `${l}=${vulns[l] ?? 0}`).join(' ');
  const gateCount = LEVELS.slice(LEVELS.indexOf(level))
    .reduce((sum, l) => sum + (vulns[l] ?? 0), 0);
  console.log(`${gateCount > 0 ? '[취약]' : '[정상]'} ${target}: ${counts} (기준 ${level} 이상 ${gateCount}건)`);
  if (args.includes('--json')) {
    for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
      console.log(`  - ${name}: ${v.severity} via ${(v.via ?? [])
        .map((x) => (typeof x === 'string' ? x : x.title)).join('; ').slice(0, 200)}`);
    }
  }
  if (gateCount > 0 && worst === 0) worst = 1;
}
process.exit(worst);
