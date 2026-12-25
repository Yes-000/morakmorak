// 캐릭터 심사: 큰 미리보기 + 승인/거절(사유 선택)/숨김/복구/삭제.
import { useMemo, useState } from 'react';
import { api, type AdminSharedCharacter } from '../../application/api';
import { Character } from '../Character';
import {
  Empty, LoadError, Loading, StatusBadge, adminErrorMessage, fmtCount, fmtDate,
  useConfirm, useLoad, type AdminCtx,
} from './shared';

export const REJECT_REASONS = ['부적절한 그림', '부적절한 이름', '중복', '기타'];

type SortKey = 'latest' | 'likes' | 'reports';

const TABS = [
  { key: 'pending_review', label: '심사 대기' },
  { key: 'visible', label: '공개 중' },
  { key: 'hidden', label: '숨김' },
  { key: 'rejected', label: '거절' },
] as const;

export function CharacterCard(props: {
  character: AdminSharedCharacter;
  ctx: AdminCtx;
  onChanged: () => void;
}) {
  const c = props.character;
  const { ctx } = props;
  const { confirm, confirmNode } = useConfirm(ctx.showToast);
  const [busy, setBusy] = useState(false);
  const status = c.status ?? 'pending_review';

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      ctx.showToast(done);
      ctx.refreshOverview();
      props.onChanged();
    } catch (e) {
      ctx.showToast(adminErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const reject = () => confirm({
    title: `'${c.name}' 캐릭터를 거절할까요?`,
    description: '거절하면 공유 목록에 공개되지 않아요. 사유는 만든 사람에게 남는 심사 기록에 쓰여요.',
    confirmLabel: '거절하기',
    danger: true,
    reasonChoices: REJECT_REASONS,
    reasonRequired: true,
    onConfirm: async (reason) => {
      await api.adminCharacterAction(c.id, 'reject', reason);
      ctx.showToast('거절했어요.');
      ctx.refreshOverview();
      props.onChanged();
    },
  });

  const hide = () => confirm({
    title: `'${c.name}' 캐릭터를 숨길까요?`,
    description: '숨기면 공유 목록에서 내려가요. 나중에 복구할 수 있어요.',
    confirmLabel: '숨기기',
    danger: true,
    reasonLabel: '숨김 사유 (선택)',
    onConfirm: async (reason) => {
      await api.adminCharacterAction(c.id, 'hide', reason || undefined);
      ctx.showToast('숨겼어요.');
      ctx.refreshOverview();
      props.onChanged();
    },
  });

  const remove = () => confirm({
    title: `'${c.name}' 캐릭터를 삭제할까요?`,
    description: '삭제하면 되돌릴 수 없어요.',
    confirmLabel: '삭제하기',
    danger: true,
    onConfirm: async () => {
      await api.adminDeleteCharacter(c.id);
      ctx.showToast('삭제했어요.');
      ctx.refreshOverview();
      props.onChanged();
    },
  });

  return (
    <article className="adm-char-card">
      <div className="adm-char-preview">
        <Character label={c.name} size={112} bare swirl={false}
          custom={{ name: c.name, size: c.size, palette: c.palette, pixels: c.pixels }} />
      </div>
      <div className="adm-char-meta">
        <p className="adm-row-title">
          {c.name} <StatusBadge status={status} />
          {Number(c.openReportCount) > 0 && (
            <span className="adm-badge danger">신고 {fmtCount(c.openReportCount)}건</span>
          )}
        </p>
        <p className="adm-sub">
          만든 사람 {c.author?.name ?? '-'} · {fmtDate(c.createdAt)} ·
          좋아요 {fmtCount(c.likeCount)}
        </p>
        {c.aiVerdict && (
          <p className="adm-sub">
            AI 심사 {c.aiVerdict}{c.aiReason ? `: ${c.aiReason}` : ''}
          </p>
        )}
        {c.moderationNote && <p className="adm-sub">심사 메모: {c.moderationNote}</p>}
        <div className="adm-actions">
          {(status === 'pending_review' || status === 'rejected') && (
            <button type="button" className="adm-btn primary" disabled={busy}
              onClick={() => void act(
                () => api.adminCharacterAction(c.id, 'approve'),
                '승인했어요. 공유 탭에 공개돼요.')}>
              승인
            </button>
          )}
          {status === 'pending_review' && (
            <button type="button" className="adm-btn danger" disabled={busy} onClick={reject}>
              거절
            </button>
          )}
          {status === 'visible' && (
            <button type="button" className="adm-btn danger" disabled={busy} onClick={hide}>
              숨김
            </button>
          )}
          {status === 'hidden' && (
            <button type="button" className="adm-btn primary" disabled={busy}
              onClick={() => void act(
                () => api.adminCharacterAction(c.id, 'unhide'), '복구했어요. 다시 공개돼요.')}>
              복구
            </button>
          )}
          <button type="button" className="adm-btn danger" disabled={busy} onClick={remove}>
            삭제
          </button>
        </div>
      </div>
      {confirmNode}
    </article>
  );
}

export function CharactersSection({ ctx }: { ctx: AdminCtx }) {
  const [tab, setTab] = useState<string>('pending_review');
  const [sort, setSort] = useState<SortKey>('latest');
  const { data, error, loading, reload } = useLoad(
    () => api.adminSharedCharacters(tab, 50), [tab]);

  const characters = useMemo(() => {
    const list = [...(data?.characters ?? [])];
    if (sort === 'likes') list.sort((a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0));
    else if (sort === 'reports') {
      list.sort((a, b) => (b.openReportCount ?? 0) - (a.openReportCount ?? 0));
    } else list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    return list;
  }, [data, sort]);

  return (
    <section className="adm-section" aria-label="캐릭터">
      <div className="adm-toolbar">
        <div className="adm-tabs" role="tablist" aria-label="캐릭터 상태">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
              className={`adm-tab${tab === t.key ? ' picked' : ''}`}
              onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <label className="adm-sort">
          정렬
          <select className="adm-input adm-select" value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="latest">최신순</option>
            <option value="likes">좋아요순</option>
            <option value="reports">신고순</option>
          </select>
        </label>
      </div>
      {loading && <Loading />}
      {!loading && error != null && <LoadError error={error} onRetry={reload} />}
      {!loading && !error && characters.length === 0 && (
        <Empty>이 상태의 캐릭터가 없어요.</Empty>
      )}
      {!loading && !error && characters.length > 0 && (
        <>
          <p className="adm-sub">전체 {fmtCount(data?.total)}개 중 {characters.length}개 표시</p>
          <div className="adm-char-grid">
            {characters.map((c) => (
              <CharacterCard key={c.id} character={c} ctx={ctx} onChanged={reload} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
