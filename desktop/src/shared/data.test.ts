import { describe, expect, it } from 'vitest';
import {
  EXPORT_PREFIX,
  LocalData,
  decodeExport,
  defaultSettings,
  emptyDay,
  encodeExport,
  grantStitch,
  mergeImport,
  weeklySummary,
} from './data';

const now = new Date('2026-12-17T12:00:00.000Z');

function sampleData(): LocalData {
  return {
    days: {
      '2026-12-16': {
        count: 5,
        postponed: 2,
        uncounted: 1,
        stitch: true,
        slot: '점심 후 한 개비, 물 먼저 마시고 3분 앉아 있기',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
      '2026-12-17': { ...emptyDay(now), count: null, postponed: 1 },
    },
    stitches: 7,
    settings: { ...defaultSettings(), myName: '은상', countModes: { f1: 'sealed' } },
    onboarded: true,
  };
}

describe('내보내기/가져오기 코드 규격', () => {
  it('접두사 + base64url 형식으로 인코딩되고 그대로 복원된다', () => {
    const code = encodeExport(sampleData(), now);
    expect(code.startsWith(EXPORT_PREFIX)).toBe(true);
    expect(code.slice(EXPORT_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeExport(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.version).toBe(1);
    expect(decoded!.exportedAt).toBe(now.toISOString());
    expect(decoded!.days['2026-12-16'].count).toBe(5);
    expect(decoded!.days['2026-12-17'].count).toBeNull();
    expect(decoded!.stitches).toBe(7);
    expect(decoded!.settings.myName).toBe('은상');
    expect(decoded!.settings.countModes).toEqual({ f1: 'sealed' });
  });

  it('형식이 틀린 코드는 거부한다', () => {
    expect(decodeExport('')).toBeNull();
    expect(decodeExport('morakmorak:v1:!!!')).toBeNull();
    expect(decodeExport('다른접두사:abc')).toBeNull();
    // version이 1이 아닌 코드
    const v2 =
      EXPORT_PREFIX +
      Buffer.from(JSON.stringify({ version: 2, exportedAt: 'x', days: {}, stitches: 0, settings: {} })).toString('base64url');
    expect(decodeExport(v2)).toBeNull();
    // 날짜 키가 잘못된 코드
    const badDay =
      EXPORT_PREFIX +
      Buffer.from(
        JSON.stringify({
          version: 1,
          exportedAt: now.toISOString(),
          days: { '2026/12/17': emptyDay(now) },
          stitches: 0,
          settings: {},
        }),
      ).toString('base64url');
    expect(decodeExport(badDay)).toBeNull();
  });
});

describe('mergeImport 충돌 규칙', () => {
  it('날짜별 더 최근 updatedAt가 이기고, 동률이면 기존을 유지한다', () => {
    const local = sampleData();
    const imported = decodeExport(
      encodeExport(
        {
          days: {
            // 더 최근 → 가져온 값 승리
            '2026-12-16': { count: 3, postponed: 4, uncounted: 0, stitch: true, updatedAt: '2026-12-16T11:00:00.000Z' },
            // 더 오래됨 → 기존 유지
            '2026-12-17': { count: 9, postponed: 0, uncounted: 0, stitch: false, updatedAt: '2026-12-17T11:00:00.000Z' },
            // 새 날짜 → 들어옴
            '2026-12-15': { count: 6, postponed: 1, uncounted: 0, stitch: true, updatedAt: '2026-12-15T10:00:00.000Z' },
          },
          stitches: 3,
          settings: { ...defaultSettings(), myName: '가져온이름' },
          onboarded: false,
        },
        now,
      ),
    )!;
    const { data, daysTaken, daysKept } = mergeImport(local, imported);
    expect(data.days['2026-12-16'].count).toBe(3);
    expect(data.days['2026-12-17'].count).toBeNull();
    expect(data.days['2026-12-15'].count).toBe(6);
    expect(daysTaken).toBe(2);
    expect(daysKept).toBe(1);
  });

  it('stitches는 큰 값, 설정은 가져온 값, 온보딩 상태는 기존 유지', () => {
    const local = sampleData(); // stitches 7, onboarded true
    const imported = decodeExport(
      encodeExport({ ...sampleData(), stitches: 12, onboarded: false }, now),
    )!;
    const { data } = mergeImport(local, imported);
    expect(data.stitches).toBe(12);
    expect(data.onboarded).toBe(true);

    const smaller = decodeExport(encodeExport({ ...sampleData(), stitches: 2 }, now))!;
    expect(mergeImport(local, smaller).data.stitches).toBe(7);
  });
});

describe('grantStitch', () => {
  it('하루 첫 돌아옴에만 한 땀을 지급하고 두 번째는 늘지 않는다', () => {
    const data = { ...sampleData(), days: {}, stitches: 0 };
    const first = grantStitch(data, '2026-12-17', now);
    expect(first.granted).toBe(true);
    expect(first.data.stitches).toBe(1);
    expect(first.data.days['2026-12-17'].stitch).toBe(true);
    const second = grantStitch(first.data, '2026-12-17', now);
    expect(second.granted).toBe(false);
    expect(second.data.stitches).toBe(1);
  });
});

describe('weeklySummary', () => {
  it('미룬 횟수가 먼저, 개수는 뒤에, 기록 없는 날은 0으로 세지 않는다', () => {
    const days = {
      '2026-12-15': { count: 5, postponed: 2, uncounted: 0, stitch: true, updatedAt: '2026-12-15T10:00:00Z' },
      '2026-12-17': { count: null, postponed: 1, uncounted: 0, stitch: true, updatedAt: '2026-12-17T10:00:00Z' },
    };
    const s = weeklySummary(days, '2026-12-17', '한 칸 문장');
    expect(s.keys).toHaveLength(7);
    expect(s.keys[0]).toBe('2026-12-11');
    expect(s.postponedTotal).toBe(3);
    expect(s.countTotal).toBe(5);
    expect(s.recordedDays).toBe(1);
    expect(s.line.indexOf('미뤘어요')).toBeLessThan(s.line.indexOf('개비'));
    expect(s.line).not.toMatch(/실패|등급|점수/);
  });

  it('기록이 전혀 없어도 실패 문구 없이 조용한 한 줄을 준다', () => {
    const s = weeklySummary({}, '2026-12-17', '한 칸 문장');
    expect(s.postponedTotal).toBe(0);
    expect(s.line).toContain('조용했어요');
    expect(s.line).not.toMatch(/실패|0개비/);
    expect(s.suggestion).toContain('한 칸 문장');
  });
});
