import { describe, expect, it } from 'vitest';
import {
  QuitDays,
  addDaysKey,
  addOne,
  canRemoveOne,
  computePace,
  dateKey,
  seedDays,
  desaturateColor,
  formatElapsed,
  paceLine,
  paceOffsetUnits,
  pacePlacement,
  pressGate,
  pacemakerBubble,
  recentDays,
  recordedAverage,
  removeOne,
  sinceLastMs,
  todayCount,
} from './quit';

/** 로컬 날짜+시각으로 epoch ms를 만든다 */
function at(y: number, mo: number, d: number, h = 12, mi = 0): number {
  return new Date(y, mo - 1, d, h, mi).getTime();
}

/** now 기준 ago일 전 날짜 키에, 주어진 시각(시)들의 +1을 찍은 기록 */
function dayAgo(now: Date, ago: number, hours: number[]): [string, number[]] {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
  const key = dateKey(day);
  const times = hours.map(
    (h) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(h), Math.round((h % 1) * 60)).getTime(),
  );
  return [key, times];
}

describe('카운터 +1/-1', () => {
  const now = new Date(2026, 11, 18, 15, 0);

  it('미기록은 null(—)이고 +1 하면 1, -1 하면 기록된 0이 된다', () => {
    let days: QuitDays = {};
    expect(todayCount(days, now)).toBeNull();
    days = addOne(days, now);
    expect(todayCount(days, now)).toBe(1);
    days = removeOne(days, now);
    expect(todayCount(days, now)).toBe(0);
    expect(days[dateKey(now)]).toEqual([]);
  });

  it('-1은 0 아래로 내려가지 않고 미기록을 기록된 0으로 바꾸지 않는다', () => {
    expect(removeOne({}, now)).toEqual({});
    const zero: QuitDays = { [dateKey(now)]: [] };
    expect(removeOne(zero, now)).toEqual(zero);
    expect(canRemoveOne(zero, now)).toBe(false);
    expect(canRemoveOne({}, now)).toBe(false);
  });

  it('-1은 가장 최근 +1 시각만 지운다', () => {
    let days: QuitDays = {};
    days = addOne(days, new Date(2026, 11, 18, 9, 0));
    days = addOne(days, new Date(2026, 11, 18, 11, 0));
    days = addOne(days, new Date(2026, 11, 18, 14, 30));
    days = removeOne(days, now);
    expect(days[dateKey(now)]).toEqual([at(2026, 12, 18, 9), at(2026, 12, 18, 11)]);
  });

  it('자정이 지나면 어제는 확정되고 오늘만 수정된다', () => {
    let days: QuitDays = {};
    days = addOne(days, new Date(2026, 11, 18, 23, 59));
    const nextDay = new Date(2026, 11, 19, 0, 1);
    expect(todayCount(days, nextDay)).toBeNull();
    // 다음 날 -1을 눌러도 어제 기록은 그대로다
    expect(removeOne(days, nextDay)).toEqual(days);
    days = addOne(days, nextDay);
    expect(todayCount(days, nextDay)).toBe(1);
    expect(days['2026-12-18']).toHaveLength(1);
  });

  it('개수 상한이 없다', () => {
    let days: QuitDays = {};
    for (let i = 0; i < 60; i++) days = addOne(days, new Date(now.getTime() + i * 1000));
    expect(todayCount(days, now)).toBe(60);
  });
});

describe('간격 발자국', () => {
  const now = new Date(2026, 11, 18, 15, 0);

  it('마지막 개비로부터 지난 시간을 잰다. 기록 없으면 null', () => {
    expect(sinceLastMs({}, now)).toBeNull();
    expect(sinceLastMs({ [dateKey(now)]: [] }, now)).toBeNull();
    const days: QuitDays = { [dateKey(now)]: [at(2026, 12, 18, 13, 40)] };
    expect(sinceLastMs(days, now)).toBe(80 * 60_000);
    expect(formatElapsed(80 * 60_000)).toBe('1시간 20분');
  });

  it('formatElapsed 경계값', () => {
    expect(formatElapsed(30_000)).toBe('1분 미만');
    expect(formatElapsed(45 * 60_000)).toBe('45분');
    expect(formatElapsed(60 * 60_000)).toBe('1시간');
    expect(formatElapsed(125 * 60_000)).toBe('2시간 5분');
  });
});

describe('페이스 계산', () => {
  // 2026-12-18은 금요일. 지난 14일 안에 평일·주말이 섞인다.
  const now = new Date(2026, 11, 18, 15, 0);

  it('기록일 3일 미만이면 나타나지 않는다', () => {
    const days: QuitDays = Object.fromEntries([dayAgo(now, 1, [9, 12]), dayAgo(now, 2, [9])]);
    expect(computePace(days, now)).toEqual({ status: 'insufficient', recordedDays: 2 });
    // I: 공백기 패널 문구는 주인공 예고 "요즘의 나까지 기록 N일" (N=남은 기록일)
    expect(paceLine(1, computePace(days, now))).toBe('오늘 1개비 · 요즘의 나까지 기록 1일');
    expect(paceLine(null, computePace({}, now))).toBe('오늘 — · 요즘의 나까지 기록 3일');
  });

  it('같은 시각 누적의 중앙값이 기준이다. 미기록 제외, 기록된 0 포함', () => {
    // 평일 기록일(목/수/화): 15시까지 누적 5, 3, 0(기록된 0) → 중앙값 3
    const days: QuitDays = Object.fromEntries([
      dayAgo(now, 1, [8, 10, 12, 13, 14, 20]), // 누적 5 (20시는 아직 안 옴)
      dayAgo(now, 2, [9, 11, 14]),
      dayAgo(now, 3, []), // 기록된 0
      // ago 4~14 미기록 → 제외
    ]);
    const pace = computePace(days, now);
    expect(pace.status).toBe('ready');
    if (pace.status === 'ready') {
      expect(pace.baseline).toBe(3);
      expect(pace.sampleDays).toBe(3);
    }
  });

  it('짝수 표본이면 0.5 단위 중앙값이 나온다', () => {
    const days: QuitDays = Object.fromEntries([
      dayAgo(now, 1, [8, 10, 12, 14]), // 누적 4
      dayAgo(now, 2, [8, 10, 12, 13, 14]), // 누적 5
      dayAgo(now, 3, [8, 10, 12, 14]),
      dayAgo(now, 4, [8, 10, 12, 13, 14]),
    ]);
    const pace = computePace(days, now);
    expect(pace.status === 'ready' && pace.baseline).toBe(4.5);
    expect(paceLine(3, pace)).toBe('오늘 3개비 · 요즘 이쯤 5개비');
    expect(pacemakerBubble(3, 4.5)).toBe('요즘 이쯤 5개비였어요 · 오늘 3개비');
  });

  it('평일/주말 표본 수 가중 블렌딩: 하드 스위치 없이 섞인다', () => {
    // 오늘 금요일. 평일 기록 3일 누적 2, 주말 기록 4일 누적 10.
    // 블렌딩 기준 = (3*2 + 4*10) / 7 ≈ 6.57
    const days: QuitDays = Object.fromEntries([
      dayAgo(now, 1, [9, 12]), // 목
      dayAgo(now, 2, [9, 12]), // 수
      dayAgo(now, 3, [9, 12]), // 화
      dayAgo(now, 5, [7, 8, 9, 10, 11, 12, 13, 14, 14.5, 14.9]), // 일
      dayAgo(now, 6, [7, 8, 9, 10, 11, 12, 13, 14, 14.5, 14.9]), // 토
      dayAgo(now, 12, [7, 8, 9, 10, 11, 12, 13, 14, 14.5, 14.9]), // 일
      dayAgo(now, 13, [7, 8, 9, 10, 11, 12, 13, 14, 14.5, 14.9]), // 토
    ]);
    const pace = computePace(days, now);
    expect(pace.status === 'ready' && pace.baseline).toBeCloseTo(46 / 7);
    expect(pace.status === 'ready' && pace.sampleDays).toBe(7);
    expect(pace.status === 'ready' && pace.sameKindDays).toBe(3);
    expect(pace.status === 'ready' && pace.otherKindDays).toBe(4);
  });

  it('같은 종류가 적어도 블렌딩으로 전체 기록일을 쓴다', () => {
    // 토요일 아침: 주말 기록은 2일뿐이라 평일 기록까지 함께 쓴다
    const saturday = new Date(2026, 11, 19, 15, 0);
    const days: QuitDays = Object.fromEntries([
      dayAgo(saturday, 6, [9, 12]), // 일
      dayAgo(saturday, 7, [9, 12]), // 토
      dayAgo(saturday, 1, [9, 12, 14]), // 금
      dayAgo(saturday, 2, [9, 12, 14]), // 목
    ]);
    const pace = computePace(days, saturday);
    expect(pace.status === 'ready' && pace.sampleDays).toBe(4);
    expect(pace.status === 'ready' && pace.baseline).toBe(2.5);
  });

  it('오늘 기록은 기준에 들어가지 않는다(다음 날부터 반영)', () => {
    const days: QuitDays = Object.fromEntries([
      dayAgo(now, 1, [9, 12]),
      dayAgo(now, 2, [9, 12]),
      dayAgo(now, 0, [8, 9, 10, 11, 12, 13, 14]),
    ]);
    expect(computePace(days, now).status).toBe('insufficient');
  });

  it('기준 0이면 졸고, 7일 이어지면 퇴장한다', () => {
    // 지난 20일 전부 기록된 0 → 기준 0 상태가 오래 이어짐
    const zeros: QuitDays = {};
    for (let ago = 1; ago <= 20; ago++) zeros[addDaysKey(dateKey(now), -ago)] = [];
    const pace = computePace(zeros, now);
    expect(pace.status === 'ready' && pace.baseline).toBe(0);
    expect(pace.status === 'ready' && pace.dozing).toBe(true);
    expect(pace.status === 'ready' && pace.retired).toBe(true);

    // 기록된 0이 3일뿐이면 아직 퇴장하지 않는다
    const few: QuitDays = Object.fromEntries([dayAgo(now, 1, []), dayAgo(now, 2, []), dayAgo(now, 3, [])]);
    const pace2 = computePace(few, now);
    expect(pace2.status === 'ready' && pace2.dozing).toBe(true);
    expect(pace2.status === 'ready' && pace2.retired).toBe(false);
  });

  it('같은 시각 기준이 0이면 아침이어도 옆에 앉아 졸고, 7일 전에는 퇴장하지 않는다', () => {
    const morning = new Date(2026, 11, 18, 7, 0);
    const days: QuitDays = Object.fromEntries([
      dayAgo(morning, 1, [9, 12, 18]),
      dayAgo(morning, 2, [9, 12, 18]),
      dayAgo(morning, 3, [9, 12, 18]),
    ]);
    const pace = computePace(days, morning);
    expect(pace.status === 'ready' && pace.baseline).toBe(0);
    // §2.4 통일 판정: 기준 중앙값(같은 시각) 0 = 졸기
    expect(pace.status === 'ready' && pace.dozing).toBe(true);
    expect(pace.status === 'ready' && pace.retired).toBe(false);
  });
});

describe('앞뒤 거리 매핑', () => {
  it('1개비 차이 = 너비 1, 0.5 = 반 너비, 상한 4', () => {
    expect(paceOffsetUnits(5, 3)).toBe(2);
    expect(paceOffsetUnits(4.5, 4)).toBe(0.5);
    expect(paceOffsetUnits(12, 1)).toBe(4);
    expect(paceOffsetUnits(5, null)).toBe(4); // 미기록은 0으로 본다(상한 적용)
  });

  it('동률·내가 빠르면 앞에 서지 않고 옆에 앉는다(앞 거리 0, 옆 거리 1)', () => {
    expect(paceOffsetUnits(3, 3)).toBe(0);
    expect(paceOffsetUnits(3, 7)).toBe(0);
    expect(paceOffsetUnits(0, 0)).toBe(0);
    expect(pacePlacement(3, 3)).toEqual({ aheadUnits: 0, sideUnits: 1 });
    expect(pacePlacement(3, 7)).toEqual({ aheadUnits: 0, sideUnits: 1 });
  });

  it('앞 거리는 차이 단조 증가, +0.5에서도 중심 거리 1너비로 겹치지 않는다', () => {
    const diffs = [-2, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4, 5, 8];
    const placements = diffs.map((d) => pacePlacement(5 + d, 5));
    for (let i = 1; i < placements.length; i++) {
      expect(placements[i].aheadUnits).toBeGreaterThanOrEqual(placements[i - 1].aheadUnits);
      expect(placements[i].sideUnits).toBeLessThanOrEqual(placements[i - 1].sideUnits);
    }
    const half = pacePlacement(4.5, 4);
    expect(half.aheadUnits).toBe(0.5);
    expect(Math.hypot(half.aheadUnits, half.sideUnits)).toBeCloseTo(1);
    expect(pacePlacement(9, 5)).toEqual({ aheadUnits: 4, sideUnits: 0 });
    expect(pacePlacement(13, 5).aheadUnits).toBe(4); // 상한
  });
});

describe('기록 탭 집계', () => {
  const now = new Date(2026, 11, 18, 15, 0);

  it('막대는 미기록(null)과 기록된 0을 구분한다', () => {
    const days: QuitDays = Object.fromEntries([dayAgo(now, 1, []), dayAgo(now, 2, [9, 12])]);
    const bars = recentDays(days, now, 7);
    expect(bars).toHaveLength(7);
    expect(bars[6].count).toBeNull(); // 오늘 미기록
    expect(bars[5].count).toBe(0);
    expect(bars[4].count).toBe(2);
  });

  it('평소 평균은 기록된 날만, 진행 중인 오늘은 뺀다', () => {
    const days: QuitDays = Object.fromEntries([
      dayAgo(now, 1, [8, 10, 12, 14, 16, 18]), // 6
      dayAgo(now, 2, []), // 0
      dayAgo(now, 0, [9]), // 오늘 1 — 평균에서 제외
    ]);
    expect(recordedAverage(days, now)).toBe(3);
    expect(recordedAverage({}, now)).toBeNull();
    expect(recordedAverage({ [dateKey(now)]: [at(2026, 12, 18, 9)] }, now)).toBe(1);
    // 기간 상한 없음: 40일 전 기록도 평균에 들어간다
    const old: QuitDays = Object.fromEntries([
      dayAgo(now, 40, [8, 10, 12, 14, 16, 18, 20, 21]), // 8
      dayAgo(now, 1, [8, 10, 12, 14]), // 4
    ]);
    expect(recordedAverage(old, now)).toBe(6);
  });

  it('연타 방지 게이트: 0.8초 안 재입력은 막히고 지나면 열린다', () => {
    let last = 0;
    const presses = [1000, 1100, 1500, 1799, 1800, 1900, 2600];
    const accepted: number[] = [];
    for (const t of presses) {
      if (pressGate(last, t)) {
        accepted.push(t);
        last = t;
      }
    }
    expect(accepted).toEqual([1000, 1800, 2600]);
  });
});

describe('seed 장면은 심사 시각 상대 생성', () => {
  it.each([
    ['아침', new Date(2026, 11, 18, 8, 30)],
    ['점심', new Date(2026, 11, 18, 12, 45)],
    ['밤', new Date(2026, 11, 18, 22, 10)],
    ['자정 직후', new Date(2026, 11, 18, 0, 20)],
    ['주말', new Date(2026, 11, 19, 15, 0)],
  ])('%s에 열어도 요즘 이쯤 5 · 오늘 3 장면이 성립한다', (_label, now) => {
    const days = seedDays(now);
    expect(todayCount(days, now)).toBe(3);
    const pace = computePace(days, now);
    expect(pace.status).toBe('ready');
    if (pace.status === 'ready') {
      expect(Math.round(pace.baseline)).toBe(5);
      expect(pace.retired).toBe(false);
    }
    expect(paceLine(3, pace)).toBe('오늘 3개비 · 요즘 이쯤 5개비');
    // seed 시각은 각 날짜 안에 머문다
    for (const [key, times] of Object.entries(days)) {
      for (const t of times) expect(dateKey(new Date(t))).toBe(key);
    }
  });
});

describe('채도 낮추기', () => {
  it('회색 쪽으로 섞이고 깨진 값은 그대로 둔다', () => {
    expect(desaturateColor('#ff0000', 1)).toBe('#4c4c4c');
    expect(desaturateColor('#808080')).toBe('#808080');
    expect(desaturateColor('red')).toBe('red');
  });
});
