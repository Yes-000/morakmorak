import { describe, expect, it } from 'vitest';
import {
  buildActivityDetail,
  composeActivityText,
  detailLinkFor,
  parseServerGroup,
  shouldSyncActivity,
} from './serverApi';

describe('shouldSyncActivity', () => {
  it('처음부터 꺼져 있으면 서버에 보내지 않는다(다른 기기 공유를 지우지 않음)', () => {
    expect(shouldSyncActivity(null, { sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null })).toBe(false);
    expect(
      shouldSyncActivity({ sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null }, { sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null }),
    ).toBe(false);
  });

  it('공유를 켜면 보내고, 문구가 바뀔 때만 다시 보낸다', () => {
    expect(
      shouldSyncActivity({ sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null }, { sharing: true, label: null, detailSharing: false, detail: null, detailUrl: null }),
    ).toBe(true);
    expect(
      shouldSyncActivity(
        { sharing: true, label: 'Chrome 하는 중', detailSharing: false, detail: null, detailUrl: null },
        { sharing: true, label: '카카오톡 하는 중', detailSharing: false, detail: null, detailUrl: null },
      ),
    ).toBe(true);
    expect(
      shouldSyncActivity(
        { sharing: true, label: '카카오톡 하는 중', detailSharing: false, detail: null, detailUrl: null },
        { sharing: true, label: '카카오톡 하는 중', detailSharing: false, detail: null, detailUrl: null },
      ),
    ).toBe(false);
  });

  it('눈 토글·세부만 바뀌어도 보내고, 상위가 꺼져 있으면 눈만으로는 안 보낸다', () => {
    const on = {
      sharing: true, label: 'YouTube 하는 중',
      detailSharing: false, detail: null, detailUrl: null,
    };
    expect(shouldSyncActivity(on, {
      ...on, detailSharing: true, detail: '♪ 어떤 영상',
      detailUrl: 'https://www.youtube.com/watch?v=abc',
    })).toBe(true);
    expect(shouldSyncActivity(
      { ...on, detailSharing: true, detail: '♪ 어떤 영상', detailUrl: null },
      { ...on, detailSharing: true, detail: '♪ 다른 영상', detailUrl: null },
    )).toBe(true);
    expect(shouldSyncActivity(
      { sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null },
      { sharing: false, label: null, detailSharing: true, detail: null, detailUrl: null },
    )).toBe(false);
  });

  it('켜짐에서 꺼짐으로 바뀌면 삭제 PUT을 보낸다', () => {
    expect(
      shouldSyncActivity(
        { sharing: true, label: '카카오톡 하는 중', detailSharing: false, detail: null, detailUrl: null },
        { sharing: false, label: null, detailSharing: false, detail: null, detailUrl: null },
      ),
    ).toBe(true);
  });
});

describe('parseServerGroup', () => {
  it('고정 그룹코드(inviteCode)를 그룹 목록 응답에서 그대로 읽는다', () => {
    const group = parseServerGroup({
      id: 'g1', name: '그룹', inviteCode: 'AB34CD56YZ78', members: [],
    });
    expect(group?.inviteCode).toBe('AB34CD56YZ78');
    expect(parseServerGroup({ id: 'g1', name: '그룹', members: [] })?.inviteCode)
      .toBeNull();
    expect(
      parseServerGroup({ id: 'g1', name: '그룹', inviteCode: 123, members: [] })
        ?.inviteCode,
    ).toBeNull();
  });

  it('상대 활동 문구를 버리지 않고 파싱한다(호버 알약용)', () => {
    const group = parseServerGroup({
      id: 'g1',
      name: '그룹',
      members: [
        {
          id: 'u1', name: '친구', role: 'member',
          activityShare: true, activity: '카카오톡 하는 중',
        },
        { id: 'u2', name: '다른친구', role: 'member', activity: null },
        { id: 'u3', name: '셋째', role: 'member' },
      ],
    });
    expect(group?.members[0].activity).toBe('카카오톡 하는 중');
    expect(group?.members[1].activity).toBeNull();
    expect(group?.members[2].activity).toBeNull();
  });

  it('세부는 눈을 뜬 멤버만 상위 뒤에 붙는다', () => {
    const group = parseServerGroup({
      id: 'g1',
      name: '그룹',
      members: [
        {
          id: 'u1', name: '눈뜬친구', role: 'member',
          activityShare: true, activity: 'YouTube 하는 중',
          activityDetailShare: true, activityDetail: '♪ 어떤 영상',
          activityDetailUrl: 'https://www.youtube.com/watch?v=abc',
        },
        {
          id: 'u2', name: '눈감은친구', role: 'member',
          activityShare: true, activity: 'YouTube 하는 중',
          activityDetailShare: false, activityDetail: '♪ 어떤 영상',
          activityDetailUrl: 'https://www.youtube.com/watch?v=abc',
        },
        {
          id: 'u3', name: '비공개친구', role: 'member',
          activityShare: false, activity: 'YouTube 하는 중',
          activityDetailShare: true, activityDetail: '♪ 어떤 영상',
        },
      ],
    });
    expect(group?.members[0].activity).toBe('YouTube 하는 중 · ♪ 어떤 영상');
    expect(group?.members[0].activityLink)
      .toBe('https://www.youtube.com/watch?v=abc');
    expect(group?.members[1].activity).toBe('YouTube 하는 중');
    // 세부 숨김이면 링크도 숨는다.
    expect(group?.members[1].activityLink).toBeNull();
    expect(group?.members[2].activity).toBeNull();
    expect(group?.members[2].activityLink).toBeNull();
  });
});

describe('buildActivityDetail/composeActivityText', () => {
  it('곡명은 세부로 분리되고 40자 상한을 지킨다', () => {
    expect(buildActivityDetail(true, '아이유 — 밤편지')).toBe('♪ 아이유 — 밤편지');
    expect(buildActivityDetail(false, '아이유 — 밤편지')).toBeNull();
    expect(buildActivityDetail(true, '  ')).toBeNull();
    expect([...(buildActivityDetail(true, '나'.repeat(60)) ?? '')].length)
      .toBeLessThanOrEqual(40);
  });

  it('실제 링크가 없으면 이름 검색 링크로 폴백하고, 세부가 없으면 링크도 없다', () => {
    expect(detailLinkFor('♪ 아이유 — 밤편지', 'https://example.com/song'))
      .toBe('https://example.com/song');
    expect(detailLinkFor('♪ 아이유 — 밤편지', null)).toBe(
      'https://www.youtube.com/results?search_query=' +
        encodeURIComponent('아이유 — 밤편지'),
    );
    expect(detailLinkFor('♪ 곡', 'javascript:alert(1)')).toContain(
      'youtube.com/results',
    );
    expect(detailLinkFor(null, 'https://example.com/song')).toBeNull();
  });

  it('세부 허용이 없으면 상위만 보여준다', () => {
    expect(composeActivityText('Chrome 하는 중', null)).toBe('Chrome 하는 중');
    expect(composeActivityText('Chrome 하는 중', '♪ 곡명'))
      .toBe('Chrome 하는 중 · ♪ 곡명');
    expect(composeActivityText(null, null)).toBeNull();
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
      shareCount: 5,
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
    expect(parsed?.shareCount).toBe(5);
    expect(parsed?.liked).toBe(true);
    expect(parsed?.status).toBe('pending_review');
    expect(parsed?.palette).toEqual(['#FAB9BE']);
  });

  it('shareCount가 없는 옛 응답은 0으로 폴백한다', () => {
    const parsed = parseSharedCharacter({ ...body, id: 'char-old', likeCount: 3 });
    expect(parsed?.shareCount).toBe(0);
    expect(parsed?.rank).toBeNull();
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

describe('safeStorage 토큰 보관', () => {
  it('구버전 localStorage 평문을 safeStorage로 옮기고 지운다', async () => {
    const store = new Map<string, string>([['morakmorak:auth-token', 'legacy-token-1234567890']]);
    const g = globalThis as Record<string, unknown>;
    const origLocal = g.localStorage;
    const origWindow = g.window;
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    let saved: string | null = null;
    g.window = {
      morak: {
        getAuthToken: async () => null,
        setAuthToken: async (t: string) => { saved = t; return true; },
        clearAuthToken: async () => { saved = null; },
      },
    };
    try {
      const { clearAuthToken, initAuthToken, loadToken } = await import('./serverApi');
      expect(await initAuthToken()).toBe(true);
      expect(saved).toBe('legacy-token-1234567890');
      expect(store.has('morakmorak:auth-token')).toBe(false);
      expect(loadToken()).toBe('legacy-token-1234567890'); // 메모리 캐시
      await clearAuthToken();
      expect(loadToken()).toBeNull();
      expect(saved).toBeNull();
    } finally {
      g.localStorage = origLocal;
      g.window = origWindow;
    }
  });
});
