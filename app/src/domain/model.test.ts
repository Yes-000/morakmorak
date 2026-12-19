import { describe, expect, it } from 'vitest';
import {
  PRESS_COOLDOWN_MS,
  countOfDay,
  formatSince,
  initialState,
  pressGate,
  recordMinus,
  recordPlus,
  sinceLastMs,
  todayCount,
  todayKey,
} from './model';

const at = (iso: string) => new Date(iso).getTime();

describe('카운터 규칙 (QUIT_PLAN §5.5)', () => {
  it('+1은 지금 시각으로 찍히고 개수는 시각 목록에서 파생된다', () => {
    let s = initialState();
    expect(todayCount(s, new Date('2026-12-18T10:00:00'))).toBeNull(); // 미기록
    s = recordPlus(s, at('2026-12-18T10:00:00'));
    s = recordPlus(s, at('2026-12-18T11:30:00'));
    expect(countOfDay(s, '2026-12-18')).toBe(2);
    expect(s.days['2026-12-18'].times).toEqual([
      at('2026-12-18T10:00:00'),
      at('2026-12-18T11:30:00'),
    ]);
  });

  it('-1은 가장 최근 +1 시각을 지우고, 0 아래로 내려가지 않는다', () => {
    let s = initialState();
    s = recordPlus(s, at('2026-12-18T10:00:00'));
    s = recordPlus(s, at('2026-12-18T11:00:00'));
    s = recordMinus(s, at('2026-12-18T12:00:00'));
    expect(s.days['2026-12-18'].times).toEqual([at('2026-12-18T10:00:00')]);
    s = recordMinus(s, at('2026-12-18T12:01:00'));
    // 기록된 0: 항목은 남고 개수는 0 (미기록 null과 다르다)
    expect(countOfDay(s, '2026-12-18')).toBe(0);
    const again = recordMinus(s, at('2026-12-18T12:02:00'));
    expect(again).toBe(s); // 0에서 -1은 무반응
    expect(countOfDay(again, '2026-12-18')).toBe(0);
  });

  it('미기록인 오늘 -1을 눌러도 미기록 그대로다', () => {
    const s = initialState();
    expect(recordMinus(s, at('2026-12-18T10:00:00'))).toBe(s);
    expect(countOfDay(s, '2026-12-18')).toBeNull();
  });

  it('자정이 지나면 오늘 개수는 새로 시작하고 어제는 확정된다', () => {
    let s = initialState();
    s = recordPlus(s, at('2026-12-18T23:59:00'));
    s = recordPlus(s, at('2026-12-18T23:59:30'));
    // 자정 직후: 오늘은 미기록, 어제는 2개비로 확정
    expect(todayCount(s, new Date('2026-12-19T00:00:10'))).toBeNull();
    expect(countOfDay(s, '2026-12-18')).toBe(2);
    // 다음 날 -1은 어제를 고치지 못한다 (오늘만 수정)
    const next = recordMinus(s, at('2026-12-19T00:01:00'));
    expect(countOfDay(next, '2026-12-18')).toBe(2);
    // 다음 날 +1은 새 날짜에 쌓인다
    const plus = recordPlus(s, at('2026-12-19T00:01:00'));
    expect(countOfDay(plus, '2026-12-19')).toBe(1);
    expect(countOfDay(plus, '2026-12-18')).toBe(2);
  });

  it('개수 상한이 없다', () => {
    let s = initialState();
    for (let i = 0; i < 60; i++) s = recordPlus(s, at('2026-12-18T10:00:00') + i * 1000);
    expect(countOfDay(s, '2026-12-18')).toBe(60);
  });

  it('연타 방지: 누른 뒤 0.8초 안에는 같은 버튼을 다시 누를 수 없다', () => {
    const t = at('2026-12-18T10:00:00');
    expect(pressGate(t, t)).toBe(false);
    expect(pressGate(t, t + PRESS_COOLDOWN_MS - 1)).toBe(false);
    expect(pressGate(t, t + PRESS_COOLDOWN_MS)).toBe(true);
  });

  it('마지막 개비로부터의 시간: 오늘 기록이 없으면 null', () => {
    let s = initialState();
    expect(sinceLastMs(s, at('2026-12-18T12:00:00'))).toBeNull();
    s = recordPlus(s, at('2026-12-18T10:40:00'));
    expect(sinceLastMs(s, at('2026-12-18T12:00:00'))).toBe(80 * 60_000);
    expect(formatSince(80 * 60_000)).toBe('1시간 20분');
    expect(formatSince(20 * 60_000)).toBe('20분');
    expect(formatSince(30_000)).toBe('방금');
    // 어제 기록만 있으면 오늘 간격으로 보여주지 않는다
    expect(sinceLastMs(s, at('2026-12-19T09:00:00'))).toBeNull();
  });

  it('todayKey는 로컬 날짜를 쓴다', () => {
    expect(todayKey(new Date(2026, 11, 18, 23, 59))).toBe('2026-12-18');
    expect(todayKey(new Date(2026, 11, 19, 0, 0))).toBe('2026-12-19');
  });
});
