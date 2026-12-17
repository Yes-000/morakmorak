import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CELL,
  foldEvening,
  grantStitchIfFirstReturn,
  initialState,
  receiveMorning,
  recordPlus,
  recordPostponed,
  recordUncounted,
} from './model';

const D1 = '2026-12-17';
const D2 = '2026-12-18';

describe('한 땀 규칙', () => {
  it('하루 첫 돌아옴에만 지급하고, 두 번째는 지급하지 않는다', () => {
    const first = grantStitchIfFirstReturn(initialState(), D1);
    expect(first.granted).toBe(true);
    expect(first.state.totalStitches).toBe(1);
    const second = grantStitchIfFirstReturn(first.state, D1);
    expect(second.granted).toBe(false);
    expect(second.state.totalStitches).toBe(1);
  });

  it('피워도(+1) 한 땀은 회수되지 않는다', () => {
    const granted = grantStitchIfFirstReturn(initialState(), D1).state;
    const smoked = recordPlus(granted, D1);
    expect(smoked.totalStitches).toBe(1);
    expect(smoked.days[D1].stitchGranted).toBe(true);
  });

  it('저녁 접기가 오늘 첫 돌아옴이면 지급하고, 이미 받았으면 추가하지 않는다', () => {
    const folded = foldEvening(initialState(), D1, DEFAULT_CELL, null);
    expect(folded.granted).toBe(true);
    const grantedFirst = grantStitchIfFirstReturn(initialState(), D1).state;
    const foldedAfter = foldEvening(grantedFirst, D1, DEFAULT_CELL, null);
    expect(foldedAfter.granted).toBe(false);
    expect(foldedAfter.state.totalStitches).toBe(1);
  });
});

describe('기록 규칙', () => {
  it('기록 없음(null)과 0개비를 구분한다', () => {
    const s = recordPostponed(initialState(), D1);
    expect(s.days[D1].count).toBeNull();
    expect(s.days[D1].postponed).toBe(1);
  });

  it('+1은 개수만 올리고 미룬 횟수·한 땀에 영향을 주지 않는다', () => {
    let s = recordPostponed(initialState(), D1);
    s = recordPlus(s, D1);
    s = recordPlus(s, D1);
    expect(s.days[D1].count).toBe(2);
    expect(s.days[D1].postponed).toBe(1);
    expect(s.totalStitches).toBe(0);
  });

  it('세지 않을래는 쉼표로만 남고 개수에 들어가지 않는다', () => {
    const s = recordUncounted(initialState(), D1);
    expect(s.days[D1].uncounted).toBe(1);
    expect(s.days[D1].count).toBeNull();
  });
});

describe('저녁 맡기기 / 아침 받기', () => {
  it('맡긴 한 줄과 내일 한 칸이 다음 날 아침에 도착한다', () => {
    const tomorrow = { trigger: '퇴근 후 한 개비', action: '샤워 먼저 하고 3분 앉아 있기' };
    const folded = foldEvening(initialState(), D1, tomorrow, '오늘도 한 칸이면 돼요.').state;
    const morning = receiveMorning(folded, D2);
    expect(morning.entrustedLine).toBe('오늘도 한 칸이면 돼요.');
    expect(morning.cell).toEqual(tomorrow);
    expect(morning.pendingLine).toBeNull();
  });

  it('한 줄을 건너뛰면 어제 문장이 이월되어 빈손인 아침이 없다', () => {
    const base = { ...initialState(), entrustedLine: '흔들리면 3분만 앉아 있어요.' };
    const folded = foldEvening(base, D1, DEFAULT_CELL, null).state;
    expect(folded.pendingLine).toBe('흔들리면 3분만 앉아 있어요.');
  });

  it('같은 날에는 아침 받기가 일어나지 않는다', () => {
    const folded = foldEvening(initialState(), D1, DEFAULT_CELL, '오늘도 한 칸이면 돼요.').state;
    expect(receiveMorning(folded, D1)).toBe(folded);
  });
});
