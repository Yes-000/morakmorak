// 투명 무대 띠를 걸어 다니는 캐릭터의 이동 로직. 렌더링과 분리한 순수 함수라 단위 테스트한다.
// 온라인 캐릭터는 띠 전체를 좌우로 걸어 목표 지점에 닿으면 잠깐 쉬고 방향을 바꾼다.
// 자리비움(졸기)·오프라인(잠자기) 캐릭터는 그 자리에 멈춘다.

export type WalkerPresence = 'online' | 'away' | 'offline';
export type WalkerMode = 'walk' | 'pause' | 'doze' | 'sleep';

/** 캐릭터 한 명이 차지하는 가로 슬롯 너비(px). 이름표·말풍선이 이 안에 중심을 맞춘다. */
export const WALKER_SLOT = 88;
/** 띠 양끝 여백. 캐릭터가 화면 끝에 딱 붙도록 최소만 둔다(Sidey처럼). */
export const WALKER_MARGIN = 2;

export interface WalkerState {
  /** 슬롯 왼쪽 끝의 x 좌표(px) */
  x: number;
  /** 바라보는 방향. 1=오른쪽, -1=왼쪽 */
  dir: 1 | -1;
  /** 다음 목표 x */
  targetX: number;
  /** 초당 이동 px */
  speed: number;
  /** 이 시각(ms)까지 멈춰 서 있음 */
  pauseUntil: number;
  /** 지금 실제로 걷는 중인지(애니메이션 판정용) */
  moving: boolean;
  /** 드롭·고정 뒤 겹치지 않는 자리로 미끄러져 갈 목표 x. 없으면 null (collision.ts) */
  settleX?: number | null;
  /** settle 목표를 다시 계산할 시각(ms). 목표 자리가 그새 차면 새로 찾는다 */
  settleUntil?: number;
  /** 이 시각(ms)까지는 충돌 회피로 또 방향을 바꾸지 않는다(떨림 방지 쿨다운) */
  turnCooldownUntil?: number;
  /** 분리 힘으로 생긴 현재 속도(px/s). 감쇠를 거쳐 부드럽게 변한다 */
  sepV?: number;
}

export function clampX(x: number, width: number): number {
  const max = Math.max(WALKER_MARGIN, width - WALKER_MARGIN - WALKER_SLOT);
  return Math.min(Math.max(x, WALKER_MARGIN), max);
}

function randomTarget(width: number, fromX: number, rand: () => number): number {
  const min = WALKER_MARGIN;
  const max = Math.max(min, width - WALKER_MARGIN - WALKER_SLOT);
  // 너무 가까운 목표는 걷는 맛이 없어, 띠 너비의 1/4 이상 떨어진 곳을 우선 고른다.
  for (let i = 0; i < 6; i++) {
    const candidate = min + rand() * (max - min);
    if (Math.abs(candidate - fromX) >= width * 0.25) return candidate;
  }
  return fromX < width / 2 ? max : min;
}

/**
 * 처음 위치: 띠 전체에 고르게 퍼뜨린다. 각자 반대쪽을 향해 출발해
 * 처음부터 화면 가장자리를 오가는 모습이 보인다.
 */
export function initialWalkers(count: number, width: number): WalkerState[] {
  const usable = Math.max(0, width - WALKER_MARGIN * 2 - WALKER_SLOT);
  return Array.from({ length: count }, (_, i) => {
    const fraction = count === 1 ? 0.5 : 0.06 + (0.88 * i) / (count - 1);
    const x = clampX(WALKER_MARGIN + usable * fraction, width);
    const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
    return {
      x,
      dir,
      targetX: clampX(x + dir * width * 0.45, width),
      speed: 18 + ((i * 5) % 10), // 18~27px/s, 느긋하게
      pauseUntil: 0,
      moving: false,
      settleX: null,
      settleUntil: 0,
      turnCooldownUntil: 0,
      sepV: 0,
    };
  });
}

/** 창 너비가 바뀌면(모니터 이동·해상도 변경) 위치와 목표를 비율대로 옮긴다. */
export function scaleWalkers(walkers: WalkerState[], fromWidth: number, toWidth: number): WalkerState[] {
  if (fromWidth <= 0 || fromWidth === toWidth) return walkers;
  const ratio = toWidth / fromWidth;
  return walkers.map((w) => ({
    ...w,
    x: clampX(w.x * ratio, toWidth),
    targetX: clampX(w.targetX * ratio, toWidth),
    settleX: w.settleX == null ? w.settleX : clampX(w.settleX * ratio, toWidth),
  }));
}

export function walkerMode(presence: WalkerPresence, walker: WalkerState, paused: boolean): WalkerMode {
  if (presence === 'away') return 'doze';
  if (presence === 'offline') return 'sleep';
  return walker.moving && !paused ? 'walk' : 'pause';
}

/**
 * 한 프레임 진행. paused(호버·말풍선 표시 중)면 그 자리에 서서 기다린다.
 * rand는 테스트에서 고정할 수 있게 주입받는다.
 */
export function stepWalker(
  walker: WalkerState,
  dtMs: number,
  width: number,
  presence: WalkerPresence,
  paused: boolean,
  now: number,
  rand: () => number = Math.random,
): WalkerState {
  if (presence !== 'online' || paused || dtMs <= 0) {
    return walker.moving ? { ...walker, moving: false } : walker;
  }
  if (now < walker.pauseUntil) {
    return walker.moving ? { ...walker, moving: false } : walker;
  }
  const distance = walker.targetX - walker.x;
  const step = (walker.speed * dtMs) / 1000;
  if (Math.abs(distance) <= step) {
    // 목표 도착: 잠깐 쉬었다가 새 목표를 향해 방향을 바꾼다.
    const targetX = randomTarget(width, walker.targetX, rand);
    return {
      ...walker,
      x: clampX(walker.targetX, width),
      targetX,
      dir: targetX >= walker.targetX ? 1 : -1,
      pauseUntil: now + 1500 + rand() * 3500,
      moving: false,
    };
  }
  const dir: 1 | -1 = distance > 0 ? 1 : -1;
  return {
    ...walker,
    x: clampX(walker.x + dir * step, width),
    dir,
    moving: true,
  };
}

/* ── 페이스메이커 거리 이동 이징 (PLAN_MAIN_FEEL G) ───────────────────
   +1로 거리가 한 칸 좁혀질 때 등속으로 미끄러지지 않고, 처음에 걸어
   좁히다가 끝에서 부드럽게 닿는 ease-out으로 약 1초에 걸쳐 이동한다.
   지수 접근(step = dist × (1−e^(−dt/τ)))이라 남은 거리에 비례해
   속도가 줄고, 내가 걸을 때는 살짝 뒤따라오다 멈추면 따라붙는다. */

/** ease-out 시간 상수(ms). 1칸(약 56px)이 약 1초에 좁혀진다. */
export const PACEMAKER_EASE_TAU_MS = 280;
/** 먼 거리(방향 전환·복귀)에서의 속도 상한(px/s) */
export const PACEMAKER_MAX_SPEED = 170;

/** 이번 프레임에 목표 쪽으로 이동할 거리(px). dist는 남은 거리(≥0). */
export function pacemakerStepDistance(
  dist: number,
  dtMs: number,
  reducedMotion = false,
): number {
  if (dist <= 0 || dtMs <= 0) return 0;
  if (reducedMotion) return dist;
  const eased = dist * (1 - Math.exp(-dtMs / PACEMAKER_EASE_TAU_MS));
  const capped = (PACEMAKER_MAX_SPEED * dtMs) / 1000;
  return Math.min(dist, eased, capped);
}

/* ── 위치 버튼·드래그/고정 판정 (순수 함수, 테스트 대상) ────────────── */

/**
 * 위치 버튼 자리 배정: 현재 x 순으로 순위를 매겨 정렬된 자리 목록을
 * 각 인덱스에 돌려준다. 서로 교차하지 않는다.
 */
export function assignGatherSlots(
  effXs: readonly number[],
  slots: readonly number[],
): number[] {
  const sorted = [...slots].sort((a, b) => a - b);
  const order = effXs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const assigned = new Array<number>(effXs.length);
  order.forEach(({ i }, rank) => {
    assigned[i] = sorted[rank] ?? effXs[i];
  });
  return assigned;
}

/** 길게 누르기 판정: 안 움직였으면 고정 토글, 드래그 중이면 놓을 때 고정 여부 예약. */
export function longPressDecision(input: {
  moved: boolean;
  pinned: boolean;
}): 'toggle-pin' | 'pin-on-drop' | 'unpin-on-drop' {
  if (!input.moved) return 'toggle-pin';
  return input.pinned ? 'unpin-on-drop' : 'pin-on-drop';
}

/**
 * 드래그를 놓을 때 판정: 고정 예약/고정 중이면 그 높이에 고정,
 * 바닥에서 떨어졌으면 그 높이에 머물고, 바닥 근처면 바닥으로 복귀.
 */
export function dropDecision(input: {
  pinOnDrop: boolean;
  pinned: boolean;
  curY: number;
}): { pinning: boolean; finalY: number; returnToFloor: boolean } {
  const pinning = input.pinOnDrop || input.pinned;
  const finalY = pinning || input.curY <= -24 ? input.curY : 0;
  return { pinning, finalY, returnToFloor: !pinning && input.curY > -24 };
}
