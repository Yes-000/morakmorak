import { describe, expect, it } from 'vitest';
import {
  MAX_PROJECTION_SPEED,
  WalkerInfo,
  bodyWidth,
  findNearestFreeX,
  minSeparation,
  preferredSeparation,
  resolveOverlaps,
  separationVelocities,
  spriteScale,
  stepWalkers,
} from './collision';
import { WalkerState } from './walkers';

const WIDTH = 1920;
const MIN = minSeparation(); // 66
const DT = 16;

function walker(partial: Partial<WalkerState>): WalkerState {
  return {
    x: 0,
    dir: 1,
    targetX: 0,
    speed: 40,
    pauseUntil: 0,
    moving: false,
    settleX: null,
    settleUntil: 0,
    turnCooldownUntil: 0,
    sepV: 0,
    ...partial,
  };
}

const online: WalkerInfo = { presence: 'online' };

/** 16ms 프레임으로 시뮬레이션하고 매 프레임 상태를 모은다 */
function simulate(
  walkers: WalkerState[],
  infos: WalkerInfo[],
  seconds: number,
  charSize = 1,
): { frames: WalkerState[][]; final: WalkerState[] } {
  let ws = walkers;
  let now = 10_000;
  const frames: WalkerState[][] = [];
  const steps = Math.round((seconds * 1000) / DT);
  for (let s = 0; s < steps; s++) {
    now += DT;
    ws = stepWalkers(ws, infos, DT, WIDTH, now, charSize, () => 0.5);
    frames.push(ws);
  }
  return { frames, final: ws };
}

function minPairDist(ws: WalkerState[]): number {
  let min = Infinity;
  for (let i = 0; i < ws.length; i++) {
    for (let j = i + 1; j < ws.length; j++) {
      min = Math.min(min, Math.abs(ws[j].x - ws[i].x));
    }
  }
  return min;
}

function dirFlips(frames: WalkerState[][], index: number): number {
  let flips = 0;
  for (let f = 1; f < frames.length; f++) {
    if (frames[f][index].dir !== frames[f - 1][index].dir) flips++;
  }
  return flips;
}

describe('간격 기준', () => {
  it('몸통 폭 + 여유가 최소 간격, 말풍선·이름표까지가 선호 간격이다', () => {
    expect(bodyWidth(1)).toBe(52);
    expect(MIN).toBe(66);
    expect(preferredSeparation(1)).toBe(88);
    expect(bodyWidth(1.5)).toBe(104);
    expect(spriteScale(2)).toBe(4); // 아주 크게 112px
    expect(bodyWidth(2)).toBe(104);
    expect(minSeparation(2)).toBe(118);
    expect(minSeparation(1.5)).toBe(118);
    expect(preferredSeparation(1.5)).toBe(140);
  });
});

describe('겹친 두 캐릭터 분리', () => {
  it('쉬는 중 겹쳐 있어도 속도 상한 안에서 부드럽게 벌어진다', () => {
    const resting = [
      walker({ x: 500, targetX: 500, pauseUntil: 999_999 }),
      walker({ x: 510, targetX: 510, pauseUntil: 999_999 }),
    ];
    const { frames, final } = simulate(resting, [online, online], 3);
    expect(Math.abs(final[1].x - final[0].x)).toBeGreaterThanOrEqual(MIN - 0.01);
    let prevDist = 10;
    let prev = resting;
    for (const frame of frames) {
      const dist = Math.abs(frame[1].x - frame[0].x);
      expect(dist).toBeGreaterThanOrEqual(prevDist - 0.001); // 다시 좁아지지 않는다
      prevDist = dist;
      frame.forEach((w, i) => {
        // projection 상한 + 분리 힘 상한을 넘는 순간이동이 없다
        expect(Math.abs(w.x - prev[i].x)).toBeLessThanOrEqual(
          ((MAX_PROJECTION_SPEED + 36) * DT) / 1000 + 0.01,
        );
      });
      prev = frame;
    }
  });

  it('같은 자리에서 반대쪽으로 걷기 시작해도 분리된다', () => {
    const pair = [
      walker({ x: 800, targetX: 100, dir: -1 }),
      walker({ x: 800, targetX: 1700, dir: 1 }),
    ];
    const { final } = simulate(pair, [online, online], 4);
    expect(Math.abs(final[1].x - final[0].x)).toBeGreaterThan(200);
  });

  it('큰 캐릭터는 더 넓은 최소 간격을 지킨다', () => {
    const pair = [
      walker({ x: 500, targetX: 500, pauseUntil: 999_999 }),
      walker({ x: 580, targetX: 580, pauseUntil: 999_999 }),
    ];
    const { final } = simulate(pair, [online, online], 3, 1.5);
    expect(Math.abs(final[1].x - final[0].x)).toBeGreaterThanOrEqual(minSeparation(1.5) - 0.01);
  });
});

describe('고정·자는 캐릭터 회피', () => {
  it('고정 캐릭터 앞에서는 겹치지 않고 방향을 바꿔 비켜간다', () => {
    const walkers = [
      walker({ x: 600, targetX: 1700, speed: 45 }),
      walker({ x: 900, targetX: 900 }),
    ];
    const infos: WalkerInfo[] = [online, { presence: 'online', immovable: true, x: 900 }];
    const { frames } = simulate(walkers, infos, 25);
    for (const frame of frames) {
      expect(Math.abs(frame[1].x - frame[0].x)).toBeGreaterThanOrEqual(MIN - 0.5);
      expect(frame[1].x).toBe(900); // 고정 캐릭터는 절대 밀리지 않는다
    }
    expect(frames.some((f) => f[0].dir === -1 && f[0].x < 750)).toBe(true);
  });

  it.each(['offline', 'away'] as const)('%s 캐릭터도 장애물로 피해간다', (presence) => {
    const walkers = [
      walker({ x: 600, targetX: 1700, speed: 45 }),
      walker({ x: 900, targetX: 900 }),
    ];
    const infos: WalkerInfo[] = [online, { presence, x: 900 }];
    const { frames, final } = simulate(walkers, infos, 10);
    for (const frame of frames) {
      expect(Math.abs(frame[1].x - frame[0].x)).toBeGreaterThanOrEqual(MIN - 0.5);
    }
    expect(Math.abs(final[1].x - 900)).toBeLessThan(1); // 자는 캐릭터는 밀리지 않는다
    expect(frames.some((f) => f[0].dir === -1)).toBe(true);
  });

  it('마주 걸어오면 겹치지 않고 서로 방향을 바꿔 벌어진다', () => {
    const pair = [
      walker({ x: 500, targetX: 1700 }),
      walker({ x: 1100, targetX: 100, dir: -1 }),
    ];
    const { frames, final } = simulate(pair, [online, online], 12);
    for (const frame of frames) {
      expect(minPairDist(frame)).toBeGreaterThanOrEqual(MIN - 0.5);
    }
    expect(Math.abs(final[1].x - final[0].x)).toBeGreaterThan(300);
    expect(dirFlips(frames, 0)).toBeLessThanOrEqual(2);
    expect(dirFlips(frames, 1)).toBeLessThanOrEqual(2);
  });

  it('같은 방향 앞 캐릭터는 따라가며 간격만 유지하고 방향을 바꾸지 않는다', () => {
    const pair = [
      walker({ x: 700, targetX: 1700, speed: 30 }),
      walker({ x: 580, targetX: 1700, speed: 45 }),
    ];
    const { frames, final } = simulate(pair, [online, online], 6);
    for (const frame of frames) {
      expect(minPairDist(frame)).toBeGreaterThanOrEqual(MIN - 0.5);
      expect(frame[1].dir).toBe(1);
    }
    const gap = final[0].x - final[1].x;
    expect(gap).toBeGreaterThanOrEqual(MIN - 0.5);
    expect(gap).toBeLessThanOrEqual(preferredSeparation() + 15);
  });

  it('목적지가 이웃 앞이면 불필요하게 방향을 바꾸지 않는다', () => {
    const pair = [
      walker({ x: 500, targetX: 600 }),
      walker({ x: 680, targetX: 680, pauseUntil: 999_999 }),
    ];
    const { frames } = simulate(pair, [online, online], 4);
    for (const frame of frames) {
      expect(minPairDist(frame)).toBeGreaterThanOrEqual(MIN - 0.5);
      expect(frame[0].x).toBeLessThan(650);
    }
    expect(frames.some((f) => f[0].x > 590)).toBe(true);
  });

  it('들어 올려진 캐릭터는 아래 캐릭터 위를 지나갈 수 있다', () => {
    const pair = [
      walker({ x: 400, targetX: 1000 }),
      walker({ x: 700, targetX: 700 }),
    ];
    const infos: WalkerInfo[] = [
      { presence: 'online', y: -80 },
      { presence: 'online', immovable: true, x: 700, y: 0 },
    ];
    const { final } = simulate(pair, infos, 15);
    expect(final[0].x).toBeGreaterThan(800);
    expect(final[1].x).toBe(700);
  });
});

describe('드래그 드롭 시 가장 가까운 빈 자리', () => {
  it('겹치지 않으면 놓은 자리 그대로다', () => {
    expect(findNearestFreeX(600, 0, [{ x: 500 }], WIDTH)).toBe(600);
    expect(findNearestFreeX(600, 0, [], WIDTH)).toBe(600);
  });

  it('다른 캐릭터 위에 놓으면 가까운 쪽 경계로 밀려난다', () => {
    expect(findNearestFreeX(510, 0, [{ x: 500 }], WIDTH)).toBe(500 + MIN);
    expect(findNearestFreeX(490, 0, [{ x: 500 }], WIDTH)).toBe(500 - MIN);
    // 정확히 같은 자리면 끌고 온 방향 쪽으로
    expect(findNearestFreeX(500, 0, [{ x: 500 }], WIDTH, 1, -1)).toBe(500 - MIN);
    expect(findNearestFreeX(500, 0, [{ x: 500 }], WIDTH, 1, 1)).toBe(500 + MIN);
  });

  it('두 캐릭터 사이 빈틈과 몰린 자리에서도 가장 가까운 빈 자리를 찾는다', () => {
    expect(findNearestFreeX(600, 0, [{ x: 500 }, { x: 700 }], WIDTH)).toBe(600);
    expect(findNearestFreeX(560, 0, [{ x: 500 }, { x: 700 }], WIDTH)).toBe(500 + MIN);
    // 66 간격으로 붙은 둘 사이에 놓으면 양쪽 바깥 중 가까운 쪽
    expect(findNearestFreeX(533, 0, [{ x: 500 }, { x: 566 }], WIDTH, 1, -1)).toBe(500 - MIN);
    expect(findNearestFreeX(533, 0, [{ x: 500 }, { x: 566 }], WIDTH, 1, 1)).toBe(566 + MIN);
  });

  it('높이가 다르면 같은 x에 놓아도 되고, 벽 쪽은 안쪽으로 밀려난다', () => {
    expect(findNearestFreeX(500, -80, [{ x: 500, y: 0 }], WIDTH)).toBe(500);
    expect(findNearestFreeX(500, -30, [{ x: 500, y: 0 }], WIDTH, 1, 1)).toBe(500 + MIN);
    expect(findNearestFreeX(12, 0, [{ x: 40 }], WIDTH)).toBe(40 + MIN);
    const max = WIDTH - 12 - 88;
    expect(findNearestFreeX(max, 0, [{ x: max }], WIDTH)).toBe(max - MIN);
  });

  it('자리가 아예 없으면 가장 덜 겹치는 자리를 고른다', () => {
    // 너비 220: 양끝 캐릭터 사이 어디에도 최소 간격을 둘 수 없다
    const x = findNearestFreeX(66, 0, [{ x: 12 }, { x: 120 }], 220);
    expect(x).toBe(66);
    expect(x).toBeGreaterThanOrEqual(12);
    expect(x).toBeLessThanOrEqual(120);
  });

  it('놓은 뒤 빈 자리까지 부드럽게 미끄러져 가서 멈춘다', () => {
    const dropped = [
      walker({ x: 510, targetX: 566, settleX: 566, settleUntil: 11_400, pauseUntil: 14_000 }),
      walker({ x: 500, targetX: 500 }),
    ];
    const infos: WalkerInfo[] = [online, { presence: 'online', immovable: true, x: 500 }];
    const { frames, final } = simulate(dropped, infos, 2);
    let prevX = 510;
    for (const frame of frames) {
      expect(frame[0].x).toBeGreaterThanOrEqual(prevX - 0.001); // 되돌아가지 않는다
      expect(frame[0].x - prevX).toBeLessThanOrEqual(((200 + MAX_PROJECTION_SPEED) * DT) / 1000 + 0.01);
      prevX = frame[0].x;
    }
    // 빈 자리에 닿은 뒤에는 선호 간격까지 천천히 벌어질 수 있다
    expect(final[0].x).toBeGreaterThanOrEqual(566);
    expect(final[0].x).toBeLessThan(580);
    expect(final[0].settleX).toBeNull();
    expect(Math.abs(final[0].x - final[1].x)).toBeGreaterThanOrEqual(MIN - 0.01);
  });

  it('고정하며 놓아도 빈 자리까지 미끄러져 간다', () => {
    const dropped = [
      walker({ x: 510, targetX: 566, settleX: 566, settleUntil: 11_400, pauseUntil: 14_000 }),
      walker({ x: 500, targetX: 500 }),
    ];
    const infos: WalkerInfo[] = [
      // 고정 위치는 목표 자리(566)이고, 미끄러지는 동안 현재 위치는 walker.x다
      { presence: 'online', immovable: true, x: 566 },
      { presence: 'online', immovable: true, x: 500 },
    ];
    const { final } = simulate(dropped, infos, 2);
    expect(final[0].x).toBe(566);
    expect(final[0].settleX).toBeNull();
    expect(final[1].x).toBe(500);
  });
});

describe('몰린 4명 안정성', () => {
  it('한곳에 몰려 쉬고 있어도 간격을 벌린 뒤 떨림 없이 안정된다', () => {
    const cluster = [500, 530, 560, 590].map((x) =>
      walker({ x, targetX: x, pauseUntil: 999_999 }),
    );
    const { frames, final } = simulate(cluster, [online, online, online, online], 6);
    expect(minPairDist(final)).toBeGreaterThanOrEqual(MIN - 0.01);
    // 마지막 2초: 이동 방향이 뒤집히지 않고 프레임당 이동도 작다(떨림 없음)
    const tail = frames.slice(-125);
    for (let i = 0; i < 4; i++) {
      let sign = 0;
      let reversals = 0;
      let total = 0;
      for (let f = 1; f < tail.length; f++) {
        const dx = tail[f][i].x - tail[f - 1][i].x;
        expect(Math.abs(dx)).toBeLessThan(0.2);
        total += Math.abs(dx);
        if (Math.abs(dx) > 0.01) {
          const s = Math.sign(dx);
          if (sign !== 0 && s !== sign) reversals++;
          sign = s;
        }
      }
      expect(reversals).toBe(0);
      expect(total).toBeLessThan(4);
    }
  });

  it('넷이 서로를 향해 걸어도 겹치지 않고 방향 전환이 잦지 않다', () => {
    const crowd = [
      walker({ x: 400, targetX: 1700, speed: 45 }),
      walker({ x: 520, targetX: 1500, speed: 35 }),
      walker({ x: 640, targetX: 300, speed: 40, dir: -1 }),
      walker({ x: 760, targetX: 100, speed: 38, dir: -1 }),
    ];
    const { frames, final } = simulate(crowd, [online, online, online, online], 20);
    for (const frame of frames.slice(62)) {
      // 처음 1초는 초기 간격 정리 구간
      expect(minPairDist(frame)).toBeGreaterThanOrEqual(MIN - 0.5);
      for (const w of frame) {
        expect(w.x).toBeGreaterThanOrEqual(2);
        expect(w.x).toBeLessThanOrEqual(WIDTH - 12 - 88);
      }
    }
    expect(minPairDist(final)).toBeGreaterThanOrEqual(MIN - 0.5);
    for (let i = 0; i < 4; i++) {
      expect(dirFlips(frames, i)).toBeLessThanOrEqual(8);
    }
  });

  it('고정 캐릭터 둘 사이에 끼어도 떨지 않고 기다린다', () => {
    const squeezed = [
      walker({ x: 468, targetX: 1700, speed: 40 }),
      walker({ x: 400, targetX: 400 }),
      walker({ x: 536, targetX: 536 }),
    ];
    const infos: WalkerInfo[] = [
      online,
      { presence: 'online', immovable: true, x: 400 },
      { presence: 'online', immovable: true, x: 536 },
    ];
    const { frames } = simulate(squeezed, infos, 10);
    const xs = frames.map((f) => f[0].x);
    for (const frame of frames) {
      expect(Math.abs(frame[0].x - 400)).toBeGreaterThanOrEqual(MIN - 0.5);
      expect(Math.abs(frame[0].x - 536)).toBeGreaterThanOrEqual(MIN - 0.5);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(8);
    expect(dirFlips(frames, 0)).toBeLessThanOrEqual(6);
  });
});

describe('projection·분리 힘 단위 동작', () => {
  it('고정 몸통은 밀리지 않고 상대만 속도 상한만큼 밀린다', () => {
    const [a, b] = resolveOverlaps([{ x: 500, weight: 0 }, { x: 500 }], WIDTH, DT);
    expect(a).toBe(500);
    expect(b).toBeCloseTo(500 + (MAX_PROJECTION_SPEED * DT) / 1000, 5);
  });

  it('둘 다 움직일 수 있으면 반반씩 밀려 최소 간격이 된다', () => {
    const [a, b] = resolveOverlaps([{ x: 500 }, { x: 500 }], WIDTH, 10_000);
    expect(b - a).toBeCloseTo(MIN, 5);
    expect((a + b) / 2).toBeCloseTo(500, 5);
  });

  it('선호 간격보다 가까우면 서로 반대 방향 분리 속도가 생긴다', () => {
    const [a, b] = separationVelocities([{ x: 500 }, { x: 560 }]);
    expect(a).toBeLessThan(0);
    expect(b).toBeGreaterThan(0);
    expect(separationVelocities([{ x: 500 }, { x: 700 }])).toEqual([0, 0]);
    // 높이가 충분히 다르면 말풍선 구간까지 벗어나 분리 힘이 없다
    expect(separationVelocities([{ x: 500, y: 0 }, { x: 500, y: -96 }])).toEqual([0, 0]);
  });

  it('아무도 변하지 않으면 같은 배열을 돌려준다(불필요한 렌더 방지)', () => {
    const calm = [
      walker({ x: 300, targetX: 300, pauseUntil: 999_999 }),
      walker({ x: 900, targetX: 900, pauseUntil: 999_999 }),
    ];
    expect(stepWalkers(calm, [online, online], DT, WIDTH, 10_000)).toBe(calm);
  });
});
