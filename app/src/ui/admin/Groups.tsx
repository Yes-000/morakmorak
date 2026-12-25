// 그룹: 검색, 멤버·차단 목록, 강퇴, 해산. 채팅 내용은 관리자도 볼 수 없다.
import { useState } from 'react';
import { api, type AdminGroup, type AdminGroupDetail } from '../../application/api';
import {
  Empty, LoadError, Loading, StatusBadge, fmtCount, fmtDate, fmtDay,
  useConfirm, useLoad, type AdminCtx,
} from './shared';

function GroupRow(props: { group: AdminGroup; ctx: AdminCtx; onChanged: () => void }) {
  const g = props.group;
  const { ctx } = props;
  const { confirm, confirmNode } = useConfirm(ctx.showToast);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<AdminGroupDetail | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadDetail = async () => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await api.adminGroup(g.id));
    } catch (e) {
      setDetailError(e);
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && !detail) void loadDetail();
  };

  const kick = (userId: string, name: string) => confirm({
    title: `${name} 님을 '${g.name}' 그룹에서 강퇴할까요?`,
    description: '강퇴하면 그룹에서 나가지고 다시 들어올 수 없게 차단 목록에 남아요.',
    confirmLabel: '강퇴하기',
    danger: true,
    reasonLabel: '강퇴 사유 (선택)',
    onConfirm: async (reason) => {
      await api.adminKickGroupMember(g.id, userId, reason || undefined);
      ctx.showToast('멤버를 강퇴했어요.');
      ctx.refreshOverview();
      await loadDetail();
      props.onChanged();
    },
  });

  const dissolve = () => confirm({
    title: `'${g.name}' 그룹을 해산할까요?`,
    description: '그룹이 삭제되고 멤버 전원이 나가져요. 되돌릴 수 없어요.',
    confirmLabel: '해산하기',
    danger: true,
    reasonLabel: '해산 사유 (선택)',
    matchText: g.name,
    matchLabel: `확인을 위해 그룹명 '${g.name}'을 그대로 입력해 주세요`,
    onConfirm: async (reason) => {
      await api.adminDissolveGroup(g.id, reason || undefined);
      ctx.showToast('그룹을 해산했어요.');
      ctx.refreshOverview();
      props.onChanged();
    },
  });

  return (
    <article className="adm-row-card">
      <div className="adm-row-main">
        <p className="adm-row-title">{g.name}</p>
        <p className="adm-sub">
          방장 {g.owner_name ?? '-'} · 멤버 {fmtCount(g.member_count)}명 ·
          만든 날 {fmtDay(g.created_at)} · 최근 활동 {fmtDate(g.last_event_at)}
        </p>
      </div>
      <div className="adm-actions">
        <button type="button" className="adm-btn" aria-expanded={open} onClick={toggleOpen}>
          {open ? '상세 닫기' : '상세'}
        </button>
        <button type="button" className="adm-btn danger" onClick={dissolve}>그룹 해산</button>
      </div>
      {open && (
        <div className="adm-row-expand">
          {detailLoading && <Loading label="상세를 불러오는 중이에요…" />}
          {!detailLoading && detailError != null && (
            <LoadError error={detailError} onRetry={() => void loadDetail()} />
          )}
          {!detailLoading && detail && (
            <div className="adm-detail-grid">
              <div>
                <h4>멤버 ({detail.members.length})</h4>
                {detail.members.length === 0 ? <p className="adm-sub">없어요.</p> : (
                  <ul className="adm-plain-list">
                    {detail.members.map((m) => (
                      <li key={m.user_id} className="adm-member-line">
                        <span>
                          <strong>{m.display_name}</strong>{' '}
                          <StatusBadge status={m.role} />
                          {m.status === 'suspended' && <StatusBadge status="suspended" />}
                          <span className="adm-sub"> 가입 {fmtDay(m.joined_at)}</span>
                        </span>
                        {m.role !== 'owner' && (
                          <button type="button" className="adm-btn small danger"
                            onClick={() => kick(m.user_id, m.display_name)}>
                            강퇴
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h4>차단 목록 ({detail.bans.length})</h4>
                {detail.bans.length === 0 ? <p className="adm-sub">없어요.</p> : (
                  <ul className="adm-plain-list">
                    {detail.bans.map((b) => (
                      <li key={b.user_id}>
                        <strong>{b.display_name}</strong>
                        <span className="adm-sub">{fmtDate(b.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      {confirmNode}
    </article>
  );
}

export function GroupsSection({ ctx }: { ctx: AdminCtx }) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const { data, error, loading, reload } = useLoad(
    () => api.adminGroups(submitted), [submitted]);

  return (
    <section className="adm-section" aria-label="그룹">
      <p className="adm-note">
        그룹 채팅 내용은 관리자도 볼 수 없어요. 멤버 구성과 활동 시각 같은
        최소 정보만 보여요.
      </p>
      <form className="adm-toolbar"
        onSubmit={(e) => { e.preventDefault(); setSubmitted(query.trim()); }}>
        <input className="adm-input adm-search" type="search" value={query}
          placeholder="그룹명 · 방장 검색" aria-label="그룹 검색"
          onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="adm-btn primary">검색</button>
      </form>
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && data?.groups.length === 0 && (
        <Empty>조건에 맞는 그룹이 없어요.</Empty>
      )}
      <div className="adm-row-list">
        {(data?.groups ?? []).map((g) => (
          <GroupRow key={g.id} group={g} ctx={ctx} onChanged={reload} />
        ))}
      </div>
    </section>
  );
}
