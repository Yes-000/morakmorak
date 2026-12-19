import { describe, expect, it } from 'vitest';
import {
  addDays,
  computePace,
  demoClock,
  demoSeedState,
  initialState,
  pacePlacement,
  paceLine,
  pacemakerBubble,
  type AppState,
} from './model';

/** 날짜별 +1 시각(시 단위)으로 상태를 만든다. 빈 배열 = 기록된 0. */
function stateWithDays(entries: Record<string, number[]>): AppState {
  const s = initialState();
  for (const [date, hours] of Object.entries(entries)) {
    const [y, m, d] = date.split('-').map(Number);
    s.days[date] = {
      date,
      times: hours.map((h) => new Date(y, m - 1, d, Math.floor(h), Math.round((h % 1) * 60)).getTime()),
      updatedAt: 0,
    };
  }
  return s;
}

const FRI_15 = new Date('2026-12-18T15:00:00'); // 금요일 15시

describe('페이스 계산 (QUIT_PLAN §2.2)', () => {
  it('기록일 3일 미만이면 페이스메이커는 나타나지 않는다', () => {
    const s = stateWithDays({
      '2026-12-16': [9, 12, 14],
      '2026-12-17': [9, 12, 14],
      '2026-12-18': [9, 12],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.status).toBe('insufficient');
    expect(pace.baseline).toBeNull();
    expect(pace.recordedDays).toBe(2); // 오늘은 세지 않는다
    // 공백기 문구: 남은 기록일 수로 주인공을 예고한다 (PLAN_MAIN_FEEL I).
    expect(paceLine(s, FRI_15)).toBe('요즘의 나까지 기록 1일');
  });

  it('공백기 문구는 기록일이 없을수록 남은 일수가 크다', () => {
    expect(paceLine(stateWithDays({}), FRI_15)).toBe('요즘의 나까지 기록 3일');
    expect(
      paceLine(stateWithDays({ '2026-12-17': [9] }), FRI_15),
    ).toBe('요즘의 나까지 기록 2일');
  });

  it('기준은 최근 14일 기록일의 같은 시각 누적 중앙값이다', () => {
    // 15시까지 누적: 12-14(월) 3, 12-15(화) 5, 12-16(수) 4, 12-17(목) 6
    // 평일 4일 → 중앙값 (4+5)/2 = 4.5. 15시 이후 기록은 세지 않는다.
    const s = stateWithDays({
      '2026-12-14': [9, 11, 13, 18, 20],
      '2026-12-15': [8, 9, 11, 12, 14, 19],
      '2026-12-16': [9, 10, 12, 14, 21],
      '2026-12-17': [8, 9, 10, 11, 13, 14, 20],
      '2026-12-18': [9, 12, 14],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.status).toBe('active');
    expect(pace.baseline).toBe(4.5);
    expect(pace.todayCount).toBe(3);
    expect(pace.gapWidths).toBe(1.5); // 0.5 단위 반 너비
    // 말풍선·페이스 줄은 거짓 정밀도 없이 범위로 말한다(사분위+최소 폭).
    expect(pace.range).toEqual({ low: 3, high: 6 });
    expect(paceLine(s, FRI_15)).toBe('오늘 3개비 · 요즘 이쯤 3~6개비');
    expect(pacemakerBubble(s, FRI_15)).toBe('요즘 이쯤 3~6개비였어요 · 오늘 3개비');
  });

  it('미기록일은 제외하고 기록된 0은 포함한다', () => {
    const s = stateWithDays({
      // 12-14, 12-15 미기록(항목 없음)
      '2026-12-16': [], // 기록된 0
      '2026-12-17': [9, 12],
      '2026-12-18': [9],
      // 평일 기록일이 2일뿐이라 아직 미등장 — 미기록을 0으로 채웠다면 등장했을 것
    });
    expect(computePace(s, FRI_15).status).toBe('insufficient');
    const s2 = stateWithDays({
      '2026-12-15': [],
      '2026-12-16': [],
      '2026-12-17': [9, 12, 13, 14],
      '2026-12-18': [9],
    });
    const pace = computePace(s2, FRI_15);
    expect(pace.status).toBe('active');
    expect(pace.baseline).toBe(0); // 누적 [0,0,4] 중앙값 0
    expect(pace.gapWidths).toBe(0); // 내가 앞서면 나란히
  });

  it('평일/주말 하드 스위치 없이 표본 수 가중 블렌딩한다', () => {
    // 토요일 12-19 15시. 주말 기록일 3일 누적 2,2,2 / 평일 5일 누적 8씩.
    // alpha = 3/(3+1) = 0.75 → 기준 0.75*2 + 0.25*8 = 3.5.
    // 하드 스위치였다면 2였고, 전체 중앙값이었다면 8이었을 값이다.
    const s = stateWithDays({
      '2026-12-06': [10, 13, 20],
      '2026-12-12': [10, 13, 20],
      '2026-12-13': [10, 13, 20],
      '2026-12-14': [8, 9, 10, 11, 12, 13, 14, 14.5],
      '2026-12-15': [8, 9, 10, 11, 12, 13, 14, 14.5],
      '2026-12-16': [8, 9, 10, 11, 12, 13, 14, 14.5],
      '2026-12-17': [8, 9, 10, 11, 12, 13, 14, 14.5],
      '2026-12-18': [8, 9, 10, 11, 12, 13, 14, 14.5],
      '2026-12-19': [11],
    });
    const pace = computePace(s, new Date('2026-12-19T15:00:00'));
    expect(pace.baseline).toBe(3.5);
    expect(pace.usedDays).toBe(8);
    expect(pace.gapWidths).toBe(2.5);
  });

  it('같은 종류가 적으면 블렌딩 비중이 그만큼 작다', () => {
    // 금요일: 평일 2일 누적 6,6 / 주말 2일 누적 2,2.
    // alpha = 2/3 → 기준 (2/3)*6 + (1/3)*2 = 4.67
    const s = stateWithDays({
      '2026-12-12': [10, 13],
      '2026-12-13': [10, 13],
      '2026-12-16': [8, 9, 10, 11, 12, 14],
      '2026-12-17': [8, 9, 10, 11, 12, 14],
      '2026-12-18': [9, 12, 14],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.baseline).toBeCloseTo(14 / 3);
    expect(pace.usedDays).toBe(4);
  });

  it('동률/내가 빠르면 나란히(간격 0), 차이가 커도 간격 상한은 4너비', () => {
    const base = {
      '2026-12-15': [8, 9, 10, 11, 12, 13, 14],
      '2026-12-16': [8, 9, 10, 11, 12, 13, 14],
      '2026-12-17': [8, 9, 10, 11, 12, 13, 14],
    };
    const tied = stateWithDays({ ...base, '2026-12-18': [8, 9, 10, 11, 12, 13, 14] });
    expect(computePace(tied, FRI_15).gapWidths).toBe(0);
    const faster = stateWithDays({
      ...base,
      '2026-12-18': [8, 9, 10, 11, 12, 13, 14, 14.5],
    });
    expect(computePace(faster, FRI_15).gapWidths).toBe(0);
    const behind = stateWithDays({ ...base, '2026-12-18': [] });
    // 기준 7, 오늘 0 → 차이 7이지만 간격은 4너비 상한
    expect(computePace(behind, FRI_15).gapWidths).toBe(4);
  });

  it('14일이 지난 기록은 기준에서 빠진다', () => {
    const s = stateWithDays({
      '2026-12-03': [9, 12, 14], // 15일 전
      '2026-12-04': [9, 12, 14], // 14일 전 — 포함
      '2026-12-16': [9, 12, 14],
      '2026-12-17': [9, 12, 14],
      '2026-12-18': [9],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.recordedDays).toBe(3);
    expect(pace.baseline).toBe(3);
  });

  it('자정이 지나면 기준이 다시 계산되고 오늘은 0 근처에서 시작한다', () => {
    const s = stateWithDays({
      '2026-12-15': [9, 12, 14, 18],
      '2026-12-16': [9, 12, 14, 18],
      '2026-12-17': [9, 12, 14, 18],
      '2026-12-18': [9, 12, 14, 18, 21],
    });
    const night = computePace(s, new Date('2026-12-18T22:00:00'));
    expect(night.todayCount).toBe(5);
    const afterMidnight = computePace(s, new Date('2026-12-19T00:05:00'));
    expect(afterMidnight.todayCount).toBe(0); // 미기록 = 0으로 본다
    expect(afterMidnight.baseline).toBe(0); // 같은 시각(00:05) 누적 중앙값
    expect(afterMidnight.gapWidths).toBe(0); // 옆에 붙은 위치에서 시작
  });

  it('기준 0이 7일 이어지면 조용히 퇴장한다', () => {
    const entries: Record<string, number[]> = {};
    // 12-01부터 12-17까지 매일 기록된 0, 오늘 12-18도 0
    for (let i = 0; i <= 17; i++) entries[addDays('2026-12-01', i)] = [];
    const s = stateWithDays(entries);
    const pace = computePace(s, FRI_15);
    expect(pace.status).toBe('retired');
    expect(pace.baseline).toBeNull();
  });

  it('기준 0이어도 7일이 안 됐으면 옆에 앉아 있는다(퇴장 아님)', () => {
    const s = stateWithDays({
      '2026-12-14': [9, 12],
      '2026-12-15': [],
      '2026-12-16': [],
      '2026-12-17': [],
      '2026-12-18': [],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.status).toBe('active');
    expect(pace.baseline).toBe(0);
  });

  it('시각을 모르는 구버전 개수(legacyCount) 날은 페이스에서 제외한다', () => {
    const s = stateWithDays({
      '2026-12-16': [9, 12, 14],
      '2026-12-17': [9, 12, 14],
      '2026-12-18': [9],
    });
    s.days['2026-12-15'] = { date: '2026-12-15', times: [], legacyCount: 7, updatedAt: 0 };
    // 쓸 수 있는 기록일이 2일뿐이라 미등장
    expect(computePace(s, FRI_15).status).toBe('insufficient');
  });
});

describe('심사 데모 seed (데모 시계 15:00 고정)', () => {
  it.each([
    '2026-12-18T00:10:00',
    '2026-12-18T07:30:00',
    '2026-12-18T12:00:00',
    '2026-12-18T18:45:00',
    '2026-12-18T23:50:00',
    '2026-12-19T09:00:00', // 토요일 아침
    '2026-12-20T21:00:00', // 일요일 밤
  ])('%s에 열어도 데모 시계 15:00 장면이 성립한다', (iso) => {
    const openedAt = new Date(iso);
    const s = demoSeedState(openedAt);
    const now = demoClock(openedAt);
    expect(now.getHours()).toBe(15);
    const pace = computePace(s, now);
    expect(s.settings.mode).toBe('reduce');
    expect(pace.status).toBe('active');
    expect(pace.baseline).toBe(5);
    expect(pace.range).toEqual({ low: 4, high: 6 });
    expect(pace.todayCount).toBe(3);
    expect(pace.gapWidths).toBe(2);
    expect(pace.posture).toBe('ahead');
    expect(paceLine(s, now)).toBe('오늘 3개비 · 요즘 이쯤 4~6개비');
    expect(pacemakerBubble(s, now)).toBe('요즘 이쯤 4~6개비였어요 · 오늘 3개비');
  });
});

describe('거리 매핑 단조성·졸기 판정 (3플랫폼 통일)', () => {
  it('동률·앞섬은 옆(side 1, 앞 0), 차이>0일 때만 앞으로 간다', () => {
    expect(pacePlacement(3, 3)).toEqual({ aheadWidths: 0, sideWidths: 1 });
    expect(pacePlacement(3, 7)).toEqual({ aheadWidths: 0, sideWidths: 1 });
    expect(pacePlacement(0, 0)).toEqual({ aheadWidths: 0, sideWidths: 1 });
    expect(pacePlacement(5, null).aheadWidths).toBe(4); // 미기록은 0, 상한 4
  });

  it('앞 거리는 차이 단조 증가하고 +0.5에서도 중심 거리 1너비로 겹치지 않는다', () => {
    const diffs = [-2, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4, 5, 8];
    const placements = diffs.map((d) => pacePlacement(5 + d, 5));
    for (let i = 1; i < placements.length; i++) {
      expect(placements[i].aheadWidths).toBeGreaterThanOrEqual(placements[i - 1].aheadWidths);
      expect(placements[i].sideWidths).toBeLessThanOrEqual(placements[i - 1].sideWidths);
    }
    const half = pacePlacement(4.5, 4);
    expect(half.aheadWidths).toBe(0.5);
    expect(Math.hypot(half.aheadWidths, half.sideWidths)).toBeCloseTo(1);
    expect(pacePlacement(9, 5)).toEqual({ aheadWidths: 4, sideWidths: 0 });
  });

  it('기준 0이면 졸고(dozing), 7일 이어지기 전에는 퇴장하지 않는다', () => {
    const s = stateWithDays({
      '2026-12-15': [],
      '2026-12-16': [],
      '2026-12-17': [],
      '2026-12-18': [],
    });
    const pace = computePace(s, FRI_15);
    expect(pace.status).toBe('active');
    expect(pace.baseline).toBe(0);
    expect(pace.dozing).toBe(true);
    expect(pace.placement).toEqual({ aheadWidths: 0, sideWidths: 1 });
  });

  it('기준이 양수면 졸지 않는다', () => {
    const s = stateWithDays({
      '2026-12-15': [9, 12, 14],
      '2026-12-16': [9, 12, 14],
      '2026-12-17': [9, 12, 14],
      '2026-12-18': [9],
    });
    expect(computePace(s, FRI_15).dozing).toBe(false);
  });
});
