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

/**
 * 말풍선 출처.
 * - ambient: 자동으로 뜨는 일상 말풍선
 * - mine: 내가 보낸 채팅·스티커·사진
 * - typing / reply: 데모 친구의 입력 중 표시와 답장
 * - interaction: 탭 활동·콕·인사·말랑공 같은 상호작용 반응
 */
export type BubbleOrigin = 'ambient' | 'mine' | 'typing' | 'reply' | 'interaction';

/**
 * 자동 일상 말풍선은 무대에 다른 말풍선이 하나도 없을 때만 띄운다.
 * 그래서 자동 말풍선은 동시에 최대 1개이고, 내 채팅·데모 답장·입력 중
 * 표시가 떠 있는 동안에는 겹쳐 뜨지 않는다.
 */
export function canShowAmbientBubble(
  origins: readonly (BubbleOrigin | null | undefined)[],
): boolean {
  return origins.every((origin) => origin == null);
}

/** 가로로 이만큼(%p) 안에 말풍선이 있으면 겹칠 수 있다고 본다. */
const BUBBLE_OVERLAP_GAP = 42;
/** 겹칠 때 위로 비켜주는 높이(px). 두 줄 말풍선보다 조금 크게. */
const BUBBLE_LIFT_STEP_PX = 56;

const BUBBLE_PRIORITY: Record<BubbleOrigin, number> = {
  mine: 0,
  typing: 1,
  reply: 1,
  interaction: 2,
  ambient: 3,
};

/**
 * 말풍선끼리 가로로 가까우면 우선순위가 낮은 쪽을 위로 올려 겹침을 피한다.
 * 내 말풍선은 제자리, 입력 중·답장이 그 위로 비켜준다.
 * holders는 무대 가로 위치 x(%)와 현재 말풍선 출처(없으면 null).
 * 반환값은 holders와 같은 순서의 lift(px)다.
 */
export function bubbleLifts(
  holders: readonly { x: number; origin: BubbleOrigin | null }[],
): number[] {
  const lifts = holders.map(() => 0);
  const placed: { x: number; lift: number }[] = [];
  const order = holders
    .map((holder, index) => ({ holder, index }))
    .filter(({ holder }) => holder.origin != null)
    .sort(
      (a, b) =>
        BUBBLE_PRIORITY[a.holder.origin!] - BUBBLE_PRIORITY[b.holder.origin!] ||
        a.index - b.index,
    );
  for (const { holder, index } of order) {
    const conflicts = placed.filter(
      (other) => Math.abs(other.x - holder.x) < BUBBLE_OVERLAP_GAP,
    );
    const lift =
      conflicts.length === 0
        ? 0
        : Math.max(...conflicts.map((other) => other.lift)) + BUBBLE_LIFT_STEP_PX;
    lifts[index] = lift;
    placed.push({ x: holder.x, lift });
  }
  return lifts;
}
