// 하단 채팅 입력 알약. 배경 없이 입력 알약만 떠 있고, 이 영역만 클릭을 받는다.
// 엔터로 보내면 내 캐릭터 위에 말풍선이 뜨고, 데모 친구가 입력 중 표시 뒤 답한다.
// 서버가 없어 메시지는 이 기기에서만 보이며 최근 기록은 로컬에 3일 보관된다.
import { useEffect, useRef, useState } from 'react';
import type { ChatEntry } from '../shared/chat';

function Icon({ d }: { d: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const EMOJIS = ['😊', '🥲', '😴', '☕', '🌿', '🔥', '💪', '🙏', '👍', '❤️', '🎧', '🍚', '🚶', '🌙', '✨', '🫂'];
const STICKERS = ['🫂', '☕', '🌿', '💪', '🎉', '😴', '❤️', '👍'];

interface Props {
  groupName: string;
  /** 데모 친구만 있을 때 안내 문구를 바꾼다 */
  demoOnly: boolean;
  history: ChatEntry[];
  historyOpen: boolean;
  onToggleHistory: (open: boolean) => void;
  onSend: (text: string) => void;
  onSendSticker: (emoji: string) => void;
  onSendPhoto: (dataUrl: string, caption: string) => void;
  onFocusChange: (focused: boolean) => void;
  /** 기록/이모지 팝오버가 열리면 창 높이를 늘려야 해서 부모에 알린다 */
  onPopoverChange: (open: boolean) => void;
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

function timeLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return sameDay ? hhmm : `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`;
}

export function ChatBar({
  groupName,
  demoOnly,
  history,
  historyOpen,
  onToggleHistory,
  onSend,
  onSendSticker,
  onSendPhoto,
  onFocusChange,
  onPopoverChange,
}: Props) {
  const [text, setText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  // 전역 단축키(Ctrl+Alt+I)가 보내는 포커스 요청
  useEffect(() => {
    const onFocus = () => inputRef.current?.focus();
    window.addEventListener('morak:focus-chat', onFocus);
    return () => window.removeEventListener('morak:focus-chat', onFocus);
  }, []);

  useEffect(() => {
    onPopoverChange(historyOpen || pickerOpen);
  }, [historyOpen, pickerOpen, onPopoverChange]);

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
    onSend(trimmed);
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    const dataUrl = await downscalePhoto(file);
    if (dataUrl) {
      onSendPhoto(dataUrl, text.trim());
      setText('');
    }
  };

  return (
    <div className="chat-wrap" data-interactive="true">
      {historyOpen && (
        <div className="chat-history" role="log" aria-label="최근 기록">
          <div className="chat-history-head">
            <strong>최근 기록</strong>
            <span>이 기기에만 3일 보관돼요</span>
            <button type="button" className="ghost" onClick={() => onToggleHistory(false)}>
              닫기
            </button>
          </div>
          <div className="chat-history-list" ref={historyRef}>
            {history.length === 0 ? (
              <p className="note">아직 기록이 없어요. 아래 입력창에서 한마디 건네보세요.</p>
            ) : (
              history.map((e) => (
                <div key={e.id} className={`history-row${e.fromId === 'me' ? ' mine' : ''}`}>
                  <span className="history-meta">
                    {e.fromName} · {timeLabel(e.at)}
                  </span>
                  {e.kind === 'photo' && e.photo ? (
                    <img className="history-photo" src={e.photo} alt={e.text || '사진'} />
                  ) : null}
                  {e.text ? (
                    <span className={e.kind === 'sticker' ? 'history-sticker' : 'history-text'}>
                      {e.text}
                    </span>
                  ) : null}
                </div>
              ))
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
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="chat-bar">
        <span className="chat-group" title="현재 그룹 (Ctrl+Alt+1~3으로 전환)">
          {groupName}
        </span>
        <button
          type="button"
          className="chat-icon"
          title="최근 기록 (Ctrl+Alt+H)"
          aria-label="최근 기록 열기"
          aria-pressed={historyOpen}
          onClick={() => onToggleHistory(!historyOpen)}
        >
          <Icon d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3.5 2" />
        </button>
        <button
          type="button"
          className="chat-icon"
          title="사진 보내기 (이 기기 미리보기만)"
          aria-label="사진 보내기"
          onClick={() => fileRef.current?.click()}
        >
          <Icon d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01" />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pickPhoto(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="chat-icon"
          title="이모지·스티커"
          aria-label="이모지·스티커 열기"
          aria-pressed={pickerOpen}
          onClick={() => setPickerOpen((o) => !o)}
        >
          <Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2M9 9.5h.01M15 9.5h.01" />
        </button>
        <input
          ref={inputRef}
          className="chat-input"
          value={text}
          maxLength={80}
          placeholder="짧은 한마디…"
          title={
            demoOnly
              ? '데모 친구가 답해요. 서버로 가지 않아요'
              : '서버가 없어 이 기기에서만 보여요'
          }
          aria-label="무대 채팅 입력"
          onChange={(e) => setText(e.target.value)}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
            if (e.key === 'Escape') {
              setPickerOpen(false);
              onToggleHistory(false);
              inputRef.current?.blur();
            }
          }}
        />
        <button type="button" className="chat-send" onClick={submit} disabled={!text.trim()}>
          보내기
        </button>
      </div>
    </div>
  );
}
