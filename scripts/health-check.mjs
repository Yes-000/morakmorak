#!/usr/bin/env node
// 서버 /health 점검(읽기 전용). cron/CI에서 종료 코드로 경보를 건다.
//
// 사용법: node scripts/health-check.mjs [--json] [--alert]
// 환경변수: UNM_API_BASE(기본 https://morakmorak-api.minminy1346.workers.dev)
//           UNM_ALERT_WEBHOOK_URL, UNM_ALERT_EMAIL_TO/FROM + BREVO_API_KEY
//           (--alert일 때만 실패를 알린다. 값은 출력하지 않는다)
// 종료 코드: 0=정상, 2=실패
import { pathToFileURL } from 'node:url';
import { sendAlert } from './alert.mjs';

const API_BASE = (process.env.UNM_API_BASE ?? 'https://morakmorak-api.minminy1346.workers.dev').replace(/\/$/, '');

export async function checkHealth(apiBase = API_BASE, fetchImpl = fetch) {
  const started = Date.now();
  try {
    const res = await fetchImpl(`${apiBase}/health`, { signal: AbortSignal.timeout(10_000) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok === true, status: res.status, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - started, error: String(e?.message ?? e).slice(0, 200) };
  }
}

async function main() {
  const result = await checkHealth();
  if (process.argv.includes('--json')) console.log(JSON.stringify(result));
  else console.log(result.ok ? `[정상] /health ${result.ms}ms` : `[실패] /health status=${result.status} ${result.error ?? ''}`);
  if (!result.ok && process.argv.includes('--alert')) {
    await sendAlert('[UnM] 서버 /health 점검 실패', `status=${result.status} ${result.error ?? ''}`.trim());
  }
  process.exit(result.ok ? 0 : 2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(String(e?.message ?? e));
    process.exit(2);
  });
}
