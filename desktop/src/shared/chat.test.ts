import { describe, expect, it } from 'vitest';
import { RESIDENT_REPLY_LINES, bubbleDurationMs, residentReply } from './chat';

describe('residentReply', () => {
  it('주민 반응에 개수·흡연 언급이 없다', () => {
    for (const line of RESIDENT_REPLY_LINES) {
      expect(line).not.toMatch(/개비|담배|피우|흡연|금연/);
    }
    expect(residentReply('담배 피우고 싶어', () => 0)).toBe('옆에 앉아 있어요');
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

import { chatTimeLabel, parseChatHistory, pruneChatHistory, type ChatEntry } from './chat';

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
    const many = Array.from({ length: 250 }, (_, i) => entry(now - (250 - i) * 1000));
    const kept = pruneChatHistory(many, now);
    // 상한 200개(3플랫폼 통일)
    expect(kept).toHaveLength(200);
    expect(kept[0].at).toBe(now - 200 * 1000);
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

describe('상호작용 기록과 시각 표기', () => {
  const now = 1_700_000_000_000;

  it('콕/말랑공/인사 interaction 기록은 파싱·프루닝에서 살아남는다', () => {
    const parsed = parseChatHistory(
      [
        {
          id: 'i1', fromId: 'me', fromName: '나', kind: 'interaction',
          text: '서연에게 콕 찔렀어요 👉 · 서연: 앗, 콕 찔렸어요 👀', at: now,
        },
        { id: 'x1', fromId: 'me', fromName: '나', kind: '모르는종류', text: '안녕', at: now },
      ],
      now,
    );
    expect(parsed[0].kind).toBe('interaction');
    expect(parsed[0].text).toContain('콕 찔렸어요');
    expect(parsed[1].kind).toBe('text');
    expect(pruneChatHistory(parsed, now)).toHaveLength(2);
  });

  it('파일 첨부 기록은 메타와 첨부 id를 살리고 깨진 메타는 버린다', () => {
    const parsed = parseChatHistory(
      [
        {
          id: 'f1', fromId: 'me', fromName: '나', kind: 'file', text: '봐주세요',
          file: { name: '메모.txt', size: 120, mimeType: 'text/plain', attachmentId: 'att-1', note: '그룹으로 보냈어요' },
          at: now,
        },
        { id: 'f2', fromId: 'me', fromName: '나', kind: 'file', text: '', file: { name: 3 }, at: now },
      ],
      now,
    );
    expect(parsed[0].kind).toBe('file');
    expect(parsed[0].file).toEqual({
      name: '메모.txt', size: 120, mimeType: 'text/plain',
      attachmentId: 'att-1', note: '그룹으로 보냈어요',
    });
    expect(parsed[1].file).toBeUndefined();
  });

  it('chatTimeLabel은 오늘이면 시:분, 다른 날이면 월/일 시:분', () => {
    const today = new Date(2026, 11, 18, 15, 0);
    expect(chatTimeLabel(new Date(2026, 11, 18, 9, 5).getTime(), today)).toBe('09:05');
    expect(chatTimeLabel(new Date(2026, 11, 16, 9, 5).getTime(), today)).toBe('12/16 09:05');
  });
});
