import { describe, expect, it } from 'vitest';
import {
  addFriendFromInvite,
  addReceivedCard,
  decodePayload,
  encodePayload,
  exportCode,
  importCode,
  initialState,
  isInviteExpired,
  parseCardPayload,
  parseInvitePayload,
  recordPlus,
  todayKey,
} from './model';

// 데스크톱 구형식 샘플 문자열. 상대 구현이 만들던 형식을 그대로 고정해,
// 규격이 다시 갈라지면 이 테스트가 먼저 깨지게 한다.
const DESKTOP_EXPORT =
  'morakmorak:v1:eyJ2ZXJzaW9uIjoxLCJleHBvcnRlZEF0IjoiMjAyNi0xMi0xN1QwMzowMDowMC4wMDBaIiwiZGF5cyI6eyIyMDI2LTEyLTE3Ijp7ImNvdW50IjozLCJwb3N0cG9uZWQiOjIsInVuY291bnRlZCI6MSwic3RpdGNoIjp0cnVlLCJzbG90Ijoi7KCQ7IusIO2bhCDtlZwg6rCc67mELCDrrLwg66i87KCAIOuniOyLnOqzoCAz67aEIOyVieyVhCDsnojquLAiLCJ1cGRhdGVkQXQiOiIyMDI2LTEyLTE3VDAzOjAwOjAwLjAwMFoifX0sInN0aXRjaGVzIjo5LCJzZXR0aW5ncyI6eyJjZWxsIjoi7Luk7ZS87JmAIO2VqOq7mCDtlLzsmrDripQg7ZWcIOqwnOu5hCwg7Luk7ZS866eMIOuovOyggCDrp4jsi5zqs6AgM-u2hCDslYnslYQg7J6I6riwIiwibXlOYW1lIjoi7J2A7IOBIiwiY291bnRNb2RlcyI6eyJmMSI6InNlYWxlZCJ9LCJmcmllbmRzIjpbeyJpZCI6ImYxIiwibmFtZSI6IuyngO2YuCIsIm1zZyI6IuydkeybkO2VtOykmCJ9XX19';
const DESKTOP_INVITE =
  '#invite=eyJuYW1lIjoi7KeA7Zi4IiwibXNnIjoi7JiG7J6Q66asIOydkeybkOunjCDtlbTspITrnpg_IiwiZXhwIjoiMjAyNi0xMi0yMFQwMzowMDowMC4wMDBaIn0';
const DESKTOP_SEAL =
  '#seal=eyJmcm9tIjoi7KeA7Zi4IiwiZGF0ZSI6IjIwMjYtMTItMTciLCJjb3VudCI6NCwib3BlbkF0IjoiMjAyNi0xMi0xOFQwMDowMDowMC4wMDBaIn0';

describe('데스크톱 형식 교차 호환 (모바일이 읽는다)', () => {
  it('데스크톱 구 내보내기 코드(morakmorak:v1:)를 가져와 이름·한 칸·개수 모드가 옮겨진다', () => {
    const merged = importCode(initialState(), DESKTOP_EXPORT);
    expect(merged).not.toBeNull();
    // 이름: settings.myName -> profile.name
    expect(merged!.profile.name).toBe('은상');
    // 한 칸: settings.cell 문자열 -> cell{trigger,action}
    expect(merged!.cell).toEqual({
      trigger: '커피와 함께 피우는 한 개비',
      action: '커피만 먼저 마시고 3분 앉아 있기',
    });
    // 개수 모드: countModes{f1:sealed} -> 전역 shareMode + 친구별 보존
    expect(merged!.settings.shareMode).toBe('sealed');
    expect(merged!.countModes).toEqual({ f1: 'sealed' });
    // 친구: msg -> message, 색이 없으면 기본 방석 색
    expect(merged!.friends).toHaveLength(1);
    expect(merged!.friends[0].name).toBe('지호');
    expect(merged!.friends[0].message).toBe('응원해줘');
    expect(merged!.friends[0].cushionColor).toBeTruthy();
    // 날짜 기록: stitch -> stitchGranted, updatedAt ISO -> ms, slot 보존
    const day = merged!.days['2026-12-17'];
    expect(day.count).toBe(3);
    expect(day.stitchGranted).toBe(true);
    expect(day.updatedAt).toBe(Date.parse('2026-12-17T03:00:00.000Z'));
    expect(day.slot).toContain('점심 후 한 개비');
    expect(merged!.totalStitches).toBe(9);
  });

  it('친구별 모드가 섞이면 가장 제한적인 전역 모드로 접는다', () => {
    const code =
      'morakmorak:v1:' +
      encodePayload({
        version: 1,
        exportedAt: '2026-12-17T03:00:00.000Z',
        days: {},
        stitches: 0,
        settings: {
          cell: '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기',
          myName: '은상',
          countModes: { a: 'open', b: 'sealed' },
          friends: [],
        },
      });
    expect(importCode(initialState(), code)?.settings.shareMode).toBe('sealed');
    const neverCode =
      'morakmorak:v1:' +
      encodePayload({
        version: 1,
        days: {},
        stitches: 0,
        settings: { countModes: { a: 'open', b: 'never' }, friends: [] },
      });
    expect(importCode(initialState(), neverCode)?.settings.shareMode).toBe('never');
  });

  it('데스크톱 초대({name,msg,exp})를 읽어 친구로 등록한다', () => {
    const payload = parseInvitePayload(`https://example.com/app${DESKTOP_INVITE}`);
    expect(payload).not.toBeNull();
    expect(payload!.name).toBe('지호');
    expect(payload!.message).toBe('옆자리 응원만 해줄래?');
    expect(payload!.expiresAt).toBe(Date.parse('2026-12-20T03:00:00.000Z'));
    expect(payload!.cushionColor).toBeTruthy();
    expect(isInviteExpired(payload!, Date.parse('2026-12-17T03:00:00.000Z'))).toBe(false);
    const first = addFriendFromInvite(initialState(), payload!, '2026-12-17');
    expect(first.added).toBe(true);
    // 같은 링크를 다시 열어도 결정적 id 덕분에 중복 등록되지 않는다
    expect(addFriendFromInvite(first.state, payload!, '2026-12-17').added).toBe(false);
  });

  it('데스크톱 봉인 카드(#seal=, {from,date,count,openAt})를 읽어 보관함에 넣는다', () => {
    const payload = parseCardPayload(`https://example.com/app${DESKTOP_SEAL}`);
    expect(payload).not.toBeNull();
    expect(payload!.fromName).toBe('지호');
    expect(payload!.date).toBe('2026-12-17');
    expect(payload!.count).toBe(4);
    expect(payload!.openAt).toBe('2026-12-18T00:00:00.000Z');
    expect(payload!.openAfter).toBe(todayKey(new Date('2026-12-18T00:00:00.000Z')));
    const once = addReceivedCard(initialState(), payload!);
    expect(once.added).toBe(true);
    expect(addReceivedCard(once.state, payload!).added).toBe(false);
  });

  it('표준 내보내기는 MORAK1. 접두사에 양쪽 필드를 함께 싣고, 구 접두사로 바꿔도 읽힌다', () => {
    let s = recordPlus(initialState(), '2026-12-17', Date.parse('2026-12-17T03:00:00.000Z'));
    s = {
      ...s,
      profile: { name: '은상', cushionColor: '#DCE7EF' },
      settings: { ...s.settings, shareMode: 'sealed' },
      friends: [
        { id: 'f1', name: '지호', cushionColor: '#E4EBE2', message: '응원해줘', addedAt: '2026-12-15' },
      ],
    };
    const code = exportCode(s, Date.parse('2026-12-17T03:00:00.000Z'));
    expect(code.startsWith('MORAK1.')).toBe(true);
    const payload = decodePayload<Record<string, any>>(code.slice('MORAK1.'.length))!;
    expect(payload.version).toBe(1);
    expect(payload.stitches).toBe(payload.totalStitches);
    expect(payload.settings.myName).toBe('은상');
    expect(payload.settings.cell).toContain('점심 후 한 개비');
    expect(payload.settings.countModes).toEqual({ f1: 'sealed' });
    expect(payload.days['2026-12-17'].stitch).toBe(payload.days['2026-12-17'].stitchGranted);
    // 접두사만 구형으로 바꿔 붙여넣어도 같은 코드로 읽힌다
    const legacyPrefixed = 'morakmorak:v1:' + code.slice('MORAK1.'.length);
    expect(importCode(initialState(), legacyPrefixed)?.profile.name).toBe('은상');
    expect(importCode(initialState(), code)?.settings.shareMode).toBe('sealed');
  });
});
