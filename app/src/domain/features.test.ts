import { describe, expect, it } from 'vitest';
import {
  CELL_PRESETS,
  addDays,
  addFriendFromInvite,
  addReceivedCard,
  canOpenCard,
  completeOnboarding,
  declineInvite,
  emptyDay,
  exportCode,
  grantStitchIfFirstReturn,
  importCode,
  initialState,
  isInviteExpired,
  makeCardPayload,
  makeInvitePayload,
  mergeStates,
  normalizeState,
  openCard,
  parseCardPayload,
  parseInvitePayload,
  encodePayload,
  recordPlus,
  recordPostponed,
  returnedDayCount,
  seasonStage,
  shouldSuggestInvite,
  weeklySummary,
  type AppState,
} from './model';

const D1 = '2026-12-17';
const NOW = new Date('2026-12-17T12:00:00').getTime();

function stateWithReturns(dates: string[]): AppState {
  let s = initialState();
  for (const d of dates) s = grantStitchIfFirstReturn(s, d, NOW).state;
  return s;
}

describe('온보딩', () => {
  it('완료하면 고른 첫 한 칸이 확정되고 완료 상태가 저장된다', () => {
    const s = completeOnboarding(initialState(), CELL_PRESETS[1]);
    expect(s.onboardingDone).toBe(true);
    expect(s.cell).toEqual(CELL_PRESETS[1]);
  });

  it('활동 공유와 개수 공유는 기본 꺼짐/비공개다', () => {
    const s = initialState();
    expect(s.settings.activityShare).toBe(false);
    expect(s.settings.shareMode).toBe('never');
    expect(s.onboardingDone).toBe(false);
  });

  it('구버전 상태(기록 있음)는 온보딩 완료로 정규화된다', () => {
    const legacy = { days: { [D1]: emptyDay(D1) }, totalStitches: 1 };
    expect(normalizeState(legacy)?.onboardingDone).toBe(true);
    expect(normalizeState({ days: {} })?.onboardingDone).toBe(false);
    expect(normalizeState(null)).toBeNull();
    expect(normalizeState('문자열')).toBeNull();
  });
});

describe('친구 초대 링크', () => {
  it('초대 페이로드가 인코딩→디코딩을 거쳐 이름·캐릭터·메시지·만료를 보존한다', () => {
    const base = { ...initialState(), profile: { name: '은상', cushionColor: '#DCE7EF' } };
    const payload = makeInvitePayload(base, '옆자리 응원만 해줄래?', NOW);
    const parsed = parseInvitePayload(encodePayload(payload));
    expect(parsed).toEqual(payload);
    expect(parsed?.name).toBe('은상');
    expect(isInviteExpired(payload, NOW)).toBe(false);
    expect(isInviteExpired(payload, NOW + 73 * 60 * 60 * 1000)).toBe(true);
  });

  it('이름이 비어 있으면 기본 이름으로 초대한다', () => {
    expect(makeInvitePayload(initialState(), '메시지', NOW).name).toBe('옆자리 친구');
  });

  it('받은 사람이 열면 친구로 등록되고, 같은 링크는 중복 등록되지 않는다', () => {
    const payload = makeInvitePayload(initialState(), '메시지', NOW);
    const first = addFriendFromInvite(initialState(), payload, D1);
    expect(first.added).toBe(true);
    expect(first.state.friends).toHaveLength(1);
    expect(first.state.friends[0].addedAt).toBe(D1);
    const second = addFriendFromInvite(first.state, payload, D1);
    expect(second.added).toBe(false);
    expect(second.state.friends).toHaveLength(1);
  });

  it('초대가 아닌 페이로드는 거부한다', () => {
    expect(parseInvitePayload(encodePayload({ v: 1, kind: 'card' }))).toBeNull();
    expect(parseInvitePayload('깨진-문자열!!')).toBeNull();
  });
});

describe('초대 제안 시점 규칙', () => {
  it('돌아온 날 3일째부터 제안한다', () => {
    expect(shouldSuggestInvite(stateWithReturns([D1]), D1)).toBe(false);
    expect(shouldSuggestInvite(stateWithReturns(['2026-12-15', '2026-12-16']), D1)).toBe(false);
    const three = stateWithReturns(['2026-12-15', '2026-12-16', D1]);
    expect(returnedDayCount(three)).toBe(3);
    expect(shouldSuggestInvite(three, D1)).toBe(true);
  });

  it('거절하면 14일 침묵하고, 14일째부터 다시 제안할 수 있다', () => {
    const three = stateWithReturns(['2026-12-15', '2026-12-16', D1]);
    const declined = declineInvite(three, D1);
    expect(shouldSuggestInvite(declined, addDays(D1, 13))).toBe(false);
    expect(shouldSuggestInvite(declined, addDays(D1, 14))).toBe(true);
  });

  it('두 번 거절하면 더 이상 제안하지 않는다 (재노출 최대 2회)', () => {
    let s = stateWithReturns(['2026-12-15', '2026-12-16', D1]);
    s = declineInvite(s, D1);
    s = declineInvite(s, addDays(D1, 14));
    expect(shouldSuggestInvite(s, addDays(D1, 60))).toBe(false);
  });

  it('이미 친구가 있으면 제안하지 않는다', () => {
    const payload = makeInvitePayload(initialState(), '메시지', NOW);
    const withFriend = addFriendFromInvite(
      stateWithReturns(['2026-12-15', '2026-12-16', D1]),
      payload,
      D1,
    ).state;
    expect(shouldSuggestInvite(withFriend, D1)).toBe(false);
  });
});

describe('봉인 카드', () => {
  function sealedState(): AppState {
    let s = initialState();
    s = { ...s, settings: { ...s.settings, shareMode: 'sealed' } };
    s = recordPlus(s, D1, NOW);
    s = recordPlus(s, D1, NOW);
    return s;
  }

  it('비공개 모드에서는 카드를 만들지 않는다', () => {
    expect(makeCardPayload(initialState(), D1, NOW)).toBeNull();
  });

  it('봉인 모드 카드는 다음 날부터 열 수 있고, 그 전에는 열리지 않는다', () => {
    const payload = makeCardPayload(sealedState(), D1, NOW)!;
    expect(payload.count).toBe(2);
    expect(payload.openAfter).toBe(addDays(D1, 1));

    const received = addReceivedCard(initialState(), payload).state;
    const card = received.receivedCards[0];
    expect(canOpenCard(card, D1)).toBe(false);
    // 맡긴 당일 열기 시도 → 아무 일도 일어나지 않는다
    expect(openCard(received, card.id, D1).receivedCards[0].opened).toBe(false);
    // 다음 날 → 열린다
    const opened = openCard(received, card.id, addDays(D1, 1));
    expect(opened.receivedCards[0].opened).toBe(true);
  });

  it('공개 모드 카드는 바로 열 수 있다', () => {
    const s = { ...initialState(), settings: { ...initialState().settings, shareMode: 'open' as const } };
    const payload = makeCardPayload(recordPlus(s, D1, NOW), D1, NOW)!;
    expect(payload.openAfter).toBe(D1);
    const received = addReceivedCard(initialState(), payload).state;
    expect(canOpenCard(received.receivedCards[0], D1)).toBe(true);
  });

  it('기록 없는 날을 맡기면 개수 null 카드가 된다 (0개비와 구분)', () => {
    const s = { ...initialState(), settings: { ...initialState().settings, shareMode: 'sealed' as const } };
    expect(makeCardPayload(s, D1, NOW)?.count).toBeNull();
  });

  it('같은 카드는 보관함에 중복으로 들어가지 않고, 페이로드가 왕복한다', () => {
    const payload = makeCardPayload(sealedState(), D1, NOW)!;
    expect(parseCardPayload(encodePayload(payload))).toEqual(payload);
    const once = addReceivedCard(initialState(), payload);
    const twice = addReceivedCard(once.state, payload);
    expect(twice.added).toBe(false);
    expect(twice.state.receivedCards).toHaveLength(1);
  });
});

describe('주간 패턴 피드백', () => {
  it('미룬 횟수가 먼저, 개수는 뒤에 오고, 기록 없는 날을 구분한다', () => {
    let s = initialState();
    // 오늘(12-17): 2번 미룸, 3개비. 어제: 1번 미룸, 기록 없음. 그 외 5일: 기록 없음
    s = recordPostponed(s, D1, NOW);
    s = recordPostponed(s, D1, NOW);
    s = recordPlus(s, D1, NOW);
    s = recordPlus(s, D1, NOW);
    s = recordPlus(s, D1, NOW);
    s = recordPostponed(s, addDays(D1, -1), NOW);

    const w = weeklySummary(s, D1);
    expect(w.days).toHaveLength(7);
    expect(w.postponedTotal).toBe(3);
    expect(w.recordedDays).toBe(1);
    expect(w.countTotal).toBe(3);
    expect(w.noRecordDays).toBe(5);
    expect(w.lines[0]).toContain('3번 미뤘어요');
    const countLine = w.lines.findIndex((l) => l.includes('개비'));
    expect(countLine).toBeGreaterThan(0);
    expect(w.lines.join(' ')).toContain('기록 없는 날은 5일');
    expect(w.lines.join(' ')).not.toMatch(/실패|못 지킨|부족/);
  });

  it('미룬 기록이 0이면 미룸 문장 자체를 만들지 않는다', () => {
    const s = recordPlus(initialState(), D1, NOW);
    const w = weeklySummary(s, D1);
    expect(w.lines.join(' ')).not.toContain('미뤘어요');
  });

  it('기록이 전혀 없으면 조용한 한 주로 말한다', () => {
    const w = weeklySummary(initialState(), D1);
    expect(w.noRecordDays).toBe(7);
    expect(w.lines[0]).toContain('기록 없는 날은 7일');
  });
});

describe('시즌 무늬 단계', () => {
  it('누적 한 땀 0/7/21/50 단계로 무늬가 바뀐다', () => {
    expect(seasonStage(0).stage).toBe(0);
    expect(seasonStage(6).stage).toBe(0);
    expect(seasonStage(7).stage).toBe(1);
    expect(seasonStage(20).stage).toBe(1);
    expect(seasonStage(21).stage).toBe(2);
    expect(seasonStage(49).stage).toBe(2);
    expect(seasonStage(50).stage).toBe(3);
    expect(seasonStage(200).stage).toBe(3);
  });
});

describe('데이터 내보내기/가져오기 병합 규칙', () => {
  it('내보낸 코드를 가져오면 상태가 복원된다', () => {
    let s = recordPostponed(initialState(), D1, NOW);
    s = grantStitchIfFirstReturn(s, D1, NOW).state;
    const restored = importCode(initialState(), exportCode(s));
    expect(restored?.days[D1].postponed).toBe(1);
    expect(restored?.totalStitches).toBe(1);
  });

  it('잘못된 코드는 거부한다', () => {
    expect(importCode(initialState(), '아무거나')).toBeNull();
    expect(importCode(initialState(), 'MORAK1.깨진값!!')).toBeNull();
    expect(importCode(initialState(), '')).toBeNull();
  });

  it('날짜별 기록은 더 최근 수정(updatedAt)이 우선한다', () => {
    const older = recordPlus(initialState(), D1, 1000); // count 1, updatedAt 1000
    let newer = recordPlus(initialState(), D1, 2000);
    newer = recordPlus(newer, D1, 2000); // count 2, updatedAt 2000
    // 현재가 최신이면 가져온 옛 기록이 덮지 않는다
    expect(mergeStates(newer, older).days[D1].count).toBe(2);
    // 가져온 쪽이 최신이면 그쪽이 이긴다
    expect(mergeStates(older, newer).days[D1].count).toBe(2);
    // 양쪽에 있는 다른 날짜는 합쳐진다
    const other = recordPlus(initialState(), addDays(D1, -1), 500);
    const merged = mergeStates(newer, other);
    expect(Object.keys(merged.days)).toHaveLength(2);
  });

  it('한 땀은 큰 값이, 설정은 가져온 값이 우선한다', () => {
    const current: AppState = {
      ...initialState(),
      totalStitches: 10,
      settings: { ...initialState().settings, shareMode: 'never', swirl: true },
    };
    const imported: AppState = {
      ...initialState(),
      totalStitches: 4,
      settings: { ...initialState().settings, shareMode: 'sealed', swirl: false },
    };
    const merged = mergeStates(current, imported);
    expect(merged.totalStitches).toBe(10);
    expect(merged.settings.shareMode).toBe('sealed');
    expect(merged.settings.swirl).toBe(false);
  });

  it('친구와 카드는 합집합이 되고, 카드 열람은 어느 한쪽이라도 열었으면 열림이다', () => {
    const payload = makeInvitePayload(initialState(), '메시지', NOW);
    const withFriend = addFriendFromInvite(initialState(), payload, D1).state;

    const sealed = {
      ...initialState(),
      settings: { ...initialState().settings, shareMode: 'sealed' as const },
    };
    const cardPayload = makeCardPayload(recordPlus(sealed, D1, NOW), D1, NOW)!;
    const withCard = addReceivedCard(initialState(), cardPayload).state;
    const withOpenedCard = openCard(withCard, cardPayload.id, addDays(D1, 1));

    const merged = mergeStates(withFriend, withOpenedCard);
    expect(merged.friends).toHaveLength(1);
    expect(merged.receivedCards).toHaveLength(1);
    expect(merged.receivedCards[0].opened).toBe(true);
    // 반대 방향 병합에서도 열람 상태가 되돌아가지 않는다
    expect(mergeStates(withOpenedCard, withCard).receivedCards[0].opened).toBe(true);
  });
});
