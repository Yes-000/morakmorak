// 방석 캐릭터 + 머리 위 김 한 줄. 모바일 앱과 같은 SVG 명세(MASTER_PLAN §6.2~6.3).
// 소용돌이는 전원 동일, 개수·상태와 무관하다. 담배 그림 없음. 픽셀 동물 복제 아님.
// 내 캐릭터에는 누적 한 땀 기준 시즌 무늬(실 자국·테두리 색)가 수놓아진다(§3.4).
// 무대 띠에서는 작게(78px) 서서 걷기/쉬기/졸기/잠자기 자세를 취한다.
import { seasonPattern } from '../shared/season';
import type { WalkerMode } from './walkers';

export type Presence = 'online' | 'away' | 'offline';

interface Props {
  name: string;
  bodyColor: string;
  presence: Presence;
  /** 호버/포커스 중일 때만 부모가 넘긴다. 비호버 시 활동 문자열은 DOM에 없다(§5.1) */
  bubble: string | null;
  demo?: boolean;
  /** 걷기/쉬기/졸기/잠자기 자세 */
  mode?: WalkerMode;
  /** 바라보는 방향. 걷는 쪽으로 몸을 뒤집는다 */
  facing?: 1 | -1;
  /** 띠 가장자리에서 말풍선이 잘리지 않게 안쪽으로 민다 */
  bubbleAlign?: 'left' | 'center' | 'right';
  /** 누적 한 땀 수. 넘기면 시즌 무늬를 그린다(내 캐릭터 전용) */
  stitches?: number;
  onHoverChange: (hovering: boolean) => void;
  onClick: () => void;
}

const PRESENCE_LABEL: Record<Presence, string> = {
  online: '활동 중',
  away: '쉬는 중',
  offline: '자리 비움',
};

export function Character({
  name,
  bodyColor,
  presence,
  bubble,
  demo,
  mode = 'pause',
  facing = 1,
  bubbleAlign = 'center',
  stitches,
  onHoverChange,
  onClick,
}: Props) {
  const eyesClosed = presence !== 'online';
  const pattern = stitches === undefined ? null : seasonPattern(stitches);
  return (
    <button
      type="button"
      className={`character mode-${mode} presence-${presence}`}
      data-interactive="true"
      aria-label={bubble ? `${name}, ${bubble}` : `${name}, ${PRESENCE_LABEL[presence]}`}
      onPointerEnter={() => onHoverChange(true)}
      onPointerLeave={() => onHoverChange(false)}
      onFocus={() => onHoverChange(true)}
      onBlur={() => onHoverChange(false)}
      onClick={onClick}
    >
      <span className={`bubble-slot bubble-align-${bubbleAlign}`}>
        {bubble ? <span className="bubble">{bubble}</span> : null}
      </span>
      <span className="char-body" style={{ transform: facing === 1 ? undefined : 'scaleX(-1)' }}>
        <svg viewBox="0 0 96 96" width="78" height="78" aria-hidden="true">
          <ellipse cx="48" cy="89" rx="23" ry="3.6" fill="#000" opacity="0.12" />
          <path
            className="swirl"
            d="M47.5 23.5 C40.5 21.0 55.5 19.5 52.5 14.8 C50.8 12.2 43.5 13.0 45.2 9.0"
            fill="none"
            stroke="#8A8178"
            strokeWidth="1.9"
            strokeLinecap="round"
            opacity="0.72"
          />
          <g className="body-bob">
            <path
              d="M20,84 C14,62 22,34 44,30 C58,27 74,34 78,52 C81,66 79,78 74,84 Z"
              fill={bodyColor}
              stroke={pattern ? pattern.borderColor : '#2F2A26'}
              strokeWidth="2"
            />
            {pattern &&
              pattern.marks.map((m, i) => (
                <line
                  key={i}
                  x1={m.x1}
                  y1={m.y1}
                  x2={m.x2}
                  y2={m.y2}
                  stroke={pattern.threadColor}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              ))}
            {eyesClosed ? (
              <>
                <path d="M38 56 q4 3 8 0" fill="none" stroke="#2F2A26" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M52 55 q4 3 8 0" fill="none" stroke="#2F2A26" strokeWidth="1.8" strokeLinecap="round" />
              </>
            ) : (
              <>
                <circle cx="42" cy="56" r="2.2" fill="#2F2A26" />
                <circle cx="56" cy="55" r="2.2" fill="#2F2A26" />
              </>
            )}
            <path d="M44 64 C47 66 51 66 54 64" fill="none" stroke="#2F2A26" strokeWidth="1.8" strokeLinecap="round" />
            {/* 작은 발 두 개. 걸을 때 번갈아 들린다 */}
            <ellipse className="foot foot-l" cx="38" cy="86" rx="6" ry="3" fill="#2F2A26" opacity="0.75" />
            <ellipse className="foot foot-r" cx="58" cy="86" rx="6" ry="3" fill="#2F2A26" opacity="0.75" />
          </g>
        </svg>
      </span>
      {mode === 'sleep' && (
        <span className="zzz" aria-hidden="true">
          Zzz
        </span>
      )}
      <span className="nameplate">
        <span className={`dot dot-${presence}`} aria-hidden="true" />
        {name}
        <span className="presence-label">{PRESENCE_LABEL[presence]}</span>
        {demo && <span className="demo-tag">데모</span>}
      </span>
    </button>
  );
}
