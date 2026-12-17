// 무대 채팅 답장 풀. 데모 친구가 문맥에 맞게 짧게 답한다.
// 실제 사람인 척하지 않는다 — 이름표의 "데모" 배지와 입력창 안내로 구분한다.

const REPLIES: { keywords: string[]; lines: string[] }[] = [
  {
    keywords: ['흔들', '피우', '담배', '한 대', '못 참', '참기'],
    lines: [
      '3분만 같이 앉아 있어요',
      '지금 흔들려 눌러봐요, 옆에 있을게요',
      '물 한 모금 먼저 어때요?',
    ],
  },
  {
    keywords: ['힘들', '지쳐', '피곤', '졸려', '스트레스', '짜증'],
    lines: ['오늘도 옆에 앉아 있을게요', '천천히 가도 돼요', '어깨 한번 펴볼까요?'],
  },
  {
    keywords: ['안녕', '하이', '왔어', '왔어요', 'ㅎㅇ'],
    lines: ['안녕하세요, 옆자리 비어 있어요', '왔네요. 오늘도 한 칸이면 돼요'],
  },
  {
    keywords: ['고마', '감사', '덕분'],
    lines: ['옆자리 지킬게요', '돌아와줘서 고마워요'],
  },
  {
    keywords: ['밥', '점심', '저녁', '커피', '먹'],
    lines: ['먹고 나면 물 먼저 마셔봐요', '식후 한 칸, 같이 미뤄봐요'],
  },
  {
    keywords: ['미뤘', '버텼', '지켰', '성공'],
    lines: ['한 땀 수놓아졌겠네요', '돌아온 게 제일 커요'],
  },
];

const DEFAULT_REPLIES = [
  '옆에 앉아 있어요',
  '들었어요. 오늘도 한 칸이면 돼요',
  '천천히 가도 돼요',
  '옆자리 지킬게요',
];

/** 메시지 문맥에 맞는 데모 답장 한 줄. random은 테스트 주입용. */
export function demoReply(message: string, random: () => number = Math.random): string {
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

export interface ChatEntry {
  id: string;
  /** 보낸 사람 id. 'me' 또는 친구 id */
  fromId: string;
  fromName: string;
  kind: 'text' | 'sticker' | 'photo' | 'system';
  text: string;
  /** 사진 썸네일 dataURL (로컬 미리보기 전용, 서버로 가지 않는다) */
  photo?: string;
  at: number;
}

export const CHAT_HISTORY_DAYS = 3;
export const CHAT_HISTORY_MAX = 120;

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
      r.kind === 'sticker' || r.kind === 'photo' || r.kind === 'system' ? r.kind : 'text';
    entries.push({
      id: typeof r.id === 'string' ? r.id : `${r.at}-${entries.length}`,
      fromId: r.fromId,
      fromName: typeof r.fromName === 'string' ? r.fromName : r.fromId,
      kind,
      text: typeof r.text === 'string' ? r.text.slice(0, 200) : '',
      photo: typeof r.photo === 'string' && r.photo.startsWith('data:image/') ? r.photo : undefined,
      at: r.at,
    });
  }
  return pruneChatHistory(entries, now);
}
