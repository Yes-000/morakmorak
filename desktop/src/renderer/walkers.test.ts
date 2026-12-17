import { describe, expect, it } from 'vitest';
import {
  WALKER_MARGIN,
  WALKER_SLOT,
  initialWalkers,
  scaleWalkers,
  stepWalker,
  walkerMode,
} from './walkers';

const WIDTH = 1920;

describe('무대 걷기', () => {
  it('처음부터 띠 전체에 퍼져 선다', () => {
    const walkers = initialWalkers(4, WIDTH);
    expect(walkers).toHaveLength(4);
    expect(walkers[0].x).toBeLessThan(WIDTH * 0.2);
    expect(walkers[3].x).toBeGreaterThan(WIDTH * 0.75);
    for (let i = 1; i < walkers.length; i++) {
      expect(walkers[i].x - walkers[i - 1].x).toBeGreaterThan(WIDTH * 0.15);
    }
  });

  it('온라인 캐릭터는 목표를 향해 걷고 방향을 맞춘다', () => {
    const [w] = initialWalkers(1, WIDTH);
    const right = stepWalker({ ...w, x: 200, targetX: 1500, pauseUntil: 0 }, 1000, WIDTH, 'online', false, 10_000);
    expect(right.moving).toBe(true);
    expect(right.dir).toBe(1);
    expect(right.x).toBeGreaterThan(200);

    const left = stepWalker({ ...w, x: 1500, targetX: 200, pauseUntil: 0 }, 1000, WIDTH, 'online', false, 10_000);
    expect(left.dir).toBe(-1);
    expect(left.x).toBeLessThan(1500);
  });

  it('목표에 닿으면 쉬었다가 먼 곳으로 방향을 바꾼다', () => {
    const [w] = initialWalkers(1, WIDTH);
    const arrived = stepWalker(
      { ...w, x: 1490, targetX: 1500, speed: 40, pauseUntil: 0 },
      1000,
      WIDTH,
      'online',
      false,
      10_000,
      () => 0, // 새 목표 후보가 왼쪽 끝으로 고정된다
    );
    expect(arrived.x).toBe(1500);
    expect(arrived.moving).toBe(false);
    expect(arrived.pauseUntil).toBeGreaterThan(10_000);
    expect(Math.abs(arrived.targetX - arrived.x)).toBeGreaterThanOrEqual(WIDTH * 0.25);
    expect(arrived.dir).toBe(-1);

    // 쉬는 동안에는 움직이지 않는다
    const resting = stepWalker(arrived, 1000, WIDTH, 'online', false, 10_500, () => 0);
    expect(resting.x).toBe(arrived.x);
    expect(resting.moving).toBe(false);
  });

  it('졸기·잠자기·호버 중에는 그 자리에 멈춘다', () => {
    const [w] = initialWalkers(1, WIDTH);
    const base = { ...w, x: 500, targetX: 1500, pauseUntil: 0, moving: true };
    for (const [presence, paused] of [
      ['away', false],
      ['offline', false],
      ['online', true],
    ] as const) {
      const next = stepWalker(base, 1000, WIDTH, presence, paused, 10_000);
      expect(next.x).toBe(500);
      expect(next.moving).toBe(false);
    }
    expect(walkerMode('away', base, false)).toBe('doze');
    expect(walkerMode('offline', base, false)).toBe('sleep');
    expect(walkerMode('online', base, true)).toBe('pause');
    expect(walkerMode('online', base, false)).toBe('walk');
  });

  it('띠 양끝 여백 밖으로 나가지 않는다', () => {
    const [w] = initialWalkers(1, WIDTH);
    const atRight = stepWalker(
      { ...w, x: WIDTH, targetX: WIDTH, pauseUntil: 0 },
      16,
      WIDTH,
      'online',
      false,
      10_000,
      () => 0.5,
    );
    expect(atRight.x).toBeLessThanOrEqual(WIDTH - WALKER_MARGIN - WALKER_SLOT);
    const atLeft = stepWalker(
      { ...w, x: -100, targetX: -100, pauseUntil: 0 },
      16,
      WIDTH,
      'online',
      false,
      10_000,
      () => 0.5,
    );
    expect(atLeft.x).toBeGreaterThanOrEqual(WALKER_MARGIN);
  });

  it('창 너비가 바뀌면 위치를 비율대로 옮긴다', () => {
    const walkers = initialWalkers(4, WIDTH);
    const scaled = scaleWalkers(walkers, WIDTH, WIDTH / 2);
    scaled.forEach((w, i) => {
      expect(w.x).toBeLessThanOrEqual(WIDTH / 2 - WALKER_MARGIN - WALKER_SLOT);
      expect(Math.abs(w.x - walkers[i].x / 2)).toBeLessThanOrEqual(WALKER_MARGIN + WALKER_SLOT);
    });
    expect(scaleWalkers(walkers, WIDTH, WIDTH)).toBe(walkers);
  });
});
