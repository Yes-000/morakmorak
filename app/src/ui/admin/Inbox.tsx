// 처리함: 열린 신고 + 심사 대기 캐릭터를 한곳에서 처리한다.
import { useState } from 'react';
import { api, type AdminReport } from '../../application/api';
import { CharacterCard } from './Characters';
import {
  Empty, LoadError, Loading, StatusBadge, adminErrorMessage, fmtCount, fmtDate,
  useConfirm, useLoad, type AdminCtx,
} from './shared';

function ReportRow(props: { report: AdminReport; ctx: AdminCtx; onChanged: () => void }) {
  const r = props.report;
  const { ctx } = props;
  const { confirm, confirmNode } = useConfirm(ctx.showToast);
  const [busy, setBusy] = useState(false);

  const resolve = async () => {
    setBusy(true);
    try {
      await api.adminResolveReport(r.id);
      ctx.showToast('신고 처리를 완료했어요.');
      ctx.refreshOverview();
      props.onChanged();
    } catch (e) {
      ctx.showToast(adminErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const suspendTarget = () => {
    if (!r.target_id) return;
    confirm({
      title: `${r.target_name ?? '대상 회원'} 님을 정지할까요?`,
      description: '정지하고 이 신고를 처리 완료로 바꿔요. 정지 해제는 회원 메뉴에서 할 수 있어요.',
      confirmLabel: '정지하기',
      danger: true,
      reasonLabel: '정지 사유',
      reasonRequired: true,
      onConfirm: async (reason) => {
        await api.adminUserAction(r.target_id as string, 'suspend', reason);
        await api.adminResolveReport(r.id);
        ctx.showToast('대상을 정지하고 신고를 처리 완료했어요.');
        ctx.refreshOverview();
        props.onChanged();
      },
    });
  };

  return (
    <article className="adm-row-card">
      <div className="adm-row-main">
        <p className="adm-row-title">
          {r.reporter_name ?? '신고자'} → {r.target_name ?? '대상'} <StatusBadge status={r.status} />
          {r.target_open_reports > 1 && (
            <span className="adm-badge danger">
              대상 미처리 신고 {fmtCount(r.target_open_reports)}건
            </span>
          )}
        </p>
        <p className="adm-sub">{fmtDate(r.created_at)}</p>
        <p className="adm-body-text">{r.reason}</p>
      </div>
      <div className="adm-actions">
        {r.target_name && (
          <button type="button" className="adm-btn"
            onClick={() => ctx.go('users', { userQuery: r.target_name ?? '' })}>
            대상 회원 보기
          </button>
        )}
        <button type="button" className="adm-btn danger" disabled={busy || !r.target_id}
          onClick={suspendTarget}>
          대상 정지
        </button>
        <button type="button" className="adm-btn primary" disabled={busy}
          onClick={() => void resolve()}>
          처리 완료
        </button>
      </div>
      {confirmNode}
    </article>
  );
}

export function InboxSection({ ctx }: { ctx: AdminCtx }) {
  const reports = useLoad(() => api.adminReports('open'), []);
  const pending = useLoad(() => api.adminSharedCharacters('pending_review', 50), []);

  return (
    <section className="adm-section" aria-label="처리함">
      <article className="adm-panel">
        <h3>열린 신고{reports.data ? ` (${reports.data.reports.length}건)` : ''}</h3>
        {reports.loading && <Loading />}
        {!reports.loading && reports.error != null && (
          <LoadError error={reports.error} onRetry={reports.reload} />
        )}
        {!reports.loading && !reports.error && reports.data?.reports.length === 0 && (
          <Empty>미처리 신고가 없어요.</Empty>
        )}
        <div className="adm-row-list">
          {(reports.data?.reports ?? []).map((r) => (
            <ReportRow key={String(r.id)} report={r} ctx={ctx} onChanged={reports.reload} />
          ))}
        </div>
      </article>

      <article className="adm-panel">
        <h3>심사 대기 캐릭터{pending.data ? ` (${fmtCount(pending.data.total)}개)` : ''}</h3>
        {pending.loading && <Loading />}
        {!pending.loading && pending.error != null && (
          <LoadError error={pending.error} onRetry={pending.reload} />
        )}
        {!pending.loading && !pending.error && pending.data?.characters.length === 0 && (
          <Empty>심사 대기 중인 캐릭터가 없어요.</Empty>
        )}
        <div className="adm-char-grid">
          {(pending.data?.characters ?? []).map((c) => (
            <CharacterCard key={c.id} character={c} ctx={ctx} onChanged={pending.reload} />
          ))}
        </div>
      </article>
    </section>
  );
}
