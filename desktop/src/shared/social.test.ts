import { describe, expect, it } from 'vitest';
import { INVITE_PRESETS, buildInvite, parseInvite, registerFriend } from './social';

const now = new Date(2026, 11, 17, 15, 0, 0);

describe('초대 링크', () => {
  it('#invite=base64url 형식으로 만들고 복원한다. 개수는 실리지 않는다', () => {
    const link = buildInvite('은상', INVITE_PRESETS[0], now);
    expect(link).toMatch(/^#invite=[A-Za-z0-9_-]+$/);
    const parsed = parseInvite(link, now);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.invite.name).toBe('은상');
      expect(Date.parse(parsed.invite.exp) - now.getTime()).toBe(72 * 60 * 60 * 1000);
      expect(parsed.invite).not.toHaveProperty('count');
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
