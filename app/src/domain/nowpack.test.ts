// 지금 패키지(PLAN_ADDITIONS_2026-12-18) 도메인 테스트:
// 그림자 발자국, 블렌딩 연속성, 범위, 앉기 히스테리시스, 기록 3일 전 미등장,
// 손님 카드 인코딩/만료/길이 제한, 친밀감 수치 비노출, 심사 재생.
import { describe, expect, it } from 'vitest';
import {
  blendBaseline,
  computePace,
  demoReplayFrame,
  demoSeedState,
  decodePayload,
  encodePayload,
  initialState,
  pacePosture,
  paceRange,
  shadowFootprintAt,
  shadowIntervalMs,
  type AppState,
} from './model';
import {
  GUEST_CARD_PREFIX,
  acceptGuestCard,
  escapeHtml,
  guestArrivalLabel,
  guestStayExpired,
  makeGuestCardCode,
  parseGuestCard,
} from './guest';
import {
  SIGNATURE_BY_VARIANT,
  greetingLine,
  initialAffinity,
  recordAffinity,
  residentFetchesBall,
  residentLine,
  routinePose,
  seasonOf,
  sitBesideChance,
} from './stageLife';
import { snapshotTexts } from '../ui/snapshot';

function stateWithDays(entries: Record<string, number[]>): AppState {
  const s = initialState();
  for (const [date, hours] of Object.entries(entries)) {
    const [y, m, d] = date.split('-').map(Number);
    s.days[date] = {
      date,
      times: hours.map(
        (h) => new Date(y, m - 1, d, Math.floor(h), Math.round((h % 1) * 60)).getTime(),
      ),
      updatedAt: 0,
    };
  }
  return s;
}

const FRI_15 = new Date('2026-12-18T15:00:00');
const H = 3_600_000;

describe('그림자 발자국 (요즘 간격)', () => {
  it('최근 14일 기록일의 일별 중앙 간격들의 중앙값이다', () => {
    const s = stateWithDays({
      // 일별 중앙 간격: 2h, 3h, 2h → 중앙값 2h
      '2026-12-15': [9, 11, 13],
      '2026-12-16': [9, 12, 15, 18],
      '2026-12-17': [10, 12, 16], // 간격 2h,4h → 중앙 3h... 아래 기대값 재계산
      '2026-12-18': [9, 12],
    });
    // 일별 중앙: [2h, 3h, 3h] → 중앙값 3h
    expect(shadowIntervalMs(s, FRI_15)).toBe(3 * H);
    expect(shadowFootprintAt(s, FRI_15)).toBe(
      new Date('2026-12-18T12:00:00').getTime() + 3 * H,
    );
  });

  it('하루 안 간격만 센다 (자정을 넘는 간격 제외)', () => {
    const s = stateWithDays({
      '2026-12-15': [23],
      '2026-12-16': [1, 3], // 간격 2h (전날 23시→1시는 세지 않음)
      '2026-12-17': [9, 11],
      '2026-12-18': [9, 10],
    });
    // 일별 중앙: 12-16 2h, 12-17 2h → 2h
    expect(shadowIntervalMs(s, FRI_15)).toBe(2 * H);
  });

  it('기록일 3일 미만이면 오늘 간격 2개부터 임시 표시한다', () => {
    const one = stateWithDays({
      '2026-12-17': [9, 15],
      '2026-12-18': [9, 11], // 오늘 간격 1개 → 표시 없음
    });
    expect(shadowIntervalMs(one, FRI_15)).toBeNull();
    const two = stateWithDays({
      '2026-12-17': [9, 15],
      '2026-12-18': [8, 10, 13], // 오늘 간격 2h,3h → 중앙 2.5h
    });
    expect(shadowIntervalMs(two, FRI_15)).toBe(2.5 * H);
  });

  it('오늘 기록이 없으면 그림자도 없다', () => {
    const s = stateWithDays({
      '2026-12-15': [9, 11],
      '2026-12-16': [9, 11],
      '2026-12-17': [9, 11],
    });
    expect(shadowFootprintAt(s, FRI_15)).toBeNull();
  });
});

describe('기준 블렌딩·범위', () => {
  it('같은 종류 표본이 늘수록 그쪽 비중이 연속으로 커진다 (점프 없음)', () => {
    const other = [8, 8, 8, 8, 8];
    const values = [1, 2, 3, 4, 5, 9].map((n) =>
      blendBaseline(Array(n).fill(2), other),
    );
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeLessThan(values[i - 1]); // 2에 단조 접근
      expect(values[i - 1] - values[i]).toBeLessThan(1.6); // 한 번에 점프하지 않음
    }
    expect(blendBaseline([], other)).toBe(8);
    expect(blendBaseline([2, 2], [])).toBe(2);
  });

  it('범위는 사분위 기반이고 최소 폭(기준 ±1)을 보장한다', () => {
    expect(paceRange(5, [5, 5, 5, 5])).toEqual({ low: 4, high: 6 });
    expect(paceRange(0, [0, 0, 0])).toEqual({ low: 0, high: 1 });
    const wide = paceRange(5, [2, 4, 5, 7, 9]);
    expect(wide.low).toBeLessThanOrEqual(4);
    expect(wide.high).toBeGreaterThanOrEqual(7);
    expect(wide.high - wide.low).toBeGreaterThanOrEqual(2);
  });
});

describe('앉은 요즘의 나 (자세·히스테리시스)', () => {
  it('앞섬이면 앉고, 동률이면 나란히, 뒤면 앞서 걷는다', () => {
    expect(pacePosture(-1)).toBe('sit'); // 오늘-기준 = +1 (앞섬)
    expect(pacePosture(-2.5)).toBe('sit');
    expect(pacePosture(0)).toBe('beside');
    expect(pacePosture(0.5)).toBe('beside');
    expect(pacePosture(1)).toBe('ahead');
    expect(pacePosture(3)).toBe('ahead');
  });

  it('경계 0.25 히스테리시스로 깜빡임을 막는다', () => {
    // 앉은 상태에서는 -0.75를 넘기 전까지 앉아 있는다.
    expect(pacePosture(-0.8, 'sit')).toBe('sit');
    expect(pacePosture(-0.7, 'sit')).toBe('beside');
    expect(pacePosture(-0.8, 'beside')).toBe('beside');
    // 앞서 걷는 상태에서는 0.75 아래로 내려가야 나란히가 된다.
    expect(pacePosture(0.8, 'ahead')).toBe('ahead');
    expect(pacePosture(0.7, 'ahead')).toBe('beside');
    expect(pacePosture(0.8, 'beside')).toBe('beside');
  });

  it('computePace가 자세를 돌려준다 (앞선 날 앉기)', () => {
    const s = stateWithDays({
      '2026-12-15': [9, 12, 14],
      '2026-12-16': [9, 12, 14],
      '2026-12-17': [9, 12, 14],
      '2026-12-18': [8, 9, 10, 11, 12], // 기준 3, 오늘 5 → 앞섬
    });
    const pace = computePace(s, FRI_15);
    expect(pace.posture).toBe('sit');
    expect(pace.gapWidths).toBe(0); // 뒤로 물러나지 않는다
  });
});

describe('기록 3일 전 요즘의 나 미등장', () => {
  it('기록일 0~2일이면 insufficient·기준 없음이라 무대에 오르지 않는다', () => {
    const none = computePace(initialState(), FRI_15);
    expect(none.status).toBe('insufficient');
    expect(none.baseline).toBeNull();
    expect(none.recordedDays).toBe(0);
    expect('outline' in none).toBe(false);
    const one = computePace(
      stateWithDays({ '2026-12-17': [9, 12], '2026-12-18': [9] }),
      FRI_15,
    );
    expect(one.status).toBe('insufficient');
    expect(one.baseline).toBeNull();
    expect(one.recordedDays).toBe(1);
    const three = computePace(
      stateWithDays({
        '2026-12-15': [9],
        '2026-12-16': [9],
        '2026-12-17': [9],
        '2026-12-18': [9],
      }),
      FRI_15,
    );
    expect(three.status).toBe('active'); // 3일 쌓이면 등장
    expect(three.baseline).not.toBeNull();
  });
});

describe('손님 캐릭터 카드', () => {
  const input = {
    variant: 'sprout' as const,
    color: '#96d09b',
    name: '은상',
    message: '옆자리 다녀가요',
  };

  it('MORAK-GUEST. 접두사로 인코딩되고 왕복한다', () => {
    const code = makeGuestCardCode(input);
    expect(code).toMatch(/^MORAK-GUEST\./);
    const card = parseGuestCard(code!);
    expect(card).toEqual(input);
    // URL 해시 형태도 읽는다
    expect(parseGuestCard(`#guest=${encodeURIComponent(code!)}`)).toEqual(card);
  });

  it('새 캐릭터 종류 카드도 왕복하고 구 카드도 그대로 읽힌다', () => {
    for (const variant of ['bun', 'pudding', 'potato', 'chestnut'] as const) {
      const code = makeGuestCardCode({ ...input, variant });
      expect(parseGuestCard(code!)?.variant).toBe(variant);
    }
    expect(parseGuestCard(makeGuestCardCode(input)!)?.variant).toBe('sprout');
  });

  it('개수·시각·활동 정보가 카드에 들어가지 않는다', () => {
    const code = makeGuestCardCode(input)!;
    const payload = decodePayload<Record<string, unknown>>(
      code.slice(GUEST_CARD_PREFIX.length),
    )!;
    expect(Object.keys(payload).sort()).toEqual(
      ['color', 'kind', 'message', 'name', 'v', 'variant'].sort(),
    );
    // 여분 필드(개수 등)가 실린 카드는 거부한다
    const dirty =
      GUEST_CARD_PREFIX +
      encodePayload({ v: 1, kind: 'guest', ...input, count: 7 });
    expect(parseGuestCard(dirty)).toBeNull();
  });

  it('안드로이드·데스크톱 별칭 형식(line)도 읽는다', () => {
    const alias =
      GUEST_CARD_PREFIX +
      encodePayload({ v: 1, variant: 'cloud', color: '#afd0ee', name: '은상', line: '옆자리 비워 뒀어요' });
    expect(parseGuestCard(alias)).toEqual({
      variant: 'cloud', color: '#afd0ee', name: '은상', message: '옆자리 비워 뒀어요',
    });
  });

  it('이름·한마디 길이 제한과 규격 검증', () => {
    const long = makeGuestCardCode({
      ...input,
      name: '가'.repeat(30),
      message: '나'.repeat(80),
    });
    const card = parseGuestCard(long!);
    expect([...card!.name]).toHaveLength(12);
    expect([...card!.message]).toHaveLength(40);
    expect(makeGuestCardCode({ ...input, color: 'red' })).toBeNull();
    expect(parseGuestCard('MORAK-GUEST.!!!')).toBeNull();
    expect(parseGuestCard('그냥 문자열')).toBeNull();
  });

  it('받은 뒤 24시간 머물고, 이름표에 도착 날짜가 붙는다', () => {
    const card = parseGuestCard(makeGuestCardCode(input)!)!;
    const receivedAt = new Date('2026-12-18T10:00:00').getTime();
    const stay = acceptGuestCard(card, receivedAt);
    expect(guestArrivalLabel(stay)).toBe('12월 18일에 온 손님');
    expect(guestStayExpired(stay, receivedAt + 23 * H)).toBe(false);
    expect(guestStayExpired(stay, receivedAt + 24 * H)).toBe(true);
  });

  it('HTML 이스케이프', () => {
    expect(escapeHtml('<img src=x onerror="a">')).toBe(
      '&lt;img src=x onerror=&quot;a&quot;&gt;',
    );
  });
});

describe('숨은 친밀감 (수치 비노출)', () => {
  it('자주 던지면 공을 먼저 주워 오고, 인사말이 달라진다', () => {
    let a = initialAffinity('2026-12-01');
    expect(residentFetchesBall(a)).toBe(false);
    for (let i = 0; i < 5; i++) a = recordAffinity(a, 'ball');
    expect(residentFetchesBall(a)).toBe(true);
    const before = greetingLine(initialAffinity('2026-12-01'));
    let g = initialAffinity('2026-12-01');
    for (let i = 0; i < 4; i++) g = recordAffinity(g, 'greet');
    expect(greetingLine(g)).not.toBe(before);
    // 인사말·한마디에 숫자가 노출되지 않는다
    expect(greetingLine(g)).not.toMatch(/\d/);
  });

  it('오래 함께하면 옆 앉기 확률이 늘고 상한이 있으며, 부재로 줄지 않는다', () => {
    const a = initialAffinity('2026-12-01');
    const early = sitBesideChance(a, '2026-12-02');
    const later = sitBesideChance(a, '2026-12-20');
    const muchLater = sitBesideChance(a, '2027-06-01');
    expect(later).toBeGreaterThan(early);
    expect(muchLater).toBeLessThanOrEqual(0.75);
    // 상호작용이 없어도 확률은 날짜만으로 정해진다(벌주기 없음)
    expect(sitBesideChance(a, '2026-12-20')).toBe(later);
  });

  it('한마디는 시간대·요일 기반이고 개수·흡연을 언급하지 않는다', () => {
    const lines = [0, 1, 5, 6].map((dow) => {
      const date = new Date(2026, 11, 14 + dow, 9); // 2026-12-14 월요일 기준
      return residentLine({ name: '서연', date, dateKey: '2026-12-14' });
    });
    for (const line of lines) {
      expect(line).not.toMatch(/개비|담배|피우|흡연/);
    }
  });
});

describe('주민 일과·계절·시그니처', () => {
  it('아침 스트레칭, 점심 졸기, 밤 잠자기', () => {
    expect(routinePose(7, 0)).toBe('stretch');
    expect(routinePose(12, 0)).toBe('doze');
    expect(routinePose(2, 0)).toBe('sleep');
    expect(routinePose(23, 1)).toBe('sleep');
  });

  it('계절은 날짜만으로 정해진다', () => {
    expect(seasonOf(new Date('2026-04-01'))).toBe('spring');
    expect(seasonOf(new Date('2026-07-01'))).toBe('summer');
    expect(seasonOf(new Date('2026-10-01'))).toBe('autumn');
    expect(seasonOf(new Date('2026-01-01'))).toBe('winter');
  });

  it('16종 모두 시그니처가 있고 4가지 행동을 나눠 쓴다', () => {
    expect(Object.keys(SIGNATURE_BY_VARIANT)).toHaveLength(16);
    expect(new Set(Object.values(SIGNATURE_BY_VARIANT)).size).toBe(4);
  });
});

describe('스냅샷 카드', () => {
  it('기본은 개수·페이스메이커 제외, 명시 선택 시에만 포함', () => {
    const base = {
      characters: [{ name: '나', color: '#fdeeda', x: 20, bubble: '안녕' }],
      season: 'winter' as const,
      dark: false,
    };
    expect(snapshotTexts(base)).toEqual(['나', '안녕']);
    const withCount = snapshotTexts({ ...base, countLine: '오늘 3개비' });
    expect(withCount).toContain('오늘 3개비');
  });
});

describe('심사 데모 변형·14일 재생', () => {
  it('상태 변형 3종이 각 장면을 만든다', () => {
    const now = new Date('2026-12-18T09:00:00');
    const behind = computePace(demoSeedState(now, 'behind'), new Date('2026-12-18T15:00:00'));
    expect(behind.posture).toBe('ahead');
    expect(behind.gapWidths).toBe(2);
    const beside = computePace(demoSeedState(now, 'beside'), new Date('2026-12-18T15:00:00'));
    expect(beside.posture).toBe('beside');
    expect(beside.gapWidths).toBe(0);
    const insufficient = computePace(
      demoSeedState(now, 'insufficient'),
      new Date('2026-12-18T15:00:00'),
    );
    expect(insufficient.status).toBe('insufficient'); // 아무것도 안 보임
    expect(insufficient.baseline).toBeNull();
    expect(insufficient.recordedDays).toBe(1);
  });

  it('14일 재생: 기준이 6에서 4 근처로 내려가고 거리가 좁혀진다', () => {
    const now = new Date('2026-12-18T09:00:00');
    const frames = Array.from({ length: 14 }, (_, i) => demoReplayFrame(now, i));
    const baselines = frames.map((f) => f.pace.baseline ?? NaN);
    expect(baselines[0]).toBe(6);
    expect(baselines[13]).toBe(4);
    expect(baselines).toContain(5);
    for (let i = 1; i < baselines.length; i++) {
      expect(baselines[i]).toBeLessThanOrEqual(baselines[i - 1] + 0.01);
    }
    expect(frames[13].pace.gapWidths).toBeLessThan(frames[0].pace.gapWidths);
    // 모든 프레임은 15:00 고정, 오늘 3개
    for (const f of frames) {
      expect(f.at.getHours()).toBe(15);
      expect(f.pace.todayCount).toBe(3);
    }
  });
});
