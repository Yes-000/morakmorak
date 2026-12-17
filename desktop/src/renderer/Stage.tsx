// 화면 전체 너비 무대 띠. 캐릭터들이 띠 전체를 좌우로 걸어 다니고,
// 호버·말풍선 중에는 그 자리에 서며, 쉬는 중이면 졸고 자리 비움이면 잠잔다.
// 캐릭터를 끌어서 옮길 수 있고, 말랑공 투척 애니메이션이 띠 위를 날아간다.
import { useEffect, useRef, useState } from 'react';
import { BubbleContent, Character, Presence } from './Character';
import type { BgTheme, CharacterKind } from '../shared/desktopSettings';
import {
  WALKER_MARGIN,
  WALKER_SLOT,
  WalkerState,
  initialWalkers,
  scaleWalkers,
  stepWalker,
  walkerMode,
} from './walkers';

export interface StageCharacter {
  id: string;
  name: string;
  color: string;
  kind?: CharacterKind;
  statusEmoji?: string;
  presence: Presence;
  bubble: BubbleContent | null;
  demo?: boolean;
  stitches?: number;
  greeting?: boolean;
  hit?: boolean;
  actions?: { label: string; title: string; onAction: () => void }[];
}

export interface ProjectileSignal {
  seq: number;
  fromId: string;
  toId: string;
}

interface Props {
  characters: StageCharacter[];
  hoveredId: string | null;
  charSize: number;
  charOpacity: number;
  showNameplate: boolean;
  bgTheme: BgTheme;
  stageOpacity: number;
  quiet: boolean;
  projectile: ProjectileSignal | null;
  onHoverChange: (id: string, hovering: boolean) => void;
  onCharacterClick: (id: string) => void;
  onCharacterDoubleClick: (id: string) => void;
  onProjectileHit: (toId: string) => void;
}

interface FlyingBall {
  seq: number;
  fromX: number;
  dx: number;
  toId: string;
}

export function Stage({
  characters,
  hoveredId,
  charSize,
  charOpacity,
  showNameplate,
  bgTheme,
  stageOpacity,
  quiet,
  projectile,
  onHoverChange,
  onCharacterClick,
  onCharacterDoubleClick,
  onProjectileHit,
}: Props) {
  const [width, setWidth] = useState(() => window.innerWidth);
  const [walkers, setWalkers] = useState<WalkerState[]>(() =>
    initialWalkers(characters.length, window.innerWidth),
  );
  const [balls, setBalls] = useState<FlyingBall[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const latest = useRef({ characters, hoveredId, width, draggingId });
  latest.current = { characters, hoveredId, width, draggingId };
  const suppressClickRef = useRef(false);

  // 캐릭터 구성이 바뀌면(그룹 전환·친구 등록) 띠 전체에 다시 퍼뜨린다.
  const charKey = characters.map((c) => c.id).join(',');
  const prevKeyRef = useRef(charKey);
  useEffect(() => {
    if (prevKeyRef.current !== charKey) {
      prevKeyRef.current = charKey;
      setWalkers(initialWalkers(characters.length, latest.current.width));
    }
  }, [charKey, characters.length]);

  useEffect(() => {
    const onResize = () => {
      const next = window.innerWidth;
      setWidth((prev) => {
        if (prev !== next) setWalkers((w) => scaleWalkers(w, prev, next));
        return next;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      const { characters: chars, hoveredId: hovered, width: w, draggingId: dragging } =
        latest.current;
      setWalkers((prev) => {
        if (prev.length !== chars.length) return prev;
        let changed = false;
        const next = prev.map((walker, i) => {
          const c = chars[i];
          const paused = hovered === c.id || c.bubble !== null || dragging === c.id;
          const stepped = stepWalker(walker, dt, w, c.presence, paused, now);
          if (stepped !== walker) changed = true;
          return stepped;
        });
        return changed ? next : prev;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 말랑공 투척: 신호가 오면 현재 위치 기준으로 공을 띄운다.
  const lastProjectileRef = useRef(0);
  useEffect(() => {
    if (!projectile || projectile.seq === lastProjectileRef.current) return;
    lastProjectileRef.current = projectile.seq;
    const fromIdx = characters.findIndex((c) => c.id === projectile.fromId);
    const toIdx = characters.findIndex((c) => c.id === projectile.toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const from = walkers[fromIdx];
    const to = walkers[toIdx];
    if (!from || !to) return;
    setBalls((prev) => [
      ...prev,
      {
        seq: projectile.seq,
        fromX: from.x + WALKER_SLOT / 2,
        dx: to.x - from.x,
        toId: projectile.toId,
      },
    ]);
    // walkers는 신호 시점 위치만 쓰므로 의존성에서 제외한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectile]);

  const startDrag = (id: string, index: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const walkerX = walkers[index]?.x ?? 0;
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 6) return;
      moved = true;
      setDraggingId(id);
      const max = Math.max(WALKER_MARGIN, latest.current.width - WALKER_MARGIN - WALKER_SLOT);
      const nextX = Math.min(max, Math.max(WALKER_MARGIN, walkerX + dx));
      setWalkers((prev) =>
        prev.map((w, i) =>
          i === index ? { ...w, x: nextX, targetX: nextX, moving: false, pauseUntil: performance.now() + 4000 } : w,
        ),
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDraggingId(null);
      if (moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="stage" aria-label="모락모락 무대">
      <div
        className={`stage-bg bg-${bgTheme}`}
        style={{ opacity: quiet ? stageOpacity * 0.45 : stageOpacity }}
        aria-hidden="true"
      >
        <span className="stage-deco deco-a" />
        <span className="stage-deco deco-b" />
        <span className="stage-deco deco-c" />
      </div>
      <div className="floor" aria-hidden="true" />
      {balls.map((ball) => (
        <span
          key={ball.seq}
          className="projectile"
          style={
            {
              left: ball.fromX,
              '--dx': `${ball.dx}px`,
            } as React.CSSProperties
          }
          aria-hidden="true"
          onAnimationEnd={() => {
            setBalls((prev) => prev.filter((b) => b.seq !== ball.seq));
            onProjectileHit(ball.toId);
          }}
        >
          🟠
        </span>
      ))}
      {characters.map((c, i) => {
        const walker = walkers[i];
        if (!walker) return null;
        const paused = hoveredId === c.id || c.bubble !== null || draggingId === c.id;
        return (
          <div
            key={c.id}
            className={`walker${draggingId === c.id ? ' dragging' : ''}`}
            style={{ transform: `translateX(${walker.x}px)` }}
          >
            <Character
              name={c.name}
              bodyColor={c.color}
              kind={c.kind}
              statusEmoji={c.statusEmoji}
              presence={c.presence}
              bubble={quiet && c.bubble?.kind !== 'typing' ? null : c.bubble}
              demo={c.demo}
              mode={walkerMode(c.presence, walker, paused)}
              facing={walker.dir}
              bubbleAlign={walker.x < 150 ? 'left' : walker.x > width - 270 ? 'right' : 'center'}
              stitches={c.stitches}
              size={charSize}
              opacity={quiet ? charOpacity * 0.55 : charOpacity}
              showNameplate={showNameplate}
              greeting={c.greeting}
              hit={c.hit}
              actions={c.actions}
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
