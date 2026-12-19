// 캐릭터 충돌 회피 — 순수 함수 모듈 (DOM·React 무관, 단위 테스트 대상).
//
// 좌표계: px. x는 무대 왼쪽 기준 중심 좌표, y는 바닥에서 위로 띄운 높이.
// 몸통은 타원으로 근사한다: 세로 간격 |dy|가 몸통 높이 합(ry) 이상이면
// 가로로 겹쳐도 몸통은 닿지 않고, 그보다 가까우면 필요한 가로 중심 간격은
// rx * sqrt(1 - (dy/ry)^2) 로 줄어든다. 해소는 가로 방향으로만 한다
// (바닥에 선 캐릭터가 옆으로 비켜서는 움직임이라 뜨거나 가라앉지 않는다).
//
// 두 단계로 지킨다:
//  1) 부드러운 분리 힘(soft): 이름표가 겹치지 않을 거리까지 천천히 밀어낸다.
//     비례 힘 + 감쇠 + 데드밴드라 몰려도 떨지 않고 평형에서 멈춘다.
//  2) 겹침 해소 projection(hard): 몸통 최소 간격(몸통 폭 + 여유)을 보장한다.
//     한 프레임 이동량에 상한(maxStep)을 둬 순간이동처럼 튀지 않는다.
// 걷는 캐릭터는 닿기 전에 steer()로 방향을 바꾸거나 멈춰서 비켜간다.
// 고정(pin)·드래그 중·자는/쉬는 캐릭터는 mobility 0인 장애물로 취급한다.

export interface CollisionBody {
  /** 중심 x (px) */
  x: number;
  /** 바닥에서 띄운 높이 (px, 위가 +) */
  y: number;
  /** 몸통 반너비 (px) */
  halfWidth: number;
  /** 몸통 반높이 (px) */
  halfHeight: number;
  /**
   * 겹침 해소 때 얼마나 밀려나는지. 0 = 장애물(고정·자는 중 등),
   * 1 = 걷는 중이라 전적으로 비켜간다. 쉬는 중(idle)은 그 사이 값.
   */
  mobility: number;
  /**
   * true면 어떤 경우에도 projection이 옮기지 않는다(고정·드래그·자리 이동 중).
   * mobility 0이지만 fixed가 아닌 둘(자는 캐릭터끼리)이 겹치면 반씩 나눠 민다.
   */
  fixed?: boolean;
  /** 가로 속도 (px/s, 부호 포함). steer의 따라가기 판단에 쓴다. */
  vx?: number;
}

export interface CollisionBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Point {
  x: number;
  y: number;
}

/** 몸통 사이 최소 여유 (px). 중심 간격 = 두 반너비 합 + 이 값. */
export const BODY_GAP_PX = 8;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** 두 몸통이 닿지 않으려면 필요한 가로 중심 간격. 세로로 충분히 떨어지면 0. */
export function requiredDx(
  a: Pick<CollisionBody, 'y' | 'halfWidth' | 'halfHeight'>,
  b: Pick<CollisionBody, 'y' | 'halfWidth' | 'halfHeight'>,
  gap: number = BODY_GAP_PX,
): number {
  const rx = a.halfWidth + b.halfWidth + gap;
  const ry = a.halfHeight + b.halfHeight + gap / 2;
  const dy = Math.abs(a.y - b.y);
  if (dy >= ry) return 0;
  const t = dy / ry;
  return rx * Math.sqrt(Math.max(0, 1 - t * t));
}

/** 몸통이 겹쳐 있는가 (최소 간격 미달인가). */
export function isOverlapping(
  a: CollisionBody,
  b: CollisionBody,
  gap: number = BODY_GAP_PX,
): boolean {
  const need = requiredDx(a, b, gap);
  return need > 0 && Math.abs(a.x - b.x) < need;
}

export interface ResolveOptions {
  gap?: number;
  /** 한 번의 호출에서 한 캐릭터가 움직일 수 있는 최대 거리 (px). 기본 무제한. */
  maxStep?: number;
  /** 쌍별 해소 반복 횟수. 몰린 상황의 잔여 겹침을 줄인다. */
  iterations?: number;
  /** 한 번에 해소하는 비율(감쇠). 1이면 즉시, 작을수록 부드럽다. */
  damping?: number;
}

/**
 * 겹친 몸통들을 가로로 밀어 최소 간격을 만든다. 입력은 바꾸지 않고
 * 새 위치 배열을 돌려준다. mobility 비율대로 나눠 밀고, mobility 0인
 * 장애물(고정·자는 중)은 제자리를 지킨다. 경계에 막힌 쪽 몫은
 * 다음 반복에서 상대가 더 가져간다.
 */
export function resolveOverlaps(
  bodies: readonly CollisionBody[],
  bounds: CollisionBounds,
  opts: ResolveOptions = {},
): Point[] {
  const gap = opts.gap ?? BODY_GAP_PX;
  const maxStep = opts.maxStep ?? Number.POSITIVE_INFINITY;
  const iterations = opts.iterations ?? 4;
  const damping = opts.damping ?? 0.9;

  const pos: Point[] = bodies.map((b) => ({
    x: clamp(b.x, bounds.minX, bounds.maxX),
    y: clamp(b.y, bounds.minY, bounds.maxY),
  }));
  const moved = bodies.map(() => 0);

  const applyMove = (i: number, dx: number): number => {
    if (dx === 0) return 0;
    const budget = maxStep - moved[i];
    if (budget <= 0) return 0;
    const step = clamp(dx, -budget, budget);
    const nextX = clamp(pos[i].x + step, bounds.minX, bounds.maxX);
    const actual = nextX - pos[i].x;
    pos[i].x = nextX;
    moved[i] += Math.abs(actual);
    return actual;
  };

  for (let iter = 0; iter < iterations; iter++) {
    let anyOverlap = false;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const need = requiredDx(
          { y: pos[i].y, halfWidth: a.halfWidth, halfHeight: a.halfHeight },
          { y: pos[j].y, halfWidth: b.halfWidth, halfHeight: b.halfHeight },
          gap,
        );
        if (need <= 0) continue;
        const dx = pos[i].x - pos[j].x;
        const depth = need - Math.abs(dx);
        if (depth <= 0.01) continue;
        anyOverlap = true;

        // 정확히 겹쳤으면 인덱스 순서로 결정적으로 갈라놓는다(진동 방지).
        const sign = dx > 0 ? 1 : dx < 0 ? -1 : i < j ? -1 : 1;

        let shareA: number;
        let shareB: number;
        if (a.fixed && b.fixed) {
          continue; // 둘 다 고정: 옮길 수 없다. 고정/드롭 시점에 미리 막는다.
        } else if (a.fixed) {
          shareA = 0;
          shareB = 1;
        } else if (b.fixed) {
          shareA = 1;
          shareB = 0;
        } else if (a.mobility + b.mobility <= 0) {
          shareA = 0.5; // 자는 캐릭터끼리 겹친 예외 상황: 반씩
          shareB = 0.5;
        } else {
          shareA = a.mobility / (a.mobility + b.mobility);
          shareB = b.mobility / (a.mobility + b.mobility);
        }

        const total = depth * damping;
        const movedA = applyMove(i, sign * total * shareA);
        const movedB = applyMove(j, -sign * total * shareB);
        // 경계·상한에 막혀 덜 움직인 만큼은 상대가 마저 가져간다.
        const shortfall = total - (Math.abs(movedA) + Math.abs(movedB));
        if (shortfall > 0.01) {
          if (shareB > 0) applyMove(j, -sign * shortfall);
          if (shareA > 0) applyMove(i, sign * shortfall);
        }
      }
    }
    if (!anyOverlap) break;
  }
  return pos;
}

export interface SoftOptions {
  /** 이름표까지 겹치지 않을 중심 간격 (px). 몸통 최소 간격보다 크다. */
  softDistance: number;
  gap?: number;
  dt: number;
  /** 분리 속도 상한 (px/s). */
  maxSpeed?: number;
  /** 비례 계수 (1/s). 클수록 빨리 벌어지고, 감쇠는 dt 적분이 맡는다. */
  stiffness?: number;
}

/**
 * 이름표·말풍선이 겹치지 않을 거리까지 밀어내는 부드러운 힘의
 * 이번 프레임 변위. mobility에 비례해 적용되므로 자는/고정된
 * 캐릭터는 밀리지 않고, 상대만 비켜선다. 데드밴드 안에서는 0이라
 * 평형 근처에서 떨지 않는다.
 */
export function softSeparation(
  bodies: readonly CollisionBody[],
  opts: SoftOptions,
): Point[] {
  const gap = opts.gap ?? BODY_GAP_PX;
  const maxSpeed = opts.maxSpeed ?? 16;
  const stiffness = opts.stiffness ?? 1.8;
  const deadband = 1.5;
  const disp: Point[] = bodies.map(() => ({ x: 0, y: 0 }));

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      // 세로로 몸통이 떨어져 있으면 이름표 높이도 달라 겹치지 않는다.
      const ry = a.halfHeight + b.halfHeight + gap / 2;
      if (Math.abs(a.y - b.y) >= ry) continue;
      const hard = requiredDx(a, b, gap);
      const soft = Math.max(opts.softDistance, hard);
      const dx = a.x - b.x;
      const penetration = soft - Math.abs(dx);
      if (penetration <= deadband) continue;
      const sign = dx > 0 ? 1 : dx < 0 ? -1 : i < j ? -1 : 1;
      // 비례 힘: 가까울수록 세게, 멀어질수록 약하게(감쇠). 속도 상한 적용.
      const speed = Math.min(maxSpeed, penetration * stiffness);
      const step = speed * opts.dt;
      const mobSum = a.mobility + b.mobility;
      if (mobSum <= 0) continue;
      // mobility가 낮은(쉬는) 캐릭터는 몫도 적고 속도도 낮춰,
      // 서 있는 자세 그대로 미끄러지듯 밀리지 않게 한다.
      disp[i].x += sign * step * (a.mobility / mobSum) * Math.min(1, a.mobility * 1.6);
      disp[j].x -= sign * step * (b.mobility / mobSum) * Math.min(1, b.mobility * 1.6);
    }
  }
  // 여러 상대에게 동시에 밀려도 프레임 변위 상한을 넘지 않게 한다.
  const cap = maxSpeed * opts.dt;
  for (const d of disp) d.x = clamp(d.x, -cap, cap);
  return disp;
}

export interface SeparationStepOptions extends ResolveOptions {
  softDistance: number;
  /** projection 속도 상한 (px/s). */
  projectionSpeed?: number;
  softMaxSpeed?: number;
}

/**
 * 한 프레임 분리의 전체 과정: 부드러운 힘으로 이름표 간격을 벌리고,
 * 이어서 projection으로 몸통 최소 간격을 보장한다.
 */
export function separationStep(
  bodies: readonly CollisionBody[],
  bounds: CollisionBounds,
  dt: number,
  opts: SeparationStepOptions,
): Point[] {
  const soft = softSeparation(bodies, {
    softDistance: opts.softDistance,
    gap: opts.gap,
    dt,
    maxSpeed: opts.softMaxSpeed,
  });
  const shifted = bodies.map((b, i) => ({
    ...b,
    x: clamp(b.x + soft[i].x, bounds.minX, bounds.maxX),
  }));
  return resolveOverlaps(shifted, bounds, {
    gap: opts.gap,
    iterations: opts.iterations,
    damping: opts.damping,
    maxStep: opts.maxStep ?? (opts.projectionSpeed ?? 260) * dt,
  });
}

export interface FreeSpotOptions {
  gap?: number;
  /** 탐색 반경 상한 (px). */
  maxRadius?: number;
  /**
   * 세로 이동에 매기는 추가 비용 비율. 높이를 유지하는 자리를 선호해
   * 남의 머리 위로 올라앉는 대신 옆자리로 비켜나게 한다.
   */
  verticalPenalty?: number;
}

/**
 * 드래그로 놓은 자리가 겹치면, 겹치지 않는 가장 가까운 자리를 찾는다.
 * 후보 자리가 이미 비어 있으면 그대로 돌려준다. 빈 자리가 전혀 없으면
 * 겹침이 가장 적은 자리를 돌려준다(몰린 화면에서의 최선).
 */
export function findNearestFreeSpot(
  candidate: Point & Pick<CollisionBody, 'halfWidth' | 'halfHeight'>,
  others: readonly CollisionBody[],
  bounds: CollisionBounds,
  opts: FreeSpotOptions = {},
): Point {
  const gap = opts.gap ?? BODY_GAP_PX;
  const maxRadius = opts.maxRadius ?? 360;
  const verticalPenalty = opts.verticalPenalty ?? 1.8;

  const clamped: Point = {
    x: clamp(candidate.x, bounds.minX, bounds.maxX),
    y: clamp(candidate.y, bounds.minY, bounds.maxY),
  };

  const overlapAt = (p: Point): number => {
    let worst = 0;
    for (const other of others) {
      const need = requiredDx(
        { y: p.y, halfWidth: candidate.halfWidth, halfHeight: candidate.halfHeight },
        other,
        gap,
      );
      if (need > 0) worst = Math.max(worst, need - Math.abs(p.x - other.x));
    }
    return worst;
  };

  if (overlapAt(clamped) <= 0) return clamped;

  let best: Point | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  let fallback: Point = clamped;
  let fallbackOverlap = overlapAt(clamped);
  let fallbackCost = 0;

  const consider = (p: Point) => {
    if (p.x < bounds.minX - 0.001 || p.x > bounds.maxX + 0.001) return;
    if (p.y < bounds.minY - 0.001 || p.y > bounds.maxY + 0.001) return;
    const cost =
      Math.hypot(p.x - clamped.x, p.y - clamped.y) +
      verticalPenalty * Math.abs(p.y - clamped.y);
    const overlap = overlapAt(p);
    if (overlap <= 0) {
      if (cost < bestCost) {
        best = p;
        bestCost = cost;
      }
    } else if (
      overlap < fallbackOverlap - 0.001 ||
      (Math.abs(overlap - fallbackOverlap) <= 0.001 && cost < fallbackCost)
    ) {
      fallback = p;
      fallbackOverlap = overlap;
      fallbackCost = cost;
    }
  };

  // 반경을 조금씩 넓히며 고리 모양으로 후보를 훑는다. 비용은 반경보다
  // 작아질 수 없으므로, 반경이 지금까지의 최선 비용을 넘으면 멈춘다.
  const angleSteps = 24;
  for (let r = 3; r <= maxRadius; r += 3) {
    if (r > bestCost) break;
    for (let k = 0; k < angleSteps; k++) {
      const angle = (k / angleSteps) * Math.PI * 2;
      consider({
        x: clamped.x + Math.cos(angle) * r,
        y: clamped.y + Math.sin(angle) * r,
      });
    }
  }
  return best ?? fallback;
}

export type SteerAction = 'go' | 'turn' | 'wait';

export interface SteerOptions {
  gap?: number;
  /** 이름표 간격 (px). 이 거리 안으로 들어오면 비켜가기 시작한다. */
  softDistance: number;
  /** 방향 전환 쿨다운이 끝났는지. 쿨다운 중이면 돌지 않고 멈춘다. */
  canTurn: boolean;
}

/**
 * 걷는 캐릭터가 앞의 캐릭터를 만났을 때의 판단.
 * - 앞이 비었으면 go
 * - 같은 방향으로 비슷하게 걷는 상대 뒤에서는 속도를 줄여 따라간다(go, speedScale<1)
 * - 마주 오거나 멈춰 있는 상대 앞에서는 뒤 공간이 있으면 turn, 없으면 wait
 * - 쿨다운 중(canTurn=false)이면 돌지 않고 wait해 방향 진동을 막는다
 */
export function steer(
  body: CollisionBody & { dir: 1 | -1; speedPx: number },
  others: readonly CollisionBody[],
  bounds: CollisionBounds,
  opts: SteerOptions,
): { action: SteerAction; speedScale: number } {
  const gap = opts.gap ?? BODY_GAP_PX;
  let nearestAhead: { gapAhead: number; other: CollisionBody; trigger: number } | null =
    null;
  let spaceBehind = body.dir === 1 ? body.x - bounds.minX : bounds.maxX - body.x;

  for (const other of others) {
    const need = requiredDx(body, other, gap);
    if (need <= 0) continue; // 세로로 떨어져 있어 지나갈 수 있다
    const dx = other.x - body.x;
    const ahead = dx * body.dir;
    if (ahead >= -need * 0.5) {
      // 앞쪽(또는 거의 겹친) 상대
      const gapAhead = Math.abs(dx) - need;
      const trigger = Math.max(
        opts.softDistance - need,
        body.speedPx * 0.7 + 8,
      );
      if (!nearestAhead || gapAhead < nearestAhead.gapAhead) {
        nearestAhead = { gapAhead, other, trigger };
      }
    } else {
      // 뒤쪽 상대까지의 여유 공간
      spaceBehind = Math.min(spaceBehind, Math.abs(dx) - need);
    }
  }

  if (!nearestAhead || nearestAhead.gapAhead > nearestAhead.trigger) {
    return { action: 'go', speedScale: 1 };
  }

  const { gapAhead, other, trigger } = nearestAhead;
  const otherVx = other.vx ?? 0;
  const sameDirection = otherVx * body.dir > 0;
  if (sameDirection && Math.abs(otherVx) >= body.speedPx * 0.75) {
    // 앞사람 속도에 맞춰 간격을 유지하며 따라간다.
    return { action: 'go', speedScale: clamp(gapAhead / Math.max(trigger, 1), 0, 1) };
  }

  if (opts.canTurn && spaceBehind > 8) {
    return { action: 'turn', speedScale: 1 };
  }
  return { action: 'wait', speedScale: 0 };
}
