// 투명 무대 띠를 걸어 다니는 캐릭터의 이동 로직. 렌더링과 분리한 순수 함수라 단위 테스트한다.
// 온라인 캐릭터는 띠 전체를 좌우로 걸어 목표 지점에 닿으면 잠깐 쉬고 방향을 바꾼다.
// 쉬는 중(졸기)·자리 비움(잠자기) 캐릭터는 그 자리에 멈춘다.

export type WalkerPresence = 'online' | 'away' | 'offline';
export type WalkerMode = 'walk' | 'pause' | 'doze' | 'sleep';

/** 캐릭터 한 명이 차지하는 가로 슬롯 너비(px). 이름표·말풍선이 이 안에 중심을 맞춘다. */
export const WALKER_SLOT = 88;
/** 띠 양끝 여백. 말풍선이 화면 밖으로 잘리지 않게 둔다. */
export const WALKER_MARGIN = 12;

export interface WalkerState {
  /** 슬롯 왼쪽 끝의 x 좌표(px) */
  x: number;
  /** 바라보는 방향. 1=오른쪽, -1=왼쪽 */
  dir: 1 | -1;
  /** 다음 목표 x */
  targetX: number;
  /** 초당 이동 px */
  speed: number;
  /** 이 시각(ms)까지 쉬는 중 */
  pauseUntil: number;
  /** 지금 실제로 걷는 중인지(애니메이션 판정용) */
  moving: boolean;
}

function clampX(x: number, width: number): number {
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
      speed: 30 + ((i * 7) % 16), // 30~45px/s, 캐릭터마다 조금씩 다르게
      pauseUntil: 0,
      moving: false,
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
