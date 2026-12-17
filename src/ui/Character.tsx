// 방석 캐릭터 + 머리 위 김 한 줄(소용돌이). DESIGN_SPEC §4 확정 명세.
// 소용돌이는 전원 동일, 개수·한 땀·결과와 무관하다. 담배 그림 없음.
interface Props {
  size?: number;
  bodyColor?: string;
  swirl?: boolean;
  stitches?: number;
  label: string;
  bubble?: string | null;
  onTap?: () => void;
}

export function Character({
  size = 168,
  bodyColor = '#F3E5C8',
  swirl = true,
  stitches = 0,
  label,
  bubble = null,
  onTap,
}: Props) {
  // 한 땀 무늬: 땀 수에서 결정적으로 생성되는 실 자국 (남은 수·빈칸 표시 없음)
  const marks = Array.from({ length: Math.min(stitches, 28) }, (_, i) => {
    const x = 30 + (i % 7) * 6;
    const y = 76 + Math.floor(i / 7) * 3.2;
    return <path key={i} d={`M${x} ${y} l3.4 1.6`} stroke="#315C4D" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />;
  });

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
        {marks}
        <circle cx="42" cy="56" r="2.2" fill="#2F2A26" />
        <circle cx="56" cy="55" r="2.2" fill="#2F2A26" />
        <path d="M44 64 C47 66 51 66 54 64" fill="none" stroke="#2F2A26" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <span className="nameplate">{label}</span>
    </button>
  );
}
