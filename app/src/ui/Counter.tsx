// 카운터 공용 위젯: [-1][+1] 버튼(연타 방지), 간격 발자국, 개수 막대.
// 조작은 +1/-1뿐이다. 길게 눌러도 연속 증가하지 않는다(클릭 1회 = 1개).
import { useEffect, useRef, useState } from 'react';
import { PRESS_COOLDOWN_MS, pressGate, type DaySummary } from '../domain/model';

/**
 * [-1] [+1] 버튼 쌍. +1이 주 버튼이다.
 * 같은 버튼은 누른 뒤 0.8초 동안 비활성이라 연타해도 1만 오른다.
 */
export function CounterButtons(props: {
  onPlus: () => void;
  onMinus: () => void;
  /** 오늘 개수가 0/미기록이면 -1은 무반응이라 흐리게 둔다. */
  minusDisabled?: boolean;
  size?: 'compact' | 'normal' | 'large';
}) {
  const lastRef = useRef<{ plus: number; minus: number }>({ plus: 0, minus: 0 });
  const [cooling, setCooling] = useState<{ plus: boolean; minus: boolean }>({
    plus: false,
    minus: false,
  });
  const timersRef = useRef<number[]>([]);
  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  function press(kind: 'plus' | 'minus') {
    const now = Date.now();
    if (!pressGate(lastRef.current[kind], now)) return;
    lastRef.current[kind] = now;
    setCooling((c) => ({ ...c, [kind]: true }));
    const t = window.setTimeout(() => {
      // 완료된 타이머는 배열에서 제거해 무한히 쌓이지 않게 한다.
      timersRef.current = timersRef.current.filter((x) => x !== t);
      setCooling((c) => ({ ...c, [kind]: false }));
    }, PRESS_COOLDOWN_MS);
    timersRef.current.push(t);
    if (kind === 'plus') props.onPlus();
    else props.onMinus();
  }

  return (
    <div className={`counter-row${props.size && props.size !== 'normal' ? ` ${props.size}` : ''}`}>
      <button
        type="button"
        className="counter-btn minus"
        aria-label="-1 잘못 누른 개수 수정"
        disabled={cooling.minus || props.minusDisabled}
        onClick={() => press('minus')}
        onContextMenu={(e) => e.preventDefault()}
      >
        −1
      </button>
      <button
        type="button"
        className="counter-btn plus"
        aria-label="+1 피웠을 때 기록"
        disabled={cooling.plus}
        onClick={() => press('plus')}
        onContextMenu={(e) => e.preventDefault()}
      >
        +1
      </button>
    </div>
  );
}

function dayFraction(ms: number): number {
  const d = new Date(ms);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.min(1, Math.max(0, (ms - start) / 86_400_000));
}

/**
 * 간격 발자국 한 줄: 오늘 +1 시각들을 가로 시간축(0~24시) 위 점으로 찍고,
 * 마지막 점부터 지금 위치까지 벌어지는 중인 간격을 점선으로 잇는다.
 */
export function Footprints(props: {
  times: number[];
  /** 지금 위치를 표시할 때만 넘긴다(오늘 줄). 지난 날 줄은 생략. */
  nowMs?: number;
  label?: string;
  /**
   * 그림자 발자국 시각(마지막 기록 + 요즘 간격). 미니 패널 오늘 줄에서만
   * 넘긴다. 숫자·문구 없이 흐릿한 발자국 마커 하나만 찍는다.
   */
  shadowAtMs?: number | null;
}) {
  const nowFraction = props.nowMs !== undefined ? dayFraction(props.nowMs) : null;
  const lastFraction =
    props.times.length > 0 ? dayFraction(props.times[props.times.length - 1]) : null;
  return (
    <div
      className="footprints"
      role="img"
      aria-label={
        props.label ??
        (props.times.length === 0
          ? '오늘 아직 기록이 없어요'
          : `오늘 ${props.times.length}번 기록, 마지막 기록부터 간격이 벌어지는 중`)
      }
    >
      <span className="footprint-track" aria-hidden="true" />
      {lastFraction !== null && nowFraction !== null && nowFraction > lastFraction && (
        <span
          className="footprint-gap"
          aria-hidden="true"
          style={{
            left: `${lastFraction * 100}%`,
            width: `${(nowFraction - lastFraction) * 100}%`,
          }}
        />
      )}
      {props.times.map((t, i) => (
        <span
          key={`${t}-${i}`}
          className="footprint-dot"
          aria-hidden="true"
          style={{ left: `${dayFraction(t) * 100}%` }}
        />
      ))}
      {props.shadowAtMs != null && props.times.length > 0 && (
        <span
          className="footprint-shadow"
          aria-hidden="true"
          style={{ left: `${dayFraction(props.shadowAtMs) * 100}%` }}
        >
          <i />
          <i />
        </span>
      )}
      {nowFraction !== null && (
        <span
          className="footprint-now"
          aria-hidden="true"
          style={{ left: `${nowFraction * 100}%` }}
        />
      )}
    </div>
  );
}

/**
 * 개수 막대(7/30일). 단색, 미기록은 빈칸("—"), 기록된 0은 바닥 점.
 * 많은 날이 빨개지지 않는다.
 */
export function CountBars(props: { days: DaySummary[] }) {
  const max = Math.max(1, ...props.days.map((d) => d.count ?? 0));
  return (
    <div className="count-bars" role="img" aria-label={`최근 ${props.days.length}일 개수 막대`}>
      {props.days.map((d) => (
        <div key={d.date} className="count-bar-col" title={`${d.date} ${d.count === null ? '미기록' : `${d.count}개비`}`}>
          <span className="count-bar-value" aria-hidden="true">
            {d.count === null ? '—' : d.count}
          </span>
          <span className="count-bar-slot" aria-hidden="true">
            {d.count === null ? (
              <span className="count-bar-empty" />
            ) : d.count === 0 ? (
              <span className="count-bar-zero" />
            ) : (
              <span
                className="count-bar-fill"
                style={{ height: `${Math.max(8, (d.count / max) * 100)}%` }}
              />
            )}
          </span>
          <span className="count-bar-label" aria-hidden="true">
            {props.days.length <= 7 ? d.weekday : Number(d.date.slice(8))}
          </span>
        </div>
      ))}
    </div>
  );
}
