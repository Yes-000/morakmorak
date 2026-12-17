import { describe, expect, it } from 'vitest';
import {
  buildInvite,
  buildSeal,
  isSealOpenable,
  parseInvite,
  parseSeal,
  registerFriend,
  sealOpenAt,
} from './social';

const now = new Date(2026, 11, 17, 15, 0, 0); // 로컬 2026-12-17 15:00

describe('초대 링크', () => {
  it('#invite=base64url(JSON{name,msg,exp}) 형식으로 만들고 복원한다', () => {
    const link = buildInvite('은상', '옆자리 응원만 해줄래?', now);
    expect(link).toMatch(/^#invite=[A-Za-z0-9_-]+$/);
    const parsed = parseInvite(link, now);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.invite.name).toBe('은상');
      expect(parsed.invite.msg).toBe('옆자리 응원만 해줄래?');
      // 만료는 발급 후 72시간
      expect(Date.parse(parsed.invite.exp) - now.getTime()).toBe(72 * 60 * 60 * 1000);
    }
  });

  it('전체 URL 형태로 붙여넣어도 해석한다', () => {
    const link = buildInvite('은상', 'msg', now);
    expect(parseInvite(`https://example.com/app${link}`, now).ok).toBe(true);
  });

  it('만료된 초대와 깨진 코드는 구분해 거부한다', () => {
    const link = buildInvite('은상', 'msg', now);
    const after = new Date(now.getTime() + 73 * 60 * 60 * 1000);
    expect(parseInvite(link, after)).toEqual({ ok: false, reason: 'expired' });
    expect(parseInvite('#invite=!!!', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(parseInvite('', now)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('같은 초대 코드를 다시 등록하면 중복 친구가 생기지 않는다', () => {
    const parsed = parseInvite(buildInvite('지호', '응원해줘', now), now);
    if (!parsed.ok) throw new Error('parse failed');
    const first = registerFriend([], parsed.invite);
    expect(first.added).toBe(true);
    expect(first.friend.name).toBe('지호');
    const second = registerFriend(first.friends, parsed.invite);
    expect(second.added).toBe(false);
    expect(second.friends).toHaveLength(1);
  });
});

describe('봉인 카드', () => {
  it('봉인 모드는 다음 날 00:00부터, 공개 모드는 즉시, 비공개는 만들 수 없다', () => {
    const sealed = sealOpenAt('sealed', now)!;
    const openDate = new Date(sealed);
    expect(openDate.getDate()).toBe(18);
    expect(openDate.getHours()).toBe(0);
    expect(sealOpenAt('open', now)).toBe(now.toISOString());
    expect(sealOpenAt('never', now)).toBeNull();
  });

  it('#seal=base64url(JSON{from,date,count,openAt}) 형식으로 만들고 복원한다', () => {
    const link = buildSeal({
      from: '은상',
      date: '2026-12-17',
      count: 5,
      openAt: sealOpenAt('sealed', now)!,
    });
    expect(link).toMatch(/^#seal=[A-Za-z0-9_-]+$/);
    const parsed = parseSeal(link);
    expect(parsed).toMatchObject({ from: '은상', date: '2026-12-17', count: 5 });
  });

  it('다음 날 전에는 잠겨 있고, 다음 날부터 열 수 있다', () => {
    const seal = parseSeal(
      buildSeal({ from: '은상', date: '2026-12-17', count: 5, openAt: sealOpenAt('sealed', now)! }),
    )!;
    expect(isSealOpenable(seal, now)).toBe(false);
    expect(isSealOpenable(seal, new Date(2026, 11, 17, 23, 59))).toBe(false);
    expect(isSealOpenable(seal, new Date(2026, 11, 18, 0, 0))).toBe(true);
  });

  it('기록 없음(null) 카드와 깨진 코드를 구분한다', () => {
    const seal = parseSeal(
      buildSeal({ from: '은상', date: '2026-12-17', count: null, openAt: now.toISOString() }),
    );
    expect(seal?.count).toBeNull();
    expect(parseSeal('#seal=%%%')).toBeNull();
    expect(parseSeal('아무 문자열')).toBeNull();
  });
});
