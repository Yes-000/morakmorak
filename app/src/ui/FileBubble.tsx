// 수신/발신 파일 말풍선. 본문은 서버에서 멤버 인증 다운로드(blob)로 받는다.
// 카카오톡처럼 탭하면 바로 받지 않고 메뉴를 먼저 연다:
// - 사진: 크게 보기(라이트박스) + 하단 메뉴바(다운로드·복사·공유)
// - 영상: 인라인 플레이어 아래 다운로드·공유 버튼
// - 파일(PDF·txt): 칩 탭 → 하단 시트 메뉴(다운로드·공유, txt는 내용 복사도)
// 무대 말풍선(StageFileBubble)의 파일 칩도 같은 시트 메뉴를 연다.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { api, errorMessage, loadToken } from '../application/api';
import type { ChatAttachment } from './prefs';
import { attachmentPreviewKind, formatFileSize } from './stageRules';
import { LineIcon, type LineIconName } from './LineIcon';

/* ── 첨부 액션 (다운로드·복사·공유) ─────────────────────────────── */

export type AttachmentAction = 'download' | 'copy' | 'share';

const ACTION_META: Record<AttachmentAction, { label: string; icon: LineIconName }> = {
  download: { label: '다운로드', icon: 'download' },
  copy: { label: '복사', icon: 'copy' },
  share: { label: '공유', icon: 'share' },
};

/**
 * 첨부 종류별 메뉴 액션. 사진은 이미지 복사, txt는 내용 복사가 되고,
 * 영상·PDF는 클립보드로 복사할 수 없어 다운로드·공유만 둔다.
 */
export function attachmentActions(attachment: ChatAttachment): AttachmentAction[] {
  const kind = attachmentPreviewKind(attachment.mimeType);
  if (kind === 'image') return ['download', 'copy', 'share'];
  if (kind === 'video') return ['download', 'share'];
  if (attachment.mimeType === 'text/plain') return ['download', 'copy', 'share'];
  return ['download', 'share'];
}

export interface AttachmentActionResult {
  ok: boolean;
  /** 토스트/인라인으로 보여줄 안내. 공유 취소처럼 조용히 끝날 땐 없다. */
  notice?: string;
  /** 사용자가 공유 시트를 닫은 경우. 메뉴는 열어 둔 채 아무 안내도 하지 않는다. */
  cancelled?: boolean;
  /** 이 브라우저가 복사/공유를 지원하지 않는 경우(폴백 안내 포함). */
  unsupported?: boolean;
}

/**
 * 액션 실행 의존성. 테스트에서 주입하고, null을 넣으면 "미지원"으로 본다.
 * blob이 이미 있으면(미리보기·메뉴 프리페치) 다시 받지 않는다.
 */
export interface AttachmentActionDeps {
  blob?: Blob | null;
  fetchBlob?: (id: string) => Promise<Blob>;
  saveBlob?: (blob: Blob, fileName: string) => void;
  writeClipboardData?:
    | ((data: Record<string, Blob | string | Promise<Blob | string>>) => Promise<void>)
    | null;
  shareFiles?:
    | ((files: File[], title: string) => Promise<'shared' | 'unsupported' | 'cancelled'>)
    | null;
  convertImageToPng?: (blob: Blob) => Promise<Blob>;
}

function saveBlobInBrowser(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function defaultClipboardWriter(): AttachmentActionDeps['writeClipboardData'] {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null;
  const clipboard = navigator.clipboard;
  if (typeof clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
    return (data) =>
      clipboard.write([new ClipboardItem(data as Record<string, Blob | string | Promise<Blob | string>>)]);
  }
  // ClipboardItem이 없는 브라우저는 텍스트 복사만이라도 된다.
  if (typeof clipboard.writeText === 'function') {
    return async (data) => {
      const value = await data['text/plain'];
      if (typeof value !== 'string') throw new Error('clipboard_unsupported');
      await clipboard.writeText(value);
    };
  }
  return null;
}

function defaultShareFiles(): AttachmentActionDeps['shareFiles'] {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return null;
  return async (files, title) => {
    if (typeof navigator.canShare === 'function') {
      let can = false;
      try {
        can = navigator.canShare({ files });
      } catch {
        can = false;
      }
      if (!can) return 'unsupported';
    }
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  };
}

/**
 * 클립보드 이미지 복사는 브라우저마다 받는 형식이 달라(Chrome은 PNG만)
 * PNG가 아닌 사진은 캔버스로 PNG로 바꿔 복사한다.
 */
async function convertImageBlobToPng(blob: Blob): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas_unsupported');
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
  } else {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('image_decode_failed'));
        img.src = url;
      });
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (png) => (png ? resolve(png) : reject(new Error('png_encode_failed'))),
      'image/png',
    );
  });
}

function shareFallbackNotice(attachment: ChatAttachment): string {
  return attachmentActions(attachment).includes('copy')
    ? '이 브라우저에서는 공유가 안 돼요. 복사하거나 다운로드해 주세요.'
    : '이 브라우저에서는 공유가 안 돼요. 다운로드해 주세요.';
}

/**
 * 첨부 액션 하나를 실행한다. 본문은 항상 멤버 인증 다운로드로만 받고
 * (미리 받아 둔 blob이 있으면 그걸 쓴다), 실패는 안내 문구로 돌려준다.
 */
export async function performAttachmentAction(
  action: AttachmentAction,
  attachment: ChatAttachment,
  deps: AttachmentActionDeps = {},
): Promise<AttachmentActionResult> {
  const fetchBlob = deps.fetchBlob ?? ((id: string) => api.downloadAttachment(id));
  const saveBlob = deps.saveBlob ?? saveBlobInBrowser;
  const writeClipboardData =
    'writeClipboardData' in deps ? deps.writeClipboardData : defaultClipboardWriter();
  const shareFiles = 'shareFiles' in deps ? deps.shareFiles : defaultShareFiles();
  const convertImageToPng = deps.convertImageToPng ?? convertImageBlobToPng;
  const getBlob = async (): Promise<Blob> => deps.blob ?? fetchBlob(attachment.id);

  try {
    if (action === 'download') {
      saveBlob(await getBlob(), attachment.fileName);
      return { ok: true, notice: '다운로드를 시작했어요.' };
    }

    if (action === 'copy') {
      if (!attachmentActions(attachment).includes('copy')) {
        return {
          ok: false,
          unsupported: true,
          notice: '이 파일은 복사가 안 돼요. 다운로드하거나 공유해 주세요.',
        };
      }
      const kind = attachmentPreviewKind(attachment.mimeType);
      if (!writeClipboardData) {
        return {
          ok: false,
          unsupported: true,
          notice:
            kind === 'image'
              ? '이 브라우저에서는 사진 복사가 안 돼요. 다운로드해서 사용해 주세요.'
              : '이 브라우저에서는 복사가 안 돼요. 다운로드해서 사용해 주세요.',
        };
      }
      if (kind === 'image') {
        // Safari는 사용자 제스처 안에서 ClipboardItem을 만들어야 해서
        // blob이 아직 없어도 Promise를 넣어 먼저 호출한다.
        const pngPromise = (async (): Promise<Blob> => {
          const blob = await getBlob();
          const type = (blob.type || attachment.mimeType).toLowerCase();
          if (type === 'image/png') {
            return blob.type ? blob : new Blob([blob], { type: 'image/png' });
          }
          return convertImageToPng(blob);
        })();
        pngPromise.catch(() => undefined);
        try {
          await writeClipboardData({ 'image/png': pngPromise });
          return { ok: true, notice: '사진을 복사했어요.' };
        } catch {
          let png: Blob;
          try {
            png = await pngPromise;
          } catch (e) {
            return { ok: false, notice: errorMessage(e) };
          }
          // Promise 값을 받지 않는 브라우저를 위해 완성된 blob으로 한 번 더.
          try {
            await writeClipboardData({ 'image/png': png });
            return { ok: true, notice: '사진을 복사했어요.' };
          } catch {
            return {
              ok: false,
              notice: '사진 복사가 안 됐어요. 다운로드해서 사용해 주세요.',
            };
          }
        }
      }
      const text = await (await getBlob()).text();
      try {
        await writeClipboardData({ 'text/plain': text });
        return { ok: true, notice: '파일 내용을 복사했어요.' };
      } catch {
        return { ok: false, notice: '복사가 안 됐어요. 다운로드해서 사용해 주세요.' };
      }
    }

    // share
    if (!shareFiles) {
      return { ok: false, unsupported: true, notice: shareFallbackNotice(attachment) };
    }
    const blob = await getBlob();
    const file = new File([blob], attachment.fileName, {
      type: blob.type || attachment.mimeType,
    });
    let outcome: 'shared' | 'unsupported' | 'cancelled';
    try {
      outcome = await shareFiles([file], attachment.fileName);
    } catch {
      return {
        ok: false,
        notice: `공유가 안 됐어요. ${shareFallbackNotice(attachment).replace('이 브라우저에서는 공유가 안 돼요. ', '')}`,
      };
    }
    if (outcome === 'shared') return { ok: true };
    if (outcome === 'cancelled') return { ok: false, cancelled: true };
    return { ok: false, unsupported: true, notice: shareFallbackNotice(attachment) };
  } catch (e) {
    return { ok: false, notice: errorMessage(e) };
  }
}

/** 첨부를 받아 브라우저 다운로드로 저장한다. 실패하면 오류 문구를 돌려준다. */
export async function downloadAttachmentFile(
  attachment: ChatAttachment,
): Promise<string | null> {
  const result = await performAttachmentAction('download', attachment);
  return result.ok ? null : (result.notice ?? '다운로드가 안 됐어요.');
}

/* ── blob 미리보기 ───────────────────────────────────────────────── */

/**
 * 멤버 인증 다운로드로 받은 blob object URL과 blob 자체.
 * enabled가 아니면 받지 않는다. 실패하면 failed=true
 * (호출 쪽이 파일 메뉴 칩으로 폴백한다).
 */
export function useAttachmentObjectUrl(
  attachment: ChatAttachment,
  enabled: boolean,
): { url: string | null; blob: Blob | null; failed: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled || !loadToken()) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    api
      .downloadAttachment(attachment.id)
      .then((downloaded) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(downloaded);
        setBlob(downloaded);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id, enabled]);
  return { url, blob, failed };
}

/* ── 다이얼로그 공통 (포털·Escape·포커스) ────────────────────────── */

/** 무대 말풍선(버튼 안·변형된 조상)에서도 화면 기준으로 뜨게 body로 보낸다. */
function OverlayPortal(props: { children: ReactNode }) {
  if (typeof document === 'undefined') return <>{props.children}</>;
  return createPortal(props.children, document.body);
}

/**
 * 모달 다이얼로그 공통 동작: Escape 닫기, 배경 스크롤 잠금,
 * 열 때 [data-dialog-initial](없으면 첫 버튼)로 포커스, 닫을 때 복원,
 * Tab 포커스 가두기.
 */
function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial =
      root?.querySelector<HTMLElement>('[data-dialog-initial]') ??
      root?.querySelector<HTMLElement>('button:not([disabled])');
    initial?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (prevFocus?.isConnected) prevFocus.focus();
    };
  }, [onClose]);

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const root = ref.current;
    if (!root) return;
    const focusables = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !root.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !root.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  return { ref, onKeyDown };
}

/* ── 액션 버튼 줄 (라이트박스 바·영상 아래·시트 메뉴 공용) ───────── */

export function AttachmentActionButtons(props: {
  attachment: ChatAttachment;
  /** 미리 받아 둔 본문. 없으면 액션 때 인증 다운로드로 받는다. */
  blob?: Blob | null;
  /** sheet: 시트 안 큰 행 버튼 / bar: 라이트박스 하단 / inline: 영상 아래 */
  variant: 'sheet' | 'bar' | 'inline';
  onNotice?: (msg: string) => void;
  onDone?: (action: AttachmentAction, result: AttachmentActionResult) => void;
}) {
  const { attachment } = props;
  const [busy, setBusy] = useState<AttachmentAction | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const run = async (action: AttachmentAction) => {
    if (busy) return;
    setBusy(action);
    setLocalNotice(null);
    const result = await performAttachmentAction(action, attachment, {
      blob: props.blob ?? null,
    });
    setBusy(null);
    if (result.notice) {
      if (props.onNotice) props.onNotice(result.notice);
      else setLocalNotice(result.notice);
    }
    props.onDone?.(action, result);
  };

  return (
    <span className={`file-action-row file-action-row-${props.variant}`}>
      {attachmentActions(attachment).map((action) => (
        <button
          key={action}
          type="button"
          className="file-action-btn"
          aria-label={`${attachment.fileName} ${ACTION_META[action].label}`}
          aria-busy={busy === action}
          disabled={busy !== null}
          onClick={(e) => {
            e.stopPropagation();
            void run(action);
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <LineIcon name={ACTION_META[action].icon} size={props.variant === 'sheet' ? 20 : 16} />
          {ACTION_META[action].label}
        </button>
      ))}
      {localNotice && (
        <span className="file-action-notice" role="status">
          {localNotice}
        </span>
      )}
    </span>
  );
}

function attachmentKindLabel(attachment: ChatAttachment): string {
  const kind = attachmentPreviewKind(attachment.mimeType);
  if (kind === 'image') return '사진';
  if (kind === 'video') return '영상';
  if (attachment.mimeType === 'application/pdf') return 'PDF 파일';
  if (attachment.mimeType === 'text/plain') return '텍스트 파일';
  return '파일';
}

function attachmentKindIcon(attachment: ChatAttachment): LineIconName {
  const kind = attachmentPreviewKind(attachment.mimeType);
  if (kind === 'image') return 'image';
  if (kind === 'video') return 'play';
  if (attachment.mimeType === 'application/pdf') return 'file';
  return 'paperclip';
}

/**
 * 파일 시트 메뉴. 바깥 클릭·Escape·취소로 닫는다.
 * 열 때 본문을 미리 받아 둬 복사/공유가 제스처 안에서 바로 끝나게 하고,
 * 권한이 없으면 그 안내를 메뉴 안에 먼저 보여준다.
 */
export function AttachmentActionMenu(props: {
  attachment: ChatAttachment;
  blob?: Blob | null;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}) {
  const { attachment, onClose } = props;
  const { ref, onKeyDown } = useDialog(onClose);
  const [prefetched, setPrefetched] = useState<Blob | null>(null);
  const [prefetchError, setPrefetchError] = useState<string | null>(null);

  useEffect(() => {
    if (props.blob) return;
    let cancelled = false;
    api
      .downloadAttachment(attachment.id)
      .then((blob) => {
        if (!cancelled) setPrefetched(blob);
      })
      .catch((e: unknown) => {
        if (!cancelled) setPrefetchError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [attachment.id, props.blob]);

  const size = formatFileSize(attachment.size);
  return (
    <OverlayPortal>
      <div
        className="file-menu-backdrop"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          ref={ref}
          className="file-menu-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={`${attachment.fileName} 메뉴`}
          tabIndex={-1}
          data-dialog-initial
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={onKeyDown}
        >
          <div className="file-menu-head">
            <span className="file-menu-icon" aria-hidden="true">
              <LineIcon name={attachmentKindIcon(attachment)} size={22} />
            </span>
            <span className="file-menu-meta">
              <span className="file-menu-name">{attachment.fileName}</span>
              <span className="file-menu-sub">
                {attachmentKindLabel(attachment)}
                {size && ` · ${size}`}
              </span>
            </span>
          </div>
          {prefetchError && (
            <p className="file-menu-error" role="status">
              {prefetchError}
            </p>
          )}
          <AttachmentActionButtons
            attachment={attachment}
            blob={props.blob ?? prefetched}
            variant="sheet"
            onNotice={props.onNotice}
            onDone={(action, result) => {
              // 성공하면 닫는다. 단, 토스트가 없는 화면에서 복사는
              // 메뉴 안 안내를 읽을 수 있게 열어 둔다.
              if (result.ok && !(action === 'copy' && !props.onNotice)) onClose();
            }}
          />
          <button
            type="button"
            className="file-menu-cancel"
            aria-label="메뉴 닫기"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            취소
          </button>
        </div>
      </div>
    </OverlayPortal>
  );
}

/* ── 라이트박스 / 영상 / 칩 ──────────────────────────────────────── */

/** 전체화면 사진 보기. 배경·닫기 버튼·Escape로 닫고, 하단 메뉴바에서 다운로드·복사·공유. */
export function AttachmentLightbox(props: {
  attachment: ChatAttachment;
  url: string;
  blob?: Blob | null;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}) {
  const { attachment, url, onClose } = props;
  const { ref, onKeyDown } = useDialog(onClose);
  const size = formatFileSize(attachment.size);
  return (
    <OverlayPortal>
      <div
        ref={ref}
        className="attach-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label={`${attachment.fileName} 크게 보기`}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <img
          className="attach-lightbox-img"
          src={url}
          alt={attachment.fileName}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        />
        <div
          className="attach-lightbox-bar"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="attach-lightbox-meta">
            <span className="attach-lightbox-name">
              {attachment.fileName}
              {size && <span className="attach-lightbox-size"> · {size}</span>}
            </span>
            <button
              type="button"
              className="attach-lightbox-btn"
              aria-label="크게 보기 닫기"
              data-dialog-initial
              onClick={onClose}
            >
              <LineIcon name="close" size={17} /> 닫기
            </button>
          </div>
          <AttachmentActionButtons
            attachment={attachment}
            blob={props.blob ?? null}
            variant="bar"
            onNotice={props.onNotice}
          />
        </div>
      </div>
    </OverlayPortal>
  );
}

/** 인라인 영상 플레이어(blob URL). 컨트롤로 바로 재생한다. */
export function AttachmentVideoPlayer(props: {
  attachment: ChatAttachment;
  url: string;
}) {
  return (
    <video
      className="file-video"
      src={props.url}
      controls
      preload="metadata"
      playsInline
      aria-label={`${props.attachment.fileName} 영상`}
    />
  );
}

/** PDF·txt(및 미리보기 실패) 칩. 탭하면 바로 받지 않고 시트 메뉴를 연다. */
function FileMenuChip(props: {
  attachment: ChatAttachment;
  onNotice?: (msg: string) => void;
}) {
  const { attachment } = props;
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const size = formatFileSize(attachment.size);
  return (
    <>
      <button
        type="button"
        className="file-chip"
        aria-label={`${attachment.fileName} 파일 메뉴 열기`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
      >
        <LineIcon name={attachmentKindIcon(attachment)} size={17} />
        <span className="file-name">{attachment.fileName}</span>
        {size && <span className="file-size">{size}</span>}
        <span className="file-action">열기</span>
      </button>
      {menuOpen && (
        <AttachmentActionMenu
          attachment={attachment}
          onClose={closeMenu}
          onNotice={props.onNotice}
        />
      )}
    </>
  );
}

export function FileBubble(props: {
  attachment: ChatAttachment;
  /** 액션 결과 안내(토스트 등). 없으면 메뉴/바 안에 인라인으로 알린다. */
  onNotice?: (msg: string) => void;
}) {
  const { attachment } = props;
  const kind = attachmentPreviewKind(attachment.mimeType);
  const { url, blob, failed } = useAttachmentObjectUrl(attachment, kind !== 'file');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  if (kind === 'file' || failed) {
    return (
      <span className="file-bubble">
        <FileMenuChip attachment={attachment} onNotice={props.onNotice} />
      </span>
    );
  }

  if (!url) {
    // blob을 받는 중: 자리만 잡는 플레이스홀더(다운로드 버튼 아님).
    return (
      <span className="file-bubble">
        <span
          className="file-preview-loading"
          role="status"
          aria-label={`${attachment.fileName} 불러오는 중`}
        >
          <LineIcon name={kind === 'video' ? 'play' : 'image'} size={26} />
        </span>
      </span>
    );
  }

  if (kind === 'video') {
    const size = formatFileSize(attachment.size);
    return (
      <span className="file-bubble file-bubble-video">
        <AttachmentVideoPlayer attachment={attachment} url={url} />
        <span className="file-caption">
          <span className="file-name">{attachment.fileName}</span>
          {size && <span className="file-size">{size}</span>}
        </span>
        <AttachmentActionButtons
          attachment={attachment}
          blob={blob}
          variant="inline"
          onNotice={props.onNotice}
        />
      </span>
    );
  }

  return (
    <span className="file-bubble file-bubble-image">
      <button
        type="button"
        className="file-thumb"
        aria-label={`${attachment.fileName} 크게 보기`}
        aria-haspopup="dialog"
        onClick={() => setLightboxOpen(true)}
      >
        <img className="file-preview" src={url} alt={attachment.fileName} />
      </button>
      {lightboxOpen && (
        <AttachmentLightbox
          attachment={attachment}
          url={url}
          blob={blob}
          onClose={closeLightbox}
          onNotice={props.onNotice}
        />
      )}
    </span>
  );
}

/**
 * 무대 말풍선용 첨부 표시. 사진은 썸네일만(탭하면 라이트박스+하단 메뉴바).
 * 말풍선은 작아 영상 플레이어는 넣지 않는다 — 영상·그 외 파일은
 * 이름 칩을 탭해 시트 메뉴(다운로드·공유 등)를 열고, 영상 재생은
 * 대화 기록의 인라인 플레이어에서 한다.
 */
export function StageFileBubble(props: {
  attachment: ChatAttachment;
  onNotice?: (msg: string) => void;
}) {
  const { attachment } = props;
  const kind = attachmentPreviewKind(attachment.mimeType);
  const { url, blob, failed } = useAttachmentObjectUrl(attachment, kind === 'image');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeLightbox = useCallback(() => setLightboxOpen(false), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  if (kind === 'image' && url && !failed) {
    return (
      <span className="file-stage file-stage-image">
        <button
          type="button"
          className="file-thumb file-thumb-stage"
          aria-label={`${attachment.fileName} 크게 보기`}
          aria-haspopup="dialog"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(true);
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <img className="file-preview" src={url} alt={attachment.fileName} />
        </button>
        {lightboxOpen && (
          <AttachmentLightbox
            attachment={attachment}
            url={url}
            blob={blob}
            onClose={closeLightbox}
            onNotice={props.onNotice}
          />
        )}
      </span>
    );
  }

  // 무대 말풍선은 캐릭터 버튼 안에 있어 button을 중첩할 수 없다.
  // span에 role=button을 주고 키보드(Enter/Space)도 받는다.
  const openMenu = () => setMenuOpen(true);
  return (
    <>
      <span
        className="file-stage"
        role="button"
        tabIndex={0}
        aria-label={`${attachment.fileName} 파일 메뉴 열기`}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        title={`${attachment.fileName} 메뉴 열기`}
        onClick={(e) => {
          e.stopPropagation();
          openMenu();
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            openMenu();
          }
        }}
      >
        <LineIcon name={attachmentKindIcon(attachment)} size={15} /> {attachment.fileName}
        {attachment.size > 0 && ` · ${formatFileSize(attachment.size)}`}
      </span>
      {menuOpen && (
        <AttachmentActionMenu
          attachment={attachment}
          onClose={closeMenu}
          onNotice={props.onNotice}
        />
      )}
    </>
  );
}

/** 이미지 첨부 미리보기만(blob). 무대 말풍선처럼 버튼을 넣을 수 없는 곳용. */
export function AttachmentImagePreview(props: { attachment: ChatAttachment }) {
  const { url } = useAttachmentObjectUrl(
    props.attachment,
    attachmentPreviewKind(props.attachment.mimeType) === 'image',
  );
  if (!url) return null;
  return <img className="file-preview" src={url} alt={props.attachment.fileName} />;
}
