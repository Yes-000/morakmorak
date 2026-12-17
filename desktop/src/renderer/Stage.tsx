// 화면 전체 너비 하단 띠 무대. 캐릭터들이 띠 전체를 좌우로 걸어 다니고,
// 호버·말풍선 중에는 그 자리에 서며, 쉬는 중이면 졸고 자리 비움이면 잠잔다.
import { useEffect, useRef, useState } from 'react';
import { Character, Presence } from './Character';
import {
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
  presence: Presence;
  bubble: string | null;
  demo?: boolean;
  stitches?: number;
}

interface Props {
  characters: StageCharacter[];
  hoveredId: string | null;
  onHoverChange: (id: string, hovering: boolean) => void;
  onCharacterClick: () => void;
}

export function Stage({ characters, hoveredId, onHoverChange, onCharacterClick }: Props) {
  const [width, setWidth] = useState(() => window.innerWidth);
  const [walkers, setWalkers] = useState<WalkerState[]>(() =>
    initialWalkers(characters.length, window.innerWidth),
  );

  // rAF 루프가 최신 상태(존재 상태·호버·말풍선)를 읽도록 ref에 둔다.
  const latest = useRef({ characters, hoveredId, width });
  latest.current = { characters, hoveredId, width };

  // 캐릭터 수가 바뀌면(친구 등록 등) 띠 전체에 다시 퍼뜨린다.
  useEffect(() => {
    setWalkers((prev) =>
      prev.length === characters.length ? prev : initialWalkers(characters.length, latest.current.width),
    );
  }, [characters.length]);

  // 창 너비 변경(모니터 이동·해상도 변경) 시 위치를 비율대로 옮긴다.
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
      const { characters: chars, hoveredId: hovered, width: w } = latest.current;
      setWalkers((prev) => {
        if (prev.length !== chars.length) return prev;
        let changed = false;
        const next = prev.map((walker, i) => {
          const c = chars[i];
          // 호버 중이거나 말풍선이 떠 있으면 서서 기다린다(클릭·읽기 쉽게).
          const paused = hovered === c.id || c.bubble !== null;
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

  return (
    <div className="stage" aria-label="모락모락 무대">
      <div className="floor" aria-hidden="true" />
      {characters.map((c, i) => {
        const walker = walkers[i];
        if (!walker) return null;
        const paused = hoveredId === c.id || c.bubble !== null;
        return (
          <div
            key={c.id}
            className="walker"
            style={{ transform: `translateX(${walker.x}px)` }}
          >
            <Character
              name={c.name}
              bodyColor={c.color}
              presence={c.presence}
              bubble={c.bubble}
              demo={c.demo}
              mode={walkerMode(c.presence, walker, paused)}
              facing={walker.dir}
              bubbleAlign={walker.x < 120 ? 'left' : walker.x > width - 240 ? 'right' : 'center'}
              stitches={c.stitches}
              onHoverChange={(h) => onHoverChange(c.id, h)}
              onClick={onCharacterClick}
            />
          </div>
        );
      })}
    </div>
  );
}
