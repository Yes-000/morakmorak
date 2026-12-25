// 통계 / 운영상태 / 감사로그.
// 5명 미만 집계는 서버가 null로 주며 '숨김 (5명 미만)'으로 표시한다.
import { useState } from 'react';
import {
  api, type AdminDistributionItem, type AdminUsage,
} from '../../application/api';
import {
  Empty, LoadError, Loading, RatioBar, actionLabel, fmtBytes, fmtCount,
  fmtDate, fmtNum, useLoad, type AdminCtx,
} from './shared';

function distLabel(item: AdminDistributionItem): string {
  for (const key of ['platform', 'version', 'mode', 'name', 'date', 'label', 'key']) {
    const v = item[key];
    if (typeof v === 'string' && v) {
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(5) : v;
    }
    if (typeof v === 'number') return String(v);
  }
  return '-';
}

function Distribution(props: { title: string; items: AdminDistributionItem[] | null | undefined }) {
  const items = props.items ?? null;
  const total = (items ?? []).reduce((sum, i) => sum + (i.count ?? 0), 0);
  return (
    <article className="adm-panel">
      <h3>{props.title}</h3>
      {items === null ? (
        <p className="adm-empty">숨김 (5명 미만)</p>
      ) : items.length === 0 ? (
        <Empty>기록이 없어요.</Empty>
      ) : (
        <ul className="adm-dist-list">
          {items.map((item, i) => (
            <li key={`${distLabel(item)}-${i}`}>
              <span className="adm-dist-label">{distLabel(item)}</span>
              <RatioBar label={`${distLabel(item)} 비율`}
                ratio={total > 0 && item.count !== null ? item.count / total : 0} />
              <span className="adm-dist-count">
                {item.count === null ? '숨김 (5명 미만)' : fmtCount(item.count)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function fmtRetention(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '숨김 (5명 미만)';
  const pct = v <= 1 ? v * 100 : v;
  return `${pct.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="adm-stat-card static">
      <span className="adm-stat-label">{label}</span>
      <span className="adm-stat-value">{value}</span>
    </div>
  );
}

export function StatsSection({ ctx: _ctx }: { ctx: AdminCtx }) {
  const [days, setDays] = useState<7 | 30>(7);
  const { data, error, loading, reload } = useLoad(() => api.adminStats(days), [days]);

  const asDist = (v: unknown): AdminDistributionItem[] | null =>
    Array.isArray(v) ? (v as AdminDistributionItem[]) : null;
  const asCount = (v: unknown): string =>
    typeof v === 'number' ? fmtCount(v) : '숨김 (5명 미만)';

  return (
    <section className="adm-section" aria-label="통계">
      <div className="adm-toolbar">
        <div className="adm-tabs" role="tablist" aria-label="통계 기간">
          {([7, 30] as const).map((d) => (
            <button key={d} type="button" role="tab" aria-selected={days === d}
              className={`adm-tab${days === d ? ' picked' : ''}`}
              onClick={() => setDays(d)}>
              최근 {d}일
            </button>
          ))}
        </div>
        <span className="adm-sub">5명 미만인 집계는 숨겨서 보여요.</span>
      </div>
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && data && (
        <>
          <div className="adm-stat-grid">
            <MetricCard label="전체 가입자" value={fmtNum(data.totalUsers)} />
            <MetricCard label="DAU (오늘 활성)" value={fmtNum(data.dau)} />
            <MetricCard label="WAU (7일 활성)" value={fmtNum(data.wau)} />
            <MetricCard label="MAU (30일 활성)" value={fmtNum(data.mau)} />
            <MetricCard label="재방문 D1" value={fmtRetention(data.retentionD1)} />
            <MetricCard label="재방문 D7" value={fmtRetention(data.retentionD7)} />
            <MetricCard label="재방문 D14" value={fmtRetention(data.retentionD14)} />
            <MetricCard label="이벤트"
              value={Array.isArray(data.events7d) ? '아래 분포 참고' : asCount(data.events7d)} />
            <MetricCard label="오류"
              value={Array.isArray(data.errors7d) ? '아래 분포 참고' : asCount(data.errors7d)} />
          </div>
          <div className="adm-panel-grid">
            <Distribution title="가입 추이" items={asDist(data.signupsByDay)} />
            <Distribution title="플랫폼 분포" items={data.platformDistribution} />
            <Distribution title="버전 분포" items={data.versionDistribution} />
            <Distribution title="모드 분포" items={data.modeDistribution} />
            <Distribution title="기능 사용"
              items={(data.featureUsage as typeof data.featureUsage7d) ?? data.featureUsage7d} />
            {Array.isArray(data.events7d) && (
              <Distribution title="이벤트" items={asDist(data.events7d)} />
            )}
            {Array.isArray(data.errors ?? data.errors7d) && (
              <Distribution title="오류" items={asDist(data.errors ?? data.errors7d)} />
            )}
          </div>
          {data.note && <p className="adm-note">{data.note}</p>}
        </>
      )}
    </section>
  );
}

// ── 운영상태 ──

const USAGE_LABELS: Record<string, string> = {
  users: '회원',
  events24h: '이벤트 (24시간)',
  attachments: '첨부 파일',
  attachmentBytes: '첨부 용량',
  backups: '백업',
  groups: '그룹',
  errorsToday: '오늘 오류',
  d1Bytes: 'D1 저장 용량',
  databaseBytes: 'DB 저장 용량',
  storageBytes: '저장 용량',
  r2Bytes: '첨부 저장 용량',
};

function limitFor(usage: AdminUsage, key: string): number | null {
  const pools = [usage.limits, usage.thresholds];
  const aliases: Record<string, string[]> = {
    attachmentBytes: ['attachmentBytes', 'attachment_bytes', 'attachmentsBytes', 'r2Bytes', 'storageBytes'],
    attachments: ['attachments', 'attachmentCount'],
    events24h: ['events24h', 'events', 'eventsPerDay', 'dailyEvents'],
    errorsToday: ['errorsToday', 'errors', 'dailyErrors'],
    d1Bytes: ['d1Bytes', 'd1_bytes', 'databaseBytes', 'dbBytes'],
    databaseBytes: ['databaseBytes', 'd1Bytes', 'dbBytes'],
  };
  const candidates = aliases[key] ?? [key];
  for (const pool of pools) {
    if (!pool) continue;
    for (const name of candidates) {
      const v = pool[name];
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    }
  }
  return null;
}

function fmtUsageValue(key: string, value: number): string {
  return /bytes/i.test(key) ? fmtBytes(value) : fmtCount(value);
}

function UsageCard(props: { usage: AdminUsage; field: string; value: number }) {
  const limit = limitFor(props.usage, props.field);
  const ratio = limit ? props.value / limit : null;
  return (
    <div className="adm-stat-card static">
      <span className="adm-stat-label">{USAGE_LABELS[props.field] ?? props.field}</span>
      <span className="adm-stat-value">{fmtUsageValue(props.field, props.value)}</span>
      {limit !== null && ratio !== null ? (
        <>
          <RatioBar warn label={`${USAGE_LABELS[props.field] ?? props.field} 한도 비율`} ratio={ratio} />
          <span className={`adm-stat-sub${ratio >= 0.8 ? ' warn-text' : ''}`}>
            한도 {fmtUsageValue(props.field, limit)} 중 {(ratio * 100).toFixed(1)}%
            {ratio >= 0.8 ? ' · 한도에 가까워요' : ''}
          </span>
        </>
      ) : (
        <span className="adm-stat-sub">한도 정보 없음</span>
      )}
    </div>
  );
}

function RecordList(props: { title: string; record: Record<string, unknown> | null }) {
  const entries = Object.entries(props.record ?? {})
    .filter(([, v]) => typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean');
  return (
    <article className="adm-panel">
      <h3>{props.title}</h3>
      {entries.length === 0 ? <Empty>정보가 없어요.</Empty> : (
        <ul className="adm-plain-list">
          {entries.map(([key, value]) => (
            <li key={key}>
              <span>{USAGE_LABELS[key] ?? key}</span>
              <strong>
                {typeof value === 'number'
                  ? fmtUsageValue(key, value)
                  : typeof value === 'boolean'
                    ? (value ? '켜짐' : '꺼짐')
                    : String(value)}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function OpsSection({ ctx: _ctx }: { ctx: AdminCtx }) {
  const { data, error, loading, reload } = useLoad(() => api.adminUsage(), []);

  const extraByteFields = data
    ? ['d1Bytes', 'databaseBytes', 'storageBytes', 'r2Bytes']
      .filter((key) => typeof data[key] === 'number')
    : [];

  return (
    <section className="adm-section" aria-label="운영상태">
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && data && (
        <>
          <div className="adm-stat-grid">
            <UsageCard usage={data} field="users" value={data.users} />
            <UsageCard usage={data} field="groups" value={data.groups} />
            <UsageCard usage={data} field="events24h" value={data.events24h} />
            <UsageCard usage={data} field="attachments" value={data.attachments} />
            <UsageCard usage={data} field="attachmentBytes" value={data.attachmentBytes} />
            {extraByteFields.map((key) => (
              <UsageCard key={key} usage={data} field={key} value={data[key] as number} />
            ))}
            <UsageCard usage={data} field="backups" value={data.backups} />
            <UsageCard usage={data} field="errorsToday" value={data.errorsToday} />
            <div className="adm-stat-card static">
              <span className="adm-stat-label">마지막 백업</span>
              <span className="adm-stat-value small">{fmtDate(data.lastUserBackupAt)}</span>
              <span className="adm-stat-sub">회원 백업 기준</span>
            </div>
          </div>

          <article className="adm-panel">
            <h3>앱 설정 (표시만)</h3>
            {data.appConfig ? (
              <ul className="adm-plain-list">
                <li>
                  <span>점검 모드</span>
                  <strong>{data.appConfig.maintenance ? '점검 중' : '정상 운영'}</strong>
                </li>
                <li>
                  <span>최소 버전 코드</span>
                  <strong>{fmtCount(data.appConfig.minVersionCode)}</strong>
                </li>
                <li>
                  <span>최신 버전 코드</span>
                  <strong>{fmtCount(data.appConfig.latestVersionCode)}</strong>
                </li>
              </ul>
            ) : (
              <Empty>앱 설정 정보가 없어요.</Empty>
            )}
            <p className="adm-note">
              점검 모드와 최소·최신 버전은 서버 설정이라 이 화면에서는 바꿀 수
              없어요. 변경이 필요하면 서버 설정을 수정해 주세요.
            </p>
          </article>

          <div className="adm-panel-grid">
            <RecordList title="한도" record={data.limits} />
            <RecordList title="경고 기준" record={data.thresholds} />
          </div>
          {data.note && <p className="adm-note">{data.note}</p>}
        </>
      )}
    </section>
  );
}

// ── 감사로그 ──

export function AuditSection({ ctx: _ctx }: { ctx: AdminCtx }) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const { data, error, loading, reload } = useLoad(
    () => api.adminAudit(submitted), [submitted]);

  return (
    <section className="adm-section" aria-label="감사로그">
      <form className="adm-toolbar"
        onSubmit={(e) => { e.preventDefault(); setSubmitted(query.trim()); }}>
        <input className="adm-input adm-search" type="search" value={query}
          placeholder="조치 · 대상 · 관리자 검색" aria-label="감사로그 검색"
          onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="adm-btn primary">검색</button>
      </form>
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && data?.audit.length === 0 && (
        <Empty>조치 기록이 없어요.</Empty>
      )}
      {!loading && !error && (data?.audit.length ?? 0) > 0 && (
        <div className="adm-audit-table" role="table" aria-label="감사로그 목록">
          <div className="adm-audit-head" role="row">
            <span role="columnheader">시각</span>
            <span role="columnheader">관리자</span>
            <span role="columnheader">조치</span>
            <span role="columnheader">대상</span>
            <span role="columnheader">사유·상세</span>
          </div>
          {(data?.audit ?? []).map((a) => (
            <div key={String(a.id)} className="adm-audit-row" role="row">
              <span role="cell">{fmtDate(a.created_at)}</span>
              <span role="cell">{a.admin_name ?? a.admin_id ?? '-'}</span>
              <span role="cell"><strong>{actionLabel(a.action)}</strong></span>
              <span role="cell" className="adm-break">{a.target_id ?? '-'}</span>
              <span role="cell" className="adm-break">{a.detail ?? '-'}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
