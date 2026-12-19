// 대화 기록 첨부 미리보기(카카오톡식 탭 메뉴).
// 사진: 썸네일 클릭 → 크게 보기 + 하단 메뉴바(다운로드·복사·공유).
// 영상: 인라인 플레이어 + 캡션에 다운로드·공유.
// 파일(PDF·txt 및 미리보기 실패·본문 없음): 칩 클릭 → 다운로드·공유 메뉴 먼저.
// 공유는 Web Share API(파일 공유 가능할 때)를 쓰고, 안 되면 클립보드 복사로
// 폴백한다. 본문 출처: 로컬 파일 URL → 서버 첨부 id 멤버 인증 다운로드(blob)
// → 저장된 사진 썸네일(dataURL). 복사·공유는 원본을 우선한다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatEntry } from '../shared/chat';
import { attachmentPreviewKind, formatFileSize } from '../shared/attachment';
import { downloadAttachment, isLoggedIn } from './serverApi';
import { LineIcon } from './LineIcon';

// ---------- 복사·공유 헬퍼 (테스트 주입 가능) ----------

/** navigator 중 복사·공유에 쓰는 부분만. 테스트에서 가짜를 넣는다. */
export interface AttachmentNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  clipboard?: {
    write?: (data: ClipboardItem[]) => Promise<void>;
    writeText?: (text: string) => Promise<void>;
  };
}

function defaultNavigator(): AttachmentNavigator {
  return typeof navigator === 'undefined' ? {} : navigator;
}

/** png가 아닌 이미지를 클립보드가 받아주는 png로 바꾼다. 못 바꾸면 null. */
async function imageBlobToPng(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((png) => resolve(png), 'image/png'),
    );
  } finally {
    bitmap.close();
  }
}

/**
 * 첨부 본문을 클립보드에 복사한다. 이미지는 png 변환을 먼저 시도하고
 * (Chromium 클립보드는 png만 안정적), 실패하면 원본 형식으로 다시 시도한다.
 * txt는 텍스트로 복사한다.
 */
export async function copyAttachmentBlob(
  blob: Blob,
  nav: AttachmentNavigator = defaultNavigator(),
): Promise<boolean> {
  const clipboard = nav.clipboard;
  if (!clipboard) return false;
  const type = blob.type || 'application/octet-stream';
  try {
    if (type === 'text/plain' && clipboard.writeText) {
      await clipboard.writeText(await blob.text());
      return true;
    }
    if (!clipboard.write || typeof ClipboardItem === 'undefined') return false;
    const attempts: Blob[] = [];
    if (type.startsWith('image/') && type !== 'image/png') {
      const png = await imageBlobToPng(blob).catch(() => null);
      if (png) attempts.push(png);
    }
    attempts.push(blob);
    for (const attempt of attempts) {
      try {
        await clipboard.write([
          new ClipboardItem({ [attempt.type || type]: attempt }),
        ]);
        return true;
      } catch {
        /* 다음 형식으로 재시도 */
      }
    }
    return false;
  } catch {
    return false;
  }
}

export type AttachmentShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/**
 * Web Share API로 파일을 공유하고, 파일 공유를 못 하면 클립보드 복사로
 * 폴백한다. 사용자가 공유 시트를 취소한 경우(AbortError)는 복사하지 않는다.
 */
export async function shareAttachmentBlob(
  blob: Blob,
  name: string,
  nav: AttachmentNavigator = defaultNavigator(),
): Promise<AttachmentShareOutcome> {
  const file = new File([blob], name, {
    type: blob.type || 'application/octet-stream',
  });
  let canShareFiles = false;
  if (nav.share) {
    try {
      canShareFiles = nav.canShare ? nav.canShare({ files: [file] }) : true;
    } catch {
      canShareFiles = false;
    }
  }
  if (nav.share && canShareFiles) {
    try {
      await nav.share({ files: [file], title: name });
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      /* 공유 실패 시 복사 폴백으로 떨어진다 */
    }
  }
  return (await copyAttachmentBlob(blob, nav)) ? 'copied' : 'failed';
}

// ---------- 사진 크게 보기 + 하단 메뉴바 ----------

type BusyAction = 'download' | 'copy' | 'share' | null;

/** 전체화면 사진 보기. 배경·닫기 버튼·Escape로 닫고, 하단 메뉴바에서
 * 다운로드·복사·공유를 한다(카카오톡 사진 뷰어 방식). */
export function AttachmentLightbox(props: {
  name: string;
  sizeLabel?: string;
  url: string;
  onClose: () => void;
  onDownload?: () => void;
  onCopy?: () => void;
  onShare?: () => void;
  busy?: BusyAction;
  message?: string;
}) {
  const { name, url, onClose } = props;
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const actions = [
    props.onDownload && {
      key: 'download' as const,
      icon: 'download' as const,
      label: '다운로드',
      onClick: props.onDownload,
    },
    props.onCopy && {
      key: 'copy' as const,
      icon: 'copy' as const,
      label: '복사',
      onClick: props.onCopy,
    },
    props.onShare && {
      key: 'share' as const,
      icon: 'share' as const,
      label: '공유',
      onClick: props.onShare,
    },
  ].filter(Boolean) as {
    key: Exclude<BusyAction, null>;
    icon: 'download' | 'copy' | 'share';
    label: string;
    onClick: () => void;
  }[];

  return (
    <div
      className="attach-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`${name} 크게 보기`}
      onClick={onClose}
    >
      <div className="attach-lightbox-top" onClick={(e) => e.stopPropagation()}>
        <span className="attach-lightbox-name">
          {name}
          {props.sizeLabel && (
            <span className="attach-lightbox-size"> · {props.sizeLabel}</span>
          )}
        </span>
        <button
          ref={closeRef}
          type="button"
          className="attach-lightbox-btn"
          aria-label="크게 보기 닫기"
          onClick={onClose}
        >
          <LineIcon name="close" size={16} /> 닫기
        </button>
      </div>
      <img
        className="attach-lightbox-img"
        src={url}
        alt={name}
        onClick={(e) => e.stopPropagation()}
      />
      {props.message && (
        <p
          className="attach-lightbox-feedback"
          role="status"
          aria-live="polite"
          onClick={(e) => e.stopPropagation()}
        >
          {props.message}
        </p>
      )}
      {actions.length > 0 && (
        <div
          className="attach-lightbox-actions"
          role="menu"
          aria-label={`${name} 메뉴`}
          onClick={(e) => e.stopPropagation()}
        >
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              role="menuitem"
              className="attach-lightbox-action"
              aria-label={`${name} ${action.label}`}
              aria-busy={props.busy === action.key || undefined}
              disabled={props.busy != null}
              onClick={action.onClick}
            >
              <LineIcon name={action.icon} size={21} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 파일 칩 메뉴 ----------

/** 파일 칩을 눌렀을 때 먼저 뜨는 다운로드·공유 메뉴. */
export function AttachmentActionMenu(props: {
  name: string;
  onDownload?: () => void;
  onShare?: () => void;
  busy?: BusyAction;
  message?: string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  // 메뉴가 열리면 첫 항목으로 포커스를 옮겨 키보드만으로도 고를 수 있게 한다.
  useEffect(() => {
    menuRef.current
      ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus();
  }, []);

  return (
    <div
      ref={menuRef}
      className="history-file-menu"
      role="menu"
      aria-label={`${props.name} 메뉴`}
    >
      <button
        type="button"
        role="menuitem"
        className="history-file-menu-item"
        aria-label={`${props.name} 다운로드`}
        aria-busy={props.busy === 'download' || undefined}
        disabled={!props.onDownload || props.busy != null}
        onClick={props.onDownload}
      >
        <LineIcon name="download" size={17} /> 다운로드
      </button>
      <button
        type="button"
        role="menuitem"
        className="history-file-menu-item"
        aria-label={`${props.name} 공유`}
        aria-busy={props.busy === 'share' || undefined}
        disabled={!props.onShare || props.busy != null}
        onClick={props.onShare}
      >
        <LineIcon name="share" size={17} /> 공유
      </button>
      {props.message && (
        <p className="history-action-feedback" role="status" aria-live="polite">
          {props.message}
        </p>
      )}
    </div>
  );
}

// ---------- 첨부 미리보기 본체 ----------

interface Props {
  entry: ChatEntry;
  /** 이 세션에서 바로 볼 수 있는 로컬 파일 URL */
  localUrl?: string;
  onDownloadFile?: (entry: ChatEntry) => void;
}

const MIME_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
};

export function AttachmentPreview({ entry, localUrl, onDownloadFile }: Props) {
  const file = entry.file;
  const kind = file
    ? attachmentPreviewKind(file.mimeType)
    : entry.kind === 'photo'
      ? 'image'
      : 'file';
  const name = file?.name ?? entry.text ?? '사진';
  const mimeType =
    file?.mimeType ??
    entry.photo?.match(/^data:([^;,]+)/)?.[1] ??
    (kind === 'image' ? 'image/jpeg' : 'application/octet-stream');
  const downloadName = /\.[^./\\]+$/.test(name)
    ? name
    : `${name}.${MIME_EXTENSION[mimeType] ?? 'bin'}`;
  const attachmentId = file?.attachmentId;
  const immediateUrl = localUrl ?? entry.photo ?? null;
  const [fetchedUrl, setFetchedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [message, setMessage] = useState('');
  const chipWrapRef = useRef<HTMLSpanElement>(null);
  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  // 로컬 본문이 없고 서버 첨부 id가 있으면 멤버 인증 다운로드로 받아 본다
  // (앱을 다시 켜면 사진 썸네일은 저장에서 빠져 있어 이 경로가 필요하다).
  useEffect(() => {
    if (kind === 'file' || immediateUrl || !attachmentId || !isLoggedIn()) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    downloadAttachment(attachmentId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setFetchedUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [kind, immediateUrl, attachmentId]);

  // 파일 메뉴가 열려 있는 동안 바깥 클릭·Escape로 닫는다.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!chipWrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const url = immediateUrl ?? fetchedUrl;
  const canAct = Boolean(localUrl || attachmentId || url);
  const sizeLabel = file ? formatFileSize(file.size) : '';

  /** 복사·공유·(부모 핸들러 없는) 다운로드용 원본 본문. 원본 우선, 썸네일 폴백. */
  const loadBlob = useCallback(async (): Promise<Blob> => {
    const sources: (() => Promise<Blob>)[] = [];
    if (localUrl) sources.push(async () => (await fetch(localUrl)).blob());
    if (fetchedUrl) sources.push(async () => (await fetch(fetchedUrl)).blob());
    if (attachmentId) sources.push(() => downloadAttachment(attachmentId));
    if (entry.photo) sources.push(async () => (await fetch(entry.photo!)).blob());
    let lastError: unknown = null;
    for (const source of sources) {
      try {
        const blob = await source();
        return blob.type ? blob : new Blob([blob], { type: mimeType });
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error('attachment_body_unavailable');
  }, [localUrl, fetchedUrl, attachmentId, entry.photo, mimeType]);

  const handleDownload = useCallback(async () => {
    if (busy) return;
    setMessage('');
    // 부모(App)가 아는 경로(로컬 URL·서버 첨부)는 부모 다운로드에 맡긴다.
    if (onDownloadFile && (attachmentId || localUrl)) {
      onDownloadFile(entry);
      setMenuOpen(false);
      return;
    }
    setBusy('download');
    try {
      const href = url ?? URL.createObjectURL(await loadBlob());
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = downloadName;
      anchor.click();
      if (!url) window.setTimeout(() => URL.revokeObjectURL(href), 4000);
      setMenuOpen(false);
    } catch {
      setMessage('다운로드하지 못했어요. 로그인 상태와 연결을 확인해 주세요.');
    } finally {
      setBusy(null);
    }
  }, [busy, onDownloadFile, attachmentId, localUrl, entry, url, loadBlob, downloadName]);

  const handleCopy = useCallback(async () => {
    if (busy) return;
    setBusy('copy');
    setMessage('');
    try {
      const ok = await copyAttachmentBlob(await loadBlob());
      setMessage(
        ok
          ? '사진을 복사했어요. 붙여넣어 보낼 수 있어요.'
          : '복사하지 못했어요. 다운로드해 주세요.',
      );
    } catch {
      setMessage('사진을 불러오지 못했어요. 로그인 상태와 연결을 확인해 주세요.');
    } finally {
      setBusy(null);
    }
  }, [busy, loadBlob]);

  const handleShare = useCallback(async () => {
    if (busy) return;
    setBusy('share');
    setMessage('');
    try {
      const outcome = await shareAttachmentBlob(await loadBlob(), downloadName);
      setMessage(
        outcome === 'shared'
          ? '공유했어요.'
          : outcome === 'copied'
            ? '공유가 안 돼서 복사했어요. 붙여넣어 보내세요.'
            : outcome === 'cancelled'
              ? '공유를 취소했어요.'
              : '공유하지 못했어요. 다운로드해서 보내 주세요.',
      );
    } catch {
      setMessage('파일을 불러오지 못했어요. 로그인 상태와 연결을 확인해 주세요.');
    } finally {
      setBusy(null);
    }
  }, [busy, loadBlob, downloadName]);

  if (kind !== 'file' && !failed) {
    if (!url) {
      if (attachmentId && isLoggedIn()) {
        return (
          <span
            className="history-preview-loading"
            role="status"
            aria-label={`${name} 불러오는 중`}
          >
            <LineIcon name={kind === 'video' ? 'play' : 'image'} size={24} />
          </span>
        );
      }
      // 본문을 구할 길이 없으면 아래 칩으로 떨어진다.
    } else if (kind === 'video') {
      return (
        <span className="history-media">
          <video
            className="history-video"
            src={url}
            controls
            preload="metadata"
            playsInline
            aria-label={`${name} 영상`}
          />
          <span className="history-media-caption">
            <span className="history-media-name">{name}</span>
            {sizeLabel && <span>{sizeLabel}</span>}
            {file?.note && <span>{file.note}</span>}
            <button
              type="button"
              className="ghost history-media-action"
              aria-label={`${name} 다운로드`}
              aria-busy={busy === 'download' || undefined}
              disabled={busy != null}
              onClick={() => void handleDownload()}
            >
              <LineIcon name="download" size={14} /> 다운로드
            </button>
            <button
              type="button"
              className="ghost history-media-action"
              aria-label={`${name} 공유`}
              aria-busy={busy === 'share' || undefined}
              disabled={busy != null}
              onClick={() => void handleShare()}
            >
              <LineIcon name="share" size={14} /> 공유
            </button>
          </span>
          {message && (
            <span className="history-action-feedback" role="status" aria-live="polite">
              {message}
            </span>
          )}
        </span>
      );
    } else {
      return (
        <span className="history-media">
          <button
            type="button"
            className="history-thumb"
            aria-label={`${name} 크게 보기`}
            onClick={() => {
              setMessage('');
              setLightboxOpen(true);
            }}
          >
            <img className="history-photo" src={url} alt={name} />
          </button>
          {file?.note && <span className="history-media-caption">{file.note}</span>}
          {lightboxOpen && (
            <AttachmentLightbox
              name={name}
              sizeLabel={sizeLabel || undefined}
              url={url}
              onClose={closeLightbox}
              onDownload={() => void handleDownload()}
              onCopy={() => void handleCopy()}
              onShare={() => void handleShare()}
              busy={busy}
              message={message || undefined}
            />
          )}
        </span>
      );
    }
  }

  if (!file) return null;
  // PDF·txt(및 미리보기 실패·본문 없음): 칩을 누르면 다운로드·공유 메뉴가 먼저 뜬다.
  return (
    <span className="history-file-wrap" ref={chipWrapRef}>
      <button
        type="button"
        className="history-file history-file-button"
        aria-label={`${file.name} 다운로드·공유 메뉴`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          setMessage('');
          setMenuOpen((open) => !open);
        }}
      >
        <span className="history-file-main">
          <span className="history-file-name">
            <LineIcon
              name={
                file.mimeType === 'application/pdf'
                  ? 'file'
                  : file.mimeType === 'text/plain'
                    ? 'note'
                    : kind === 'video'
                      ? 'play'
                      : 'image'
              }
              size={15}
            />{' '}
            {file.name}
          </span>
          <span className="history-file-meta">
            {formatFileSize(file.size)}
            {file.note ? ` · ${file.note}` : ''}
          </span>
        </span>
        <LineIcon name="chevron-right" size={16} className="history-file-chevron" />
      </button>
      {menuOpen && (
        <AttachmentActionMenu
          name={file.name}
          onDownload={canAct ? () => void handleDownload() : undefined}
          onShare={canAct ? () => void handleShare() : undefined}
          busy={busy}
          message={message || undefined}
        />
      )}
    </span>
  );
}
