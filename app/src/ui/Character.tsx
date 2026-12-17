// 방석 캐릭터 + 머리 위 김 한 줄(소용돌이). DESIGN_SPEC §4 확정 명세.
// 소용돌이는 전원 동일, 개수·한 땀·결과와 무관하다. 담배 그림 없음.
// 방석 무늬는 누적 한 땀 단계(0/7/21/50)마다 달라진다 — 남은 수·빈칸 표시 없음.
import { seasonStage } from '../domain/model';

interface Props {
  size?: number;
  bodyColor?: string;
  swirl?: boolean;
  stitches?: number;
  label: string;
  bubble?: string | null;
  onTap?: () => void;
  nameplate?: boolean;
}

export function Character({
  size = 168,
  bodyColor = '#F3E5C8',
  swirl = true,
  stitches = 0,
  label,
  bubble = null,
  onTap,
  nameplate = true,
}: Props) {
  const stage = seasonStage(stitches).stage;
  // 한 땀 무늬: 땀 수에서 결정적으로 생성되는 실 자국 (남은 수·빈칸 표시 없음)
  const marks = Array.from({ length: Math.min(stitches, 28) }, (_, i) => {
    const x = 32 + (i % 7) * 5.4;
    const y = 69 + Math.floor(i / 7) * 2.9;
    return <path key={i} d={`M${x} ${y} l3.4 1.6`} stroke="#315C4D" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />;
  });

  // 시즌 단계별 방석 무늬: 1단계 안쪽 점선 테두리, 2단계 겹 테두리+점줄, 3단계 꽃 점무늬
  const pattern = (
    <>
      {stage >= 1 && (
        <path
          d="M25,80 C20,62 27,39 45,35.5 C57,33.5 69,39.5 73,53 C75.5,65 74,76 70,80 Z"
          fill="none"
          stroke="#315C4D"
          strokeWidth="1.4"
          strokeDasharray="3.5 3"
          opacity="0.55"
        />
      )}
      {stage >= 2 && (
        <>
          <path
            d="M29,77 C25.5,62 31,43 45.5,39.5 C55,37.5 65,42.5 68.5,53.5 C70.5,63.5 69.5,72.5 66.5,77 Z"
            fill="none"
            stroke="#8A8178"
            strokeWidth="1.1"
            opacity="0.6"
          />
          {stage === 2 &&
            [36, 42, 48, 54, 60].map((x) => (
              <circle key={x} cx={x} cy={43} r="1.3" fill="#315C4D" opacity="0.55" />
            ))}
        </>
      )}
      {stage >= 3 &&
        [36, 48, 60].map((cx) => (
          <g key={cx} opacity="0.8">
            {[0, 72, 144, 216, 288].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={deg}
                  cx={cx + 2.6 * Math.cos(rad)}
                  cy={46 + 2.6 * Math.sin(rad)}
                  r="1.7"
                  fill="#D9A7A0"
                />
              );
            })}
            <circle cx={cx} cy={46} r="1.4" fill="#315C4D" />
          </g>
        ))}
    </>
  );

  return (
    <button
      type="button"
      className="character"
      style={{ width: size }}
      aria-label={bubble ? `${label}, ${bubble}` : label}
      onClick={onTap}
    >
      <span className="bubble-slot" aria-hidden={!bubble}>
        {bubble ? <span className="bubble">{bubble}</span> : null}
      </span>
      <svg viewBox="0 0 96 96" width={size} height={size} role="img" aria-hidden="true">
        <ellipse cx="48" cy="87" rx="24" ry="4" fill="#000" opacity="0.12" />
        {swirl && (
          <path
            className="swirl"
            d="M47.5 23.5 C40.5 21.0 55.5 19.5 52.5 14.8 C50.8 12.2 43.5 13.0 45.2 9.0"
            fill="none"
            stroke="#8A8178"
            strokeWidth="1.9"
            strokeLinecap="round"
            opacity="0.72"
          />
        )}
        <path
          d="M20,84 C14,62 22,34 44,30 C58,27 74,34 78,52 C81,67 79,79 74,84 Z"
          fill={bodyColor}
          stroke="#2F2A26"
          strokeWidth="2"
        />
        {pattern}
        {marks}
        <circle cx="42" cy="56" r="2.2" fill="#2F2A26" />
        <circle cx="56" cy="55" r="2.2" fill="#2F2A26" />
        <path d="M44 64 C47 66 51 66 54 64" fill="none" stroke="#2F2A26" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      {nameplate && <span className="nameplate">{label}</span>}
    </button>
  );
}
