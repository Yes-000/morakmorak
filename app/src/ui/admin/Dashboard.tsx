// 대시보드: 핵심 카드 6개, 최근 7일 가입 막대, 버전 분포, 최근 조치.
import type { AdminOverview } from '../../application/api';
import {
  Empty, RatioBar, actionLabel, fmtCount, fmtDate, type AdminCtx, type AdminMenu,
} from './shared';

function StatCard(props: {
  label: string;
  value: string;
  sub?: string;
  alert?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`adm-stat-card${props.alert ? ' alert' : ''}`}
      onClick={props.onClick}>
      <span className="adm-stat-label">{props.label}</span>
      <span className="adm-stat-value">{props.value}</span>
      {props.sub && <span className="adm-stat-sub">{props.sub}</span>}
    </button>
  );
}

export function DashboardSection(props: { ctx: AdminCtx; overview: AdminOverview }) {
  const { ctx, overview: o } = props;
  const go = (menu: AdminMenu) => () => ctx.go(menu);

  const signups = (o.signupsByDay ?? []).slice(-7);
  const maxSignup = Math.max(1, ...signups.map((d) => d.count ?? 0));
  const versions = [...(o.versionDistribution ?? [])]
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const totalVersion = versions.reduce((sum, v) => sum + (v.count ?? 0), 0);
  const recent = (o.recentAudit ?? []).slice(0, 5);

  return (
    <section className="adm-section" aria-label="대시보드">
      <div className="adm-stat-grid">
        <StatCard label="미처리 신고" value={`${fmtCount(o.openReports)}건`}
          alert={o.openReports > 0} onClick={go('inbox')} />
        <StatCard label="심사 대기 캐릭터" value={`${fmtCount(o.pendingCharacters)}개`}
          alert={o.pendingCharacters > 0} onClick={go('inbox')} />
        <StatCard label="오늘 가입 · 활성"
          value={`${fmtCount(o.signupsToday)} · ${fmtCount(o.activeToday)}명`}
          sub={`전체 회원 ${fmtCount(o.totalUsers)}명`} onClick={go('users')} />
        <StatCard label="활성 그룹 (7일)" value={`${fmtCount(o.activeGroups7d)}개`}
          sub={`전체 그룹 ${fmtCount(o.totalGroups)}개`} onClick={go('groups')} />
        <StatCard label="오늘 오류" value={`${fmtCount(o.errorsToday)}건`}
          alert={o.errorsToday > 0} onClick={go('ops')} />
        <StatCard label="마지막 백업" value={fmtDate(o.lastUserBackupAt)}
          sub="회원 백업 기준" onClick={go('ops')} />
      </div>

      <div className="adm-panel-grid">
        <article className="adm-panel">
          <h3>최근 7일 가입</h3>
          {signups.length === 0 ? <Empty>가입 기록이 없어요.</Empty> : (
            <div className="adm-bars" role="img"
              aria-label={signups.map((d) => `${d.date} ${d.count ?? '숨김'}명`).join(', ')}>
              {signups.map((d) => (
                <div key={d.date} className="adm-bar-col">
                  <span className="adm-bar-count">{d.count === null ? '숨김' : fmtCount(d.count)}</span>
                  <span className="adm-bar-track">
                    <span className="adm-bar-fill"
                      style={{ height: `${d.count === null ? 0 : Math.max(4, (d.count / maxSignup) * 100)}%` }} />
                  </span>
                  <span className="adm-bar-date">{d.date.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="adm-panel">
          <h3>버전 분포</h3>
          {versions.length === 0 ? <Empty>버전 기록이 없어요.</Empty> : (
            <ul className="adm-dist-list">
              {versions.map((v) => (
                <li key={v.version}>
                  <span className="adm-dist-label">{v.version}</span>
                  <RatioBar label={`${v.version} 비율`}
                    ratio={totalVersion > 0 && v.count !== null ? v.count / totalVersion : 0} />
                  <span className="adm-dist-count">
                    {v.count === null ? '숨김 (5명 미만)' : `${fmtCount(v.count)}명`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>

      <article className="adm-panel">
        <div className="adm-panel-head">
          <h3>최근 조치</h3>
          <button type="button" className="adm-btn small" onClick={go('audit')}>
            감사로그 전체 보기
          </button>
        </div>
        {recent.length === 0 ? <Empty>아직 조치 기록이 없어요.</Empty> : (
          <ul className="adm-plain-list">
            {recent.map((a) => (
              <li key={String(a.id)}>
                <span>{fmtDate(a.created_at)}</span>
                <strong>{actionLabel(a.action)}</strong>
                <span className="adm-sub">
                  {a.detail ?? (a.target_id ? `대상 ${a.target_id}` : '')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
