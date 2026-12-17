// 방석 캐릭터 + 머리 위 김 한 줄. 모바일 앱과 같은 SVG 명세(MASTER_PLAN §6.2~6.3).
// 소용돌이는 전원 동일, 개수·상태와 무관하다. 담배 그림 없음. 픽셀 동물 복제 아님.
export type Presence = 'online' | 'away' | 'offline';

interface Props {
  name: string;
  bodyColor: string;
  presence: Presence;
  /** 호버/포커스 중일 때만 부모가 넘긴다. 비호버 시 활동 문자열은 DOM에 없다(§5.1) */
  bubble: string | null;
  demo?: boolean;
  wanderClass: string;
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
  wanderClass,
  onHoverChange,
  onClick,
}: Props) {
  const eyesClosed = presence !== 'online';
  return (
    <div className={`walker ${wanderClass} presence-${presence}`}>
      <button
        type="button"
        className="character"
        data-interactive="true"
        aria-label={bubble ? `${name}, ${bubble}` : `${name}, ${PRESENCE_LABEL[presence]}`}
        onPointerEnter={() => onHoverChange(true)}
        onPointerLeave={() => onHoverChange(false)}
        onFocus={() => onHoverChange(true)}
        onBlur={() => onHoverChange(false)}
        onClick={onClick}
      >
        <span className="bubble-slot">
          {bubble ? <span className="bubble">{bubble}</span> : null}
        </span>
        <svg viewBox="0 0 96 96" width="92" height="92" aria-hidden="true">
          <ellipse cx="48" cy="87" rx="24" ry="4" fill="#000" opacity="0.12" />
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
              stroke="#2F2A26"
              strokeWidth="2"
            />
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
          </g>
          {presence === 'offline' && (
            <text x="72" y="34" fontSize="11" fill="#6F675E" fontWeight="700">
              Zzz
            </text>
          )}
        </svg>
        <span className="nameplate">
          <span className={`dot dot-${presence}`} aria-hidden="true" />
          {name}
          <span className="presence-label">{PRESENCE_LABEL[presence]}</span>
          {demo && <span className="demo-tag">데모</span>}
        </span>
      </button>
    </div>
  );
}
