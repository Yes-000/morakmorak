// 무대 채팅 반응 풀. 상주 주민이 문맥에 맞게 짧게 반응한다.
// 대화가 아니라 짧은 반응이며, 실시간 사람인 척하지 않는다.
// 한마디에 개수·흡연 언급은 넣지 않는다.

const REPLIES: { keywords: string[]; lines: string[] }[] = [
  {
    keywords: ['힘들', '지쳐', '피곤', '졸려', '스트레스', '짜증'],
    lines: ['오늘도 옆에 앉아 있을게요', '천천히 가도 돼요', '어깨 한번 펴볼까요?'],
  },
  {
    keywords: ['안녕', '하이', '왔어', '왔어요', 'ㅎㅇ'],
    lines: ['안녕하세요, 옆자리 비어 있어요', '왔네요. 옆자리 비어 있어요'],
  },
  {
    keywords: ['고마', '감사', '덕분'],
    lines: ['옆자리 지킬게요', '돌아와줘서 고마워요'],
  },
  {
    keywords: ['밥', '점심', '저녁', '커피', '먹'],
    lines: ['먹고 나면 물 먼저 마셔봐요', '식후에는 천천히 걸어볼까요?'],
  },
];

const DEFAULT_REPLIES = [
  '옆에 앉아 있어요',
  '들었어요. 옆에 있어요',
  '천천히 가도 돼요',
  '옆자리 지킬게요',
];

/** 주민 반응 전체 풀(개수·흡연 언급 검사·테스트용) */
export const RESIDENT_REPLY_LINES: string[] = [
  ...REPLIES.flatMap((r) => r.lines),
  ...DEFAULT_REPLIES,
];

/** 메시지 문맥에 맞는 주민 짧은 반응 한 줄. random은 테스트 주입용. */
export function residentReply(message: string, random: () => number = Math.random): string {
  const text = message.trim();
  const matched = REPLIES.find((r) => r.keywords.some((k) => text.includes(k)));
  const pool = matched ? matched.lines : DEFAULT_REPLIES;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}

/** 말풍선 표시 시간(ms). 길수록 조금 더 오래 보여준다. */
export function bubbleDurationMs(message: string): number {
  return Math.min(7000, 3600 + message.trim().length * 90);
}

// ---------- 최근 기록 (로컬 3일) ----------

export interface ChatFileMeta {
  name: string;
  size: number;
  mimeType: string;
  /** 서버 업로드가 끝난 첨부 id. 다운로드(GET /attachments/:id)에 쓴다 */
  attachmentId?: string;
  /** 전송 상태 안내(로컬만/전송 실패 등). 없으면 표시하지 않는다 */
  note?: string;
}

export interface ChatEntry {
  id: string;
  /** 보낸 사람 id. 'me' 또는 친구 id */
  fromId: string;
  fromName: string;
  // interaction: 말랑공 던지기를 한 줄로 남긴 기록 (맞은 쪽 문구는 없음)
  // file: 사진·영상/PDF/txt 첨부. 사진이면 photo 썸네일을 함께 둔다
  kind: 'text' | 'sticker' | 'photo' | 'file' | 'system' | 'interaction';
  text: string;
  /** 사진 썸네일 dataURL (로컬 미리보기 전용) */
  photo?: string;
  file?: ChatFileMeta;
  at: number;
}

export const CHAT_HISTORY_DAYS = 3;
/** 채팅 기록 상한(3플랫폼 통일 200개). */
export const CHAT_HISTORY_MAX = 200;

/** 3일이 지난 기록과 상한을 넘는 오래된 기록을 버린다. */
export function pruneChatHistory(entries: ChatEntry[], now: number): ChatEntry[] {
  const cutoff = now - CHAT_HISTORY_DAYS * 24 * 60 * 60 * 1000;
  return entries.filter((e) => e.at >= cutoff).slice(-CHAT_HISTORY_MAX);
}

/** 저장된 기록을 검증해 읽는다. 깨진 항목은 버린다. */
export function parseChatHistory(raw: unknown, now: number): ChatEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: ChatEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.fromId !== 'string' || typeof r.at !== 'number') continue;
    const kind =
      r.kind === 'sticker' ||
      r.kind === 'photo' ||
      r.kind === 'file' ||
      r.kind === 'system' ||
      r.kind === 'interaction'
        ? r.kind
        : 'text';
    const rawFile =
      r.file && typeof r.file === 'object' ? (r.file as Record<string, unknown>) : null;
    const file: ChatFileMeta | undefined =
      kind === 'file' &&
      rawFile &&
      typeof rawFile.name === 'string' &&
      typeof rawFile.size === 'number' &&
      typeof rawFile.mimeType === 'string'
        ? {
            name: rawFile.name.slice(0, 120),
            size: rawFile.size,
            mimeType: rawFile.mimeType.slice(0, 80),
            attachmentId:
              typeof rawFile.attachmentId === 'string' ? rawFile.attachmentId : undefined,
            note: typeof rawFile.note === 'string' ? rawFile.note.slice(0, 80) : undefined,
          }
        : undefined;
    entries.push({
      id: typeof r.id === 'string' ? r.id : `${r.at}-${entries.length}`,
      fromId: r.fromId,
      fromName: typeof r.fromName === 'string' ? r.fromName : r.fromId,
      kind,
      text: typeof r.text === 'string' ? r.text.slice(0, 200) : '',
      photo: typeof r.photo === 'string' && r.photo.startsWith('data:image/') ? r.photo : undefined,
      file,
      at: r.at,
    });
  }
  return pruneChatHistory(entries, now);
}

/** 기록 시각 표기. 오늘이면 HH:MM, 아니면 M/D HH:MM. */
export function chatTimeLabel(at: number, now = new Date()): string {
  const d = new Date(at);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === now.toDateString()
    ? hhmm
    : `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`;
}
