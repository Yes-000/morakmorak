// 대화 기록 행 렌더링. 채팅 기록 팝오버와 설정 대화 기록이 같은
// 표시를 쓴다. 첨부 표시는 AttachmentPreview가 맡는다(사진 썸네일+
// 라이트박스, 영상 인라인 플레이어, PDF·txt 다운로드 칩).
import { chatTimeLabel, type ChatEntry } from '../shared/chat';
import { AttachmentPreview } from './AttachmentPreview';

interface Props {
  history: ChatEntry[];
  /** entry id -> 이 세션에서 바로 받을 수 있는 로컬 파일 URL */
  localFileUrls?: Record<string, string>;
  onDownloadFile?: (entry: ChatEntry) => void;
}

export function ChatHistoryRows({ history, localFileUrls, onDownloadFile }: Props) {
  let lastDay = '';
  const dayLabel = (at: number) => {
    const d = new Date(at); const today = new Date();
    const same = (x: Date) => x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth() && x.getDate() === d.getDate();
    if (same(today)) return '오늘';
    const y = new Date(today); y.setDate(y.getDate() - 1);
    return same(y) ? '어제' : `${d.getMonth() + 1}월 ${d.getDate()}일`;
  };
  return (
    <>
      {history.map((e) => {
        const day = dayLabel(e.at);
        const divider = day !== lastDay ? ((lastDay = day), day) : null;
        return (
          <div key={e.id} className="history-item">
            {divider && <div className="history-day">{divider}</div>}
            {
        e.kind === 'interaction' ? (
          <div key={e.id} className="history-row interaction">
            <span className="history-interaction">{e.text}</span>
            <span className="history-meta">{chatTimeLabel(e.at)}</span>
          </div>
        ) : (
          <div key={e.id} className={`history-row${e.fromId === 'me' ? ' mine' : ''}`}>
            <span className="history-meta">
              {e.fromName} · {chatTimeLabel(e.at)}
            </span>
            {e.kind === 'photo' || (e.kind === 'file' && e.file) ? (
              <AttachmentPreview
                entry={e}
                localUrl={localFileUrls?.[e.id]}
                onDownloadFile={onDownloadFile}
              />
            ) : null}
            {e.text ? (
              <span className={e.kind === 'sticker' ? 'history-sticker' : 'history-text'}>
                {e.text}
              </span>
            ) : null}
          </div>
            )}
          </div>
        );
      })}
    </>
  );
}
