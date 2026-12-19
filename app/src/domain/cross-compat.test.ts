import { describe, expect, it } from 'vitest';
import {
  addFriendFromInvite,
  countOfDay,
  importCode,
  initialState,
  isInviteExpired,
  parseInvitePayload,
} from './model';

// 데스크톱 구형식 샘플 문자열. QUIT_PLAN 이후 웹은 새 모양(MORAK2.)을
// 만들지만, 구 코드는 계속 읽어 기록 개수를 보존해야 한다.
// 한 칸·한 땀·봉인·개수 모드는 폐기되어 버려지고, 모드는 메신저
// 캠페인 꺼짐으로 시작한다(업데이트로 감연 층이 갑자기 켜지지 않게).
const DESKTOP_EXPORT =
  'morakmorak:v1:eyJ2ZXJzaW9uIjoxLCJleHBvcnRlZEF0IjoiMjAyNi0xMi0xN1QwMzowMDowMC4wMDBaIiwiZGF5cyI6eyIyMDI2LTEyLTE3Ijp7ImNvdW50IjozLCJwb3N0cG9uZWQiOjIsInVuY291bnRlZCI6MSwic3RpdGNoIjp0cnVlLCJzbG90Ijoi7KCQ7IusIO2bhCDtlZwg6rCc67mELCDrrLwg66i87KCAIOuniOyLnOqzoCAz67aEIOyVieyVhCDsnojquLAiLCJ1cGRhdGVkQXQiOiIyMDI2LTEyLTE3VDAzOjAwOjAwLjAwMFoifX0sInN0aXRjaGVzIjo5LCJzZXR0aW5ncyI6eyJjZWxsIjoi7Luk7ZS87JmAIO2VqOq7mCDtlLzsmrDripQg7ZWcIOqwnOu5hCwg7Luk7ZS866eMIOuovOyggCDrp4jsi5zqs6AgM-u2hCDslYnslYQg7J6I6riwIiwibXlOYW1lIjoi7J2A7IOBIiwiY291bnRNb2RlcyI6eyJmMSI6InNlYWxlZCJ9LCJmcmllbmRzIjpbeyJpZCI6ImYxIiwibmFtZSI6IuyngO2YuCIsIm1zZyI6IuydkeybkO2VtOykmCJ9XX19';
const DESKTOP_INVITE =
  '#invite=eyJuYW1lIjoi7KeA7Zi4IiwibXNnIjoi7JiG7J6Q66asIOydkeybkOunjCDtlbTspITrnpg_IiwiZXhwIjoiMjAyNi0xMi0yMFQwMzowMDowMC4wMDBaIn0';

describe('구형식 호환 (웹이 읽는다)', () => {
  it('데스크톱 구 내보내기 코드를 가져오면 이름·친구·개수가 옮겨진다', () => {
    const merged = importCode(initialState(), DESKTOP_EXPORT);
    expect(merged).not.toBeNull();
    expect(merged!.profile.name).toBe('은상');
    expect(merged!.friends).toHaveLength(1);
    expect(merged!.friends[0].name).toBe('지호');
    expect(merged!.friends[0].message).toBe('응원해줘');
    // 개수는 시각 없이 legacyCount로 보존된다
    expect(countOfDay(merged!, '2026-12-17')).toBe(3);
    expect(merged!.days['2026-12-17'].times).toEqual([]);
    expect(merged!.days['2026-12-17'].updatedAt).toBe(
      Date.parse('2026-12-17T03:00:00.000Z'),
    );
    // 폐기된 공유 모드는 되살리지 않는다: 감연 캠페인 꺼짐 + 공유 OFF
    expect(merged!.settings.quitCampaign).toBe(false);
    expect(merged!.settings.shareCount).toBe(false);
    expect(merged!.onboardingDone).toBe(true);
  });

  it('데스크톱 초대({name,msg,exp})를 읽어 친구로 등록한다', () => {
    const payload = parseInvitePayload(`https://example.com/app${DESKTOP_INVITE}`);
    expect(payload).not.toBeNull();
    expect(payload!.name).toBe('지호');
    expect(payload!.message).toBe('옆자리 응원만 해줄래?');
    expect(payload!.expiresAt).toBe(Date.parse('2026-12-20T03:00:00.000Z'));
    expect(isInviteExpired(payload!, Date.parse('2026-12-17T03:00:00.000Z'))).toBe(false);
    const first = addFriendFromInvite(initialState(), payload!, '2026-12-17');
    expect(first.added).toBe(true);
    expect(addFriendFromInvite(first.state, payload!, '2026-12-17').added).toBe(false);
  });
});
