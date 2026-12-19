import { describe, expect, it } from 'vitest';
import { judgePresence, resolvePresence } from './presence';

const MIN = 60_000;
const NOW = 1_700_000_000_000;

/** now 기준 idleMinutes분 전에 마지막으로 만진 상태로 판정한다. */
function judge(idleMinutes: number, partial: { visible?: boolean; awayMinutes?: number } = {}) {
  return judgePresence({
    visible: partial.visible ?? true,
    lastInteractAt: NOW - idleMinutes * MIN,
    now: NOW,
    awayMinutes: partial.awayMinutes ?? 5,
  });
}

describe('judgePresence 자동 판정', () => {
  it('보이는 탭 + 최근 상호작용이면 활동중', () => {
    expect(judge(0)).toBe('online');
    expect(judge(4.9)).toBe('online');
  });

  it('보이는 탭이어도 awayMinutes 무상호작용이면 자리비움 (경계 포함)', () => {
    expect(judge(5)).toBe('away');
    expect(judge(30)).toBe('away');
  });

  it('awayMinutes 설정을 바꾸면 그 기준으로 판정한다', () => {
    expect(judge(2, { awayMinutes: 1 })).toBe('away');
    expect(judge(2, { awayMinutes: 10 })).toBe('online');
    expect(judge(10, { awayMinutes: 10 })).toBe('away');
  });

  it('탭을 숨기면 방금 만졌어도 자리비움', () => {
    expect(judge(0, { visible: false })).toBe('away');
    expect(judge(1, { visible: false })).toBe('away');
  });

  it('무상호작용 1시간이면 오프라인 (경계 포함, 숨김 여부 무관)', () => {
    expect(judge(59.9)).toBe('away');
    expect(judge(60)).toBe('offline');
    expect(judge(180)).toBe('offline');
    expect(judge(60, { visible: false })).toBe('offline');
  });

  it('awayMinutes=0이면 무상호작용만으로 자리비움이 되지 않는다', () => {
    expect(judge(30, { awayMinutes: 0 })).toBe('online');
    expect(judge(59, { awayMinutes: 0 })).toBe('online');
    // 그래도 탭 숨김은 자리비움, 1시간 무상호작용은 오프라인이다.
    expect(judge(0, { awayMinutes: 0, visible: false })).toBe('away');
    expect(judge(60, { awayMinutes: 0 })).toBe('offline');
  });

  it('awayMinutes가 1시간보다 커도 오프라인 판정이 먼저다', () => {
    expect(judge(70, { awayMinutes: 120 })).toBe('offline');
  });

  it('시계가 거꾸로 가도(음수 idle) 활동중으로 본다', () => {
    expect(
      judgePresence({ visible: true, lastInteractAt: NOW + MIN, now: NOW, awayMinutes: 5 }),
    ).toBe('online');
  });
});

describe('resolvePresence 자동/수동 선택', () => {
  it('자동 모드에서는 판정값을, 수동 모드에서는 고정값을 쓴다', () => {
    expect(resolvePresence('auto', 'offline', 'online')).toBe('online');
    expect(resolvePresence('auto', 'online', 'away')).toBe('away');
    expect(resolvePresence('manual', 'offline', 'online')).toBe('offline');
    expect(resolvePresence('manual', 'online', 'offline')).toBe('online');
  });
});
