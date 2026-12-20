#!/usr/bin/env node
// Cloudflare 무료 티어 사용량 점검 (읽기 전용).
//
// 사용법:
//   CLOUDFLARE_API_TOKEN=<토큰> CLOUDFLARE_ACCOUNT_ID=<계정ID> \
//     node server/usage-check.mjs [--json]
//
// 토큰 권한: Account Analytics: Read (읽기 전용이면 충분하다).
// 토큰/계정 ID는 환경변수로만 받고 출력하지 않는다. 실제 알림(대시보드
// Notifications)은 사용자 계정 설정이라 이 스크립트가 켤 수 없다 —
// OPS.md 5번의 [사용자] 항목 참고. 이 스크립트는 수동 점검과, 원하면
// cron/CI에서 종료 코드로 경보를 거는 용도다.
//
// 종료 코드: 0=정상(<70%), 1=주의(70~90%), 2=위험(>=90%) 또는 설정 없음/조회 실패.
import { pathToFileURL } from 'node:url';

export const LIMITS = {
  workersRequestsPerDay: 100_000,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
};
export const WARN_RATIO = 0.7;
export const CRITICAL_RATIO = 0.9;

const LABELS = {
  workersRequestsPerDay: 'Workers 요청(오늘, UTC)',
  d1RowsReadPerDay: 'D1 행 읽기(오늘, UTC)',
  d1RowsWrittenPerDay: 'D1 행 쓰기(오늘, UTC)',
};

/** 사용량 {키: 값}을 한도 비율로 평가한다. 순수 함수(테스트 대상). */
export function evaluateUsage(usage, limits = LIMITS) {
  const rows = Object.keys(limits).map((key) => {
    const value = Number(usage?.[key] ?? 0);
    const limit = limits[key];
    const ratio = limit > 0 ? value / limit : 0;
    return {
      key, label: LABELS[key] ?? key, value, limit, ratio,
      level: ratio >= CRITICAL_RATIO ? 'critical' : ratio >= WARN_RATIO ? 'warn' : 'ok',
    };
  });
  const worst = rows.some((r) => r.level === 'critical') ? 'critical'
    : rows.some((r) => r.level === 'warn') ? 'warn' : 'ok';
  return { rows, worst, exitCode: worst === 'critical' ? 2 : worst === 'warn' ? 1 : 0 };
}

async function graphql(token, query, variables) {
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.errors?.length) {
    // 오류 본문에 토큰이 섞일 일은 없지만, 메시지만 추려서 낸다.
    const msg = json?.errors?.map((e) => e.message).join('; ') || `http_${res.status}`;
    throw new Error('graphql_failed: ' + msg.slice(0, 200));
  }
  return json.data?.viewer?.accounts?.[0] ?? {};
}

export async function fetchUsage(token, accountId, now = new Date()) {
  const dayStart = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const today = dayStart.toISOString().slice(0, 10);
  const account = await graphql(token, `
    query ($accountTag: String!, $since: Time!, $until: Time!, $today: Date!) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        workersInvocationsAdaptive(
          limit: 100
          filter: { datetime_geq: $since, datetime_lt: $until }
        ) { dimensions { scriptName } sum { requests errors } }
        d1AnalyticsAdaptiveGroups(
          limit: 100
          filter: { date_geq: $today, date_leq: $today }
        ) { dimensions { databaseId } sum { rowsRead rowsWritten } }
      } }
    }`, {
    accountTag: accountId,
    since: dayStart.toISOString(),
    until: now.toISOString(),
    today,
  });
  const sum = (rows, field) =>
    (rows ?? []).reduce((acc, r) => acc + Number(r?.sum?.[field] ?? 0), 0);
  return {
    // 계정 전체 합계(무료 한도는 계정 단위). 스크립트별 내역은 --json에 포함.
    workersRequestsPerDay: sum(account.workersInvocationsAdaptive, 'requests'),
    d1RowsReadPerDay: sum(account.d1AnalyticsAdaptiveGroups, 'rowsRead'),
    d1RowsWrittenPerDay: sum(account.d1AnalyticsAdaptiveGroups, 'rowsWritten'),
    scripts: (account.workersInvocationsAdaptive ?? []).map((r) => ({
      scriptName: r.dimensions?.scriptName ?? null,
      requests: Number(r.sum?.requests ?? 0),
      errors: Number(r.sum?.errors ?? 0),
    })),
  };
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) {
    console.error('설정 없음: CLOUDFLARE_API_TOKEN(Account Analytics: Read)과 ' +
      'CLOUDFLARE_ACCOUNT_ID 환경변수가 필요해요. 절차는 server/OPS.md 5번.');
    process.exit(2);
  }
  const usage = await fetchUsage(token, accountId);
  const { rows, worst, exitCode } = evaluateUsage(usage);
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ usage, rows, worst }, null, 2));
  } else {
    for (const r of rows) {
      const mark = r.level === 'critical' ? '위험' : r.level === 'warn' ? '주의' : '정상';
      console.log(`[${mark}] ${r.label}: ${r.value.toLocaleString()} / ` +
        `${r.limit.toLocaleString()} (${(r.ratio * 100).toFixed(1)}%)`);
    }
    if (worst !== 'ok') {
      console.log('대응: OPS.md 5번 — 폴링 간격 확대/공지/유료 전환 판단.');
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
