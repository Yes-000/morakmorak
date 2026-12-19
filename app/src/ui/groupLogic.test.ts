import { describe, expect, it } from 'vitest';
import type { ServerGroup, ServerGroupMember } from '../application/api';
import {
  MAX_VISIBLE_GROUPS,
  canEnableVisible,
  normalizeColor,
  normalizePresence,
  normalizeVariant,
  remainingInviteSlots,
  visibleGroupCount,
  memberActivity,
  memberActivityLink,
  visibleRealMembers,
  formatInviteExpiry,
  inviteExpiryMs,
  appendGroup,
  isTempGroupId,
  mergeServerGroups,
  patchGroup,
  removeGroup,
  removeGroupMemberLocal,
  replaceGroup,
  restoreGroup,
  restoreGroupMember,
  maskGroupCode,
} from './groupLogic';

function member(id: string, partial: Partial<ServerGroupMember> = {}): ServerGroupMember {
  return {
    id,
    name: `친구${id}`,
    role: 'member',
    characterVariant: 'cloud',
    characterColor: '#afd0ee',
    presence: 'online',
    ...partial,
  };
}

function group(id: string, partial: Partial<ServerGroup> = {}): ServerGroup {
  return {
    id,
    name: `그룹${id}`,
    ownerId: 'me',
    role: 'owner',
    memberCount: 1,
    capacity: 5,
    visible: false,
    inviteExpiresAt: null,
    members: [member('me', { role: 'owner' })],
    ...partial,
  };
}

describe('표시 그룹 2개 제한', () => {
  it('표시가 0~1개면 새로 켤 수 있고 2개면 막는다', () => {
    expect(MAX_VISIBLE_GROUPS).toBe(2);
    expect(canEnableVisible([group('a'), group('b')], 'a')).toBe(true);
    expect(
      canEnableVisible([group('a', { visible: true }), group('b')], 'b'),
    ).toBe(true);
    const two = [
      group('a', { visible: true }),
      group('b', { visible: true }),
      group('c'),
    ];
    expect(visibleGroupCount(two)).toBe(2);
    expect(canEnableVisible(two, 'c')).toBe(false);
  });

  it('이미 켜진 그룹은 상한에 닿아도 켜진 상태로 둘 수 있다', () => {
    const two = [group('a', { visible: true }), group('b', { visible: true })];
    expect(canEnableVisible(two, 'a')).toBe(true);
    expect(canEnableVisible(two, '없는그룹')).toBe(false);
  });
});

describe('표시 그룹 멤버 명단', () => {
  it('본인을 빼고, 숨긴 그룹은 제외하고, 중복 멤버는 한 번만 올린다', () => {
    const groups = [
      group('a', {
        visible: true,
        members: [member('me'), member('u1'), member('u2')],
      }),
      group('b', {
        visible: true,
        members: [member('me'), member('u2'), member('u3')],
      }),
      group('c', { visible: false, members: [member('me'), member('u4')] }),
    ];
    const result = visibleRealMembers(groups, 'me');
    expect(result.map((m) => m.id)).toEqual(['u1', 'u2', 'u3']);
    // 중복 멤버 u2는 먼저 표시된 그룹(a) 소속으로 상호작용한다.
    expect(result.find((m) => m.id === 'u2')?.groupId).toBe('a');
  });

  it('캐릭터 종류·색·상태가 깨졌으면 안전한 기본값으로 보정한다', () => {
    const groups = [
      group('a', {
        visible: true,
        members: [
          member('me'),
          member('u1', {
            characterVariant: 'dragon',
            characterColor: 'red;evil',
            presence: 'busy',
          }),
        ],
      }),
    ];
    const [real] = visibleRealMembers(groups, 'me');
    expect(real.variant).toBe('cushion');
    expect(real.color).toBe('#fdeeda');
    expect(real.presence).toBe('offline');
    expect(normalizeVariant('bun')).toBe('bun');
    expect(normalizeColor('#AFD0EE')).toBe('#afd0ee');
    expect(normalizePresence('away')).toBe('away');
  });

  it('멤버의 자체 도트 캐릭터를 무대 명단에 싣고 깨진 값은 프리셋 폴백한다', () => {
    const custom = {
      source: 'mine' as const,
      id: 'copy-1',
      name: '몽실이',
      size: 14 as const,
      palette: ['#FF0000'],
      pixels: '0' + '.'.repeat(195),
    };
    const groups = [
      group('a', {
        visible: true,
        members: [
          member('me'),
          member('u1', { customCharacter: custom }),
          member('u2', {
            customCharacter: { ...custom, pixels: '짧음' } as never,
          }),
          member('u3'),
        ],
      }),
    ];
    const result = visibleRealMembers(groups, 'me');
    expect(result.find((m) => m.id === 'u1')?.customCharacter?.name).toBe('몽실이');
    expect(result.find((m) => m.id === 'u2')?.customCharacter).toBeNull();
    expect(result.find((m) => m.id === 'u3')?.customCharacter).toBeNull();
  });
});

describe('정원 5명', () => {
  it('남은 초대 자리는 본인 포함 정원 기준으로 센다', () => {
    expect(remainingInviteSlots(group('a', { memberCount: 1 }))).toBe(4);
    expect(remainingInviteSlots(group('a', { memberCount: 3 }))).toBe(2);
    expect(remainingInviteSlots(group('a', { memberCount: 5 }))).toBe(0);
    // memberCount가 낡았어도 실제 멤버 목록보다 적게 세지 않는다.
    expect(
      remainingInviteSlots(
        group('a', {
          memberCount: 1,
          members: [member('me'), member('u1'), member('u2'), member('u3'), member('u4')],
        }),
      ),
    ).toBe(0);
  });
});

describe('그룹 멤버 활동 공유', () => {
  it('공유를 켠 경우에만 활동 문구를 돌려준다', () => {
    expect(memberActivity(member('u1', { activityShare: true, activity: '코딩 중' }))).toBe('코딩 중');
    expect(memberActivity(member('u1', { activityShare: 1, activity: '코딩 중' }))).toBe('코딩 중');
    expect(memberActivity(member('u1', { activity_share: true, activity: '코딩 중' }))).toBe('코딩 중');
  });

  it('꺼져 있으면 문구가 실려 와도 표시하지 않는다(기본 꺼짐)', () => {
    expect(memberActivity(member('u1', { activityShare: false, activity: '코딩 중' }))).toBeNull();
    expect(memberActivity(member('u1', { activity: '코딩 중' }))).toBeNull();
    expect(memberActivity(member('u1', { activityShare: true, activity: null }))).toBeNull();
    expect(memberActivity(member('u1', { activityShare: true, activity: '  ' }))).toBeNull();
  });

  it('세부는 눈을 뜬 멤버만 상위 뒤에 붙는다', () => {
    const upper = { activityShare: true, activity: 'YouTube 하는 중' };
    // 눈 감음(기본): 서버가 세부를 실어 보내도 표시하지 않는다.
    expect(memberActivity(member('u1', {
      ...upper, activityDetailShare: false, activityDetail: '♪ 어떤 영상',
    }))).toBe('YouTube 하는 중');
    expect(memberActivity(member('u1', {
      ...upper, activityDetail: '♪ 어떤 영상',
    }))).toBe('YouTube 하는 중');
    // 눈 뜸: 세부까지.
    expect(memberActivity(member('u1', {
      ...upper, activityDetailShare: true, activityDetail: '♪ 어떤 영상',
    }))).toBe('YouTube 하는 중 · ♪ 어떤 영상');
    expect(memberActivity(member('u1', {
      ...upper, activity_detail_share: 1, activityDetail: '♪ 어떤 영상',
    }))).toBe('YouTube 하는 중 · ♪ 어떤 영상');
    // 세부 링크도 같은 게이트: 눈 감으면 링크도 숨고, 뜨면 실제 링크.
    expect(memberActivityLink(member('u1', {
      ...upper, activityDetailShare: false, activityDetail: '♪ 어떤 영상',
      activityDetailUrl: 'https://www.youtube.com/watch?v=abc',
    }))).toBeNull();
    expect(memberActivityLink(member('u1', {
      ...upper, activityDetailShare: true, activityDetail: '♪ 어떤 영상',
      activityDetailUrl: 'https://www.youtube.com/watch?v=abc',
    }))).toBe('https://www.youtube.com/watch?v=abc');
    expect(memberActivityLink(member('u1', {
      ...upper, activityDetailShare: true, activityDetail: '♪ 어떤 영상',
    }))).toContain('youtube.com/results');
    // 상위 꺼짐이면 세부 허용이어도 아무것도 안 보인다.
    expect(memberActivity(member('u1', {
      activityShare: false, activity: 'YouTube 하는 중',
      activityDetailShare: true, activityDetail: '♪ 어떤 영상',
    }))).toBeNull();
  });

  it('무대 명단에 활동이 실린다', () => {
    const groups = [
      group('a', {
        visible: true,
        members: [
          member('me'),
          member('u1', { activityShare: true, activity: '산책 중' }),
          member('u2', { activityShare: false, activity: null }),
        ],
      }),
    ];
    const result = visibleRealMembers(groups, 'me');
    expect(result.find((m) => m.id === 'u1')?.activity).toBe('산책 중');
    expect(result.find((m) => m.id === 'u2')?.activity).toBeNull();
  });
});

describe('그룹코드 만료 날짜 표시', () => {
  it('숫자 타임스탬프를 "12월 26일까지"로 보여준다', () => {
    const ms = new Date(2026, 11, 26, 16, 9).getTime();
    expect(formatInviteExpiry(ms)).toBe('12월 26일까지');
  });

  it('숫자 문자열·초 단위·ISO 문자열도 같은 날짜로 읽는다', () => {
    const ms = new Date(2026, 11, 26, 16, 9).getTime();
    expect(formatInviteExpiry(String(ms))).toBe('12월 26일까지');
    expect(formatInviteExpiry(Math.floor(ms / 1000))).toBe('12월 26일까지');
    expect(formatInviteExpiry(new Date(ms).toISOString())).toBe('12월 26일까지');
    expect(inviteExpiryMs(String(ms))).toBe(ms);
  });

  it('없거나 깨진 값은 null이라 숫자 타임스탬프가 화면에 새지 않는다', () => {
    expect(formatInviteExpiry(null)).toBeNull();
    expect(formatInviteExpiry(undefined)).toBeNull();
    expect(formatInviteExpiry('')).toBeNull();
    expect(formatInviteExpiry('not-a-date')).toBeNull();
    expect(inviteExpiryMs(0)).toBeNull();
  });
});

describe('낙관적 업데이트 목록 연산', () => {
  it('임시 카드를 붙이고 서버 그룹으로 그 자리에서 교체한다', () => {
    const temp = group('temp:abc', { name: '새 그룹' });
    const withTemp = appendGroup([group('a')], temp);
    expect(withTemp.map((g) => g.id)).toEqual(['a', 'temp:abc']);
    expect(isTempGroupId('temp:abc')).toBe(true);
    expect(isTempGroupId('a')).toBe(false);
    // 같은 id를 또 붙여도 중복 카드가 생기지 않는다.
    expect(appendGroup(withTemp, temp)).toHaveLength(2);

    const server = group('real-1', { name: '새 그룹' });
    expect(replaceGroup(withTemp, 'temp:abc', server).map((g) => g.id)).toEqual([
      'a',
      'real-1',
    ]);
  });

  it('폴링이 먼저 서버 그룹을 가져왔으면 임시 카드만 지운다', () => {
    const server = group('real-1');
    const list = [group('a'), group('temp:abc'), server];
    expect(replaceGroup(list, 'temp:abc', server).map((g) => g.id)).toEqual([
      'a',
      'real-1',
    ]);
    // 임시 카드가 폴링에 덮여 사라졌으면 서버 그룹을 끝에 붙인다.
    expect(replaceGroup([group('a')], 'temp:abc', server).map((g) => g.id)).toEqual([
      'a',
      'real-1',
    ]);
  });

  it('삭제/나가기는 즉시 지우고 실패하면 원래 자리에 되돌린다', () => {
    const list = [group('a'), group('b'), group('c')];
    const removed = removeGroup(list, 'b');
    expect(removed.map((g) => g.id)).toEqual(['a', 'c']);
    expect(restoreGroup(removed, list[1], 1).map((g) => g.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    // 이미 돌아와 있으면 중복으로 넣지 않는다.
    expect(restoreGroup(list, list[1], 1)).toHaveLength(3);
  });

  it('이름변경·표시토글은 해당 그룹만 바꾸고 역패치로 되돌린다', () => {
    const list = [group('a', { name: '옛 이름' }), group('b')];
    const renamed = patchGroup(list, 'a', { name: '새 이름', visible: true });
    expect(renamed[0]).toMatchObject({ name: '새 이름', visible: true });
    expect(renamed[1]).toBe(list[1]);
    const rolledBack = patchGroup(renamed, 'a', { name: '옛 이름', visible: false });
    expect(rolledBack[0]).toMatchObject({ name: '옛 이름', visible: false });
    // 원본은 건드리지 않는다.
    expect(list[0].name).toBe('옛 이름');
  });

  it('멤버 내보내기는 인원 수까지 맞추고 실패하면 멤버를 되돌린다', () => {
    const members = [member('me', { role: 'owner' }), member('u1'), member('u2')];
    const list = [group('a', { members, memberCount: 3 })];
    const kicked = removeGroupMemberLocal(list, 'a', 'u1');
    expect(kicked[0].members.map((m) => m.id)).toEqual(['me', 'u2']);
    expect(kicked[0].memberCount).toBe(2);
    const restored = restoreGroupMember(kicked, 'a', members[1], 1);
    expect(restored[0].members.map((m) => m.id)).toEqual(['me', 'u1', 'u2']);
    expect(restored[0].memberCount).toBe(3);
  });

  it('서버 목록으로 교체해도 생성 중인 임시 카드는 남는다', () => {
    const prev = [group('a'), group('temp:abc')];
    const merged = mergeServerGroups([group('a'), group('b')], prev);
    expect(merged.map((g) => g.id)).toEqual(['a', 'b', 'temp:abc']);
    expect(mergeServerGroups([group('a')], [group('a')]).map((g) => g.id)).toEqual([
      'a',
    ]);
  });
});

describe('그룹코드 마스킹', () => {
  it('마지막 두 글자만 남기고 가린다', () => {
    expect(maskGroupCode('ABCD-EFGH-JKLM')).toBe('••••-••••-••LM');
    expect(maskGroupCode('')).toBe('••••-••••-••••');
  });
});
