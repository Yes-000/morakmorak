import { describe, expect, it } from 'vitest';
import {
  addDays,
  addFriendFromInvite,
  clearRecords,
  completeOnboarding,
  countOfDay,
  effectiveMode,
  decodePayload,
  encodePayload,
  exportCode,
  importCode,
  initialState,
  isInviteExpired,
  makeInvitePayload,
  mergeStates,
  normalizeState,
  parseInvitePayload,
  recentDays,
  recordPlus,
  recordedAverage,
  setMode,
  setQuitCampaign,
  type AppState,
} from './model';

const D1 = '2026-12-17';
const NOW = new Date('2026-12-17T12:00:00').getTime();

describe('온보딩·감연 캠페인', () => {
  it('신규 기본값은 메신저(감연 캠페인 OFF), 공유 OFF다', () => {
    const s = initialState();
    expect(s.settings.quitCampaign).toBe(false);
    expect(effectiveMode(s.settings)).toBe('messenger');
    expect(s.settings.shareCount).toBe(false);
    expect(s.settings.pacemaker).toBe(true);
    expect(s.settings.pacemakerInHide).toBe(false);
    expect(s.onboardingDone).toBe(false);
  });

  it('온보딩 기본(메신저)은 캠페인이 꺼져 있고, 감연 방식을 고르면 켜진다', () => {
    const messenger = completeOnboarding(initialState(), 'messenger');
    expect(messenger.onboardingDone).toBe(true);
    expect(messenger.settings.quitCampaign).toBe(false);
    const s = completeOnboarding(initialState(), 'reduce');
    expect(s.onboardingDone).toBe(true);
    expect(s.settings.quitCampaign).toBe(true);
    expect(s.settings.mode).toBe('reduce');
  });

  it('캠페인 토글·방식 전환은 기록을 지우지 않고 방식 선호를 기억한다', () => {
    let s = recordPlus(completeOnboarding(initialState(), 'quit'), NOW);
    s = setQuitCampaign(s, false);
    expect(s.settings.quitCampaign).toBe(false);
    expect(countOfDay(s, D1)).toBe(1);
    // 다시 켜면 끄기 전 방식(끊는 중)으로 돌아온다
    s = setQuitCampaign(s, true);
    expect(effectiveMode(s.settings)).toBe('quit');
    expect(countOfDay(s, D1)).toBe(1);
    s = setMode(s, 'messenger');
    expect(s.settings.quitCampaign).toBe(false);
    expect(countOfDay(s, D1)).toBe(1);
  });

  it('마이그레이션: 기존 감연/금연은 켜짐 유지, 메신저 전용은 꺼짐, 기록 보존', () => {
    const days = { [D1]: { date: D1, times: [NOW], updatedAt: NOW } };
    for (const mode of ['reduce', 'quit'] as const) {
      const s = normalizeState({ days, settings: { mode }, onboardingDone: true })!;
      expect(s.settings.quitCampaign).toBe(true);
      expect(s.settings.mode).toBe(mode);
      expect(countOfDay(s, D1)).toBe(1);
    }
    const messenger = normalizeState({
      days,
      settings: { mode: 'messenger' },
      onboardingDone: true,
    })!;
    expect(messenger.settings.quitCampaign).toBe(false);
    expect(countOfDay(messenger, D1)).toBe(1);
    // mode 자체가 없는 구버전도 갑자기 켜지지 않는다
    const noMode = normalizeState({ days, settings: {}, onboardingDone: true })!;
    expect(noMode.settings.quitCampaign).toBe(false);
    expect(countOfDay(noMode, D1)).toBe(1);
    // 새 형식(quitCampaign 명시)은 그대로 따른다
    const explicit = normalizeState({
      days,
      settings: { quitCampaign: false, mode: 'quit' },
      onboardingDone: true,
    })!;
    expect(explicit.settings.quitCampaign).toBe(false);
    expect(explicit.settings.mode).toBe('quit');
  });

  it('세부 활동 기본 켜짐: 옛 저장은 한 번 켜지고, 직접 끈 선택은 존중한다', () => {
    expect(initialState().settings.activityDetailShare).toBe(true);
    const legacy = normalizeState({
      days: {},
      settings: { activityDetailShare: false },
      onboardingDone: true,
    })!;
    expect(legacy.settings.activityDetailShare).toBe(true);
    expect(legacy.settings.activityDetailDefaultV2).toBe(true);
    const explicitOff = normalizeState({
      days: {},
      settings: { activityDetailShare: false, activityDetailDefaultV2: true },
      onboardingDone: true,
    })!;
    expect(explicitOff.settings.activityDetailShare).toBe(false);
  });

  it('기록 전체 삭제는 기록만 지우고 모드·프로필·친구는 남긴다', () => {
    let s = recordPlus(completeOnboarding(initialState(), 'reduce'), NOW);
    s = { ...s, profile: { name: '은상', cushionColor: '#DCE7EF' } };
    const cleared = clearRecords(s);
    expect(cleared.days).toEqual({});
    expect(cleared.settings.mode).toBe('reduce');
    expect(cleared.profile.name).toBe('은상');
  });

  it('구버전 상태(기록 있음)는 온보딩 완료 + 캠페인 꺼짐으로 정규화된다', () => {
    const legacy = {
      days: { [D1]: { date: D1, count: 3, postponed: 1, stitchGranted: true, updatedAt: NOW } },
      totalStitches: 5,
      settings: { shareMode: 'sealed', swirl: true },
      cell: { trigger: '점심 후 한 개비', action: '물 먼저' },
    };
    const s = normalizeState(legacy)!;
    expect(s.onboardingDone).toBe(true);
    // 업데이트로 감연 층이 갑자기 켜지지 않는다
    expect(s.settings.quitCampaign).toBe(false);
    expect(s.settings.shareCount).toBe(false);
    // 개수는 legacyCount로 보존된다
    expect(countOfDay(s, D1)).toBe(3);
    expect(s.days[D1].times).toEqual([]);
    expect(normalizeState({ days: {} })?.onboardingDone).toBe(false);
    expect(normalizeState(null)).toBeNull();
    expect(normalizeState('문자열')).toBeNull();
  });

  it('구버전 미기록(null) 날은 항목을 만들지 않고, 0은 기록된 0으로 남는다', () => {
    const s = normalizeState({
      days: {
        '2026-12-15': { count: null, updatedAt: 1 },
        '2026-12-16': { count: 0, updatedAt: 1 },
      },
    })!;
    expect(countOfDay(s, '2026-12-15')).toBeNull();
    expect(countOfDay(s, '2026-12-16')).toBe(0);
  });
});

describe('친구 초대 링크', () => {
  it('초대 페이로드가 인코딩→디코딩을 거쳐 이름·캐릭터·메시지·만료를 보존한다', () => {
    const base = { ...initialState(), profile: { name: '은상', cushionColor: '#DCE7EF' } };
    const payload = makeInvitePayload(base, '옆자리 응원만 해줄래?', NOW);
    const parsed = parseInvitePayload(encodePayload(payload));
    expect(parsed).toEqual(payload);
    expect(isInviteExpired(payload, NOW)).toBe(false);
    expect(isInviteExpired(payload, NOW + 73 * 60 * 60 * 1000)).toBe(true);
  });

  it('받은 사람이 열면 친구로 등록되고, 같은 링크는 중복 등록되지 않는다', () => {
    const payload = makeInvitePayload(initialState(), '메시지', NOW);
    const first = addFriendFromInvite(initialState(), payload, D1);
    expect(first.added).toBe(true);
    expect(first.state.friends).toHaveLength(1);
    const second = addFriendFromInvite(first.state, payload, D1);
    expect(second.added).toBe(false);
    expect(second.state.friends).toHaveLength(1);
  });

  it('초대가 아닌 페이로드는 거부한다', () => {
    expect(parseInvitePayload(encodePayload({ v: 1, kind: 'card' }))).toBeNull();
    expect(parseInvitePayload('깨진-문자열!!')).toBeNull();
  });
});

describe('기록 요약', () => {
  it('최근 7일은 미기록과 0을 구분한다', () => {
    let s = initialState();
    s = recordPlus(s, new Date('2026-12-17T10:00:00').getTime());
    s.days['2026-12-16'] = { date: '2026-12-16', times: [], updatedAt: 0 };
    const days = recentDays(s, D1, 7);
    expect(days).toHaveLength(7);
    expect(days[6].count).toBe(1);
    expect(days[5].count).toBe(0);
    expect(days[4].count).toBeNull();
  });

  it('평소 평균은 기록한 날만으로 낸다', () => {
    const s = initialState();
    s.days['2026-12-15'] = { date: '2026-12-15', times: [1, 2, 3, 4], updatedAt: 0 };
    s.days['2026-12-16'] = { date: '2026-12-16', times: [], updatedAt: 0 };
    s.days['2026-12-17'] = { date: '2026-12-17', times: [1, 2], updatedAt: 0 };
    // (4+0+2)/3 = 2. 미기록일을 0으로 채우면 훨씬 낮아진다.
    expect(recordedAverage(s, D1)).toBe(2);
    expect(recordedAverage(initialState(), D1)).toBeNull();
  });
});

describe('데이터 내보내기/가져오기', () => {
  it('내보낸 코드(MORAK2.)를 가져오면 기록·모드·토글이 복원된다', () => {
    let s = completeOnboarding(initialState(), 'reduce');
    s = recordPlus(s, NOW);
    s = { ...s, settings: { ...s.settings, shareCount: true } };
    const code = exportCode(s, NOW);
    expect(code.startsWith('MORAK2.')).toBe(true);
    const restored = importCode(initialState(), code)!;
    expect(countOfDay(restored, D1)).toBe(1);
    expect(restored.days[D1].times).toEqual([NOW]);
    expect(restored.settings.quitCampaign).toBe(true);
    expect(restored.settings.mode).toBe('reduce');
    expect(restored.settings.shareCount).toBe(true);
  });

  it('구 코드(MORAK1.)도 읽어 개수를 보존하고 캠페인은 꺼짐으로 둔다', () => {
    const legacyCode =
      'MORAK1.' +
      encodePayload({
        v: 1,
        days: { [D1]: { date: D1, count: 4, postponed: 2, updatedAt: NOW } },
        totalStitches: 9,
        settings: { shareMode: 'open', swirl: false },
        profile: { name: '은상', cushionColor: '#DCE7EF' },
        friends: [],
        onboardingDone: true,
      });
    const restored = importCode(initialState(), legacyCode)!;
    expect(countOfDay(restored, D1)).toBe(4);
    expect(restored.settings.quitCampaign).toBe(false);
    expect(restored.settings.shareCount).toBe(false);
    expect(restored.settings.swirl).toBe(false);
    expect(restored.profile.name).toBe('은상');
  });

  it('캠페인 꺼짐+방식 선호도 내보내기/가져오기로 보존되고, mode만 있는 코드는 mode로 판정한다', () => {
    let s = completeOnboarding(initialState(), 'quit');
    s = setQuitCampaign(recordPlus(s, NOW), false);
    const restored = importCode(initialState(), exportCode(s, NOW))!;
    expect(restored.settings.quitCampaign).toBe(false);
    expect(restored.settings.mode).toBe('quit');
    expect(countOfDay(restored, D1)).toBe(1);
    // 다른 플랫폼 코드(quit.mode만 있음): reduce/quit=켜짐, messenger=꺼짐
    const codeOf = (mode: string) =>
      'MORAK2.' +
      encodePayload({
        v: 2,
        exportedAt: new Date(NOW).toISOString(),
        quit: { mode, shareCount: false, paceVisible: true, records: {} },
        profile: { name: '은상' },
      });
    expect(importCode(initialState(), codeOf('quit'))!.settings.quitCampaign).toBe(true);
    expect(importCode(initialState(), codeOf('messenger'))!.settings.quitCampaign).toBe(false);
  });

  it('잘못된 코드는 거부한다', () => {
    expect(importCode(initialState(), '아무거나')).toBeNull();
    expect(importCode(initialState(), 'MORAK2.깨진값!!')).toBeNull();
    expect(importCode(initialState(), '')).toBeNull();
  });

  it('날짜별 기록은 더 최근 수정(updatedAt)이 우선한다', () => {
    const older = recordPlus(initialState(), 1000);
    const date = Object.keys(older.days)[0];
    let newer = recordPlus(initialState(), 2000);
    newer = recordPlus(newer, 2000);
    expect(mergeStates(newer, older).days[date].times).toHaveLength(2);
    expect(mergeStates(older, newer).days[date].times).toHaveLength(2);
    const other: AppState = {
      ...initialState(),
      days: { [addDays(date, -1)]: { date: addDays(date, -1), times: [500], updatedAt: 500 } },
    };
    expect(Object.keys(mergeStates(newer, other).days)).toHaveLength(2);
  });

  it('친구는 합집합이 되고 설정은 가져온 값이 우선한다', () => {
    const payload = makeInvitePayload(initialState(), '메시지', NOW);
    const withFriend = addFriendFromInvite(initialState(), payload, D1).state;
    const imported: AppState = {
      ...completeOnboarding(initialState(), 'quit'),
      settings: { ...initialState().settings, quitCampaign: true, mode: 'quit', swirl: false },
    };
    const merged = mergeStates(withFriend, imported);
    expect(merged.friends).toHaveLength(1);
    expect(merged.settings.mode).toBe('quit');
    expect(merged.settings.swirl).toBe(false);
    expect(merged.onboardingDone).toBe(true);
  });
});

describe('공통 스키마·교차 호환·검증 실패', () => {
  const t9 = new Date('2026-12-17T09:00:00').getTime();
  const t13 = new Date('2026-12-17T13:00:00').getTime();
  const codeOf = (payload: unknown) => 'MORAK2.' + encodePayload(payload);

  it('내보내기 JSON은 공통 스키마 {v,exportedAt,quit,profile} 모양이다', () => {
    let s = completeOnboarding(initialState(), 'reduce');
    s = recordPlus(s, t9);
    s = {
      ...s,
      profile: { name: '은상', cushionColor: '#DCE7EF' },
      settings: { ...s.settings, shareCount: true, pacemaker: false },
    };
    const payload = decodePayload<Record<string, any>>(
      exportCode(s, NOW).slice('MORAK2.'.length),
    )!;
    expect(Object.keys(payload).sort()).toEqual(['exportedAt', 'profile', 'quit', 'v']);
    expect(payload.v).toBe(2);
    expect(payload.quit.mode).toBe('reduce');
    expect(payload.quit.shareCount).toBe(true);
    expect(payload.quit.paceVisible).toBe(false);
    expect(payload.quit.records[D1]).toEqual([t9]);
    expect(payload.profile.name).toBe('은상');
    expect(payload.profile.cushionColor).toBe('#DCE7EF');
  });

  it('데스크톱이 만든 공통 스키마 코드를 읽고, 없는 토글은 지금 값을 유지한다', () => {
    const code = codeOf({
      v: 2,
      exportedAt: new Date(NOW).toISOString(),
      quit: {
        mode: 'quit',
        shareCount: false,
        paceVisible: false,
        records: { [D1]: [t13, t9], '2026-12-18': [] },
      },
      profile: { name: '은상', cushionColor: '#DCE7EF' },
    });
    const current: AppState = {
      ...initialState(),
      settings: { ...initialState().settings, hide: true, swirl: false },
    };
    const restored = importCode(current, code)!;
    expect(restored.days[D1].times).toEqual([t9, t13]);
    expect(countOfDay(restored, '2026-12-18')).toBe(0); // 기록된 0 보존
    expect(restored.settings.mode).toBe('quit');
    expect(restored.settings.pacemaker).toBe(false);
    expect(restored.settings.hide).toBe(true); // 코드에 없던 토글 유지
    expect(restored.settings.swirl).toBe(false);
    expect(restored.profile.name).toBe('은상');
  });

  it('데스크톱 구형식({v:2,data}) 코드도 기록까지 읽는다', () => {
    const code = codeOf({
      v: 2,
      exportedAt: new Date(NOW).toISOString(),
      data: {
        days: { [D1]: [t9, t13] },
        mode: 'reduce',
        shareCount: true,
        pacemakerOn: false,
        myName: '은상',
        cushionColor: '#DCE7EF',
        friends: [{ id: 'f1', name: '지호', msg: '응원해줘' }],
        onboarded: true,
      },
    });
    const restored = importCode(initialState(), code)!;
    expect(restored.days[D1].times).toEqual([t9, t13]);
    expect(restored.settings.mode).toBe('reduce');
    expect(restored.settings.shareCount).toBe(true);
    expect(restored.settings.pacemaker).toBe(false);
    expect(restored.profile.name).toBe('은상');
    expect(restored.friends[0].message).toBe('응원해줘');
  });

  it('웹 구형식(최상위 days/settings) 코드도 계속 읽는다', () => {
    const code = codeOf({
      v: 2,
      exportedAt: new Date(NOW).toISOString(),
      days: { [D1]: { date: D1, times: [t9], updatedAt: t9 } },
      settings: { ...initialState().settings, mode: 'reduce', shareCount: true },
      profile: { name: '은상', cushionColor: '#DCE7EF' },
      friends: [],
      onboardingDone: true,
    });
    const restored = importCode(initialState(), code)!;
    expect(restored.days[D1].times).toEqual([t9]);
    expect(restored.settings.mode).toBe('reduce');
    expect(restored.settings.shareCount).toBe(true);
  });

  it('검증 실패 코드는 기본값으로 바꾸지 않고 거부한다', () => {
    const bad: unknown[] = [
      {},
      { v: 3, exportedAt: new Date(NOW).toISOString(), quit: {}, profile: {} },
      { v: 2, quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: {} }, profile: { name: 'x' } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), quit: { mode: 'bogus', shareCount: false, paceVisible: true, records: {} }, profile: { name: 'x' } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), quit: { mode: 'reduce', shareCount: 'yes', paceVisible: true, records: {} }, profile: { name: 'x' } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: { '2026-02-30': [] } }, profile: { name: 'x' } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: { [D1]: ['아홉시'] } }, profile: { name: 'x' } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: {} } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), data: { mode: 'bogus', days: {} } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), data: { days: {} } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), days: { 'not-a-date': { times: [] } } },
      { v: 2, exportedAt: new Date(NOW).toISOString(), days: { [D1]: { times: [null] } } },
    ];
    for (const payload of bad) {
      expect(importCode(initialState(), codeOf(payload))).toBeNull();
    }
    expect(importCode(initialState(), 'MORAK1.' + encodePayload({}))).toBeNull();
    expect(importCode(initialState(), codeOf([1, 2]))).toBeNull();
  });

  it('normalizeState는 깨진 날짜 항목만 건너뛰고 나머지를 살린다', () => {
    const s = normalizeState({
      days: {
        'not-a-date': { times: [t9] },
        '2026-02-30': { times: [t9] },
        [D1]: { date: D1, times: [t9, t13], updatedAt: t13 },
        '2026-12-16': '깨짐',
      },
      settings: { mode: 'reduce', shareCount: true },
      profile: { name: '은상', cushionColor: '#DCE7EF' },
      onboardingDone: true,
    })!;
    expect(Object.keys(s.days)).toEqual([D1]);
    expect(countOfDay(s, D1)).toBe(2);
    expect(s.settings.mode).toBe('reduce');
    expect(s.profile.name).toBe('은상');
    // days 자체가 깨져도 설정·프로필은 살린다(전체 거부 금지)
    const salvaged = normalizeState({
      days: '깨짐',
      settings: { mode: 'quit' },
      profile: { name: '은상' },
    })!;
    expect(salvaged.days).toEqual({});
    expect(salvaged.settings.mode).toBe('quit');
    expect(salvaged.profile.name).toBe('은상');
  });

  it('평소 평균은 진행 중인 오늘을 빼고 기간 상한 없이 기록한 날만으로 낸다', () => {
    const s = initialState();
    const day = (date: string, n: number) => {
      s.days[date] = { date, times: Array.from({ length: n }, (_, i) => i), updatedAt: 0 };
    };
    day('2026-11-01', 8); // 46일 전 — 기간 상한이 없어 포함
    day('2026-12-16', 4);
    day(D1, 100); // 오늘(진행 중)은 제외
    expect(recordedAverage(s, D1)).toBe(6);
  });
});
