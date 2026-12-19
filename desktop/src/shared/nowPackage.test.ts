import { describe, expect, it } from 'vitest';
import {
  QuitDays,
  dateKey,
  nextPacePosture,
  pacePlacementForPosture,
  pacemakerBubble,
  replayFrames,
  sampleReplayDays,
  shadowFootprint,
} from './quit';
import {
  PLUS_ONE_RESIDENT_QUIET_MS,
  RESIDENTS,
  RESIDENT_ACTION_MIN_INTERVAL_MS,
  RESIDENT_AMBIENT_MIN_MS,
  SIGNATURE_BY_KIND,
  SIT_BESIDE_INTERVAL_MS,
  ballMissed,
  bumpIntimacy,
  canResidentAct,
  dateSeed,
  isResidentBubbleQuiet,
  sitBesideChance,
  intimacyTier,
  residentGreeting,
  residentLine,
  residentRoutine,
  seasonalColor,
  seededResidentOrder,
  shouldReturnBall,
} from './residents';
import {
  decodeGuestCard,
  encodeGuestCard,
  guestArrivalLabel,
  guestStayFromCard,
  isGuestStayActive,
  normalizeGuestStay,
} from './guest';
import { snapshotPlan } from './snapshot';
import { defaultDesktopSettings, normalizeDesktopSettings } from './desktopSettings';

function at(day: Date, h: number, mi = 0): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, mi).getTime();
}
function daysAgo(now: Date, ago: number, hours: number[]): [string, number[]] {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);
  return [dateKey(day), hours.map((h) => at(day, h))];
}

describe('그림자 발자국', () => {
  const now = new Date(2026, 11, 18, 15, 0); // 금요일

  it('최근 14일 일별 중앙 간격의 중앙값 위치에 선다(하루 안 간격만)', () => {
    const days: QuitDays = Object.fromEntries([
      daysAgo(now, 1, [9, 11, 14]), // 간격 2h,3h 중앙 2.5h
      daysAgo(now, 2, [9, 10, 12]), // 1h,2h 중앙 1.5h
      daysAgo(now, 3, [9, 13]), // 4h
      daysAgo(now, 0, [10, 13]), // 오늘 마지막 13시
    ]);
    const shadow = shadowFootprint(days, now);
    expect(shadow?.source).toBe('recent');
    expect(shadow?.gapMs).toBe(2.5 * 60 * 60_000); // 중앙값 of [2.5,1.5,4]
    expect(shadow?.atMs).toBe(at(now, 13) + 2.5 * 60 * 60_000);
  });

  it('기록 3일 미만이면 오늘 간격 2개 이상일 때 오늘 중앙값 임시', () => {
    const days: QuitDays = Object.fromEntries([daysAgo(now, 0, [9, 11, 14])]);
    const shadow = shadowFootprint(days, now);
    expect(shadow?.source).toBe('today');
    expect(shadow?.gapMs).toBe(2.5 * 60 * 60_000);
  });

  it('오늘 기록이 없거나 간격 재료가 없으면 그림자가 없다', () => {
    expect(shadowFootprint({}, now)).toBeNull();
    expect(shadowFootprint(Object.fromEntries([daysAgo(now, 0, [9, 11])]), now)).toBeNull();
  });
});

describe('앉은 요즘의 나 자세 + 히스테리시스 0.25', () => {
  it('앞섬(오늘-기준>=1) 앉기, 동률 나란히, 뒤면 앞서 걷기', () => {
    expect(nextPacePosture(null, 5, 6)).toBe('sit');
    expect(nextPacePosture(null, 5, 5)).toBe('beside');
    expect(nextPacePosture(null, 5, 3)).toBe('ahead');
    expect(pacePlacementForPosture('sit', 5, 7)).toEqual({ aheadUnits: 0, sideUnits: 1 });
    expect(pacePlacementForPosture('ahead', 5, 3).aheadUnits).toBe(2);
  });

  it('앉은 상태는 차이 0.75 아래에서만 풀린다', () => {
    expect(nextPacePosture('sit', 5, 5.8)).toBe('sit'); // 차이 0.8 유지
    expect(nextPacePosture('sit', 5, 5.7)).toBe('beside'); // 차이 0.7 해제
    expect(nextPacePosture('beside', 5, 5.8)).toBe('beside'); // 진입은 1부터
  });
});

describe('범위 말풍선', () => {
  it('사분위 범위로 보여주고 접히면 한 값', () => {
    expect(pacemakerBubble(3, 5, { low: 4.2, high: 5.8 })).toBe(
      '요즘 이쯤 4~6개비였어요 · 오늘 3개비',
    );
    expect(pacemakerBubble(3, 5, { low: 5, high: 5 })).toBe(
      '요즘 이쯤 5개비였어요 · 오늘 3개비',
    );
  });
});

describe('주민 재정의·일과·계절·seed', () => {
  it('주민 3마리에 이름·성격·일과·시그니처가 있다', () => {
    expect(RESIDENTS).toHaveLength(3);
    for (const r of RESIDENTS) {
      expect(r.personality.length).toBeGreaterThan(0);
      expect(r.routineLabel.length).toBeGreaterThan(0);
      expect(r.signature).toBe(SIGNATURE_BY_KIND[r.kind]);
    }
    expect(Object.values(SIGNATURE_BY_KIND).sort()).toEqual(
      ['hide', 'lie', 'spin', 'stretch', 'jump', 'lie', 'sit', 'peek', 'spin', 'lie', 'stretch', 'jump', 'spin', 'jump', 'lie', 'peek'].sort(),
    );
  });

  it('아침 기지개·점심 졸기·밤 잠자기 일과', () => {
    const seoyeon = RESIDENTS[0];
    expect(residentRoutine(seoyeon, new Date(2026, 11, 18, 7, 30)).pose).toBe('stretch');
    expect(residentRoutine(seoyeon, new Date(2026, 11, 18, 13, 0)).presence).toBe('away');
    expect(residentRoutine(seoyeon, new Date(2026, 11, 18, 2, 0)).presence).toBe('offline');
  });

  it('계절 색감과 날짜 seed 배치·한마디는 결정적이고 수집이 아니다', () => {
    const winter = new Date(2026, 11, 18, 15, 0);
    expect(seasonalColor('#C9D8B6', winter)).not.toBe('#C9D8B6');
    expect(dateSeed(winter, 'x')).toBe(dateSeed(winter, 'x'));
    expect(seededResidentOrder(RESIDENTS, winter).map((r) => r.id).sort()).toEqual(
      RESIDENTS.map((r) => r.id).sort(),
    );
    const line = residentLine(RESIDENTS[0], winter, 0);
    expect(line).not.toMatch(/개비|담배|피우|흡연|기다렸/);
  });

  it('숨은 친밀감: 수치 단계만 내부로, 부재로 줄지 않고 인사말이 달라진다', () => {
    let intimacy: Record<string, number> = {};
    for (let i = 0; i < 30; i++) intimacy = bumpIntimacy(intimacy, 'seoyeon');
    expect(intimacyTier(intimacy.seoyeon)).toBe('close');
    const now = new Date(2026, 11, 18, 10, 0);
    expect(residentGreeting(RESIDENTS[0], now, 30)).not.toBe(
      residentGreeting(RESIDENTS[0], now, 0),
    );
  });

  it('고유행동 게이트: 조용히 모드·빈도 상한·잠자기에서 정지', () => {
    const base = { quiet: false, nowMs: 100_000, lastActionAtMs: 0, presence: 'online' as const };
    expect(canResidentAct(base)).toBe(true);
    expect(canResidentAct({ ...base, quiet: true })).toBe(false);
    expect(canResidentAct({ ...base, lastActionAtMs: 90_000 })).toBe(false);
    // F: 고유행동 최소 간격 90초로 하향 조정됨
    expect(RESIDENT_ACTION_MIN_INTERVAL_MS).toBe(90_000);
    expect(canResidentAct({ ...base, nowMs: 180_000, lastActionAtMs: 90_000 })).toBe(true);
    expect(RESIDENT_AMBIENT_MIN_MS).toBeGreaterThanOrEqual(45_000);
    expect(SIT_BESIDE_INTERVAL_MS).toBe(150_000);
    expect(sitBesideChance(0)).toBeLessThan(0.25);
    // G: +1 직후 정적 구간 판정
    expect(isResidentBubbleQuiet(10_000 + PLUS_ONE_RESIDENT_QUIET_MS, 10_000)).toBe(true);
    expect(isResidentBubbleQuiet(10_000 + PLUS_ONE_RESIDENT_QUIET_MS, 10_000 + PLUS_ONE_RESIDENT_QUIET_MS)).toBe(false);
    expect(canResidentAct({ ...base, presence: 'offline' })).toBe(false);
    expect(shouldReturnBall(0.5, 0, false)).toBe(true);
    expect(shouldReturnBall(0.5, 0, true)).toBe(false);
    expect(ballMissed(0.01, 0)).toBe(true);
  });
});

describe('손님 캐릭터 카드', () => {
  const card = { kind: 'sprout' as const, color: '#C9D8B6', name: '은상', message: '옆자리 앉아 갈게요' };

  it('MORAK-GUEST. 코드 왕복, 개수·시각·활동 미포함', () => {
    const code = encodeGuestCard(card);
    expect(code.startsWith('MORAK-GUEST.')).toBe(true);
    expect(decodeGuestCard(code)).toEqual(card);
    const payload = JSON.parse(
      Buffer.from(code.slice('MORAK-GUEST.'.length), 'base64url').toString('utf8'),
    );
    expect(Object.keys(payload)).not.toContain('count');
    expect(Object.keys(payload)).not.toContain('times');
    expect(Object.keys(payload)).not.toContain('activity');
    expect(Object.keys(payload)).not.toContain('arrivedAt');
    // 3플랫폼 공통 형식만 실린다
    expect(Object.keys(payload).sort()).toEqual(
      ['color', 'kind', 'message', 'name', 'v', 'variant'].sort(),
    );
    expect(payload.variant).toBe('sprout');
    expect(payload.color).toBe('#C9D8B6');
    expect(payload.message).toBe(card.message);
  });

  it('별칭 형식(variant/color/msg)도 읽고 길이·악성 입력을 제한한다', () => {
    const alias = `MORAK-GUEST.${Buffer.from(
      JSON.stringify({ v: 1, variant: 'cloud', color: '#BFD3DD', name: '가'.repeat(30), msg: '나'.repeat(80) }),
    ).toString('base64url')}`;
    const decoded = decodeGuestCard(alias);
    expect(decoded?.kind).toBe('cloud');
    expect(decoded?.name).toHaveLength(12);
    expect(decoded?.message).toHaveLength(40);
    expect(decodeGuestCard('MORAK-GUEST.!!!')).toBeNull();
    expect(decodeGuestCard('x'.repeat(5000))).toBeNull();
  });

  it('새 4종 손님 카드도 왕복하고 모르는 종류는 방석으로 폴백한다', () => {
    for (const kind of ['bun', 'pudding', 'potato', 'chestnut'] as const) {
      const c = { kind, color: '#FCD878', name: '은상', message: '옆자리 앉아 갈게요' };
      expect(decodeGuestCard(encodeGuestCard(c))).toEqual(c);
    }
    const unknown = `MORAK-GUEST.${Buffer.from(
      JSON.stringify({ v: 1, kind: 'guest', variant: 'dragon', color: '#F3E5C8', name: '손님', message: '' }),
    ).toString('base64url')}`;
    expect(decodeGuestCard(unknown)?.kind).toBe('cushion');
  });

  it('24시간 머무름과 도착 라벨, 만료 시 정리', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    const stay = guestStayFromCard(card, now);
    expect(guestArrivalLabel(stay)).toBe('12월 18일에 온 손님');
    expect(isGuestStayActive(stay, new Date(now.getTime() + 23 * 3600_000))).toBe(true);
    expect(isGuestStayActive(stay, new Date(now.getTime() + 25 * 3600_000))).toBe(false);
    expect(normalizeGuestStay(stay, new Date(now.getTime() + 25 * 3600_000))).toBeNull();
  });
});

describe('스냅샷·재생', () => {
  it('개수·페이스메이커 기본 제외, 명시 선택 시만 포함', () => {
    expect(snapshotPlan()).toEqual({ includeCount: false, includePacemaker: false });
    expect(snapshotPlan({ includeCount: true })).toEqual({
      includeCount: true,
      includePacemaker: false,
    });
  });

  it('설정 발견 카드는 제거됐고 구버전 저장값은 버려진다 (빼기 6)', () => {
    expect('discoveryCardSeen' in defaultDesktopSettings()).toBe(false);
    expect('discoveryCardSeen' in normalizeDesktopSettings({ discoveryCardSeen: true })).toBe(false);
    expect(normalizeDesktopSettings({ intimacy: { seoyeon: 12, bad: 'x' } }).intimacy).toEqual({
      seoyeon: 12,
    });
  });

  it('샘플 14일 재생: 기준이 서서히 내려간다', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    const frames = replayFrames(sampleReplayDays(now), now);
    expect(frames).toHaveLength(14);
    const baselines = frames.map((f) => f.baseline).filter((b): b is number => b !== null);
    expect(baselines.length).toBeGreaterThan(10);
    expect(baselines[baselines.length - 1]).toBeLessThan(baselines[0]);
  });

  it('내 기록 재생: 기록 전 프레임은 기준 없음', () => {
    const now = new Date(2026, 11, 18, 15, 0);
    const frames = replayFrames({}, now);
    expect(frames.every((f) => f.baseline === null && f.count === null)).toBe(true);
  });
});
