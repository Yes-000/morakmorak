#!/usr/bin/env node
// 라이브 배포가 release.json과 일치하는지 확인한다(읽기 전용, 비밀값 없음).
//
// 사용법: node scripts/verify-live.mjs [--json]
// 환경변수: UNM_WEB_BASE(기본 https://morakmorak.pages.dev)
//           UNM_API_BASE(기본 https://morakmorak-api.minminy1346.workers.dev)
// 종료 코드: 0=일치, 1=불일치, 2=조회 실패
import { pathToFileURL } from 'node:url';
import { loadRelease } from './version.mjs';

const WEB_BASE = (process.env.UNM_WEB_BASE ?? 'https://morakmorak.pages.dev').replace(/\/$/, '');
const API_BASE = (process.env.UNM_API_BASE ?? 'https://morakmorak-api.minminy1346.workers.dev').replace(/\/$/, '');

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res.json();
}

export function compareLive(release, live) {
  const problems = [];
  if (live.version?.versionName !== release.versionName) {
    problems.push(`라이브 version.json ${live.version?.versionName} != ${release.versionName}`);
  }
  if (live.version?.versionCode !== release.versionCode) {
    problems.push(`라이브 versionCode ${live.version?.versionCode} != ${release.versionCode}`);
  }
  if (live.desktop?.version !== release.versionName) {
    problems.push(`라이브 desktop-version.json ${live.desktop?.version} != ${release.versionName}`);
  }
  if (live.health?.ok !== true) problems.push('라이브 /health ok가 아님');
  return problems;
}

async function main() {
  const release = loadRelease();
  const bust = `?t=${Date.now()}`;
  const [version, desktop, health] = await Promise.all([
    fetchJson(`${WEB_BASE}/version.json${bust}`),
    fetchJson(`${WEB_BASE}/desktop-version.json${bust}`),
    fetchJson(`${API_BASE}/health`),
  ]);
  const problems = compareLive(release, { version, desktop, health });
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ release: { versionName: release.versionName, versionCode: release.versionCode }, version, desktop: { version: desktop.version }, health, problems }, null, 2));
  } else if (problems.length === 0) {
    console.log(`라이브 일치: v${release.versionName} (versionCode ${release.versionCode}), /health 정상`);
  } else {
    for (const p of problems) console.error(`불일치: ${p}`);
  }
  process.exit(problems.length === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`조회 실패: ${String(e?.message ?? e)}`);
    process.exit(2);
  });
}
