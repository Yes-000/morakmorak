// 공지: 목록(게시 중/종료), 등록·수정 폼 + 앱 미리보기, 종료/다시 게시.
import { useState } from 'react';
import { api, type AdminNotice } from '../../application/api';
import {
  Empty, LoadError, Loading, adminErrorMessage, fmtDate, useConfirm, useLoad,
  type AdminCtx,
} from './shared';

const isActive = (n: AdminNotice) => n.active === true || n.active === 1;

export function NoticesSection({ ctx }: { ctx: AdminCtx }) {
  const { data, error, loading, reload } = useLoad(() => api.adminNotices(), []);
  const { confirm, confirmNode } = useConfirm(ctx.showToast);
  const [editingId, setEditingId] = useState<number | string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
  };

  const submit = async () => {
    if (!title.trim() || !body.trim()) {
      ctx.showToast('공지 제목과 내용을 모두 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      if (editingId !== null) {
        await api.adminUpdateNotice(editingId, title.trim(), body.trim());
        ctx.showToast('공지를 수정했어요.');
      } else {
        await api.adminCreateNotice(title.trim(), body.trim());
        ctx.showToast('공지를 등록했어요. 앱에 바로 보여요.');
      }
      resetForm();
      reload();
    } catch (e) {
      ctx.showToast(adminErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = (n: AdminNotice) => {
    const active = isActive(n);
    confirm({
      title: active ? `'${n.title}' 공지를 종료할까요?` : `'${n.title}' 공지를 다시 게시할까요?`,
      description: active
        ? '종료하면 앱에서 더 이상 보이지 않아요. 나중에 다시 게시할 수 있어요.'
        : '다시 게시하면 앱에 공지가 보여요.',
      confirmLabel: active ? '종료하기' : '게시하기',
      danger: active,
      onConfirm: async () => {
        await api.adminNoticeAction(n.id, active ? 'deactivate' : 'activate');
        ctx.showToast(active ? '공지를 종료했어요.' : '공지를 다시 게시했어요.');
        reload();
      },
    });
  };

  const notices = data?.notices ?? [];

  return (
    <section className="adm-section" aria-label="공지">
      <article className="adm-panel">
        <h3>{editingId !== null ? '공지 수정' : '새 공지 등록'}</h3>
        <label className="adm-field">
          <span>제목</span>
          <input className="adm-input" value={title} maxLength={100}
            placeholder="공지 제목" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="adm-field">
          <span>내용</span>
          <textarea className="adm-input" value={body} maxLength={1000} rows={4}
            placeholder="공지 내용" onChange={(e) => setBody(e.target.value)} />
        </label>
        <div className="adm-notice-preview-wrap">
          <span className="adm-sub">앱 미리보기</span>
          <div className="adm-notice-preview" role="img"
            aria-label={`앱 공지 미리보기: ${title || '제목'} — ${body || '내용'}`}>
            <span>{title.trim() || '공지 제목'} — {body.trim() || '공지 내용이 여기에 보여요.'}</span>
            <span className="adm-notice-preview-close">닫기</span>
          </div>
        </div>
        <div className="adm-actions">
          <button type="button" className="adm-btn primary" disabled={busy}
            onClick={() => void submit()}>
            {busy ? '저장 중…' : editingId !== null ? '수정 저장' : '공지 등록'}
          </button>
          {editingId !== null && (
            <button type="button" className="adm-btn" disabled={busy} onClick={resetForm}>
              수정 취소
            </button>
          )}
        </div>
      </article>

      <article className="adm-panel">
        <h3>공지 목록</h3>
        {loading && <Loading />}
        {!loading && error != null && <LoadError error={error} onRetry={reload} />}
        {!loading && !error && notices.length === 0 && <Empty>등록된 공지가 없어요.</Empty>}
        <div className="adm-row-list">
          {notices.map((n) => (
            <article key={String(n.id)} className="adm-row-card flat">
              <div className="adm-row-main">
                <p className="adm-row-title">
                  {n.title}{' '}
                  <span className={`adm-badge${isActive(n) ? ' ok' : ''}`}>
                    {isActive(n) ? '게시 중' : '종료'}
                  </span>
                </p>
                <p className="adm-sub">{fmtDate(n.created_at)}</p>
                <p className="adm-body-text">{n.body}</p>
              </div>
              <div className="adm-actions">
                <button type="button" className="adm-btn"
                  onClick={() => {
                    setEditingId(n.id);
                    setTitle(n.title);
                    setBody(n.body);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}>
                  수정
                </button>
                <button type="button"
                  className={`adm-btn${isActive(n) ? ' danger' : ' primary'}`}
                  onClick={() => toggleActive(n)}>
                  {isActive(n) ? '종료' : '다시 게시'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </article>
      {confirmNode}
    </section>
  );
}
