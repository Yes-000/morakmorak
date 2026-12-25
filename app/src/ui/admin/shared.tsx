// 관리자 화면 공용 조각: 포맷, 로딩/빈 상태, 위험 작업 확인 다이얼로그.
// 채팅 내용·감연 개수는 관리자 화면 어디에도 표시하지 않는다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, errorMessage, type AdminTimestamp } from '../../application/api';

export type AdminMenu =
  | 'dashboard' | 'inbox' | 'users' | 'groups' | 'characters'
  | 'notices' | 'stats' | 'ops' | 'audit';

export interface AdminCtx {
  showToast: (msg: string) => void;
  go: (menu: AdminMenu, opts?: { userQuery?: string }) => void;
  /** 조치 뒤 상단 미처리 건수를 다시 읽는다. */
  refreshOverview: () => void;
  /** 처리함 등에서 회원 메뉴로 넘어올 때 채울 검색어. */
  userQuery: string;
}

/** 재인증 오류면 다시 로그인 안내를, 아니면 일반 오류 문구를 돌려준다. */
export function adminErrorMessage(e: unknown): string {
  if (e instanceof ApiError && /reauth|recent.*login|fresh.*session/i.test(e.code)) {
    return '보안을 위해 다시 로그인한 뒤 시도해 주세요. 상단의 로그아웃 후 앱에서 다시 로그인하면 돼요.';
  }
  return errorMessage(e);
}

export function fmtNum(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '숨김 (5명 미만)';
  return v.toLocaleString('ko-KR');
}

export function fmtCount(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  return v.toLocaleString('ko-KR');
}

export function fmtDate(v: AdminTimestamp | undefined): string {
  if (v === null || v === undefined || v === '') return '-';
  const ms = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : Date.parse(v);
  if (!Number.isFinite(ms)) return String(v);
  return new Date(ms).toLocaleString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}

export function fmtDay(v: AdminTimestamp | undefined): string {
  if (v === null || v === undefined || v === '') return '-';
  const ms = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : Date.parse(v);
  if (!Number.isFinite(ms)) return String(v);
  return new Date(ms).toLocaleDateString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
}

export function fmtBytes(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = v / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${n.toLocaleString('ko-KR', { maximumFractionDigits: 1 })} ${units[i]}`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return '이메일 없음';
  const at = email.indexOf('@');
  if (at <= 0) return '***';
  const local = email.slice(0, at);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${'*'.repeat(Math.max(2, local.length - head.length))}${email.slice(at)}`;
}

export function providersLabel(providers: string | string[] | null | undefined): string {
  if (!providers) return '-';
  const list = Array.isArray(providers) ? providers : providers.split(/[,\s]+/).filter(Boolean);
  const names: Record<string, string> = { email: '이메일', kakao: '카카오', google: '구글' };
  return list.map((p) => names[p] ?? p).join(' · ') || '-';
}

export const ACTION_LABELS: Record<string, string> = {
  suspend: '계정 정지',
  user_suspend: '계정 정지',
  unsuspend: '정지 해제',
  user_unsuspend: '정지 해제',
  delete: '계정 삭제',
  user_delete: '계정 삭제',
  resolve_report: '신고 처리 완료',
  report_resolve: '신고 처리 완료',
  approve_character: '캐릭터 승인',
  character_approve: '캐릭터 승인',
  reject_character: '캐릭터 거절',
  character_reject: '캐릭터 거절',
  hide_character: '캐릭터 숨김',
  character_hide: '캐릭터 숨김',
  unhide_character: '캐릭터 복구',
  character_unhide: '캐릭터 복구',
  delete_character: '캐릭터 삭제',
  character_delete: '캐릭터 삭제',
  dissolve_group: '그룹 해산',
  group_dissolve: '그룹 해산',
  kick_member: '멤버 강퇴',
  group_kick: '멤버 강퇴',
  create_notice: '공지 등록',
  notice_create: '공지 등록',
  update_notice: '공지 수정',
  notice_update: '공지 수정',
  activate_notice: '공지 게시',
  notice_activate: '공지 게시',
  deactivate_notice: '공지 종료',
  notice_deactivate: '공지 종료',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    active: '정상', suspended: '정지됨', deleted: '삭제됨',
    open: '미처리', resolved: '처리 완료',
    pending_review: '심사 대기', visible: '공개 중',
    hidden: '숨김', rejected: '거절됨',
    owner: '방장', member: '멤버',
  };
  const tone = status === 'suspended' || status === 'rejected' || status === 'deleted'
    ? ' danger'
    : status === 'open' || status === 'pending_review'
      ? ' warn'
      : status === 'visible' || status === 'active' || status === 'resolved'
        ? ' ok'
        : '';
  return <span className={`adm-badge${tone}`}>{labels[status] ?? status}</span>;
}

export function Loading({ label = '불러오는 중이에요…' }: { label?: string }) {
  return <p className="adm-empty" role="status">{label}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="adm-empty">{children}</p>;
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="adm-empty" role="alert">
      <p>{adminErrorMessage(error)}</p>
      <button type="button" className="adm-btn" onClick={onRetry}>다시 불러오기</button>
    </div>
  );
}

/** 비동기 로딩 상태. deps가 바뀌면 다시 읽는다. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    loadRef.current()
      .then((r) => { if (alive) setData(r); })
      .catch((e) => { if (alive) setError(e); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  return {
    data, error, loading,
    reload: () => setNonce((n) => n + 1),
    setData,
  };
}

export interface ConfirmSpec {
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  /** 사유 입력칸을 보여준다. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  /** 이 문자열을 그대로 입력해야 확정할 수 있다(닉네임·그룹명 등). */
  matchText?: string;
  matchLabel?: string;
  /** 사유 선택지(캐릭터 거절 등). 고르면 사유로 보낸다. */
  reasonChoices?: string[];
  onConfirm: (reason: string) => Promise<void>;
}

/**
 * 위험 작업 공통 확인 절차. 사유/이름 확인을 여기서 일관되게 받는다.
 * onConfirm이 던지면 다이얼로그를 열어 둔 채 토스트로 알린다.
 */
export function ConfirmDialog(props: {
  spec: ConfirmSpec;
  showToast: (msg: string) => void;
  onClose: () => void;
}) {
  const { spec } = props;
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState(spec.reasonChoices?.[0] ?? '');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => { firstRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) props.onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, props]);

  const effectiveReason = spec.reasonChoices
    ? (choice === '기타' ? reason.trim() : [choice, reason.trim()].filter(Boolean).join(' — '))
    : reason.trim();
  const reasonOk = !spec.reasonRequired || effectiveReason.length > 0;
  const matchOk = !spec.matchText || typed.trim() === spec.matchText;
  const canConfirm = reasonOk && matchOk && !busy;

  const confirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    try {
      await spec.onConfirm(effectiveReason);
      props.onClose();
    } catch (e) {
      props.showToast(adminErrorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="adm-modal-backdrop" role="presentation"
      onClick={() => { if (!busy) props.onClose(); }}>
      <div className="adm-modal" role="dialog" aria-modal="true" aria-label={spec.title}
        onClick={(e) => e.stopPropagation()}>
        <h3>{spec.title}</h3>
        {spec.description && <p className="adm-modal-desc">{spec.description}</p>}
        {spec.reasonChoices && (
          <fieldset className="adm-choice-group">
            <legend>사유</legend>
            {spec.reasonChoices.map((c) => (
              <label key={c} className="adm-choice">
                <input type="radio" name="adm-reason-choice" value={c}
                  checked={choice === c} onChange={() => setChoice(c)} />
                {c}
              </label>
            ))}
          </fieldset>
        )}
        {(spec.reasonLabel || spec.reasonChoices) && (
          <label className="adm-field">
            <span>{spec.reasonLabel ?? (choice === '기타' ? '사유를 직접 입력해 주세요' : '추가 메모 (선택)')}</span>
            <textarea className="adm-input" rows={3} value={reason} maxLength={500}
              ref={spec.matchText ? undefined : (el) => { firstRef.current = el; }}
              placeholder={spec.reasonRequired ? '사유를 적어 주세요' : '선택 입력'}
              onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        {spec.matchText && (
          <label className="adm-field">
            <span>{spec.matchLabel ?? `확인을 위해 '${spec.matchText}'를 그대로 입력해 주세요`}</span>
            <input className="adm-input" value={typed}
              ref={(el) => { firstRef.current = el; }}
              onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
        <div className="adm-modal-actions">
          <button type="button" className="adm-btn" disabled={busy} onClick={props.onClose}>
            취소
          </button>
          <button type="button" disabled={!canConfirm}
            className={`adm-btn ${spec.danger ? 'danger-solid' : 'primary'}`}
            onClick={() => void confirm()}>
            {busy ? '처리 중…' : spec.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 확인 다이얼로그 상태 관리 헬퍼. */
export function useConfirm(showToast: (msg: string) => void) {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null);
  const node = spec ? (
    <ConfirmDialog spec={spec} showToast={showToast} onClose={() => setSpec(null)} />
  ) : null;
  return { confirm: setSpec, confirmNode: node };
}

/** 비율 막대. 80%부터 경고색, 100%부터 위험색. */
export function RatioBar(props: { ratio: number; label: string; warn?: boolean }) {
  const { ratio, label } = props;
  const pct = Math.max(0, Math.min(100, ratio * 100));
  // 경고색은 한도 비율에만 쓴다. 분포 막대는 100%여도 기본색이다.
  const tone = !props.warn ? '' : ratio >= 1 ? ' danger' : ratio >= 0.8 ? ' warn' : '';
  return (
    <div className="adm-ratio" role="img" aria-label={`${label} ${pct.toFixed(1)}%`}>
      <span className={`adm-ratio-fill${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
