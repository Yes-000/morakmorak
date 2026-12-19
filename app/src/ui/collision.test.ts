import { describe, expect, it } from 'vitest';
import {
  BODY_GAP_PX,
  findNearestFreeSpot,
  isOverlapping,
  requiredDx,
  resolveOverlaps,
  separationStep,
  steer,
  type CollisionBody,
  type CollisionBounds,
} from './collision';

// 무대 기준값: 캐릭터 크기 56px(배율 1), 몸통 반너비 28, 반높이 21.
// 390px 화면에서 무대 폭은 여백을 빼고 약 358px, 중심 이동 범위는 11%~86%.
const HALF_W = 28;
const HALF_H = 21;
const HARD = HALF_W * 2 + BODY_GAP_PX; // 64
const SOFT = 82; // 이름표 간격
const BOUNDS: CollisionBounds = { minX: 39, maxX: 308, minY: 0, maxY: 320 };

function body(partial: Partial<CollisionBody>): CollisionBody {
  return {
    x: 150,
    y: 0,
    halfWidth: HALF_W,
    halfHeight: HALF_H,
    mobility: 1,
    ...partial,
  };
}

describe('requiredDx / isOverlapping', () => {
  it('같은 바닥에서는 몸통 폭 + 여유가 최소 중심 간격이다', () => {
    expect(requiredDx(body({}), body({ x: 300 }))).toBe(HARD);
    expect(isOverlapping(body({ x: 100 }), body({ x: 100 + HARD - 1 }))).toBe(true);
    expect(isOverlapping(body({ x: 100 }), body({ x: 100 + HARD }))).toBe(false);
  });

  it('세로로 몸통 높이 이상 떨어지면 가로로 겹쳐도 닿지 않는다', () => {
    const above = body({ x: 100, y: HALF_H * 2 + BODY_GAP_PX / 2 });
    expect(requiredDx(body({ x: 100 }), above)).toBe(0);
    expect(isOverlapping(body({ x: 100 }), above)).toBe(false);
  });

  it('세로로 조금 떨어지면 필요한 가로 간격이 줄어든다', () => {
    const need = requiredDx(body({ x: 100 }), body({ x: 100, y: 30 }));
    expect(need).toBeGreaterThan(0);
    expect(need).toBeLessThan(HARD);
  });
});

describe('resolveOverlaps', () => {
  it('겹친 두 걷는 캐릭터를 반씩 밀어 최소 간격을 만든다', () => {
    const [a, b] = resolveOverlaps([body({ x: 140 }), body({ x: 160 })], BOUNDS);
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(HARD - 0.5);
    expect(a.x).toBeLessThan(140);
    expect(b.x).toBeGreaterThan(160);
    // 중심은 유지된다(한쪽으로 쏠리지 않음)
    expect((a.x + b.x) / 2).toBeCloseTo(150, 0);
  });

  it('정확히 같은 자리여도 결정적으로 갈라진다', () => {
    const [a, b] = resolveOverlaps([body({ x: 150 }), body({ x: 150 })], BOUNDS);
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('고정된 캐릭터는 장애물이라 제자리를 지키고 상대만 비켜난다', () => {
    const pinned = body({ x: 150, mobility: 0, fixed: true });
    const walker = body({ x: 170 });
    const [p, w] = resolveOverlaps([pinned, walker], BOUNDS);
    expect(p.x).toBe(150);
    expect(w.x - p.x).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('자는 캐릭터도 장애물이라 밀리지 않는다', () => {
    const sleeper = body({ x: 150, mobility: 0 });
    const walker = body({ x: 120 });
    const [s, w] = resolveOverlaps([sleeper, walker], BOUNDS);
    expect(s.x).toBe(150);
    expect(s.x - w.x).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('쉬는 캐릭터(idle)는 걷는 캐릭터보다 적게 밀린다', () => {
    const resting = body({ x: 140, mobility: 0.25 });
    const walker = body({ x: 160, mobility: 1 });
    const [r, w] = resolveOverlaps([resting, walker], BOUNDS);
    expect(Math.abs(r.x - 140)).toBeLessThan(Math.abs(w.x - 160));
    expect(w.x - r.x).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('자는 캐릭터끼리 겹친 예외 상황에서는 반씩 나눠 민다', () => {
    const [a, b] = resolveOverlaps(
      [body({ x: 140, mobility: 0 }), body({ x: 160, mobility: 0 })],
      BOUNDS,
    );
    expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('둘 다 고정된 경우는 옮기지 않는다(고정 시점에 미리 막는 전제)', () => {
    const [a, b] = resolveOverlaps(
      [body({ x: 140, mobility: 0, fixed: true }), body({ x: 160, mobility: 0, fixed: true })],
      BOUNDS,
    );
    expect(a.x).toBe(140);
    expect(b.x).toBe(160);
  });

  it('한 프레임 이동량 상한을 지키고, 반복하면 진동 없이 수렴한다', () => {
    let bodies = [body({ x: 150 }), body({ x: 155 })];
    let prevGap = Math.abs(bodies[0].x - bodies[1].x);
    for (let frame = 0; frame < 60; frame++) {
      const next = resolveOverlaps(bodies, BOUNDS, { maxStep: 4 });
      next.forEach((p, i) => {
        expect(Math.abs(p.x - bodies[i].x)).toBeLessThanOrEqual(4 + 0.001);
      });
      bodies = bodies.map((b, i) => ({ ...b, x: next[i].x }));
      const gap = Math.abs(bodies[0].x - bodies[1].x);
      // 간격은 단조롭게 벌어지고, 좌우 순서가 뒤집히지 않는다
      expect(gap).toBeGreaterThanOrEqual(prevGap - 0.001);
      expect(bodies[0].x).toBeLessThan(bodies[1].x);
      prevGap = gap;
    }
    expect(prevGap).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('경계에 막힌 쪽 몫은 상대가 가져간다', () => {
    const atWall = body({ x: BOUNDS.minX });
    const walker = body({ x: BOUNDS.minX + 20 });
    const [a, b] = resolveOverlaps([atWall, walker], BOUNDS);
    expect(a.x).toBe(BOUNDS.minX);
    expect(b.x - a.x).toBeGreaterThanOrEqual(HARD - 0.5);
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const bodies = [body({ x: 140 }), body({ x: 160 })];
    resolveOverlaps(bodies, BOUNDS);
    expect(bodies[0].x).toBe(140);
    expect(bodies[1].x).toBe(160);
  });
});

describe('findNearestFreeSpot (드래그 드롭)', () => {
  const me = { halfWidth: HALF_W, halfHeight: HALF_H };

  it('빈 자리에 놓으면 그 자리를 그대로 돌려준다', () => {
    const spot = findNearestFreeSpot({ x: 100, y: 0, ...me }, [body({ x: 220 })], BOUNDS);
    expect(spot).toEqual({ x: 100, y: 0 });
  });

  it('다른 캐릭터 위에 놓으면 겹치지 않는 가장 가까운 옆자리로 밀려난다', () => {
    const other = body({ x: 170, mobility: 0, fixed: true });
    const spot = findNearestFreeSpot({ x: 175, y: 0, ...me }, [other], BOUNDS);
    expect(Math.abs(spot.x - other.x)).toBeGreaterThanOrEqual(HARD - 0.5);
    // 가장 가까운 자리: 최소 간격을 크게 넘지 않고, 높이는 유지된다
    expect(Math.abs(spot.x - other.x)).toBeLessThan(HARD + 6);
    expect(Math.abs(spot.y)).toBeLessThan(6);
    // 놓은 쪽(오른쪽)으로 비켜난다
    expect(spot.x).toBeGreaterThan(other.x);
  });

  it('고정된 캐릭터 위에 놓아도 같은 규칙으로 비켜난다', () => {
    const pinned = body({ x: 170, y: 120, mobility: 0, fixed: true });
    const spot = findNearestFreeSpot({ x: 170, y: 120, ...me }, [pinned], BOUNDS);
    expect(
      isOverlapping(body({ x: spot.x, y: spot.y }), pinned),
    ).toBe(false);
    expect(Math.abs(spot.y - 120)).toBeLessThan(10);
  });

  it('양옆이 막혀 있으면 그 너머의 빈 자리를 찾는다', () => {
    const others = [
      body({ x: 120, mobility: 0, fixed: true }),
      body({ x: 184, mobility: 0, fixed: true }),
    ];
    // 152에 놓으면 양쪽 모두와 겹치고, 옆자리(56/248 부근)까지 가야 빈다
    const spot = findNearestFreeSpot({ x: 152, y: 0, ...me }, others, BOUNDS);
    for (const other of others) {
      expect(Math.abs(spot.x - other.x)).toBeGreaterThanOrEqual(
        requiredDx(body({ x: spot.x, y: spot.y }), other) - 0.5,
      );
    }
  });

  it('경계를 벗어난 후보는 경계 안으로 당겨진다', () => {
    const spot = findNearestFreeSpot({ x: -50, y: 0, ...me }, [], BOUNDS);
    expect(spot.x).toBe(BOUNDS.minX);
  });

  it('바닥 전용 탐색(minY=maxY=0)에서는 바닥 자리를 찾는다', () => {
    const floor: CollisionBounds = { ...BOUNDS, minY: 0, maxY: 0 };
    const spot = findNearestFreeSpot(
      { x: 170, y: 0, ...me },
      [body({ x: 170, mobility: 0 })],
      floor,
    );
    expect(spot.y).toBe(0);
    expect(Math.abs(spot.x - 170)).toBeGreaterThanOrEqual(HARD - 0.5);
  });
});

describe('steer (걷다 마주치면 비켜가기)', () => {
  const walker = (partial: Partial<CollisionBody & { dir: 1 | -1; speedPx: number }>) => ({
    ...body({}),
    dir: 1 as const,
    speedPx: 13,
    ...partial,
  });

  it('앞이 비어 있으면 그대로 간다', () => {
    const r = steer(walker({ x: 100 }), [body({ x: 260 })], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r).toEqual({ action: 'go', speedScale: 1 });
  });

  it('마주 오는 캐릭터 앞에서는 방향을 바꾼다', () => {
    const oncoming = body({ x: 175, vx: -13 });
    const r = steer(walker({ x: 100 }), [oncoming], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r.action).toBe('turn');
  });

  it('고정·자는 캐릭터 앞에서도 방향을 바꾼다', () => {
    const pinned = body({ x: 175, mobility: 0, fixed: true });
    const r = steer(walker({ x: 100 }), [pinned], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r.action).toBe('turn');
  });

  it('쿨다운 중에는 돌지 않고 멈춰서 기다린다', () => {
    const pinned = body({ x: 175, mobility: 0, fixed: true });
    const r = steer(walker({ x: 100 }), [pinned], BOUNDS, {
      softDistance: SOFT,
      canTurn: false,
    });
    expect(r).toEqual({ action: 'wait', speedScale: 0 });
  });

  it('뒤가 막혀 있으면 돌지 않고 멈춘다', () => {
    const ahead = body({ x: 175, mobility: 0, fixed: true });
    const behind = body({ x: 100 - HARD - 2, mobility: 0, fixed: true });
    const r = steer(walker({ x: 100 }), [ahead, behind], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r.action).toBe('wait');
  });

  it('같은 방향으로 걷는 상대 뒤에서는 속도를 줄여 따라간다', () => {
    const leader = body({ x: 172, vx: 13 });
    const r = steer(walker({ x: 100 }), [leader], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r.action).toBe('go');
    expect(r.speedScale).toBeGreaterThan(0);
    expect(r.speedScale).toBeLessThan(1);
  });

  it('세로로 떨어진 상대는 지나쳐 간다', () => {
    const above = body({ x: 175, y: 120, mobility: 0, fixed: true });
    const r = steer(walker({ x: 100 }), [above], BOUNDS, {
      softDistance: SOFT,
      canTurn: true,
    });
    expect(r.action).toBe('go');
  });
});

describe('몰린 4명 안정성 (390px 화면, 무대 폭 358px)', () => {
  it('한곳에 몰려 시작해도 간격이 수렴하고 떨림 없이 멈춘다', () => {
    let bodies: CollisionBody[] = [
      body({ x: 165, mobility: 0, fixed: true }), // 고정
      body({ x: 178, mobility: 0 }), // 자는 중
      body({ x: 152 }), // 걷는 중
      body({ x: 192, mobility: 0.25 }), // 쉬는 중
    ];
    const dt = 1 / 60;
    let lastPositions = bodies.map((b) => b.x);
    let maxLateMove = 0;
    for (let frame = 0; frame < 900; frame++) {
      const next = separationStep(bodies, BOUNDS, dt, { softDistance: SOFT });
      bodies = bodies.map((b, i) => ({ ...b, x: next[i].x }));
      if (frame >= 780) {
        bodies.forEach((b, i) => {
          maxLateMove = Math.max(maxLateMove, Math.abs(b.x - lastPositions[i]));
        });
      }
      lastPositions = bodies.map((b) => b.x);
    }
    // 고정 캐릭터는 처음 자리 그대로. 자는 캐릭터는 고정과 처음부터
    // 겹쳐 있었으므로 예외적으로 밀려나 간격이 벌어져 있다.
    expect(bodies[0].x).toBe(165);
    expect(bodies[1].x).toBeGreaterThanOrEqual(165 + HARD - 0.5);
    for (let i = 0; i < bodies.length; i++) {
      expect(bodies[i].x).toBeGreaterThanOrEqual(BOUNDS.minX);
      expect(bodies[i].x).toBeLessThanOrEqual(BOUNDS.maxX);
      for (let j = i + 1; j < bodies.length; j++) {
        expect(Math.abs(bodies[i].x - bodies[j].x)).toBeGreaterThanOrEqual(HARD - 0.5);
      }
    }
    // 마지막 2초 동안 프레임당 이동이 사실상 0 (떨림 없음)
    expect(maxLateMove).toBeLessThan(0.05);
  });


  it('한쪽으로 몰려 자리 자체가 부족하면 가장 가까운 빈 자리로 재배치해 수렴한다', () => {
    // 고정 캐릭터 오른쪽에 3명이 몰려 그쪽만으로는 간격을 만들 수 없는
    // 병적인 상황. Stage는 겹침이 오래 지속되면 가장 많이 겹친
    // 캐릭터를 findNearestFreeSpot 자리로 부드럽게 이동시킨다.
    let bodies: CollisionBody[] = [
      body({ x: 165, mobility: 0, fixed: true }),
      body({ x: 175, mobility: 0 }),
      body({ x: 185 }),
      body({ x: 195, mobility: 0.25 }),
    ];
    const dt = 1 / 60;
    let overlapFrames = 0;
    let slide: { index: number; targetX: number } | null = null;
    let maxLateMove = 0;
    let lastPositions = bodies.map((b) => b.x);
    for (let frame = 0; frame < 1200; frame++) {
      if (slide) {
        const b = bodies[slide.index];
        const dx = slide.targetX - b.x;
        const step = Math.sign(dx) * Math.min(Math.abs(dx), 260 * dt);
        bodies = bodies.map((other, i) =>
          i === slide!.index ? { ...other, x: other.x + step, fixed: true } : other,
        );
        if (Math.abs(dx) < 0.5) {
          bodies = bodies.map((other, i) =>
            i === slide!.index ? { ...other, fixed: false } : other,
          );
          slide = null;
          overlapFrames = 0;
        }
      }
      const next = separationStep(bodies, BOUNDS, dt, { softDistance: SOFT });
      bodies = bodies.map((b, i) => ({ ...b, x: next[i].x }));

      const overlapped = bodies.some((b, i) =>
        bodies.some((o, j) => j > i && isOverlapping(b, o)),
      );
      overlapFrames = overlapped ? overlapFrames + 1 : 0;
      if (!slide && overlapFrames > 90) {
        // 가장 많이 겹친, 옮길 수 있는 캐릭터를 빈 자리로 보낸다
        let worst = -1;
        let worstDepth = 0;
        bodies.forEach((b, i) => {
          if (b.fixed) return;
          const depth = bodies.reduce(
            (sum, o, j) =>
              j === i ? sum : sum + Math.max(0, requiredDx(b, o) - Math.abs(b.x - o.x)),
            0,
          );
          if (depth > worstDepth) {
            worstDepth = depth;
            worst = i;
          }
        });
        const spot = findNearestFreeSpot(
          { x: bodies[worst].x, y: 0, halfWidth: HALF_W, halfHeight: HALF_H },
          bodies.filter((_, j) => j !== worst),
          { ...BOUNDS, minY: 0, maxY: 0 },
        );
        slide = { index: worst, targetX: spot.x };
      }
      if (frame >= 1080) {
        bodies.forEach((b, i) => {
          maxLateMove = Math.max(maxLateMove, Math.abs(b.x - lastPositions[i]));
        });
      }
      lastPositions = bodies.map((b) => b.x);
    }
    expect(bodies[0].x).toBe(165);
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        expect(Math.abs(bodies[i].x - bodies[j].x)).toBeGreaterThanOrEqual(HARD - 0.5);
      }
    }
    expect(maxLateMove).toBeLessThan(0.05);
  });

  it('이름표 간격까지 부드럽게 벌어지고 과하게 튀지 않는다', () => {
    let bodies = [body({ x: 140, mobility: 0.25 }), body({ x: 210, mobility: 0.25 })];
    let prevGap = 70;
    for (let frame = 0; frame < 600; frame++) {
      const next = separationStep(bodies, BOUNDS, 1 / 60, { softDistance: SOFT });
      bodies = bodies.map((b, i) => ({ ...b, x: next[i].x }));
      const gap = Math.abs(bodies[0].x - bodies[1].x);
      expect(gap).toBeGreaterThanOrEqual(prevGap - 0.001); // 단조 증가, 진동 없음
      expect(gap).toBeLessThanOrEqual(SOFT + 1); // 과하게 벌어지지 않음
      prevGap = gap;
    }
    expect(prevGap).toBeGreaterThan(SOFT - 3);
  });

  it('걷는 4명이 계속 움직여도 몸통이 겹치지 않고 방향 전환이 폭주하지 않는다', () => {
    interface Sim {
      x: number;
      dir: 1 | -1;
      speedPx: number;
      cooldownUntil: number;
      idleUntil: number;
      turns: number;
      mobility: number;
      fixed: boolean;
    }
    const sims: Sim[] = [
      { x: 60, dir: 1, speedPx: 13, cooldownUntil: 0, idleUntil: 0, turns: 0, mobility: 1, fixed: false },
      { x: 150, dir: -1, speedPx: 11, cooldownUntil: 0, idleUntil: 0, turns: 0, mobility: 1, fixed: false },
      { x: 210, dir: 1, speedPx: 12, cooldownUntil: 0, idleUntil: 0, turns: 0, mobility: 0, fixed: true },
      { x: 290, dir: -1, speedPx: 10, cooldownUntil: 0, idleUntil: 0, turns: 0, mobility: 1, fixed: false },
    ];
    const dt = 1 / 60;
    let minGapAfterSettle = Number.POSITIVE_INFINITY;
    for (let frame = 0; frame < 3600; frame++) {
      const now = frame * dt * 1000;
      const bodies = sims.map((s) =>
        body({
          x: s.x,
          mobility: s.mobility,
          fixed: s.fixed,
          vx: s.fixed ? 0 : s.dir * s.speedPx,
        }),
      );
      sims.forEach((s, i) => {
        if (s.fixed || now < s.idleUntil) return;
        const others = bodies.filter((_, j) => j !== i);
        const r = steer(
          { ...bodies[i], dir: s.dir, speedPx: s.speedPx },
          others,
          BOUNDS,
          { softDistance: SOFT, canTurn: now >= s.cooldownUntil },
        );
        if (r.action === 'turn') {
          s.dir = s.dir === 1 ? -1 : 1;
          s.cooldownUntil = now + 900;
          s.turns += 1;
        } else if (r.action === 'go') {
          s.x += s.dir * s.speedPx * r.speedScale * dt;
          if (s.x <= BOUNDS.minX) {
            s.x = BOUNDS.minX;
            s.dir = 1;
          } else if (s.x >= BOUNDS.maxX) {
            s.x = BOUNDS.maxX;
            s.dir = -1;
          }
        }
        else {
          // wait: Stage에서는 idle로 잠시 쉬었다가 다시 판단한다
          s.idleUntil = now + 1600;
        }
      });
      const moved = sims.map((s) =>
        body({ x: s.x, mobility: s.mobility, fixed: s.fixed }),
      );
      const next = separationStep(moved, BOUNDS, dt, { softDistance: SOFT });
      sims.forEach((s, i) => {
        s.x = next[i].x;
      });
      if (frame > 120) {
        for (let i = 0; i < sims.length; i++) {
          for (let j = i + 1; j < sims.length; j++) {
            minGapAfterSettle = Math.min(
              minGapAfterSettle,
              Math.abs(sims[i].x - sims[j].x),
            );
          }
        }
      }
    }
    expect(minGapAfterSettle).toBeGreaterThanOrEqual(HARD - 0.5);
    expect(sims[2].x).toBe(210); // 고정 캐릭터는 그대로
    // 60초 동안 방향 전환이 상식적인 수준 (쿨다운으로 진동 방지)
    for (const s of sims) expect(s.turns).toBeLessThan(40);
  });
});
