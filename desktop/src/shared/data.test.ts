import { describe, expect, it } from 'vitest';
import {
  EXPORT_PREFIX,
  LocalData,
  decodeExport,
  defaultLocalData,
  encodeBase64Url,
  encodeExport,
  mergeImport,
  normalizeLocalData,
} from './data';

const now = new Date(2026, 11, 18, 15, 0);

function sampleData(): LocalData {
  return {
    ...defaultLocalData(),
    days: {
      '2026-12-17': [new Date(2026, 11, 17, 9).getTime(), new Date(2026, 11, 17, 13).getTime()],
      '2026-12-18': [],
    },
    mode: 'reduce',
    quitCampaignOn: true,
    shareCount: true,
    myName: '은상',
    friends: [{ id: 'f1', name: '지호', msg: '응원해줘', cushionColor: '#F3E5C8' }],
    onboarded: true,
  };
}

describe('내보내기/가져오기 코드', () => {
  it('MORAK2. 접두사 + base64url로 인코딩되고 그대로 복원된다', () => {
    const code = encodeExport(sampleData(), now);
    expect(code.startsWith(EXPORT_PREFIX)).toBe(true);
    expect(code.slice(EXPORT_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.legacy).toBe(false);
    expect(decoded!.data).toEqual(sampleData());
    // 기록된 0(빈 배열)과 미기록(키 없음)이 구분돼 복원된다
    expect(decoded!.data.days['2026-12-18']).toEqual([]);
    expect(decoded!.data.days['2026-12-16']).toBeUndefined();
  });

  it('깨진 코드와 모르는 접두사는 거부한다', () => {
    expect(decodeExport('MORAK2.%%%')).toBeNull();
    expect(decodeExport('hello')).toBeNull();
    expect(decodeExport('')).toBeNull();
  });

  it('구버전 MORAK1 코드는 이름·친구만 가져오고 옛 개수 기록은 가져오지 않는다', () => {
    const legacy = {
      version: 1,
      days: { '2026-12-17': { count: 5, postponed: 2, uncounted: 1, stitch: true } },
      stitches: 7,
      settings: {
        cell: '점심 후 한 개비',
        myName: '은상',
        countModes: { f1: 'sealed' },
        friends: [{ id: 'f1', name: '지호', msg: '응원해줘', cushionColor: '#F3E5C8' }],
        cushionColor: '#BFD3DD',
      },
      onboarded: true,
    };
    const code = 'MORAK1.' + encodeBase64Url(JSON.stringify(legacy));
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.legacy).toBe(true);
    expect(decoded!.data.myName).toBe('은상');
    expect(decoded!.data.friends).toHaveLength(1);
    expect(decoded!.data.cushionColor).toBe('#BFD3DD');
    // 옛 개수를 가짜 시각으로 바꾸지 않고, 모드는 캐릭터 메신저으로 시작한다
    expect(decoded!.data.days).toEqual({});
    expect(decoded!.data.mode).toBe('messenger');
    expect(decoded!.data.shareCount).toBe(false);
  });
});

describe('구버전 저장값 마이그레이션', () => {
  it('기존 사용자는 프로필·친구·온보딩만 잇고 캐릭터 메신저이 기본이다', () => {
    const old = {
      days: { '2026-12-17': { count: 5, postponed: 1 } },
      stitches: 3,
      settings: { cell: '한 칸', myName: '은상', friends: [{ id: 'f1', name: '지호' }] },
      onboarded: true,
    };
    const data = normalizeLocalData(old);
    expect(data.mode).toBe('messenger');
    expect(data.days).toEqual({});
    expect(data.myName).toBe('은상');
    expect(data.friends).toHaveLength(1);
    expect(data.onboarded).toBe(true);
    expect(data.pacemakerOn).toBe(true);
    expect(data.shareCount).toBe(false);
  });

  it('깨진 값이면 기본값(캐릭터 메신저·공유 OFF·페이스메이커 ON)을 돌려준다', () => {
    expect(normalizeLocalData(null)).toEqual(defaultLocalData());
    expect(normalizeLocalData('x')).toEqual(defaultLocalData());
    expect(defaultLocalData().mode).toBe('messenger');
  });

  it('날짜 키와 어긋난 시각도 버리지 않고 정렬한다(시간대 이동 보존)', () => {
    const t1 = new Date(2026, 11, 17, 13).getTime();
    const t2 = new Date(2026, 11, 17, 9).getTime();
    const wrongDay = new Date(2026, 11, 16, 9).getTime();
    const data = normalizeLocalData({
      mode: 'quit',
      quitCampaignOn: true,
      days: { '2026-12-17': [t1, wrongDay, t2, '깨짐'], 'not-a-date': [t1] },
    });
    expect(data.days).toEqual({ '2026-12-17': [wrongDay, t2, t1] });
    expect(data.mode).toBe('quit');
  });
});

describe('가져오기 병합', () => {
  it('날짜별로 더 긴 시각 목록을 남기고 친구는 합집합, 온보딩은 기존 유지', () => {
    const local = sampleData();
    const importedData: LocalData = {
      ...defaultLocalData(),
      mode: 'quit',
      days: {
        // 로컬 2개 vs 가져온 3개 → 가져온 쪽
        '2026-12-17': [1, 2, 3].map((h) => new Date(2026, 11, 17, h + 7).getTime()),
        // 로컬 기록된 0 vs 가져온 1개 → 가져온 쪽
        '2026-12-18': [new Date(2026, 11, 18, 9).getTime()],
        // 새 날짜
        '2026-12-16': [new Date(2026, 11, 16, 9).getTime()],
      },
      friends: [{ id: 'f2', name: '서연' }],
      onboarded: false,
    };
    const result = mergeImport(local, {
      v: 2,
      exportedAt: now.toISOString(),
      data: importedData,
      legacy: false,
    });
    expect(result.daysTaken).toBe(3);
    expect(result.data.days['2026-12-17']).toHaveLength(3);
    expect(result.data.days['2026-12-18']).toHaveLength(1);
    expect(result.data.friends.map((f) => f.id).sort()).toEqual(['f1', 'f2']);
    expect(result.data.mode).toBe('quit');
    expect(result.data.onboarded).toBe(true);
  });

  it('길이가 같으면 합집합으로 맞추고 더 짧은 쪽은 기존을 유지한다', () => {
    const a = new Date(2026, 11, 17, 9).getTime();
    const b = new Date(2026, 11, 17, 13).getTime();
    const local: LocalData = { ...defaultLocalData(), mode: 'reduce', quitCampaignOn: true, days: { '2026-12-17': [a] } };
    const imported: LocalData = {
      ...defaultLocalData(),
      mode: 'reduce',
      quitCampaignOn: true,
      days: { '2026-12-17': [b] },
    };
    const result = mergeImport(local, {
      v: 2,
      exportedAt: now.toISOString(),
      data: imported,
      legacy: false,
    });
    expect(result.data.days['2026-12-17']).toEqual([a, b]);
  });
});

describe('공통 스키마·교차 호환·검증 실패', () => {
  const t9 = new Date(2026, 11, 17, 9).getTime();
  const t13 = new Date(2026, 11, 17, 13).getTime();
  const codeOf = (payload: unknown) =>
    EXPORT_PREFIX + encodeBase64Url(JSON.stringify(payload));

  it('내보내기 JSON은 공통 스키마 {v,exportedAt,quit,profile} 모양이다', () => {
    const code = encodeExport(sampleData(), now);
    const payload = JSON.parse(
      Buffer.from(code.slice(EXPORT_PREFIX.length), 'base64url').toString('utf-8'),
    );
    expect(Object.keys(payload).sort()).toEqual(['exportedAt', 'profile', 'quit', 'v']);
    expect(payload.v).toBe(2);
    expect(payload.quit.mode).toBe('reduce');
    expect(payload.quit.campaignOn).toBe(true);
    expect(payload.quit.shareCount).toBe(true);
    expect(payload.quit.paceVisible).toBe(true);
    expect(payload.quit.records['2026-12-17']).toEqual([t9, t13]);
    expect(payload.quit.records['2026-12-18']).toEqual([]);
    expect(payload.profile.name).toBe('은상');
    expect(payload.profile.cushionColor).toBe('#F3E5C8');
  });

  it('웹이 만든 공통 스키마 코드를 읽는다(기록·모드·공유·페이스·프로필)', () => {
    const code = codeOf({
      v: 2,
      exportedAt: now.toISOString(),
      quit: {
        mode: 'quit',
        shareCount: false,
        paceVisible: false,
        records: { '2026-12-17': [t13, t9], '2026-12-18': [] },
      },
      profile: { name: '은상', cushionColor: '#DCE7EF' },
    });
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.legacy).toBe(false);
    expect(decoded!.data.days).toEqual({ '2026-12-17': [t9, t13], '2026-12-18': [] });
    expect(decoded!.data.mode).toBe('quit');
    expect(decoded!.data.shareCount).toBe(false);
    expect(decoded!.data.pacemakerOn).toBe(false);
    expect(decoded!.data.myName).toBe('은상');
    // 코드에 없던 토글은 병합 때 지금 값을 유지한다
    const local = { ...sampleData(), pacemakerNameplate: false, pacemakerInConceal: true };
    const merged = mergeImport(local, decoded!);
    expect(merged.data.pacemakerNameplate).toBe(false);
    expect(merged.data.pacemakerInConceal).toBe(true);
    expect(merged.data.mode).toBe('quit');
  });

  it('웹 구형식(최상위 days/settings) 코드도 기록까지 읽는다', () => {
    const code = codeOf({
      v: 2,
      exportedAt: now.toISOString(),
      days: {
        '2026-12-17': { date: '2026-12-17', times: [t9, t13], updatedAt: t13 },
        '2026-12-16': { date: '2026-12-16', times: [], legacyCount: 5, updatedAt: t9 },
      },
      settings: { mode: 'reduce', shareCount: true, pacemaker: false },
      profile: { name: '은상', cushionColor: '#DCE7EF' },
      friends: [{ id: 'f1', name: '지호', message: '응원해줘', cushionColor: '#F3E5C8' }],
      onboardingDone: true,
    });
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.data.days).toEqual({ '2026-12-17': [t9, t13] }); // legacyCount 날은 0으로 만들지 않음
    expect(decoded!.data.mode).toBe('reduce');
    expect(decoded!.data.shareCount).toBe(true);
    expect(decoded!.data.pacemakerOn).toBe(false);
    expect(decoded!.data.friends[0].msg).toBe('응원해줘');
  });

  it('데스크톱 구형식({v:2,data}) 코드도 계속 읽는다', () => {
    const code = codeOf({ v: 2, exportedAt: now.toISOString(), data: sampleData() });
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.data).toEqual(sampleData());
  });

  it('검증 실패 코드는 기본값으로 바꾸지 않고 거부한다', () => {
    const bad: unknown[] = [
      {},
      { v: 3, exportedAt: now.toISOString(), quit: {}, profile: {} },
      { v: 2, quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: {} }, profile: { name: 'x' } }, // exportedAt 없음
      { v: 2, exportedAt: now.toISOString(), quit: { mode: 'bogus', shareCount: false, paceVisible: true, records: {} }, profile: { name: 'x' } },
      { v: 2, exportedAt: now.toISOString(), quit: { mode: 'reduce', shareCount: 'yes', paceVisible: true, records: {} }, profile: { name: 'x' } },
      { v: 2, exportedAt: now.toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: { '2026-02-30': [] } }, profile: { name: 'x' } },
      { v: 2, exportedAt: now.toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: { '2026-12-17': ['아홉시'] } }, profile: { name: 'x' } },
      { v: 2, exportedAt: now.toISOString(), quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: {} } }, // profile 없음
      { v: 2, exportedAt: now.toISOString(), data: { mode: 'bogus', days: {} } },
      { v: 2, exportedAt: now.toISOString(), data: { days: {} } }, // mode 없음
      { v: 2, exportedAt: now.toISOString(), days: { 'not-a-date': { times: [] } } },
      { v: 2, exportedAt: now.toISOString(), days: { '2026-12-17': { times: [null] } } },
    ];
    for (const payload of bad) {
      expect(decodeExport(codeOf(payload))).toBeNull();
    }
    expect(decodeExport('MORAK1.' + encodeBase64Url(JSON.stringify({})))).toBeNull();
    expect(decodeExport(EXPORT_PREFIX + encodeBase64Url(JSON.stringify([1, 2])))).toBeNull();
  });
});

describe('감연 캠페인 기본값·마이그레이션', () => {
  const t9 = new Date(2026, 11, 17, 9).getTime();

  it('신규 사용자는 캐릭터 메신저·캠페인 OFF로 시작한다', () => {
    expect(defaultLocalData().mode).toBe('messenger');
    expect(defaultLocalData().quitCampaignOn).toBe(false);
  });

  it('기존 reduce/quit 사용자는 켜진 상태와 기록이 유지된다', () => {
    for (const mode of ['reduce', 'quit'] as const) {
      const data = normalizeLocalData({ mode, days: { '2026-12-17': [t9] }, onboarded: true });
      expect(data.quitCampaignOn).toBe(true);
      expect(data.mode).toBe(mode);
      expect(data.days).toEqual({ '2026-12-17': [t9] });
    }
  });

  it('기존 messenger 사용자는 꺼진 상태로 유지되고 기록도 보존된다', () => {
    const data = normalizeLocalData({
      mode: 'messenger',
      days: { '2026-12-17': [t9] },
      onboarded: true,
    });
    expect(data.quitCampaignOn).toBe(false);
    expect(data.days).toEqual({ '2026-12-17': [t9] });
  });

  it('캠페인을 꺼도 세부 방식·기록은 남고, 내보내기는 유효 모드 messenger로 나간다', () => {
    const off: LocalData = {
      ...defaultLocalData(),
      mode: 'quit',
      quitCampaignOn: false,
      days: { '2026-12-17': [t9] },
      onboarded: true,
    };
    const restored = normalizeLocalData(JSON.parse(JSON.stringify(off)));
    expect(restored.quitCampaignOn).toBe(false);
    expect(restored.mode).toBe('quit');
    expect(restored.days).toEqual(off.days);
    const payload = JSON.parse(
      Buffer.from(encodeExport(off, now).slice(EXPORT_PREFIX.length), 'base64url').toString('utf-8'),
    );
    expect(payload.quit.mode).toBe('messenger');
    expect(payload.quit.campaignOn).toBe(false);
    expect(payload.quit.records).toEqual({ '2026-12-17': [t9] });
    const decoded = decodeExport(encodeExport(off, now));
    expect(decoded!.data.quitCampaignOn).toBe(false);
    expect(decoded!.data.days).toEqual(off.days);
  });

  it('campaignOn 없는 구버전 공통 코드는 mode로 켜짐을 잇는다', () => {
    const code =
      EXPORT_PREFIX +
      encodeBase64Url(
        JSON.stringify({
          v: 2,
          exportedAt: now.toISOString(),
          quit: { mode: 'reduce', shareCount: false, paceVisible: true, records: {} },
          profile: { name: '은상' },
        }),
      );
    expect(decodeExport(code)!.data.quitCampaignOn).toBe(true);
  });
});
