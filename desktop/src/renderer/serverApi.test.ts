import { describe, expect, it } from 'vitest';
import { parseServerGroup, shouldSyncActivity } from './serverApi';

describe('shouldSyncActivity', () => {
  it('처음부터 꺼져 있으면 서버에 보내지 않는다(다른 기기 공유를 지우지 않음)', () => {
    expect(shouldSyncActivity(null, { sharing: false, label: null })).toBe(false);
    expect(
      shouldSyncActivity({ sharing: false, label: null }, { sharing: false, label: null }),
    ).toBe(false);
  });

  it('공유를 켜면 보내고, 문구가 바뀔 때만 다시 보낸다', () => {
    expect(
      shouldSyncActivity({ sharing: false, label: null }, { sharing: true, label: null }),
    ).toBe(true);
    expect(
      shouldSyncActivity(
        { sharing: true, label: 'Chrome 하는 중' },
        { sharing: true, label: '카카오톡 하는 중' },
      ),
    ).toBe(true);
    expect(
      shouldSyncActivity(
        { sharing: true, label: '카카오톡 하는 중' },
        { sharing: true, label: '카카오톡 하는 중' },
      ),
    ).toBe(false);
  });

  it('켜짐에서 꺼짐으로 바뀌면 삭제 PUT을 보낸다', () => {
    expect(
      shouldSyncActivity(
        { sharing: true, label: '카카오톡 하는 중' },
        { sharing: false, label: null },
      ),
    ).toBe(true);
  });
});

describe('parseServerGroup', () => {
  it('상대 활동 문구를 버리지 않고 파싱한다(호버 알약용)', () => {
    const group = parseServerGroup({
      id: 'g1',
      name: '그룹',
      members: [
        { id: 'u1', name: '친구', role: 'member', activity: '카카오톡 하는 중' },
        { id: 'u2', name: '다른친구', role: 'member', activity: null },
        { id: 'u3', name: '셋째', role: 'member' },
      ],
    });
    expect(group?.members[0].activity).toBe('카카오톡 하는 중');
    expect(group?.members[1].activity).toBeNull();
    expect(group?.members[2].activity).toBeNull();
  });
});

import { parseMyCustomCharacter, parseSharedCharacter } from './serverApi';

describe('도트 캐릭터 파싱', () => {
  const body = {
    name: '떡',
    size: 14,
    palette: ['#fab9be'],
    pixels: '0' + '.'.repeat(195),
  };

  it('공유 캐릭터의 랭킹·좋아요·즐겨찾기·심사 상태를 읽는다', () => {
    const parsed = parseSharedCharacter({
      ...body,
      id: 'char-1',
      author: { id: 'u1', name: '은상' },
      mine: true,
      likeCount: 12,
      favoriteCount: 3,
      liked: true,
      favorited: false,
      rank: 1,
      status: 'pending_review',
      moderationNote: null,
      createdAt: 1,
      updatedAt: 2,
    });
    expect(parsed?.rank).toBe(1);
    expect(parsed?.liked).toBe(true);
    expect(parsed?.status).toBe('pending_review');
    expect(parsed?.palette).toEqual(['#FAB9BE']);
  });

  it('깨진 픽셀·팔레트 범위 밖 인덱스는 버린다', () => {
    expect(parseSharedCharacter({ ...body, id: 'x', pixels: '1'.repeat(196) })).toBeNull();
    expect(parseMyCustomCharacter({ ...body, id: 'x', size: 15 })).toBeNull();
  });

  it('내 복사본의 출처·적용 여부를 읽는다', () => {
    const parsed = parseMyCustomCharacter({
      ...body,
      id: 'copy-1',
      sourceSharedCharacterId: 'char-1',
      applied: true,
      createdAt: 1,
      updatedAt: 2,
    });
    expect(parsed?.sourceSharedCharacterId).toBe('char-1');
    expect(parsed?.applied).toBe(true);
  });

  it('그룹 멤버의 적용 도트 캐릭터를 읽고, 없으면 null 폴백', () => {
    const group = parseServerGroup({
      id: 'g1',
      name: '그룹',
      members: [
        {
          id: 'u1',
          name: '친구',
          role: 'member',
          customCharacter: { ...body, source: 'shared', id: 'char-1' },
        },
        { id: 'u2', name: '둘째', role: 'member', customCharacter: null },
      ],
    });
    expect(group?.members[0].customCharacter?.name).toBe('떡');
    expect(group?.members[1].customCharacter).toBeNull();
  });
});
