// 회원: 검색·필터, 이메일 마스킹, 행 펼침 상세, 정지/해제/삭제.
import { useEffect, useState } from 'react';
import {
  api, type AdminUser, type AdminUserDetail, type AdminUserFilter,
} from '../../application/api';
import {
  Empty, LoadError, Loading, StatusBadge, actionLabel, adminErrorMessage,
  fmtCount, fmtDate, fmtDay, maskEmail, providersLabel, useConfirm, useLoad,
  type AdminCtx,
} from './shared';

const FILTERS: { key: AdminUserFilter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'suspended', label: '정지됨' },
  { key: 'reported', label: '신고받음' },
  { key: 'recent', label: '최근 가입' },
];

function UserDetail(props: { detail: AdminUserDetail }) {
  const d = props.detail;
  return (
    <div className="adm-detail">
      <div className="adm-detail-grid">
        <div>
          <h4>그룹 ({d.groups.length})</h4>
          {d.groups.length === 0 ? <p className="adm-sub">없어요.</p> : (
            <ul className="adm-plain-list">
              {d.groups.map((g) => (
                <li key={g.id}>
                  <strong>{g.name}</strong>
                  <span className="adm-sub">
                    {g.role === 'owner' ? '방장' : '멤버'} · {fmtCount(g.member_count)}명 ·
                    가입 {fmtDay(g.joined_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>캐릭터 ({d.characters.length})</h4>
          {d.characters.length === 0 ? <p className="adm-sub">없어요.</p> : (
            <ul className="adm-plain-list">
              {d.characters.map((c) => (
                <li key={c.id}>
                  <strong>{c.name}</strong> <StatusBadge status={c.status} />
                  <span className="adm-sub">
                    좋아요 {fmtCount(c.like_count)} · {fmtDay(c.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>받은 신고 ({d.reportsReceived.length})</h4>
          {d.reportsReceived.length === 0 ? <p className="adm-sub">없어요.</p> : (
            <ul className="adm-plain-list">
              {d.reportsReceived.map((r) => (
                <li key={String(r.id)}>
                  <span>{r.reason}</span>
                  <span className="adm-sub">
                    {r.reporter_name ?? '-'} · {fmtDate(r.created_at)} ·{' '}
                    {r.status === 'open' ? '미처리' : '처리 완료'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4>조치 이력 ({d.auditTrail.length})</h4>
          {d.auditTrail.length === 0 ? <p className="adm-sub">없어요.</p> : (
            <ul className="adm-plain-list">
              {d.auditTrail.map((a) => (
                <li key={String(a.id)}>
                  <strong>{actionLabel(a.action)}</strong>
                  <span className="adm-sub">
                    {fmtDate(a.created_at)}{a.detail ? ` · ${a.detail}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function UserRow(props: { user: AdminUser; ctx: AdminCtx; onChanged: () => void }) {
  const u = props.user;
  const { ctx } = props;
  const { confirm, confirmNode } = useConfirm(ctx.showToast);
  const [showEmail, setShowEmail] = useState(false);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadDetail = async () => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await api.adminUser(u.id));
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

  const afterAction = (msg: string) => {
    ctx.showToast(msg);
    ctx.refreshOverview();
    props.onChanged();
  };

  const suspend = () => confirm({
    title: `${u.display_name} 님을 정지할까요?`,
    description: '정지된 계정은 로그인할 수 없어요. 해제는 이 화면에서 할 수 있어요.',
    confirmLabel: '정지하기',
    danger: true,
    reasonLabel: '정지 사유',
    reasonRequired: true,
    onConfirm: async (reason) => {
      await api.adminUserAction(u.id, 'suspend', reason);
      afterAction('계정을 정지했어요.');
    },
  });

  const unsuspend = async () => {
    setBusy(true);
    try {
      await api.adminUserAction(u.id, 'unsuspend');
      afterAction('정지를 해제했어요.');
    } catch (e) {
      ctx.showToast(adminErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () => confirm({
    title: `${u.display_name} 님 계정을 삭제할까요?`,
    description: '계정과 서버 데이터가 삭제돼요. 되돌릴 수 없어요.',
    confirmLabel: '삭제하기',
    danger: true,
    reasonLabel: '삭제 사유 (선택)',
    matchText: u.display_name,
    matchLabel: `확인을 위해 닉네임 '${u.display_name}'을 그대로 입력해 주세요`,
    onConfirm: async (reason) => {
      await api.adminUserAction(u.id, 'delete', reason || undefined);
      afterAction('계정을 삭제했어요.');
    },
  });

  return (
    <article className="adm-row-card">
      <div className="adm-row-main">
        <p className="adm-row-title">
          {u.display_name} <StatusBadge status={u.status} />
          {u.open_reports > 0 && (
            <span className="adm-badge danger">미처리 신고 {fmtCount(u.open_reports)}건</span>
          )}
        </p>
        <p className="adm-sub adm-email-line">
          <span>{showEmail ? (u.email ?? '이메일 없음') : maskEmail(u.email)}</span>
          {u.email && (
            <button type="button" className="adm-text-btn"
              aria-pressed={showEmail} onClick={() => setShowEmail(!showEmail)}>
              {showEmail ? '숨기기' : '보기'}
            </button>
          )}
          <span>· {providersLabel(u.providers)}</span>
          {u.friend_code && <span>· 친구코드 {u.friend_code}</span>}
        </p>
        <p className="adm-sub">
          가입 {fmtDay(u.created_at)} · 최근 활동 {fmtDate(u.last_active_at)} ·
          친구 {fmtCount(u.friend_count)} · 그룹 {fmtCount(u.group_count)} ·
          캐릭터 {fmtCount(u.character_count)} · 누적 신고 {fmtCount(u.total_reports)}건
        </p>
      </div>
      <div className="adm-actions">
        <button type="button" className="adm-btn" aria-expanded={open} onClick={toggleOpen}>
          {open ? '상세 닫기' : '상세'}
        </button>
        {u.status === 'suspended' ? (
          <button type="button" className="adm-btn primary" disabled={busy}
            onClick={() => void unsuspend()}>
            정지 해제
          </button>
        ) : (
          <button type="button" className="adm-btn danger" disabled={busy} onClick={suspend}>
            정지
          </button>
        )}
        <button type="button" className="adm-btn danger" disabled={busy} onClick={remove}>
          삭제
        </button>
      </div>
      {open && (
        <div className="adm-row-expand">
          {detailLoading && <Loading label="상세를 불러오는 중이에요…" />}
          {!detailLoading && detailError != null && (
            <LoadError error={detailError} onRetry={() => void loadDetail()} />
          )}
          {!detailLoading && detail && <UserDetail detail={detail} />}
        </div>
      )}
      {confirmNode}
    </article>
  );
}

export function UsersSection({ ctx }: { ctx: AdminCtx }) {
  const [query, setQuery] = useState(ctx.userQuery);
  const [submitted, setSubmitted] = useState(ctx.userQuery);
  const [filter, setFilter] = useState<AdminUserFilter>('all');

  // 처리함에서 대상 회원 보기로 넘어오면 검색어를 맞춘다.
  useEffect(() => {
    if (ctx.userQuery) {
      setQuery(ctx.userQuery);
      setSubmitted(ctx.userQuery);
    }
  }, [ctx.userQuery]);

  const { data, error, loading, reload } = useLoad(
    () => api.adminUsers(submitted, filter), [submitted, filter]);

  return (
    <section className="adm-section" aria-label="회원">
      <form className="adm-toolbar" onSubmit={(e) => { e.preventDefault(); setSubmitted(query.trim()); }}>
        <input className="adm-input adm-search" type="search" value={query}
          placeholder="닉네임 · 이메일 · 친구코드 검색" aria-label="회원 검색"
          onChange={(e) => setQuery(e.target.value)} />
        <button type="submit" className="adm-btn primary">검색</button>
        <div className="adm-tabs" role="tablist" aria-label="회원 필터">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" role="tab" aria-selected={filter === f.key}
              className={`adm-tab${filter === f.key ? ' picked' : ''}`}
              onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
      </form>
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && data?.users.length === 0 && (
        <Empty>조건에 맞는 회원이 없어요.</Empty>
      )}
      <div className="adm-row-list">
        {(data?.users ?? []).map((u) => (
          <UserRow key={u.id} user={u} ctx={ctx} onChanged={reload} />
        ))}
      </div>
    </section>
  );
}
