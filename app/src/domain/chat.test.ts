import { describe, expect, it } from 'vitest';
import { bubbleDurationMs, bubbleLifts, canShowAmbientBubble, residentReply } from './chat';

describe('residentReply', () => {
  it('피우고 싶다는 말에는 같이 앉자는 답장이 온다', () => {
    expect(residentReply('지금 한 대 피우고 싶어', () => 0)).toBe('옆에 앉아 있어요');
  });

  it('인사에는 인사로 답한다', () => {
    expect(residentReply('안녕!', () => 0)).toContain('안녕하세요');
  });

  it('문맥이 없으면 기본 답장 풀에서 고른다', () => {
    expect(residentReply('오늘 날씨 좋다', () => 0)).toBe('옆에 앉아 있어요');
  });

  it('random이 1에 가까워도 풀 범위를 넘지 않는다', () => {
    expect(residentReply('고마워', () => 0.999)).toBe('돌아와줘서 고마워요');
  });
});

describe('bubbleDurationMs', () => {
  it('긴 메시지는 더 오래, 상한은 7초', () => {
    expect(bubbleDurationMs('짧게')).toBeLessThan(bubbleDurationMs('조금 더 길게 말해볼게요'));
    expect(bubbleDurationMs('가'.repeat(200))).toBe(7000);
  });
});

describe('canShowAmbientBubble', () => {
  it('무대가 비어 있을 때만 자동 말풍선을 띄운다', () => {
    expect(canShowAmbientBubble([null, null, null])).toBe(true);
    expect(canShowAmbientBubble([])).toBe(true);
  });

  it('내 채팅·답장·입력 중이 떠 있으면 자동 말풍선을 띄우지 않는다', () => {
    expect(canShowAmbientBubble(['mine', null])).toBe(false);
    expect(canShowAmbientBubble([null, 'reply'])).toBe(false);
    expect(canShowAmbientBubble(['mine', 'typing'])).toBe(false);
    expect(canShowAmbientBubble([null, 'interaction'])).toBe(false);
  });

  it('자동 말풍선이 이미 떠 있으면 또 띄우지 않는다 (동시에 최대 1개)', () => {
    expect(canShowAmbientBubble([null, 'ambient', null])).toBe(false);
  });
});

describe('bubbleLifts', () => {
  it('말풍선이 하나뿐이거나 멀리 떨어져 있으면 올리지 않는다', () => {
    expect(bubbleLifts([{ x: 20, origin: 'ambient' }, { x: 60, origin: null }])).toEqual([0, 0]);
    expect(
      bubbleLifts([
        { x: 15, origin: 'mine' },
        { x: 80, origin: 'reply' },
      ]),
    ).toEqual([0, 0]);
  });

  it('내 말풍선과 답장이 가까우면 답장이 위로 비켜준다', () => {
    const lifts = bubbleLifts([
      { x: 25, origin: 'mine' },
      { x: 45, origin: 'reply' },
    ]);
    expect(lifts[0]).toBe(0);
    expect(lifts[1]).toBeGreaterThan(0);
  });

  it('입력 중 표시도 내 말풍선과 겹치지 않게 비켜준다', () => {
    const lifts = bubbleLifts([
      { x: 25, origin: 'mine' },
      { x: 40, origin: 'typing' },
    ]);
    expect(lifts[0]).toBe(0);
    expect(lifts[1]).toBeGreaterThan(0);
  });
});
