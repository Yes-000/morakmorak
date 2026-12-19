import { describe, expect, it } from 'vitest';
import {
  OFFLINE_IDLE_MS,
  PRESENCE_LABEL,
  effectiveIdleMs,
  judgeAutoPresence,
  resolveEffectivePresence,
} from './presence';

const MIN = 60_000;
const NOW = 1_700_000_000_000;

describe('상태 라벨', () => {
  it('활동중/자리비움/오프라인으로 통일한다', () => {
    expect(PRESENCE_LABEL).toEqual({
      online: '활동중',
      away: '자리비움',
      offline: '오프라인',
    });
  });
});

describe('유효 유휴 시간', () => {
  it('시스템 유휴가 없으면 이 창 상호작용만으로 센다', () => {
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: NOW - 3 * MIN,
        systemIdleSeconds: null,
        systemIdleReceivedAtMs: null,
      }),
    ).toBe(3 * MIN);
  });

  it('다른 앱에서 일하는 중이면(시스템 유휴 짧음) 이 창을 안 건드려도 활동으로 본다', () => {
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: NOW - 30 * MIN,
        systemIdleSeconds: 10,
        systemIdleReceivedAtMs: NOW,
      }),
    ).toBe(10_000);
  });

  it('이 창을 방금 건드렸으면 시스템 값이 오래됐어도 그쪽이 이긴다', () => {
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: NOW - 1_000,
        systemIdleSeconds: 3600,
        systemIdleReceivedAtMs: NOW,
      }),
    ).toBe(1_000);
  });

  it('시스템 유휴는 받은 뒤 지난 시간만큼 이어서 센다', () => {
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: null,
        systemIdleSeconds: 240,
        systemIdleReceivedAtMs: NOW - 30_000,
      }),
    ).toBe(270_000);
  });

  it('아는 신호가 없으면 무한대로, 미래·깨진 값은 보정한다', () => {
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: null,
        systemIdleSeconds: null,
        systemIdleReceivedAtMs: null,
      }),
    ).toBe(Number.POSITIVE_INFINITY);
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: NOW + 5_000,
        systemIdleSeconds: -3,
        systemIdleReceivedAtMs: NOW,
      }),
    ).toBe(0);
    expect(
      effectiveIdleMs({
        nowMs: NOW,
        lastInteractionAtMs: Number.NaN,
        systemIdleSeconds: Number.NaN,
        systemIdleReceivedAtMs: null,
      }),
    ).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('자동 판정', () => {
  it('기준 시간 전에는 활동중, 닿으면 자리비움, 1시간이면 오프라인', () => {
    expect(judgeAutoPresence(0, 5)).toBe('online');
    expect(judgeAutoPresence(5 * MIN - 1, 5)).toBe('online');
    expect(judgeAutoPresence(5 * MIN, 5)).toBe('away');
    expect(judgeAutoPresence(OFFLINE_IDLE_MS - 1, 5)).toBe('away');
    expect(judgeAutoPresence(OFFLINE_IDLE_MS, 5)).toBe('offline');
    expect(judgeAutoPresence(3 * OFFLINE_IDLE_MS, 5)).toBe('offline');
  });

  it('awayMinutes가 0이면 자리비움 전환만 끄고 1시간 오프라인은 유지한다', () => {
    expect(judgeAutoPresence(30 * MIN, 0)).toBe('online');
    expect(judgeAutoPresence(OFFLINE_IDLE_MS, 0)).toBe('offline');
  });

  it('awayMinutes를 바꾸면 자리비움 기준이 따라간다', () => {
    expect(judgeAutoPresence(10 * MIN, 15)).toBe('online');
    expect(judgeAutoPresence(15 * MIN, 15)).toBe('away');
    // 자리비움 기준이 1시간 이상이어도 오프라인이 먼저다
    expect(judgeAutoPresence(OFFLINE_IDLE_MS, 90)).toBe('offline');
  });
});

describe('유효 상태 결정', () => {
  it('자동 모드에서는 자동 판정을, 수동 모드에서는 수동 값을 쓴다', () => {
    expect(
      resolveEffectivePresence({ mode: 'auto', manualPresence: 'offline', autoPresence: 'online' }),
    ).toBe('online');
    expect(
      resolveEffectivePresence({ mode: 'manual', manualPresence: 'offline', autoPresence: 'online' }),
    ).toBe('offline');
    expect(
      resolveEffectivePresence({ mode: 'manual', manualPresence: 'online', autoPresence: 'away' }),
    ).toBe('online');
  });
});
