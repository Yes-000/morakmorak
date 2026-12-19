// 채팅 입력 알약. 배경 없이 입력 알약만 떠 있고, 이 영역만 클릭을 받는다.
// 왼쪽 손잡이를 끌어 옮길 수 있고 위치는 저장된다(두 번 누르면 제자리).
// 보내면 전송 확인(보냈어요)이 잠깐 뜬다. 크롬 아이콘은 선 아이콘(LineIcon)이다.
// 엔터로 보내면 내 캐릭터 위에 말풍선이 뜨고, 상주 주민이 짧게 반응한다(실시간 대화 아님).
// 데스크톱은 서버 채팅 수신이 없어 메시지는 이 기기 기록에 3일 보관된다.
// 파일 첨부(사진·영상/PDF/txt, 2MB)는 기록에 표시되고, 로그인+서버 그룹
// 선택 시에만 그룹으로 업로드된다. 받은 파일은 웹/앱에서 확인한다.
import { useEffect, useRef, useState } from 'react';
import type { ChatEntry } from '../shared/chat';
import {
  ATTACHMENT_FILE_ACCEPT,
  ATTACHMENT_PHOTO_ACCEPT,
  checkAttachment,
} from '../shared/attachment';
import { ChatHistoryRows } from './ChatHistoryList';
import { LineIcon } from './LineIcon';

const EMOJIS = ['😊', '🥲', '😴', '☕', '🌿', '🔥', '💪', '🙏', '👍', '❤️', '🎧', '🍚', '🚶', '🌙', '✨', '🫂'];
const STICKERS = ['🫂', '☕', '🌿', '💪', '🎉', '😴', '❤️', '👍'];

interface Props {
  /** 주민만 있을 때 안내 문구를 바꾼다 */
  residentsOnly: boolean;
  /**
   * 미니 패널(감연)이 열려 있는 동안 채팅 입력을 접힌 한 줄로 내린다
   * (PLAN_MAIN_FEEL H). 눌러서 펼치면 기존 입력 알약이 돌아온다.
   */
  folded?: boolean;
  onUnfold?: () => void;
  history: ChatEntry[];
  historyOpen: boolean;
  onToggleHistory: (open: boolean) => void;
  /** 기록 지우기. 설정의 대화 기록과 같은 저장소를 비운다 */
  onClearHistory: () => void;
  onSend: (text: string) => void;
  onSendSticker: (emoji: string) => void;
  /** 검증 통과한 첨부. 사진이면 썸네일 dataURL을 함께 넘긴다 */
  onSendFile: (file: File, caption: string, thumbDataUrl: string | null) => void;
  localFileUrls?: Record<string, string>;
  onDownloadFile?: (entry: ChatEntry) => void;
  onFocusChange: (focused: boolean) => void;
  /** 기록/이모지/첨부 메뉴 팝오버가 열리면 창 높이를 늘려야 해서 부모에 알린다 */
  onPopoverChange: (open: boolean) => void;
  /** 미니 패널 안에 들어갈 때는 패널 손잡이가 위치를 맡아 채팅 손잡이를 숨긴다 */
  draggable?: boolean;
}

const CHAT_POS_KEY = 'morakmorak:chat-pos';

function loadChatPos(): { x: number; y: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAT_POS_KEY) ?? 'null') as
      | { x: number; y: number }
      | null;
    return raw && Number.isFinite(raw.x) && Number.isFinite(raw.y) ? raw : null;
  } catch {
    return null;
  }
}

/** 사진을 말풍선·기록용 썸네일 크기로 줄인다(로컬 저장 용량 보호). */
async function downscalePhoto(file: File): Promise<string | null> {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const max = 360;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}

export function ChatBar({
  residentsOnly,
  folded = false,
  onUnfold,
  history,
  historyOpen,
  onToggleHistory,
  onClearHistory,
  onSend,
  onSendSticker,
  onSendFile,
  localFileUrls,
  onDownloadFile,
  onFocusChange,
  onPopoverChange,
  draggable = true,
}: Props) {
  const [text, setText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [attachError, setAttachError] = useState('');
  const [sentFlash, setSentFlash] = useState(false);
  const sentTimerRef = useRef<number | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(loadChatPos);
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const flashSent = () => {
    setSentFlash(true);
    if (sentTimerRef.current) window.clearTimeout(sentTimerRef.current);
    sentTimerRef.current = window.setTimeout(() => setSentFlash(false), 1800);
  };

  const clampPos = (next: { x: number; y: number }) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 460;
    const height = 48;
    return {
      x: Math.min(Math.max(8, next.x), Math.max(8, viewport.w - width - 8)),
      y: Math.min(Math.max(8, next.y), Math.max(8, viewport.h - height - 8)),
    };
  };

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    setPos(
      clampPos({
        x: drag.originX + (e.clientX - drag.startX),
        y: drag.originY + (e.clientY - drag.startY),
      }),
    );
  };
  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setPos((current) => {
      if (current) {
        try {
          localStorage.setItem(CHAT_POS_KEY, JSON.stringify(current));
        } catch {
          /* 저장 실패 무시 */
        }
      }
      return current;
    });
  };
  const resetPos = () => {
    setPos(null);
    try {
      localStorage.removeItem(CHAT_POS_KEY);
    } catch {
      /* 무시 */
    }
  };
  const inputRef = useRef<HTMLInputElement>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const documentFileRef = useRef<HTMLInputElement>(null);
  const attachButtonRef = useRef<HTMLButtonElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef(false);
  const foldedRef = useRef(folded);
  foldedRef.current = folded;

  // 전역 단축키(Ctrl+Alt+I)가 보내는 포커스 요청. 접혀 있으면 먼저 펼친다.
  useEffect(() => {
    const onFocus = () => {
      if (foldedRef.current) {
        pendingFocusRef.current = true;
        onUnfold?.();
      } else {
        inputRef.current?.focus();
      }
    };
    window.addEventListener('morak:focus-chat', onFocus);
    return () => window.removeEventListener('morak:focus-chat', onFocus);
  }, [onUnfold]);

  useEffect(() => {
    if (!folded && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      inputRef.current?.focus();
    }
  }, [folded]);

  useEffect(() => {
    onPopoverChange(historyOpen || pickerOpen || attachMenuOpen);
  }, [historyOpen, pickerOpen, attachMenuOpen, onPopoverChange]);

  // 접히면 첨부 메뉴도 접어 창 높이 알림이 남지 않게 한다.
  useEffect(() => {
    if (folded) setAttachMenuOpen(false);
  }, [folded]);

  // 첨부 메뉴: 바깥 누르기·Escape로 닫는다. + 버튼/메뉴 안쪽은 제외해
  // 재클릭 토글이 그대로 동작한다.
  useEffect(() => {
    if (!attachMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (attachMenuRef.current?.contains(target) || attachButtonRef.current?.contains(target))
      ) {
        return;
      }
      setAttachMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setAttachMenuOpen(false);
      attachButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [attachMenuOpen]);

  useEffect(() => {
    if (historyOpen && historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight;
    }
  }, [historyOpen, history.length]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    setPickerOpen(false);
    setAttachMenuOpen(false);
    onSend(trimmed);
    flashSent();
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    const check = checkAttachment(file);
    if (!check.ok) {
      setAttachError(check.message);
      return;
    }
    setAttachError('');
    const thumb = check.kind === 'photo' ? await downscalePhoto(file) : null;
    onSendFile(file, text.trim(), thumb);
    setText('');
    flashSent();
  };

  /** 메뉴에서 종류를 고르면 메뉴를 닫고 해당 입력의 선택창을 연다. */
  const pickAttachment = (kind: 'photo' | 'file') => {
    setAttachMenuOpen(false);
    (kind === 'photo' ? photoFileRef : documentFileRef).current?.click();
  };

  if (folded) {
    return (
      <div className="chat-wrap chat-folded-wrap" data-interactive="true">
        <button
          type="button"
          className="chat-folded"
          aria-expanded={false}
          onClick={() => {
            pendingFocusRef.current = true;
            onUnfold?.();
          }}
        >
          <LineIcon name="chat" size={15} /> 한마디 남기기
        </button>
      </div>
    );
  }

  const effectivePos = draggable && pos ? clampPos(pos) : null;
  return (
    <div
      ref={wrapRef}
      className={`chat-wrap${effectivePos ? ' chat-dragged' : ''}`}
      data-interactive="true"
      style={effectivePos ? { left: effectivePos.x, top: effectivePos.y } : undefined}
    >
      {historyOpen && (
        <div className="chat-history" role="log" aria-label="최근 기록">
          <div className="chat-history-head">
            <strong>대화 기록</strong>
            <span>이 기기에만 3일 보관 · 프로필에서도 볼 수 있어요</span>
            <button
              type="button"
              className="ghost danger-text"
              disabled={history.length === 0}
              onClick={() => {
                if (window.confirm('대화 기록을 모두 지울까요? 되돌릴 수 없어요.')) {
                  onClearHistory();
                }
              }}
            >
              기록 지우기
            </button>
            <button type="button" className="ghost" onClick={() => onToggleHistory(false)}>
              닫기
            </button>
          </div>
          <div className="chat-history-list" ref={historyRef}>
            {history.length === 0 ? (
              <p className="note">아직 기록이 없어요. 아래 입력창에서 한마디 건네보세요.</p>
            ) : (
              <ChatHistoryRows
                history={history}
                localFileUrls={localFileUrls}
                onDownloadFile={onDownloadFile}
              />
            )}
          </div>
        </div>
      )}

      {pickerOpen && (
        <div className="emoji-picker" aria-label="이모지와 스티커">
          <div className="emoji-grid">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`이모지 ${e} 넣기`}
                onClick={() => {
                  setText((t) => (t + e).slice(0, 80));
                  inputRef.current?.focus();
                }}
              >
                {e}
              </button>
            ))}
          </div>
          <p className="emoji-picker-label">스티커는 누르면 바로 떠요</p>
          <div className="emoji-grid stickers">
            {STICKERS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`스티커 ${e} 보내기`}
                onClick={() => {
                  setPickerOpen(false);
                  onSendSticker(e);
                  flashSent();
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}

      {attachError && (
        <p className="chat-attach-error" role="alert">
          {attachError}
        </p>
      )}

      <div className="chat-bar">
        {draggable && (
          <button
            type="button"
            className="chat-drag-handle"
            title="끌어서 채팅창 옮기기 (두 번 누르면 제자리)"
            aria-label="채팅창 위치 옮기기"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={resetPos}
          >
            <LineIcon name="grip" size={16} />
          </button>
        )}
        <button
          type="button"
          className="chat-icon"
          title="최근 기록 (Ctrl+Alt+H)"
          aria-label="최근 기록 열기"
          aria-pressed={historyOpen}
          onClick={() => {
            setAttachMenuOpen(false);
            onToggleHistory(!historyOpen);
          }}
        >
          <LineIcon name="history" size={19} />
        </button>
        <button
          ref={attachButtonRef}
          type="button"
          className="chat-icon"
          title="사진·파일 첨부 (사진·영상·PDF·txt, 2MB까지)"
          aria-label="사진·파일 첨부"
          aria-haspopup="menu"
          aria-expanded={attachMenuOpen}
          aria-controls="desktop-attach-menu"
          onClick={() => {
            setPickerOpen(false);
            setAttachMenuOpen((o) => !o);
          }}
        >
          <LineIcon name="plus" size={19} />
        </button>
        {attachMenuOpen && (
          <div
            ref={attachMenuRef}
            id="desktop-attach-menu"
            className="attach-menu"
            role="menu"
            aria-label="첨부 종류 선택"
          >
            <button
              type="button"
              role="menuitem"
              className="attach-menu-item"
              onClick={() => pickAttachment('photo')}
            >
              <LineIcon name="image" size={20} />
              <span>
                사진·영상
                <small>이미지·영상 파일</small>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="attach-menu-item"
              onClick={() => pickAttachment('file')}
            >
              <LineIcon name="file" size={20} />
              <span>
                파일
                <small>PDF·txt</small>
              </span>
            </button>
          </div>
        )}
        <input
          ref={photoFileRef}
          type="file"
          accept={ATTACHMENT_PHOTO_ACCEPT}
          hidden
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={documentFileRef}
          type="file"
          accept={ATTACHMENT_FILE_ACCEPT}
          hidden
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="chat-icon"
          title="이모지·스티커"
          aria-label="이모지·스티커 열기"
          aria-pressed={pickerOpen}
          onClick={() => {
            setAttachMenuOpen(false);
            setPickerOpen((o) => !o);
          }}
        >
          <LineIcon name="smile" size={19} />
        </button>
        <input
          ref={inputRef}
          className="chat-input"
          value={text}
          maxLength={80}
          placeholder="짧은 한마디…"
          title={
            residentsOnly
              ? '주민이 짧게 반응해요. 실시간 대화가 아니에요'
              : '데스크톱은 서버 채팅 수신이 없어 이 기기 기록에만 남아요'
          }
          aria-label="무대 채팅 입력"
          onChange={(e) => setText(e.target.value)}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
            if (e.key === 'Escape') {
              setPickerOpen(false);
              setAttachMenuOpen(false);
              onToggleHistory(false);
              inputRef.current?.blur();
            }
          }}
        />
        {sentFlash && (
          <span className="chat-sent" role="status">
            <LineIcon name="check" size={13} /> 보냈어요
          </span>
        )}
        <button type="button" className="chat-send" onClick={submit} disabled={!text.trim()}>
          보내기
        </button>
      </div>
    </div>
  );
}
