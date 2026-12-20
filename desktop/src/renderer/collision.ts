// 캐릭터끼리 겹치지 않게 하는 충돌 회피. 렌더링과 분리한 순수 함수라 단위 테스트한다.
//
// 무대는 좌우 1차원 띠라 캐릭터는 서로를 통과할 수 없다. 그래서 세 겹으로 막는다.
// 1) 조향: 앞 캐릭터와의 간격만큼 속도를 제한하고, 막히면 멈춰 기다리거나
//    방향을 바꿔 비켜간다. 방향 전환에는 쿨다운이 있어 몰려도 떨지 않는다.
// 2) 분리 힘: 선호 간격(말풍선·이름표가 겹치지 않는 거리)보다 가까우면
//    감쇠를 거친 속도로 천천히 밀어낸다.
// 3) 겹침 해소 projection: 그래도 몸통 최소 간격을 침범하면 위치를 직접
//    밀어내되 프레임당 이동 속도에 상한을 둬 튀지 않게 한다.
// 고정(pin)·드래그 중·자는/쉬는 캐릭터는 장애물로 취급해 다른 캐릭터가 피해간다.
// 높이가 달라 몸통이 세로로 겹치지 않으면(들어 올려 놓은 경우) 지나갈 수 있다.
import {
  WALKER_MARGIN,
  WALKER_SLOT,
  WalkerPresence,
  WalkerState,
  clampX,
  stepWalker,
} from './walkers';

/** 스프라이트에서 실제로 칠해진 몸통 너비(칸). 28칸 중 양끝 투명을 뺀 값 */
export const BODY_CELLS_W = 26;
/** 몸통 세로 범위(칸). 김·이름표를 빼고 몸통끼리 닿는 높이 */
export const BODY_CELLS_H = 22;
/** 몸통 사이 최소 여유(px) */
export const MIN_BODY_GAP = 14;
/** 최소 간격에 더해 말풍선·이름표까지 비워 두려는 여유(px). 기본 크기에서 슬롯 너비와 같다 */
export const PREFERRED_EXTRA = 22;
/** 겹침 해소 projection의 속도 상한(px/s). 깊이 겹쳐도 이 속도로만 밀려난다 */
export const MAX_PROJECTION_SPEED = 220;
/** 분리 힘으로 낼 수 있는 최대 속도(px/s) */
export const MAX_SEPARATION_SPEED = 36;
/** 방향을 바꾼 뒤 다시 바꾸기까지의 쿨다운(ms) */
export const TURN_COOLDOWN_MS = 2600;
/** 최소 간격 + 이 거리 안으로 막히면 멈추거나 방향을 바꾼다 */
const TURN_TRIGGER_EXTRA = 16;
/** 분리 속도 감쇠 시상수(ms) */
const SEP_DAMP_TAU_MS = 140;

/** Character.tsx와 같은 정수 배율 양자화: 기본 2배, 크게(charSize>=1.15) 3배, 아주 크게(>=1.45) 4배 */
export function spriteScale(charSize = 1): number {
  return charSize >= 1.45 ? 4 : charSize >= 1.15 ? 3 : 2;
}

export function bodyWidth(charSize = 1): number {
  return BODY_CELLS_W * spriteScale(charSize);
}

export function bodyHeight(charSize = 1): number {
  return BODY_CELLS_H * spriteScale(charSize);
}

/** 몸통 중심 사이 최소 거리(px). x는 슬롯 왼쪽 끝이지만 차이로 비교하면 같다 */
export function minSeparation(charSize = 1): number {
  return bodyWidth(charSize) + MIN_BODY_GAP;
}

/** 말풍선·이름표까지 겹치지 않게 유지하려는 선호 거리(px) */
export function preferredSeparation(charSize = 1): number {
  return minSeparation(charSize) + PREFERRED_EXTRA;
}

export interface CollisionBody {
  /** 슬롯 왼쪽 끝 x(px) */
  x: number;
  /** 세로 오프셋(px, 0=바닥, 음수=들어 올림) */
  y?: number;
  /** projection에서 밀려나는 비중. 0이면 절대 움직이지 않는다(고정·드래그) */
  weight?: number;
}

/** 몸통이 세로로 겹치는지. 높이가 다르면 x가 같아도 겹치지 않는다 */
export function bodiesOverlapVertically(aY: number, bY: number, charSize = 1): boolean {
  return Math.abs(aY - bY) < bodyHeight(charSize);
}

/** 분리 힘의 세로 가중치. 몸통이 겹치면 1, 말풍선·이름표 구간에서는 서서히 0으로 */
function softVerticalFactor(aY: number, bY: number, charSize: number): number {
  const dy = Math.abs(aY - bY);
  const body = bodyHeight(charSize);
  if (dy < body) return 1;
  const bubbleZone = 44; // 말풍선 높이 + 이름표
  if (dy >= body + bubbleZone) return 0;
  return 0.5 * (1 - (dy - body) / bubbleZone);
}

function maxX(width: number): number {
  return Math.max(WALKER_MARGIN, width - WALKER_MARGIN - WALKER_SLOT);
}

/** 이 자리에 서면 다른 몸통과 최소 간격을 지키는지 */
export function isFreeX(
  x: number,
  y: number,
  others: CollisionBody[],
  width: number,
  charSize = 1,
): boolean {
  if (x < WALKER_MARGIN - 1e-9 || x > maxX(width) + 1e-9) return false;
  const min = minSeparation(charSize);
  return others.every(
    (o) => !bodiesOverlapVertically(y, o.y ?? 0, charSize) || Math.abs(o.x - x) >= min - 1e-9,
  );
}

/**
 * 원하는 자리에서 가장 가까운, 겹치지 않는 자리. 드래그 드롭·고정 시 쓴다.
 * 1차원이라 후보는 원하는 자리와 각 캐릭터의 최소 간격 경계뿐이다.
 * 어디에도 자리가 없으면(띠가 너무 좁음) 가장 덜 겹치는 자리를 고른다.
 */
export function findNearestFreeX(
  desiredX: number,
  y: number,
  others: CollisionBody[],
  width: number,
  charSize = 1,
  preferDir: 1 | -1 | 0 = 0,
): number {
  const desired = clampX(desiredX, width);
  const min = minSeparation(charSize);
  const candidates = [desired, WALKER_MARGIN, maxX(width)];
  for (const o of others) {
    if (!bodiesOverlapVertically(y, o.y ?? 0, charSize)) continue;
    candidates.push(clampX(o.x - min, width), clampX(o.x + min, width));
  }
  const feasible = candidates.filter((c) => isFreeX(c, y, others, width, charSize));
  if (feasible.length > 0) {
    feasible.sort((a, b) => {
      const da = Math.abs(a - desired);
      const db = Math.abs(b - desired);
      if (Math.abs(da - db) > 1e-9) return da - db;
      // 동거리면 끌고 온 방향 쪽, 그다음 오른쪽으로 결정적으로 고른다
      if (preferDir !== 0) return (b - desired) * preferDir - (a - desired) * preferDir;
      return b - a;
    });
    return feasible[0];
  }
  // 자리가 아예 없으면 최소 간격이 가장 크게 확보되는 자리(maximin)
  let best = desired;
  let bestScore = -Infinity;
  for (let x = WALKER_MARGIN; x <= maxX(width) + 1e-9; x += 2) {
    let score = Infinity;
    for (const o of others) {
      if (!bodiesOverlapVertically(y, o.y ?? 0, charSize)) continue;
      score = Math.min(score, Math.abs(o.x - x));
    }
    if (
      score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 && Math.abs(x - desired) < Math.abs(best - desired))
    ) {
      best = x;
      bestScore = score;
    }
  }
  return clampX(best, width);
}

/**
 * 겹친 몸통들을 최소 간격까지 밀어내는 projection.
 * 프레임당 이동량은 MAX_PROJECTION_SPEED로 제한되고, 비중(weight)에 따라 나눠 밀린다.
 * 비중 0인 몸통(고정·드래그)은 움직이지 않는다. dt를 크게 주면 즉시 해소(초기 배치용).
 */
export function resolveOverlaps(
  bodies: CollisionBody[],
  width: number,
  dtMs: number,
  charSize = 1,
): number[] {
  const min = minSeparation(charSize);
  const xs = bodies.map((b) => clampX(b.x, width));
  const budget = bodies.map(() => (MAX_PROJECTION_SPEED * Math.max(dtMs, 0)) / 1000);
  for (let iter = 0; iter < 8; iter++) {
    let moved = false;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        if (!bodiesOverlapVertically(bodies[i].y ?? 0, bodies[j].y ?? 0, charSize)) continue;
        const wi = bodies[i].weight ?? 1;
        const wj = bodies[j].weight ?? 1;
        if (wi <= 0 && wj <= 0) continue;
        const dx = xs[j] - xs[i];
        const overlap = min - Math.abs(dx);
        if (overlap <= 1e-9) continue;
        const sign = dx > 0 ? 1 : dx < 0 ? -1 : 1; // 같은 자리면 앞 번호가 왼쪽으로
        let moveI = Math.min((overlap * wi) / (wi + wj), budget[i]);
        let moveJ = Math.min((overlap * wj) / (wi + wj), budget[j]);
        // 한쪽이 예산·비중 때문에 덜 밀리면 다른 쪽이 나머지를 맡는다
        let leftover = overlap - moveI - moveJ;
        if (leftover > 0 && wj > 0) {
          const extra = Math.min(leftover, budget[j] - moveJ);
          moveJ += extra;
          leftover -= extra;
        }
        if (leftover > 0 && wi > 0) {
          const extra = Math.min(leftover, budget[i] - moveI);
          moveI += extra;
          leftover -= extra;
        }
        if (moveI <= 0 && moveJ <= 0) continue;
        const nextI = clampX(xs[i] - sign * moveI, width);
        const nextJ = clampX(xs[j] + sign * moveJ, width);
        budget[i] -= Math.abs(nextI - xs[i]);
        budget[j] -= Math.abs(nextJ - xs[j]);
        if (nextI !== xs[i] || nextJ !== xs[j]) moved = true;
        xs[i] = nextI;
        xs[j] = nextJ;
      }
    }
    if (!moved) break;
  }
  return xs;
}

/**
 * 선호 간격보다 가까울 때 서로 밀어내는 분리 속도의 목표값(px/s).
 * 실제 적용은 stepWalkers에서 감쇠를 거쳐 부드럽게 따라간다.
 */
export function separationVelocities(bodies: CollisionBody[], charSize = 1): number[] {
  const preferred = preferredSeparation(charSize);
  const velocities = bodies.map(() => 0);
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const factor = softVerticalFactor(bodies[i].y ?? 0, bodies[j].y ?? 0, charSize);
      if (factor <= 0) continue;
      const dx = bodies[j].x - bodies[i].x;
      const dist = Math.abs(dx);
      if (dist >= preferred) continue;
      const sign = dx > 0 ? 1 : dx < 0 ? -1 : 1;
      const strength = ((preferred - dist) / preferred) * MAX_SEPARATION_SPEED * factor;
      velocities[i] -= sign * strength;
      velocities[j] += sign * strength;
    }
  }
  return velocities.map((v) =>
    Math.max(-MAX_SEPARATION_SPEED, Math.min(MAX_SEPARATION_SPEED, v)),
  );
}

export interface WalkerInfo {
  presence: WalkerPresence;
  /** 호버·말풍선으로 멈춰 선 상태(장애물) */
  paused?: boolean;
  /** 고정(pin) 또는 드래그 중이라 projection으로 밀리지 않음 */
  immovable?: boolean;
  /** 드래그 중이면 settle 미끄러짐도 멈춘다 */
  dragging?: boolean;
  /** 세로 오프셋(px) */
  y?: number;
  /** 실제 표시 x. 고정 캐릭터처럼 walker.x와 다를 때 넘긴다 */
  x?: number;
}

function settleSpeed(diff: number): number {
  // projection 밀어냄과 겹쳐도 과속이 되지 않게 상한을 둔다
  return Math.min(200, Math.max(50, Math.abs(diff) * 4));
}

/**
 * 전 캐릭터 한 프레임 진행: 조향 → 이동/미끄러짐 → 분리 힘 → projection.
 * 아무도 변하지 않으면 입력 배열을 그대로 돌려줘 불필요한 렌더를 막는다.
 */
export function stepWalkers(
  walkers: WalkerState[],
  infos: WalkerInfo[],
  dtMs: number,
  width: number,
  now: number,
  charSize = 1,
  rand: () => number = Math.random,
): WalkerState[] {
  if (dtMs <= 0 || walkers.length === 0) return walkers;
  const min = minSeparation(charSize);
  const isSettling = walkers.map((w, i) => w.settleX != null && !infos[i]?.dragging);
  // 미끄러지는 중에는 walker.x가 현재 위치다(고정 위치는 목표일 뿐이다)
  const startPos = walkers.map((w, i) => (isSettling[i] ? w.x : (infos[i]?.x ?? w.x)));
  const next = walkers.map((w, i) => ({ ...w, x: startPos[i] }));
  const isActive = walkers.map(
    (w, i) =>
      !isSettling[i] &&
      infos[i]?.presence === 'online' &&
      !infos[i]?.paused &&
      !infos[i]?.immovable &&
      now >= w.pauseUntil,
  );
  const isResting = walkers.map(
    (w, i) =>
      !isSettling[i] &&
      infos[i]?.presence === 'online' &&
      !infos[i]?.paused &&
      !infos[i]?.immovable &&
      now < w.pauseUntil,
  );
  // 이웃의 현재 속도 추정(px/s, 부호 있는 값). 조향에서 따라가기/마주침을 가른다
  const velocity = walkers.map((w, i) => {
    if (isSettling[i] && w.settleX != null) {
      const diff = w.settleX - startPos[i];
      return Math.sign(diff) * settleSpeed(diff);
    }
    if (isActive[i]) return Math.sign(w.targetX - startPos[i]) * w.speed;
    return 0;
  });

  for (let i = 0; i < walkers.length; i++) {
    const w = next[i];
    const info = infos[i];
    const y = info?.y ?? 0;

    // 드롭·고정 뒤 빈 자리로 미끄러짐. 거리에 비례한 속도로 감쇠하며 도착한다
    if (isSettling[i] && w.settleX != null) {
      let diff = w.settleX - w.x;
      if (Math.abs(diff) > 0.6 && now > (w.settleUntil ?? 0)) {
        // 목표 자리가 그새 차 버렸으면 지금 자리 기준 가장 가까운 빈 자리로 다시 잡는다
        const others = walkers
          .map((_, j) => ({ x: startPos[j], y: infos[j]?.y ?? 0 }))
          .filter((_, j) => j !== i);
        w.settleX = findNearestFreeX(w.x, y, others, width, charSize);
        w.settleUntil = now + 1400;
        diff = w.settleX - w.x;
      }
      if (Math.abs(diff) <= 0.6) {
        w.x = w.settleX;
        w.settleX = null;
        w.moving = false;
        if (w.pauseUntil < now + 700) w.pauseUntil = now + 700;
      } else {
        const step = Math.min(Math.abs(diff), (settleSpeed(diff) * dtMs) / 1000);
        w.x = clampX(w.x + Math.sign(diff) * step, width);
        w.dir = diff > 0 ? 1 : -1;
        w.moving = true;
      }
      continue;
    }

    if (!isActive[i]) {
      w.moving = false;
      continue;
    }

    const dir: 1 | -1 = w.targetX >= w.x ? 1 : -1;
    // 진행 방향 앞 가장 가까운 이웃(세로로 겹치는 경우만)
    let ahead: { index: number; dist: number } | null = null;
    let behindDist = Infinity;
    for (let j = 0; j < walkers.length; j++) {
      if (j === i) continue;
      if (!bodiesOverlapVertically(y, infos[j]?.y ?? 0, charSize)) continue;
      const d = (startPos[j] - w.x) * dir;
      if (d > -min && (ahead === null || d < ahead.dist)) ahead = { index: j, dist: d };
      if (d < 0) behindDist = Math.min(behindDist, -d);
      if (d === 0) behindDist = 0;
    }

    const targetDist = Math.abs(w.targetX - w.x);
    // 목적지가 이웃과의 최소 간격을 지키는 자리면 회피할 필요가 없다
    const blockedByAhead = ahead !== null && targetDist > ahead.dist - min + 1;
    if (ahead !== null && blockedByAhead) {
      const relVel = dir * velocity[ahead.index]; // 양수면 이웃이 같은 방향으로 멀어지는 중
      const following = relVel > 4;
      if (ahead.dist <= min + TURN_TRIGGER_EXTRA && !following) {
        // 막혔다: 뒤가 비었으면 방향을 바꿔 비켜가고, 아니면 멈춰 기다린다
        if (now >= (w.turnCooldownUntil ?? 0) && behindDist > min - 1) {
          const wallSpace = dir > 0 ? w.x - WALKER_MARGIN : maxX(width) - w.x;
          const behindSpace = Math.min(
            wallSpace,
            behindDist === Infinity ? Infinity : behindDist - min,
          );
          const travel = Math.min(width * (0.3 + rand() * 0.25), Math.max(0, behindSpace));
          w.dir = dir > 0 ? -1 : 1;
          w.targetX = clampX(w.x - dir * travel, width);
          // 뒤 공간이 좁으면 멀리 가지 않고 돌아선 채 오래 기다린다(몰린 상황 안정화)
          w.pauseUntil = now + (behindSpace < 30 ? 1400 + rand() * 1400 : 650 + rand() * 650);
          w.turnCooldownUntil = now + TURN_COOLDOWN_MS;
          w.moving = false;
          continue;
        }
        if (w.pauseUntil < now + 250) w.pauseUntil = now + 550;
        w.moving = false;
        continue;
      }
      // 간격을 침범하지 않는 만큼만 전진한다. 앞 캐릭터가 멀어지면 그만큼 따라가고,
      // 마주 오는 중이면 서로 절반씩 양보해 겹치지 않는다
      const gap = ahead.dist - min;
      const allowed =
        relVel < -4
          ? Math.max(0, gap / 2)
          : Math.max(0, gap + (following ? (relVel * dtMs) / 1000 : 0));
      const wanted = (w.speed * dtMs) / 1000;
      if (allowed < wanted) {
        if (allowed <= 0.01) {
          w.moving = false;
          continue;
        }
        const stepped = stepWalker(
          { ...w, speed: (allowed * 1000) / dtMs },
          dtMs,
          width,
          info.presence,
          false,
          now,
          rand,
        );
        Object.assign(w, stepped, { speed: walkers[i].speed });
        continue;
      }
    }

    const stepped = stepWalker(w, dtMs, width, info.presence, false, now, rand);
    Object.assign(w, stepped);
  }

  // 분리 힘: 목표 속도를 감쇠로 따라가며 선호 간격을 회복한다.
  // 고정·자는·호버 중인 캐릭터는 밀려나지 않고, 자리비움은 약하게만 밀린다
  const desired = separationVelocities(
    next.map((w, i) => ({ x: w.x, y: infos[i]?.y ?? 0 })),
    charSize,
  );
  const alpha = 1 - Math.exp(-dtMs / SEP_DAMP_TAU_MS);
  for (let i = 0; i < next.length; i++) {
    const w = next[i];
    const info = infos[i];
    const factor =
      isSettling[i] ||
      info?.immovable ||
      info?.dragging ||
      info?.presence !== 'online' ||
      info?.paused
        ? 0
        : isResting[i]
          ? 0.4
          : 1;
    const target = desired[i] * factor;
    let v = (w.sepV ?? 0) + (target - (w.sepV ?? 0)) * alpha;
    if (Math.abs(v) < 0.08 && target === 0) v = 0;
    w.sepV = v;
    if (v !== 0 && factor > 0) {
      w.x = clampX(w.x + (v * dtMs) / 1000, width);
    }
  }

  // 겹침 해소 projection: 고정·드래그는 절대 밀리지 않고,
  // 자는/호버 중인 캐릭터는 거의 밀리지 않아 사실상 장애물이다
  const resolved = resolveOverlaps(
    next.map((w, i) => ({
      x: w.x,
      y: infos[i]?.y ?? 0,
      weight:
        infos[i]?.immovable || infos[i]?.dragging
          ? 0
          : infos[i]?.presence !== 'online' || infos[i]?.paused
            ? 0.15
            : isResting[i]
              ? 0.35
              : 1,
    })),
    width,
    dtMs,
    charSize,
  );
  next.forEach((w, i) => {
    w.x = resolved[i];
  });

  let anyChanged = false;
  const result = next.map((w, i) => {
    const prev = walkers[i];
    const changed =
      Math.abs(w.x - prev.x) > 0.001 ||
      w.dir !== prev.dir ||
      Math.abs(w.targetX - prev.targetX) > 0.001 ||
      w.pauseUntil !== prev.pauseUntil ||
      w.moving !== prev.moving ||
      (w.settleX ?? null) !== (prev.settleX ?? null) ||
      (w.turnCooldownUntil ?? 0) !== (prev.turnCooldownUntil ?? 0) ||
      Math.abs((w.sepV ?? 0) - (prev.sepV ?? 0)) > 0.01;
    if (changed) anyChanged = true;
    return changed ? w : prev;
  });
  return anyChanged ? result : walkers;
}
