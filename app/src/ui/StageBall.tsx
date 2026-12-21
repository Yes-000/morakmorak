// 던져진 눈덩이 공. Stage.tsx에서 분리했다(동작 변경 없음).
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ballFlight, ballPointAt } from './stageRules';
import type { StagePosition } from './prefs';
import { stagePointPx } from './stageHelpers';

/**
 * 하얀 눈덩이: 거리 비례 높이·시간의 포물선으로 날아가며 회전하고,
 * 맞으면 별 임팩트(ballLanded 쪽)와 함께 찌그러진다.
 */
export function Ball(props: {
  from: { x: number; lane: number };
  to: { x: number; lane: number };
  edge: StagePosition;
  scale: number;
  stageRef: RefObject<HTMLDivElement | null>;
  onLanded: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const landedRef = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    const stage = props.stageRef.current;
    const land = () => {
      if (!landedRef.current) {
        landedRef.current = true;
        props.onLanded();
      }
    };
    if (!el || !stage) {
      land();
      return;
    }
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const from = stagePointPx(props.from, props.edge, w, h, props.scale);
    const to = stagePointPx(props.to, props.edge, w, h, props.scale);
    el.style.left = `${from.x - 9}px`;
    el.style.top = `${from.y - 9}px`;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flight = ballFlight(dx, dy);
    const durationMs = reduced ? 180 : flight.durationMs;
    const apexPx = reduced ? 0 : flight.apexPx;
    const spinDeg = reduced ? 0 : flight.spinDeg;
    // 포물선을 잘게 샘플링해 가로는 등속, 세로는 중력 궤적이 되게 한다.
    const steps = 16;
    const frames: Keyframe[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const point = ballPointAt(dx, dy, apexPx, t);
      const squash = t === 1 ? ' scale(1.25, 0.7)' : ` scale(${1 + Math.sin(t * Math.PI) * 0.07})`;
      frames.push({
        transform: `translate(${point.x}px, ${point.y}px) rotate(${spinDeg * t}deg)${squash}`,
        offset: t,
      });
    }
    const anim = el.animate(frames, { duration: durationMs, easing: 'linear' });
    anim.onfinish = land;
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <span ref={ref} className="snow-ball" aria-hidden="true" />;
}
