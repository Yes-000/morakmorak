import { describe, expect, it } from 'vitest';
import { bubbleDurationMs, demoReply } from './chat';

describe('demoReply', () => {
  it('흔들린다는 말에는 같이 앉자는 답장이 온다', () => {
    expect(demoReply('지금 너무 흔들려', () => 0)).toBe('3분만 같이 앉아 있어요');
  });

  it('인사에는 인사로 답한다', () => {
    expect(demoReply('안녕!', () => 0)).toContain('안녕하세요');
  });

  it('문맥이 없으면 기본 답장 풀에서 고른다', () => {
    expect(demoReply('오늘 날씨 좋다', () => 0)).toBe('옆에 앉아 있어요');
  });

  it('random이 1에 가까워도 풀 범위를 넘지 않는다', () => {
    expect(demoReply('고마워', () => 0.999)).toBe('돌아와줘서 고마워요');
  });
});

describe('bubbleDurationMs', () => {
  it('긴 메시지는 더 오래, 상한은 7초', () => {
    expect(bubbleDurationMs('짧게')).toBeLessThan(bubbleDurationMs('조금 더 길게 말해볼게요'));
    expect(bubbleDurationMs('가'.repeat(200))).toBe(7000);
  });
});

import { parseChatHistory, pruneChatHistory, type ChatEntry } from './chat';

describe('최근 기록 3일 보관', () => {
  const now = 1_700_000_000_000;
  const entry = (at: number): ChatEntry => ({
    id: String(at), fromId: 'me', fromName: '나', kind: 'text', text: '안녕', at,
  });

  it('3일이 지난 기록은 버린다', () => {
    const kept = pruneChatHistory(
      [entry(now - 4 * 86400_000), entry(now - 2 * 86400_000), entry(now)],
      now,
    );
    expect(kept).toHaveLength(2);
  });

  it('상한을 넘으면 오래된 것부터 버린다', () => {
    const many = Array.from({ length: 200 }, (_, i) => entry(now - (200 - i) * 1000));
    const kept = pruneChatHistory(many, now);
    expect(kept).toHaveLength(120);
    expect(kept[0].at).toBe(now - 120 * 1000);
  });

  it('깨진 저장값은 버리고 사진은 dataURL만 받는다', () => {
    const parsed = parseChatHistory(
      [
        null,
        { fromId: 'me', at: now, kind: 'photo', text: '', photo: 'https://example.com/x.png' },
        { fromId: 'seoyeon', fromName: '서연', at: now, kind: 'text', text: '옆에 있어요' },
      ],
      now,
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].photo).toBeUndefined();
    expect(parsed[1].text).toBe('옆에 있어요');
    expect(parseChatHistory('깨짐', now)).toEqual([]);
  });
});
