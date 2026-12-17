import { describe, expect, it } from 'vitest';
import {
  LocalData,
  decodeBase64Url,
  decodeExport,
  defaultSettings,
  encodeExport,
  mergeImport,
} from './data';
import { buildInvite, buildSeal, isSealOpenable, parseInvite, parseSeal, registerFriend } from './social';

// 모바일 구형식 샘플 문자열. 상대 구현이 만들던 형식을 그대로 고정해,
// 규격이 다시 갈라지면 이 테스트가 먼저 깨지게 한다.
const MOBILE_EXPORT =
  'MORAK1.eyJjZWxsIjp7InRyaWdnZXIiOiLth7Tqt7wg7ZuEIO2VnCDqsJzruYQiLCJhY3Rpb24iOiLsg6Tsm4wg66i87KCAIO2VmOqzoCAz67aEIOyVieyVhCDsnojquLAifSwidG9tb3Jyb3dDZWxsIjpudWxsLCJlbnRydXN0ZWRMaW5lIjoi7Jik64qY64-EIO2VnCDsubjsnbTrqbQg64-87JqULiIsInBlbmRpbmdMaW5lIjpudWxsLCJkYXlzIjp7IjIwMjYtMTItMTciOnsiZGF0ZSI6IjIwMjYtMTItMTciLCJjb3VudCI6MiwicG9zdHBvbmVkIjozLCJ1bmNvdW50ZWQiOjAsInN0aXRjaEdyYW50ZWQiOnRydWUsImZvbGRlZCI6dHJ1ZSwidXBkYXRlZEF0IjoxNzk3NDc2NDAwMDAwfX0sInRvdGFsU3RpdGNoZXMiOjEyLCJzZXR0aW5ncyI6eyJzd2lybCI6dHJ1ZSwiaGlkZSI6ZmFsc2UsInNoYXJlTW9kZSI6InNlYWxlZCIsImFjdGl2aXR5U2hhcmUiOmZhbHNlfSwib25ib2FyZGluZ0RvbmUiOnRydWUsInByb2ZpbGUiOnsibmFtZSI6IuydgOyDgSIsImN1c2hpb25Db2xvciI6IiNEQ0U3RUYifSwiZnJpZW5kcyI6W3siaWQiOiJmcmllbmQtMSIsIm5hbWUiOiLshJzsl7AiLCJjdXNoaW9uQ29sb3IiOiIjRTRFQkUyIiwibWVzc2FnZSI6IuydkeybkO2VtOykmCIsImFkZGVkQXQiOiIyMDI2LTEyLTE1In1dLCJyZWNlaXZlZENhcmRzIjpbeyJpZCI6ImNhcmQtMSIsImZyb21OYW1lIjoi7ISc7JewIiwiY3VzaGlvbkNvbG9yIjoiI0U0RUJFMiIsImRhdGUiOiIyMDI2LTEyLTE2IiwiY291bnQiOjEsIm9wZW5BZnRlciI6IjIwMjYtMTItMTciLCJvcGVuZWQiOmZhbHNlfV0sImludml0ZVByb21wdCI6eyJsYXN0RGVjbGluZWRBdCI6bnVsbCwiZGVjbGluZUNvdW50IjowfX0';
const MOBILE_INVITE =
  '#invite=eyJ2IjoxLCJraW5kIjoiaW52aXRlIiwiaWQiOiJpbnZpdGUtYWJjIiwibmFtZSI6IuydgOyDgSIsImN1c2hpb25Db2xvciI6IiNEQ0U3RUYiLCJtZXNzYWdlIjoi7JiG7J6Q66asIOydkeybkOunjCDtlbTspITrnpg_IiwiZXhwaXJlc0F0IjoxNzk3NzM1NjAwMDAwfQ';
const MOBILE_CARD =
  '#card=eyJ2IjoxLCJraW5kIjoiY2FyZCIsImlkIjoiY2FyZC1hYmMiLCJmcm9tTmFtZSI6IuydgOyDgSIsImN1c2hpb25Db2xvciI6IiNEQ0U3RUYiLCJkYXRlIjoiMjAyNi0xMi0xNyIsImNvdW50Ijo1LCJvcGVuQWZ0ZXIiOiIyMDI2LTEyLTE4In0';
// 데스크톱 자기 구형식도 계속 읽혀야 한다.
const DESKTOP_LEGACY_EXPORT =
  'morakmorak:v1:eyJ2ZXJzaW9uIjoxLCJleHBvcnRlZEF0IjoiMjAyNi0xMi0xN1QwMzowMDowMC4wMDBaIiwiZGF5cyI6eyIyMDI2LTEyLTE3Ijp7ImNvdW50IjozLCJwb3N0cG9uZWQiOjIsInVuY291bnRlZCI6MSwic3RpdGNoIjp0cnVlLCJzbG90Ijoi7KCQ7IusIO2bhCDtlZwg6rCc67mELCDrrLwg66i87KCAIOuniOyLnOqzoCAz67aEIOyVieyVhCDsnojquLAiLCJ1cGRhdGVkQXQiOiIyMDI2LTEyLTE3VDAzOjAwOjAwLjAwMFoifX0sInN0aXRjaGVzIjo5LCJzZXR0aW5ncyI6eyJjZWxsIjoi7Luk7ZS87JmAIO2VqOq7mCDtlLzsmrDripQg7ZWcIOqwnOu5hCwg7Luk7ZS866eMIOuovOyggCDrp4jsi5zqs6AgM-u2hCDslYnslYQg7J6I6riwIiwibXlOYW1lIjoi7J2A7IOBIiwiY291bnRNb2RlcyI6eyJmMSI6InNlYWxlZCJ9LCJmcmllbmRzIjpbeyJpZCI6ImYxIiwibmFtZSI6IuyngO2YuCIsIm1zZyI6IuydkeybkO2VtOykmCJ9XX19';

const now = new Date('2026-12-17T12:00:00.000Z');

function emptyLocal(): LocalData {
  return { days: {}, stitches: 0, settings: defaultSettings(), onboarded: true };
}

describe('모바일 형식 교차 호환 (데스크톱이 읽는다)', () => {
  it('모바일 구 내보내기 코드(MORAK1.+상태 그대로)를 가져와 이름·한 칸·개수 모드가 옮겨진다', () => {
    const imported = decodeExport(MOBILE_EXPORT);
    expect(imported).not.toBeNull();
    const { data } = mergeImport(emptyLocal(), imported!);
    // 이름·색: profile -> settings.myName/cushionColor
    expect(data.settings.myName).toBe('은상');
    expect(data.settings.cushionColor).toBe('#DCE7EF');
    // 한 칸: cell{trigger,action} -> settings.cell 문자열
    expect(data.settings.cell).toBe('퇴근 후 한 개비, 샤워 먼저 하고 3분 앉아 있기');
    // 개수 모드: 전역 shareMode sealed -> 친구별 countModes로 펼쳐진다
    expect(data.settings.shareMode).toBe('sealed');
    expect(data.settings.countModes).toEqual({ 'friend-1': 'sealed' });
    // 친구: message -> msg, 색·등록일 보존
    expect(data.settings.friends).toHaveLength(1);
    expect(data.settings.friends[0].msg).toBe('응원해줘');
    expect(data.settings.friends[0].cushionColor).toBe('#E4EBE2');
    expect(data.settings.friends[0].addedAt).toBe('2026-12-15');
    // 날짜 기록: stitchGranted -> stitch, updatedAt ms -> ISO, folded 보존
    const day = data.days['2026-12-17'];
    expect(day.count).toBe(2);
    expect(day.stitch).toBe(true);
    expect(day.folded).toBe(true);
    expect(day.updatedAt).toBe('2026-12-17T03:00:00.000Z');
    expect(data.stitches).toBe(12);
    // 모바일 전용 필드 보존 (다시 내보내면 모바일로 되돌아간다)
    expect(data.entrustedLine).toBe('오늘도 한 칸이면 돼요.');
    expect(data.receivedCards).toHaveLength(1);
    expect(data.receivedCards![0].fromName).toBe('서연');
  });

  it('데스크톱 구 접두사(morakmorak:v1:) 코드도 계속 읽힌다', () => {
    const imported = decodeExport(DESKTOP_LEGACY_EXPORT);
    expect(imported?.settings.myName).toBe('은상');
    expect(imported?.settings.countModes).toEqual({ f1: 'sealed' });
    expect(imported?.settings.shareMode).toBe('sealed');
    expect(imported?.stitches).toBe(9);
  });

  it('모바일 초대({v,kind,id,name,cushionColor,message,expiresAt})를 읽어 친구로 등록한다', () => {
    const result = parseInvite(`https://example.com/app${MOBILE_INVITE}`, now);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('parse failed');
    expect(result.invite.name).toBe('은상');
    expect(result.invite.msg).toBe('옆자리 응원만 해줄래?');
    expect(result.invite.exp).toBe('2026-12-20T03:00:00.000Z');
    expect(result.invite.cushionColor).toBe('#DCE7EF');
    const { friends, friend, added } = registerFriend([], result.invite);
    expect(added).toBe(true);
    // 모바일 초대 id를 그대로 써서 양쪽 친구 id가 일치한다
    expect(friend.id).toBe('invite-abc');
    expect(friend.cushionColor).toBe('#DCE7EF');
    expect(registerFriend(friends, result.invite).added).toBe(false);
  });

  it('모바일 봉인 카드(#card=, {fromName,openAfter})를 읽는다', () => {
    const seal = parseSeal(`https://example.com/app${MOBILE_CARD}`);
    expect(seal).not.toBeNull();
    expect(seal!.from).toBe('은상');
    expect(seal!.date).toBe('2026-12-17');
    expect(seal!.count).toBe(5);
    expect(seal!.openAfter).toBe('2026-12-18');
    // openAfter 자정(로컬)부터 열 수 있다
    expect(isSealOpenable(seal!, new Date(2026, 11, 17, 23, 59))).toBe(false);
    expect(isSealOpenable(seal!, new Date(2026, 11, 18, 0, 0))).toBe(true);
  });

  it('표준 내보내기는 MORAK1. 접두사에 양쪽 필드를 함께 싣고, 구 접두사로 바꿔도 읽힌다', () => {
    const local: LocalData = {
      days: {
        '2026-12-17': {
          count: 3,
          postponed: 2,
          uncounted: 0,
          stitch: true,
          updatedAt: '2026-12-17T03:00:00.000Z',
        },
      },
      stitches: 9,
      settings: {
        ...defaultSettings(),
        myName: '은상',
        countModes: { f1: 'sealed' },
        friends: [{ id: 'f1', name: '지호', msg: '응원해줘' }],
      },
      onboarded: true,
    };
    const code = encodeExport(local, now);
    expect(code.startsWith('MORAK1.')).toBe(true);
    const payload = JSON.parse(decodeBase64Url(code.slice('MORAK1.'.length)));
    expect(payload.v).toBe(1);
    expect(payload.totalStitches).toBe(9);
    expect(payload.profile.name).toBe('은상');
    expect(payload.cell.trigger).toContain('점심 후 한 개비');
    expect(payload.settings.shareMode).toBe('sealed');
    expect(payload.days['2026-12-17'].stitchGranted).toBe(true);
    const legacyPrefixed = 'morakmorak:v1:' + code.slice('MORAK1.'.length);
    expect(decodeExport(legacyPrefixed)?.settings.myName).toBe('은상');
    expect(decodeExport(code)?.settings.countModes).toEqual({ f1: 'sealed' });
  });

  it('표준 초대·봉인 생성물에는 양쪽 필드가 함께 실린다', () => {
    const invite = parseInvite(buildInvite('은상', '응원해줘', now, '#DCE7EF'), now);
    expect(invite.ok).toBe(true);
    if (invite.ok) {
      expect(invite.invite.message).toBe('응원해줘');
      expect(invite.invite.cushionColor).toBe('#DCE7EF');
      expect(invite.invite.expiresAt).toBe(now.getTime() + 72 * 60 * 60 * 1000);
    }
    const sealLink = buildSeal({
      from: '은상',
      date: '2026-12-17',
      count: 5,
      openAt: new Date(2026, 11, 18).toISOString(),
    });
    expect(sealLink.startsWith('#seal=')).toBe(true);
    const seal = parseSeal(sealLink);
    expect(seal?.fromName).toBe('은상');
    expect(seal?.openAfter).toBe('2026-12-18');
  });
});
