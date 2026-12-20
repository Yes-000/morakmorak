// 투명 오버레이 무대. 배경·바닥 없이 캐릭터·이름표·말풍선만 화면 하단
// 가장자리에 떠 있고, 캐릭터들이 띠 전체를 좌우로 걸어 다닌다.
// 호버·말풍선 중에는 그 자리에 서며, 자리비움이면 졸고 오프라인이면 잠잔다.
// 캐릭터를 끌어서 옮길 수 있고, 말랑공 투척 애니메이션이 띠 위를 날아간다.
import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion';
import { BubbleContent, Character, Presence } from './Character';
import type { CharacterKind, StageEdge } from '../shared/desktopSettings';
import type { PixelCharacter } from '../shared/customCharacter';
import type { PacePlacement, PacePosture } from '../shared/quit';
import type { ResidentPose } from '../shared/residents';
import { canPinByLongPress } from '../shared/interaction';
import {
  WALKER_MARGIN,
  WALKER_SLOT,
  WalkerState,
  assignGatherSlots,
  dropDecision,
  initialWalkers,
  longPressDecision,
  pacemakerStepDistance,
  scaleWalkers,
  walkerMode,
} from './walkers';
import {
  WalkerInfo,
  bodyHeight,
  bodyWidth,
  findNearestFreeX,
  minSeparation,
  resolveOverlaps,
  stepWalkers,
} from './collision';

export interface StageCharacter {
  id: string;
  name: string;
  color: string;
  kind?: CharacterKind;
  /** 도트 캐릭터(있으면 프리셋 대신 그림) */
  custom?: PixelCharacter | null;
  statusEmoji?: string;
  presence: Presence;
  bubble: BubbleContent | null;
  tag?: string;
  /** 내 캐릭터면 이름표에 '· 나' */
  isMe?: boolean;
  /** 활동 알약 문구. 호버 중에만 Stage가 Character로 넘긴다 */
  activityPill?: string | null;
  pose?: ResidentPose | null;
  /** 커졌다 작아지기 중 */
  growing?: boolean;
  /** +1 직후 끄덕임 */
  nod?: boolean;
  /** 이름표 아래 개수 칩(공유 ON일 때만) */
  countChip?: string | null;
  hit?: boolean;
}

/** 요즘의 나 페이스메이커. 독립 캐릭터가 아니라 내 캐릭터에 결합된 그림자다. */
export interface PacemakerSpec {
  color: string;
  kind: CharacterKind;
  custom?: PixelCharacter | null;
  presence: Presence;
  bubble: BubbleContent | null;
  /** 거리 매핑: 앞 거리와 안쪽 옆 거리(너비 단위). 동률이면 옆에 앉는다 */
  placement: PacePlacement;
  /** 기준 0이라 옆에 앉아 조는 상태 */
  dozing: boolean;
  showNameplate: boolean;
  /** 자세: 앞서 걷기/나란히/옆 앉기 */
  posture: PacePosture;
}

export interface ProjectileSignal {
  seq: number;
  fromId: string;
  toId: string;
  /** 가끔 놓침: 목표 옆에 떨어지고 맞지 않는다 */
  miss?: boolean;
}

interface Props {
  characters: StageCharacter[];
  hoveredId: string | null;
  charSize: number;
  charOpacity: number;
  showNameplate: boolean;
  showSteam: boolean;
  quiet: boolean;
  projectile: ProjectileSignal | null;
  /** 증가할 때마다 모든 고정을 풀고 가장자리 자리로 걸어간다(위치 버튼). */
  gatherNonce: number;
  /** 무대 가장자리. 옆자리(안쪽) 방향을 정한다. */
  edge: StageEdge;
  /** 요즘의 나. 없으면 무대에 나타나지 않는다 */
  pacemaker: PacemakerSpec | null;
  onPacemakerHover: (hovering: boolean) => void;
  onPacemakerClick: () => void;
  /** 주민이 내 옆에 와서 잠깐 앉는 신호 */
  sitBeside: { friendId: string; seq: number } | null;
  onHoverChange: (id: string, hovering: boolean) => void;
  onCharacterClick: (id: string) => void;
  onCharacterDoubleClick: (id: string) => void;
  onProjectileHit: (toId: string) => void;
  onProjectileMiss?: (toId: string) => void;
}

interface FlyingBall {
  seq: number;
  fromX: number;
  dx: number;
  toId: string;
  miss?: boolean;
}

type PinMap = Record<string, { x: number; y: number }>;

const reducedMotion = prefersReducedMotion;

/** 좌·우 무대는 세로축을 따라 걷는다. 내부 좌표 x=축 방향, y=안쪽 방향으로 통일한다. */
export function isVerticalEdge(edge: StageEdge): boolean {
  return edge === 'left' || edge === 'right';
}
function axisLength(edge: StageEdge): number {
  return isVerticalEdge(edge) ? window.innerHeight : window.innerWidth;
}
/** 내부 (축, 안쪽) 좌표를 화면 transform으로 바꾼다. */
export function axisTransform(edge: StageEdge, along: number, cross: number): string {
  return isVerticalEdge(edge)
    ? `translate(${cross}px, ${along}px)`
    : `translate(${along}px, ${cross}px)`;
}

/** 저장된 고정 위치끼리 겹쳐 있으면(옛 버전·창 크기 변경) 가장 가까운 빈 자리로 옮긴다 */
function normalizePins(
  pins: PinMap,
  characters: StageCharacter[],
  width: number,
  charSize: number,
): PinMap {
  const next = { ...pins };
  const placed: { x: number; y: number }[] = [];
  for (const c of characters) {
    const pin = next[c.id];
    if (!pin) continue;
    const x = findNearestFreeX(pin.x, pin.y, placed, width, charSize);
    next[c.id] = { x, y: pin.y };
    placed.push({ x, y: pin.y });
  }
  return next;
}

/** 겹침을 즉시 해소한 위치로 맞춘다(초기 배치·움직임 줄이기 환경용) */
function resolveInstantWalkers(
  walkers: WalkerState[],
  characters: StageCharacter[],
  pins: PinMap,
  yOffsets: Record<string, number>,
  width: number,
  charSize: number,
): WalkerState[] {
  if (walkers.length !== characters.length) return walkers;
  const xs = resolveOverlaps(
    walkers.map((w, i) => {
      const pin = pins[characters[i].id];
      return {
        x: pin && w.settleX == null ? pin.x : w.x,
        y: pin?.y ?? yOffsets[characters[i].id] ?? 0,
        weight: pin ? 0 : 1,
      };
    }),
    width,
    10_000,
    charSize,
  );
  return walkers.map((w, i) => (xs[i] === w.x ? w : { ...w, x: xs[i] }));
}

function spreadWalkers(
  characters: StageCharacter[],
  pins: PinMap,
  width: number,
  charSize: number,
): WalkerState[] {
  return resolveInstantWalkers(
    initialWalkers(characters.length, width),
    characters,
    pins,
    {},
    width,
    charSize,
  );
}

export function Stage({
  characters,
  hoveredId,
  charSize,
  charOpacity,
  showNameplate,
  showSteam,
  quiet,
  projectile,
  gatherNonce,
  edge,
  pacemaker,
  onPacemakerHover,
  onPacemakerClick,
  sitBeside,
  onHoverChange,
  onCharacterClick,
  onCharacterDoubleClick,
  onProjectileHit,
  onProjectileMiss,
}: Props) {
  const [width, setWidth] = useState(() => axisLength(edge));
  const [balls, setBalls] = useState<FlyingBall[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // 길게 눌러 고정한 캐릭터: id -> {x, yOffset}. 내 캐릭터와 상대 모두
  // 내 화면에서 고정/해제할 수 있고 새로고침해도 유지된다. 고정 버튼은
  // 없다. 캐릭터 위치는 내 화면 로컬 전용이라 친구 화면과 동기화되지 않는다.
  const [pins, setPins] = useState<PinMap>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('morakmorak:pins') ?? '{}') as PinMap;
      const valid: PinMap = {};
      for (const [id, pin] of Object.entries(parsed)) {
        if (pin && Number.isFinite(pin.x) && Number.isFinite(pin.y)) valid[id] = pin;
      }
      return normalizePins(valid, characters, axisLength(edge), charSize);
    } catch {
      return {};
    }
  });
  const [walkers, setWalkersState] = useState<WalkerState[]>(() =>
    spreadWalkers(characters, pins, axisLength(edge), charSize),
  );
  const [yOffsets, setYOffsetsState] = useState<Record<string, number>>({});
  // 위치의 권위는 ref다. rAF 틱은 ref를 진행시키고 DOM transform을
  // 직접 써서 60fps React 상태 갱신을 피한다. React 상태(walkers/
  // yOffsets/pacePos)는 방향·걷기 여부 같은 보기 키가 바뀔 때만 동기화한다.
  const walkersRef = useRef(walkers);
  const yOffsetsRef = useRef(yOffsets);
  const walkerNodeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const paceNodeRef = useRef<HTMLDivElement | null>(null);
  const viewKeyRef = useRef('');
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const savePins = (next: PinMap) => {
    setPins(next);
    try {
      localStorage.setItem('morakmorak:pins', JSON.stringify(next));
    } catch {
      /* 저장 실패는 무시 */
    }
  };

  const latest = useRef({
    characters,
    hoveredId,
    width,
    draggingId,
    charSize,
    yOffsets: yOffsetsRef.current,
    walkers: walkersRef.current,
    pacemaker,
    edge,
  });
  latest.current = {
    characters,
    hoveredId,
    width,
    draggingId,
    charSize,
    yOffsets: yOffsetsRef.current,
    walkers: walkersRef.current,
    pacemaker,
    edge,
  };

  const effXOf = (index: number, list: WalkerState[] = walkersRef.current): number => {
    const c = latest.current.characters[index];
    const wk = list[index];
    if (!c || !wk) return 0;
    const pin = pinsRef.current[c.id];
    return pin && wk.settleX == null && latest.current.draggingId !== c.id ? pin.x : wk.x;
  };
  const paintWalkers = (list: WalkerState[] = walkersRef.current) => {
    list.forEach((wk, i) => {
      const node = walkerNodeRefs.current[i];
      const c = latest.current.characters[i];
      if (!node || !c) return;
      const y = pinsRef.current[c.id]?.y ?? yOffsetsRef.current[c.id] ?? 0;
      node.style.transform = axisTransform(latest.current.edge, effXOf(i, list), y);
    });
  };
  const commitWalkers = (next: WalkerState[], syncState = true) => {
    walkersRef.current = next;
    latest.current.walkers = next;
    paintWalkers(next);
    if (syncState) setWalkersState(next);
  };
  const updateWalkers = (
    fn: (prev: WalkerState[]) => WalkerState[],
    syncState = true,
  ) => commitWalkers(fn(walkersRef.current), syncState);
  const updateYOffsets = (
    next: Record<string, number> | ((prev: Record<string, number>) => Record<string, number>),
    syncState = true,
  ) => {
    const value = typeof next === 'function' ? next(yOffsetsRef.current) : next;
    yOffsetsRef.current = value;
    latest.current.yOffsets = value;
    paintWalkers();
    if (syncState) setYOffsetsState(value);
  };
  const suppressClickRef = useRef(false);
  // 페이스메이커 위치: 내 캐릭터에 결합돼 목표 지점을 걸어서 따라간다.
  // 방향이 바뀌면 순간이동하지 않고 내 뒤를 돌아 반대쪽으로 걸어간다.
  const [pacePos, setPacePos] = useState<{ x: number; y: number; dir: 1 | -1; moving: boolean } | null>(null);
  const paceRef = useRef<{ x: number; y: number; dir: 1 | -1; moving: boolean } | null>(null);
  // 옆에 앉기: 앉아 있는 주민과 종료 시각
  const sitRef = useRef<{ friendId: string; until: number } | null>(null);
  const lastSitSeqRef = useRef(0);
  useEffect(() => {
    if (!sitBeside || sitBeside.seq === lastSitSeqRef.current) return;
    lastSitSeqRef.current = sitBeside.seq;
    // 고정된 친구는 고정을 풀지 않고 착석 장면을 재생하지 않는다
    if (pinsRef.current[sitBeside.friendId]) return;
    sitRef.current = { friendId: sitBeside.friendId, until: performance.now() + 7000 };
  }, [sitBeside]);

  // 캐릭터 구성이 바뀌면(그룹 전환·친구 등록) 띠 전체에 다시 퍼뜨린다.
  // 새 그룹의 고정 위치끼리 겹쳐 있으면 빈 자리로 정리한 뒤 퍼뜨린다.
  const charKey = characters.map((c) => c.id).join(',');
  const prevKeyRef = useRef(charKey);
  useEffect(() => {
    if (prevKeyRef.current !== charKey) {
      prevKeyRef.current = charKey;
      const { characters: chars, width: w, charSize: size } = latest.current;
      const normalized = normalizePins(pinsRef.current, chars, w, size);
      if (JSON.stringify(normalized) !== JSON.stringify(pinsRef.current)) {
        savePins(normalized);
      }
      commitWalkers(spreadWalkers(chars, normalized, w, size));
    }
    // savePins는 렌더마다 새로 만들어지지만 동작은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charKey, characters.length]);

  // 위치 버튼: 모든 고정을 풀고(저장값 포함) 전원이 가장자리의
  // 간격 둔 자리로 걸어간다. 현재 x 순으로 자리를 배정해 교차하지 않는다.
  const gatherNonceRef = useRef(gatherNonce);
  useEffect(() => {
    if (gatherNonceRef.current === gatherNonce) return;
    gatherNonceRef.current = gatherNonce;
    const { characters: chars, width: w } = latest.current;
    const effX = chars.map((c, i) => {
      const pin = pinsRef.current[c.id];
      const wk = latest.current.walkers[i];
      return pin && wk?.settleX == null ? pin.x : (wk?.x ?? 0);
    });
    const startY: Record<string, number> = {};
    chars.forEach((c) => {
      startY[c.id] = pinsRef.current[c.id]?.y ?? latest.current.yOffsets[c.id] ?? 0;
    });
    savePins({});
    const assigned = assignGatherSlots(
      effX,
      initialWalkers(chars.length, w).map((wk) => wk.x),
    );
    const nowMs = performance.now();
    updateWalkers((prev) =>
      prev.map((wk, i) => {
        const slot = assigned[i] ?? wk.x;
        return {
          ...wk,
          x: effX[i],
          targetX: slot,
          settleX: reducedMotion() || Math.abs(slot - effX[i]) <= 0.6 ? null : slot,
          settleUntil: nowMs + 12_000,
          pauseUntil: 0,
          moving: Math.abs(slot - effX[i]) > 0.6,
          dir: slot >= effX[i] ? 1 : -1,
        };
      }),
    );
    // 높이 오프셋도 바닥(0)으로 부드럽게 내려온다(DOM 직접 조작)
    updateYOffsets({ ...startY });
    if (reducedMotion()) {
      updateYOffsets({});
      return;
    }
    const startedAt = performance.now();
    let raf = 0;
    const animateY = (now: number) => {
      const t = Math.min(1, (now - startedAt) / 700);
      const eased = 1 - Math.pow(1 - t, 3);
      const next: Record<string, number> = {};
      Object.entries(startY).forEach(([id, y]) => {
        next[id] = y * (1 - eased);
      });
      updateYOffsets(next, t >= 1);
      if (t < 1) raf = requestAnimationFrame(animateY);
    };
    raf = requestAnimationFrame(animateY);
    return () => cancelAnimationFrame(raf);
    // savePins는 렌더마다 새로 만들어지지만 동작은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gatherNonce]);

  const prevEdgeRef = useRef(edge);
  useEffect(() => {
    if (prevEdgeRef.current === edge) return;
    prevEdgeRef.current = edge;
    // 축이 바뀌면 고정 좌표의 의미가 달라져 고정을 풀고 새 가장자리에 퍼뜨린다.
    savePins({});
    updateYOffsets({});
    const next = axisLength(edge);
    setWidth(next);
    commitWalkers(spreadWalkers(latest.current.characters, {}, next, latest.current.charSize));
    // savePins는 렌더마다 새로 만들어지지만 동작은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edge]);

  useEffect(() => {
    const onResize = () => {
      const next = axisLength(latest.current.edge);
      setWidth((prev) => {
        if (prev !== next) {
          updateWalkers((w) => {
            const scaled = scaleWalkers(w, prev, next);
            // 움직임 줄이기 환경에서는 미끄러짐이 없으니 겹침을 즉시 해소한다
            return reducedMotion()
              ? resolveInstantWalkers(
                  scaled,
                  latest.current.characters,
                  pinsRef.current,
                  latest.current.yOffsets,
                  next,
                  latest.current.charSize,
                )
              : scaled;
          });
        }
        return next;
      });
      // 고정 위치가 새 너비 밖이거나 서로 겹치면 빈 자리로 정리한다
      const normalized = normalizePins(
        pinsRef.current,
        latest.current.characters,
        next,
        latest.current.charSize,
      );
      if (JSON.stringify(normalized) !== JSON.stringify(pinsRef.current)) {
        savePins(normalized);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // savePins는 렌더마다 새로 만들어지지만 동작은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 캐릭터가 커지면 최소 간격도 커진다. 움직임 줄이기 환경에서는 즉시 벌린다
  useEffect(() => {
    if (!reducedMotion()) return;
    updateWalkers((w) =>
      resolveInstantWalkers(
        w,
        latest.current.characters,
        pinsRef.current,
        latest.current.yOffsets,
        latest.current.width,
        charSize,
      ),
    );
  }, [charSize]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      const {
        characters: chars,
        hoveredId: hovered,
        width: w,
        draggingId: dragging,
        charSize: size,
        yOffsets: yOff,
        edge: stageEdge,
      } = latest.current;
      // 위치는 ref에서 진행시키고 DOM에 직접 쓴다. React 상태는
      // 방향·걷기 여부 같은 보기 키가 바뀔 때만 동기화한다(60fps 방지).
      let next = walkersRef.current;
      if (!reducedMotion() && next.length === chars.length) {
        // 전원을 한 번에 진행시켜 서로 겹치지 않게 조향·분리한다(collision.ts).
        // 고정·드래그·자는/쉬는 캐릭터는 장애물로 취급된다.
        const infos: WalkerInfo[] = chars.map((c, i) => {
          const pin = pinsRef.current[c.id];
          const settling = next[i].settleX != null && dragging !== c.id;
          return {
            presence: c.presence,
            paused: hovered === c.id || c.bubble !== null || Boolean(c.pose),
            immovable: Boolean(pin) || dragging === c.id,
            dragging: dragging === c.id,
            y: pin?.y ?? yOff[c.id] ?? 0,
            x: settling ? next[i].x : (pin?.x ?? next[i].x),
          };
        });
        next = stepWalkers(next, infos, dt, w, now, size);
        // 옆에 앉기: 주민이 내 옆으로 걸어와 잠깐 앉는다.
        // 알림·숫자는 없다. 시간이 지나면 원래 자리 쪽으로 돌아간다.
        const sit = sitRef.current;
        const meIdx = chars.findIndex((c) => c.id === 'me');
        if (sit && meIdx >= 0) {
          const friendIdx = chars.findIndex((c) => c.id === sit.friendId);
          if (friendIdx < 0 || pinsRef.current[sit.friendId] || chars[friendIdx].presence !== 'online') {
            sitRef.current = null;
          } else if (now > sit.until) {
            sitRef.current = null;
            next = next.map((wk, i) =>
              i === friendIdx
                ? {
                    ...wk,
                    targetX: Math.min(
                      Math.max(WALKER_MARGIN, wk.x + (wk.x < w / 2 ? w * 0.3 : -w * 0.3)),
                      Math.max(WALKER_MARGIN, w - WALKER_MARGIN - WALKER_SLOT),
                    ),
                    pauseUntil: now + 600,
                    moving: false,
                  }
                : wk,
            );
          } else {
            const mePin = pinsRef.current.me;
            const meX = mePin && next[meIdx].settleX == null ? mePin.x : next[meIdx].x;
            const side = meX < w / 2 ? 1 : -1;
            const sitX = Math.min(
              Math.max(WALKER_MARGIN, meX + side * minSeparation(size)),
              Math.max(WALKER_MARGIN, w - WALKER_MARGIN - WALKER_SLOT),
            );
            next = next.map((wk, i) => {
              if (i !== friendIdx) return wk;
              const diff = sitX - wk.x;
              const step = Math.min(Math.abs(diff), (85 * dt) / 1000);
              return {
                ...wk,
                x: wk.x + Math.sign(diff) * step,
                dir: Math.abs(diff) > 2 ? (diff > 0 ? 1 : -1) : side > 0 ? -1 : 1,
                moving: Math.abs(diff) > 2,
                settleX: null,
                pauseUntil: now + 1000,
              };
            });
          }
        }
      }
      // 페이스메이커 추적: 거리 매핑은 3플랫폼 통일(Android 방식).
      // 동률·앞섬이면 안쪽 옆에 앉고, 차이>0일 때만 진행 방향으로
      // 차이×너비만큼 앞(상한 4)에 선다. 차이 0~1은 원호로 옮겨
      // +0.5에서도 몸통이 겹치지 않는다. 내가 졸거나 자면 옆에 앉고,
      // 드래그 중에는 따라오지 않는다. 가장자리 끝에서는 압축된다.
      let paceNext = paceRef.current;
      {
        const spec = latest.current.pacemaker;
        const meIdx = chars.findIndex((c) => c.id === 'me');
        if (!spec || meIdx < 0) {
          if (paceRef.current !== null) {
            paceRef.current = null;
            paceNext = null;
            setPacePos(null);
          }
        } else {
          const meWalker = next[meIdx];
          const mePin = pinsRef.current.me;
          const meX =
            mePin && meWalker?.settleX == null && dragging !== 'me'
              ? mePin.x
              : (meWalker?.x ?? 0);
          const meY = mePin?.y ?? yOff.me ?? 0;
          const meDir: 1 | -1 = meWalker?.dir ?? 1;
          const mePresence = chars[meIdx].presence;
          const placement =
            mePresence === 'away' || mePresence === 'offline'
              ? { aheadUnits: 0, sideUnits: 1 }
              : spec.placement;
          const maxX = Math.max(WALKER_MARGIN, w - WALKER_MARGIN - WALKER_SLOT);
          const targetX = Math.min(
            maxX,
            Math.max(
              WALKER_MARGIN,
              meX + meDir * placement.aheadUnits * bodyWidth(size),
            ),
          );
          // 안쪽 방향: 하단·우측 무대는 음(-), 상단·좌측 무대는 양(+).
          const sideSign = stageEdge === 'top' || stageEdge === 'left' ? 1 : -1;
          let targetY = meY + sideSign * placement.sideUnits * bodyHeight(size);
          const prevPace = paceRef.current;
          if (!prevPace) {
            const init = { x: targetX, y: targetY, dir: meDir, moving: false };
            paceRef.current = init;
            paceNext = init;
            setPacePos(init);
          } else if (dragging === 'me') {
            if (prevPace.moving) {
              const stopped = { ...prevPace, moving: false };
              paceRef.current = stopped;
              paceNext = stopped;
            }
          } else {
            // 내 뒤를 돌아갈 때는 안쪽으로 살짝 비켜 지나간다.
            const crossing =
              Math.sign(targetX - meX) !== Math.sign(prevPace.x - meX) &&
              Math.abs(prevPace.x - meX) < bodyWidth(size);
            if (crossing) targetY += sideSign * 6;
            const dx = targetX - prevPace.x;
            const dy = targetY - prevPace.y;
            const dist = Math.hypot(dx, dy);
            // 거리 이동 이징(G): +1로 한 칸 좁혀질 때 약 1초 걸어
            // 좁히다 부드럽게 닿는다. 등속 미끄러짐이 아니다.
            const step = pacemakerStepDistance(dist, dt, reducedMotion());
            const x = dist > 0 ? prevPace.x + (dx * step) / dist : targetX;
            const y = dist > 0 ? prevPace.y + (dy * step) / dist : targetY;
            const moving = Math.hypot(targetX - x, targetY - y) > 1.5;
            const dir: 1 | -1 = moving && Math.abs(dx) > 2 ? (dx > 0 ? 1 : -1) : meDir;
            paceNext = { x, y, dir, moving };
            paceRef.current = paceNext;
          }
          const paceNode = paceNodeRef.current;
          if (paceNode && paceNext) {
            paceNode.style.transform = axisTransform(stageEdge, paceNext.x, paceNext.y);
          }
        }
      }
      walkersRef.current = next;
      latest.current.walkers = next;
      paintWalkers(next);
      const paceKey = paceNext
        ? `${paceNext.dir}|${paceNext.moving ? 1 : 0}|${
            paceNext.x < 110 ? 'l' : paceNext.x > w - 200 ? 'r' : 'c'
          }`
        : 'none';
      const viewKey =
        next
          .map((wk) => `${wk.dir}|${wk.moving ? 1 : 0}|${wk.settleX != null ? 1 : 0}`)
          .join(';') + `|pace:${paceKey}`;
      if (viewKey !== viewKeyRef.current) {
        viewKeyRef.current = viewKey;
        setWalkersState(next);
        if (paceNext) setPacePos(paceNext);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // paintWalkers는 렌더마다 새로 만들어지지만 ref만 읽어 동작이 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 말랑공 투척: 신호가 오면 현재 위치 기준으로 공을 띄운다.
  const lastProjectileRef = useRef(0);
  useEffect(() => {
    if (!projectile || projectile.seq === lastProjectileRef.current) return;
    lastProjectileRef.current = projectile.seq;
    const fromIdx = characters.findIndex((c) => c.id === projectile.fromId);
    const toIdx = characters.findIndex((c) => c.id === projectile.toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const from = walkersRef.current[fromIdx];
    const to = walkersRef.current[toIdx];
    if (!from || !to) return;
    const effX = (idx: number) => effXOf(idx);
    setBalls((prev) => [
      ...prev,
      {
        seq: projectile.seq,
        fromX: effX(fromIdx) + WALKER_SLOT / 2,
        dx: effX(toIdx) - effX(fromIdx) + (projectile.miss ? 64 : 0),
        toId: projectile.toId,
        miss: projectile.miss,
      },
    ]);
    // walkers는 신호 시점 위치만 쓰므로 의존성에서 제외한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectile]);

  const startDrag = (id: string, index: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const startPin = pinsRef.current[id];
    const walkerX =
      startPin && walkersRef.current[index]?.settleX == null
        ? startPin.x
        : (walkersRef.current[index]?.x ?? 0);
    const startYOffset = startPin?.y ?? yOffsetsRef.current[id] ?? 0;
    let moved = false;
    let longFired = false;
    let pinOnDrop = false;
    let stillX = e.clientX;
    let stillY = e.clientY;
    let curX = walkerX;
    let curY = startYOffset;
    // 다른 캐릭터들의 현재 몸통 위치. 놓을 자리가 겹치는지 판단할 때 쓴다
    const othersBodies = () =>
      latest.current.characters
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.id !== id)
        .map(({ c, i }) => {
          const pin = pinsRef.current[c.id];
          const wk = latest.current.walkers[i];
          return {
            x: pin && wk?.settleX == null ? pin.x : (wk?.x ?? 0),
            y: pin?.y ?? latest.current.yOffsets[c.id] ?? 0,
          };
        });
    // 겹치는 자리에 놓으면 가장 가까운 빈 자리로 부드럽게 미끄러져 간다.
    // 움직임 줄이기 환경에서는 미끄러짐 없이 바로 그 자리에 선다.
    const settleTo = (fromX: number, freeX: number) => {
      const nowMs = performance.now();
      updateWalkers((prev) =>
        prev.map((w, i) =>
          i === index
            ? {
                ...w,
                x: reducedMotion() ? freeX : fromX,
                targetX: freeX,
                moving: false,
                settleX: reducedMotion() || freeX === fromX ? null : freeX,
                settleUntil: nowMs + 1400,
                pauseUntil: nowMs + 4000,
              }
            : w,
        ),
      );
    };
    const togglePin = (x: number, y: number) => {
      const next = { ...pinsRef.current };
      if (next[id]) {
        const pinX = next[id].x;
        delete next[id];
        updateYOffsets((prev) => ({ ...prev, [id]: 0 }));
        // 고정 해제: 고정 위치에서 다시 걷기 시작한다(위치가 튀지 않게 동기화)
        const w = latest.current.width;
        updateWalkers((prev) =>
          prev.map((wk, i) =>
            i === index
              ? {
                  ...wk,
                  x: pinX,
                  settleX: null,
                  targetX: Math.min(
                    Math.max(WALKER_MARGIN, pinX + (pinX < w / 2 ? w * 0.35 : -w * 0.35)),
                    Math.max(WALKER_MARGIN, w - WALKER_MARGIN - WALKER_SLOT),
                  ),
                  pauseUntil: performance.now() + 600,
                  moving: false,
                }
              : wk,
          ),
        );
      } else {
        // 고정할 자리도 겹치면 가장 가까운 빈 자리로 옮겨 고정한다
        const freeX = findNearestFreeX(
          x,
          y,
          othersBodies(),
          latest.current.width,
          latest.current.charSize,
        );
        next[id] = { x: freeX, y };
        settleTo(x, freeX);
      }
      savePins(next);
    };
    const arm = () =>
      window.setTimeout(() => {
        longFired = true;
        // 길게 누른 뒤 떼는 클릭이 단일 클릭 동작(공 던지기 등)으로
        // 이어지지 않게 막는다.
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 400);
        // 길게 누르기는 내 캐릭터·상대 모두 고정/해제다. 드래그 중
        // 꾹 누르면 놓을 때 고정(pin-on-drop)도 모두에게 적용한다.
        if (!canPinByLongPress(id)) return;
        const decision = longPressDecision({
          moved,
          pinned: Boolean(pinsRef.current[id]),
        });
        if (decision === 'toggle-pin') {
          togglePin(curX, curY);
        } else {
          pinOnDrop = decision === 'pin-on-drop';
        }
      }, 600);
    let timer = arm();
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) {
        moved = true;
        window.clearTimeout(timer);
        stillX = ev.clientX;
        stillY = ev.clientY;
        timer = arm();
      }
      setDraggingId(id);
      const vertical = isVerticalEdge(latest.current.edge);
      const max = Math.max(WALKER_MARGIN, latest.current.width - WALKER_MARGIN - WALKER_SLOT);
      curX = Math.min(max, Math.max(WALKER_MARGIN, walkerX + (vertical ? dy : dx)));
      // 보이지 않는 벽 없이 화면 전체를 자유롭게. 이름표·말풍선이 잘리지
      // 않을 만큼만(200px) 남기고, 끝에 닿으면 가장자리에 딱 붙는다.
      const crossSize = vertical ? window.innerWidth : window.innerHeight;
      const yRange = Math.max(0, crossSize - 200);
      const crossDelta = vertical ? dx : dy;
      curY = latest.current.edge === 'top' || latest.current.edge === 'left'
        ? Math.min(yRange, Math.max(0, startYOffset + crossDelta))
        : Math.min(0, Math.max(-yRange, startYOffset + crossDelta));
      // 드래그 이동은 DOM 직접 조작으로만 반영하고 상태 동기화는 놓을 때 한다.
      updateYOffsets((prev) => ({ ...prev, [id]: curY }), false);
      updateWalkers(
        (prev) =>
          prev.map((w, i) =>
            i === index
              ? {
                  ...w,
                  x: curX,
                  targetX: curX,
                  moving: false,
                  settleX: null,
                  pauseUntil: performance.now() + 4000,
                }
              : w,
          ),
        false,
      );
      if (Math.hypot(ev.clientX - stillX, ev.clientY - stillY) > 14) {
        stillX = ev.clientX;
        stillY = ev.clientY;
        window.clearTimeout(timer);
        if (!longFired) timer = arm();
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.clearTimeout(timer);
      setDraggingId(null);
      if (moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
        const { pinning, finalY, returnToFloor } = dropDecision({
          pinOnDrop,
          pinned: Boolean(pinsRef.current[id]),
          curY,
        });
        // 최종 높이 기준으로 겹치지 않는 가장 가까운 자리를 찾는다.
        // 바닥 근처에 놓으면 바닥으로 돌아오므로 높이는 0으로 본다.
        const freeX = findNearestFreeX(
          curX,
          finalY,
          othersBodies(),
          latest.current.width,
          latest.current.charSize,
          curX >= walkerX ? 1 : -1,
        );
        if (pinning && canPinByLongPress(id)) {
          // 고정 중 옮겼거나 드래그 중 꾹 눌렀으면 빈 자리에 고정(갱신)하고 미끄러져 간다
          savePins({ ...pinsRef.current, [id]: { x: freeX, y: curY } });
        } else if (returnToFloor) {
          // 바닥 근처에 놓으면 바닥으로 돌아온다
          updateYOffsets((prev) => ({ ...prev, [id]: 0 }));
        } else {
          // 드래그 중 미뤄둔 높이 상태를 동기화한다.
          updateYOffsets(yOffsetsRef.current);
        }
        // 바닥에서 떨어진 곳에 놓으면 그 높이에 머문다(yOffsets 유지)
        settleTo(curX, freeX);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="stage" aria-label="UnM 무대">
      {balls.map((ball) => (
        <span
          key={ball.seq}
          className={`projectile${isVerticalEdge(edge) ? ' projectile-vertical' : ''}`}
          style={
            isVerticalEdge(edge)
              ? ({
                  top: ball.fromX,
                  '--dy': `${ball.dx}px`,
                  // 안쪽으로 부풀어 오르는 포물선(좌측은 오른쪽, 우측은 왼쪽)
                  '--arc-x': `${(edge === 'left' ? 1 : -1) * Math.min(120, 40 + Math.abs(ball.dx) * 0.2)}px`,
                  '--dur': `${Math.min(1.05, 0.55 + Math.abs(ball.dx) / 1400)}s`,
                } as React.CSSProperties)
              : ({
                  left: ball.fromX,
                  '--dx': `${ball.dx}px`,
                  '--arc': `${-Math.min(150, 46 + Math.abs(ball.dx) * 0.22)}px`,
                  '--dur': `${Math.min(1.05, 0.55 + Math.abs(ball.dx) / 1400)}s`,
                } as React.CSSProperties)
          }
          aria-hidden="true"
          onAnimationEnd={() => {
            setBalls((prev) => prev.filter((b) => b.seq !== ball.seq));
            if (ball.miss) onProjectileMiss?.(ball.toId);
            else onProjectileHit(ball.toId);
          }}
        >
          <span className="projectile-ball" />
        </span>
      ))}
      {pacemaker && pacePos && (
        <div
          ref={paceNodeRef}
          className="walker pacemaker-walker"
          style={{
            transform: axisTransform(
              edge,
              (paceRef.current ?? pacePos).x,
              (paceRef.current ?? pacePos).y,
            ),
            zIndex: 1,
          }}
        >
          <Character
            name="요즘의 나"
            bodyColor={pacemaker.color}
            kind={pacemaker.kind}
            custom={pacemaker.custom}
            presence={pacemaker.presence}
            bubble={quiet ? null : pacemaker.bubble}
            pacemaker
            pose={pacemaker.posture === 'sit' && !pacePos.moving ? 'sit' : null}
            mode={
              pacePos.moving
                ? 'walk'
                : pacemaker.dozing || pacemaker.presence === 'away'
                  ? 'doze'
                  : pacemaker.presence === 'offline'
                    ? 'sleep'
                    : 'pause'
            }
            facing={pacePos.dir}
            bubbleAlign={pacePos.x < 110 ? 'left' : pacePos.x > width - 200 ? 'right' : 'center'}
            size={charSize}
            opacity={quiet ? charOpacity * 0.55 : charOpacity}
            showNameplate={pacemaker.showNameplate}
            onHoverChange={onPacemakerHover}
            onClick={onPacemakerClick}
          />
        </div>
      )}
      {characters.map((c, i) => {
        const walker = walkers[i];
        if (!walker) return null;
        const pinned = Boolean(pins[c.id]);
        const paused = hoveredId === c.id || c.bubble !== null || draggingId === c.id || pinned || Boolean(c.pose);
        // 위치는 ref가 권위다(틱이 DOM에 직접 쓴다). 렌더 시점에도
        // ref 값을 써서 옛 상태로 되돌리지 않는다.
        const effX = effXOf(i);
        return (
          <div
            key={c.id}
            ref={(node) => {
              walkerNodeRefs.current[i] = node;
            }}
            className={`walker${draggingId === c.id ? ' dragging' : ''}`}
            style={{
              transform: axisTransform(
                edge,
                effX,
                pins[c.id]?.y ?? yOffsetsRef.current[c.id] ?? 0,
              ),
              zIndex: draggingId === c.id ? 5 : 2,
            }}
          >
            <Character
              name={c.name}
              bodyColor={c.color}
              kind={c.kind}
              custom={c.custom}
              statusEmoji={c.statusEmoji}
              presence={c.presence}
              bubble={quiet && c.bubble?.kind !== 'typing' ? null : c.bubble}
              tag={c.tag}
              isMe={c.isMe}
              activityPill={hoveredId === c.id && !quiet ? c.activityPill ?? null : null}
              showSteam={showSteam}
              pose={c.pose}
              mode={
                walker.settleX != null && walker.moving
                  ? 'walk'
                  : walkerMode(c.presence, walker, paused)
              }
              facing={walker.dir}
              bubbleAlign={effX < 110 ? 'left' : effX > width - 200 ? 'right' : 'center'}
              nod={c.nod}
              countChip={c.countChip}
              size={charSize}
              opacity={quiet ? charOpacity * 0.55 : charOpacity}
              showNameplate={showNameplate}
              growing={c.growing}
              pinned={pinned}
              hit={c.hit}
              onHoverChange={(h) => onHoverChange(c.id, h)}
              onPointerDown={startDrag(c.id, i)}
              onClick={() => {
                if (!suppressClickRef.current) onCharacterClick(c.id);
              }}
              onDoubleClick={() => onCharacterDoubleClick(c.id)}
            />
          </div>
        );
      })}
    </div>
  );
}
