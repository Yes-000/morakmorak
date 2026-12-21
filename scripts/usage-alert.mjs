#!/usr/bin/env node
// Cloudflare 무료 티어 사용량 점검 + 자동 알림(선택).
// server/usage-check.mjs의 평가 로직을 그대로 쓰고, 주의/위험일 때만
// 웹훅·메일로 알린다(scripts/alert.mjs, 환경변수 없으면 알림 없음).
//
// 사용법:
//   CLOUDFLARE_API_TOKEN=<읽기 전용> CLOUDFLARE_ACCOUNT_ID=<계정 ID> \
//     node scripts/usage-alert.mjs [--json] [--always-alert]
// 종료 코드: server/usage-check.mjs와 같다 (0=정상, 1=주의, 2=위험/실패)
import { pathToFileURL } from 'node:url';
import { evaluateUsage, fetchUsage } from '../server/usage-check.mjs';
import { alertConfigured, sendAlert } from './alert.mjs';

export function formatUsageAlert(rows, worst) {
  const lines = rows.map(
    (r) => `- ${r.label}: ${r.value.toLocaleString()} / ${r.limit.toLocaleString()} (${(r.ratio * 100).toFixed(1)}%, 하루 끝 예상 ${r.projected.toLocaleString()})`,
  );
  return {
    subject: `[UnM] 사용량 ${worst === 'critical' ? '위험' : '주의'} 알림`,
    body: [...lines, '대응: server/OPS.md 5번 — 폴링 간격 확대/공지/유료 전환을 판단하세요.'].join('\n'),
  };
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) {
    console.error('설정 없음: CLOUDFLARE_API_TOKEN과 CLOUDFLARE_ACCOUNT_ID가 필요해요.');
    process.exit(2);
  }
  const usage = await fetchUsage(token, accountId);
  const { rows, worst, exitCode } = evaluateUsage(usage);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ usage, rows, worst, alertConfigured: alertConfigured() }, null, 2));
  } else {
    for (const r of rows) {
      const mark = r.level === 'critical' ? '위험' : r.level === 'warn' ? '주의' : '정상';
      console.log(`[${mark}] ${r.label}: ${r.value.toLocaleString()} / ${r.limit.toLocaleString()} (${(r.ratio * 100).toFixed(1)}%)`);
    }
  }
  if (worst !== 'ok' || process.argv.includes('--always-alert')) {
    if (alertConfigured()) {
      const { subject, body } = formatUsageAlert(rows, worst);
      const sent = await sendAlert(subject, body);
      console.log(`알림 발송: ${sent.map((s) => `${s.channel}=${s.ok ? 'ok' : 'fail'}`).join(', ')}`);
    } else {
      console.log('알림 채널 미설정(UNM_ALERT_WEBHOOK_URL 또는 BREVO_API_KEY+UNM_ALERT_EMAIL_TO/FROM) — 알림을 보내지 않았어요.');
    }
  }
  process.exit(exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(String(e?.message ?? e));
    process.exit(2);
  });
}
