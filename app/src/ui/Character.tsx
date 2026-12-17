// 캐릭터 4종(방석/떡/구름/새싹) + 머리 위 김 한 줄(소용돌이).
// 소용돌이는 전원 동일, 개수·한 땀·결과와 무관하다. 담배 그림 없음.
// 방석 무늬는 누적 한 땀 단계(0/7/21/50)마다 달라진다 — 남은 수·빈칸 표시 없음.
// pose: walk/idle(뜬 눈), doze(반쯤 감긴 눈), sleep(감긴 눈).
import { useId } from 'react';
import { seasonStage } from '../domain/model';
import type { CharacterVariant } from './prefs';

export type CharacterPose = 'walk' | 'idle' | 'doze' | 'sleep';
export type { CharacterVariant };

interface Props {
  size?: number;
  bodyColor?: string;
  swirl?: boolean;
  stitches?: number;
  label: string;
  bubble?: string | null;
  onTap?: () => void;
  nameplate?: boolean;
  pose?: CharacterPose;
  variant?: CharacterVariant;
  /** 무대처럼 바깥에서 말풍선·이름표·버튼을 감쌀 때 쓰는 맨몸 렌더링. */
  bare?: boolean;
}

/** hex 색을 amount(-1..1)만큼 어둡게/밝게. 그라데이션·그림자용. */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c: number) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

const INK = '#37302A';

export function Character({
  size = 168,
  bodyColor = '#F3E5C8',
  swirl = true,
  stitches = 0,
  label,
  bubble = null,
  onTap,
  nameplate = true,
  pose = 'idle',
  variant = 'cushion',
  bare = false,
}: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const stage = seasonStage(stitches).stage;
  const light = shade(bodyColor, 0.32);
  const mid = bodyColor;
  const dark = shade(bodyColor, -0.16);
  const deeper = shade(bodyColor, -0.3);

  // 한 땀 무늬: 땀 수에서 결정적으로 생성되는 실 자국 (남은 수·빈칸 표시 없음)
  const marks = Array.from({ length: Math.min(stitches, 28) }, (_, i) => {
    const x = 33 + (i % 7) * 4.6;
    const y = 70 + Math.floor(i / 7) * 2.9;
    return (
      <path
        key={i}
        d={`M${x} ${y} l3.2 1.5`}
        stroke="#315C4D"
        strokeWidth="1.15"
        strokeLinecap="round"
        opacity="0.42"
      />
    );
  });

  const pattern = (
    <>
      {stage >= 1 && (
        <path
          d="M26,79 C21.5,62 28,41 45,37 C57,34.5 68,40.5 72,53 C74.5,64 73.5,74.5 69.5,79 Z"
          fill="none"
          stroke="#315C4D"
          strokeWidth="1.3"
          strokeDasharray="3.5 3"
          opacity="0.5"
        />
      )}
      {stage >= 2 && (
        <>
          <path
            d="M30,76 C26.5,62 31.5,44.5 45.5,41 C55,39 64,44 67.5,54 C69.5,63 68.5,71.5 65.5,76 Z"
            fill="none"
            stroke="#8A8178"
            strokeWidth="1"
            opacity="0.55"
          />
          {stage === 2 &&
            [37, 43, 49, 55, 61].map((x) => (
              <circle key={x} cx={x} cy={44.5} r="1.25" fill="#315C4D" opacity="0.5" />
            ))}
        </>
      )}
      {stage >= 3 &&
        [37, 49, 61].map((cx) => (
          <g key={cx} opacity="0.85">
            {[0, 72, 144, 216, 288].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={deg}
                  cx={cx + 2.5 * Math.cos(rad)}
                  cy={47 + 2.5 * Math.sin(rad)}
                  r="1.65"
                  fill="#D9A7A0"
                />
              );
            })}
            <circle cx={cx} cy={47} r="1.35" fill="#315C4D" />
          </g>
        ))}
    </>
  );

  const eyes =
    pose === 'sleep' ? (
      <>
        <path d="M38.5 57 C40.5 59.2 43.5 59.2 45.5 57" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <path d="M52.5 56 C54.5 58.2 57.5 58.2 59.5 56" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      </>
    ) : pose === 'doze' ? (
      <>
        <path d="M38.8 57.5 L45.2 57.5" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <path d="M52.8 56.5 L59.2 56.5" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <path d="M39.5 54.5 C41 53.6 43 53.6 44.5 54.5" fill="none" stroke={INK} strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
        <path d="M53.5 53.5 C55 52.6 57 52.6 58.5 53.5" fill="none" stroke={INK} strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
      </>
    ) : (
      <>
        <ellipse cx="42" cy="57" rx="2.3" ry="2.9" fill={INK} />
        <ellipse cx="56" cy="56" rx="2.3" ry="2.9" fill={INK} />
        <circle cx="42.8" cy="55.9" r="0.85" fill="#FFFDF6" />
        <circle cx="56.8" cy="54.9" r="0.85" fill="#FFFDF6" />
      </>
    );

  const mouth =
    pose === 'sleep' ? (
      <circle cx="49" cy="65.5" r="1.8" fill="#B98A7E" opacity="0.85" />
    ) : pose === 'doze' ? (
      <path d="M46 65 C48 66.2 50.5 66.2 52 65" fill="none" stroke={INK} strokeWidth="1.7" strokeLinecap="round" />
    ) : (
      <path d="M44.5 64.5 C46.8 66.8 51.2 66.8 53.5 64.5" fill="none" stroke={INK} strokeWidth="1.9" strokeLinecap="round" />
    );

  const face = (
    <>
      <ellipse cx="33.5" cy="63" rx="4.4" ry="2.6" fill="#E5A79B" opacity="0.55" />
      <ellipse cx="64.5" cy="62" rx="4.4" ry="2.6" fill="#E5A79B" opacity="0.55" />
      {eyes}
      {mouth}
    </>
  );

  const bodyFill = `url(#body-${uid})`;
  const strokeProps = { stroke: INK, strokeWidth: 2, strokeLinejoin: 'round' as const };

  const bodies: Record<CharacterVariant, React.ReactNode> = {
    cushion: (
      <>
        <path
          d="M19,84 C13.5,61 21.5,33 44,29.5 C58.5,27.5 74.5,34.5 78.5,52 C81.5,67 79.5,79.5 74,84 Z"
          fill={bodyFill}
          {...strokeProps}
        />
        {/* 방석 파이핑(테두리 끈)과 모서리 술 */}
        <path
          d="M23,81 C18.5,61 25.5,37.5 44.5,34 C56.5,32 70,38 73.5,53 C76,66 74.5,76.5 70.5,81"
          fill="none"
          stroke={deeper}
          strokeWidth="1.6"
          opacity="0.65"
        />
        <circle cx="19.5" cy="83" r="2.6" fill={dark} stroke={INK} strokeWidth="1.5" />
        <circle cx="74.5" cy="83" r="2.6" fill={dark} stroke={INK} strokeWidth="1.5" />
        <ellipse cx="38" cy="42" rx="13" ry="7" fill="#FFFFFF" opacity="0.38" transform="rotate(-14 38 42)" />
        {pattern}
        {marks}
      </>
    ),
    tteok: (
      <>
        <path
          d="M21,84 C16,66 20,40 36,33 C47,28.5 62,31 71,41 C79,50 79.5,70 74,84 Z"
          fill={bodyFill}
          {...strokeProps}
        />
        {/* 콩고물 가루 */}
        {[
          [30, 46], [40, 38], [54, 36], [64, 46], [70, 60], [27, 62], [36, 74], [62, 74], [48, 44],
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 1.7 : 1.15} fill={deeper} opacity="0.4" />
        ))}
        <ellipse cx="37" cy="43" rx="12" ry="6.5" fill="#FFFFFF" opacity="0.45" transform="rotate(-16 37 43)" />
        {marks}
      </>
    ),
    cloud: (
      <>
        <path
          d="M26,84 C16,84 12,74 17,66 C12,57 19,47 28,47 C29,37 40,30 49,34 C56,27 69,31 71,41 C80,43 84,53 79,60 C85,68 81,84 70,84 Z"
          fill={bodyFill}
          {...strokeProps}
        />
        <ellipse cx="38" cy="42" rx="11" ry="6" fill="#FFFFFF" opacity="0.5" transform="rotate(-12 38 42)" />
        <path d="M24,76 C34,80 62,80 72,75" fill="none" stroke={deeper} strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />
        {marks}
      </>
    ),
    sprout: (
      <>
        {/* 줄기와 잎 두 장 */}
        <path d="M48,34 C48,28 47,24 45.5,20" fill="none" stroke="#3E7A5C" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M45.5,21 C38,22 33,17 33,10.5 C40,10 45,14 45.5,21 Z" fill="#7FB69E" stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M46,20 C50,13.5 56.5,11.5 62,13.5 C60.5,20 53,23.5 46,20 Z" fill="#9CC8B2" stroke={INK} strokeWidth="1.7" strokeLinejoin="round" />
        <path
          d="M20,84 C15,63 23,36 44,32.5 C58,30.5 73.5,37 77.5,53 C80.5,67 78.5,79.5 73.5,84 Z"
          fill={bodyFill}
          {...strokeProps}
        />
        <ellipse cx="37" cy="44" rx="12" ry="6.5" fill="#FFFFFF" opacity="0.4" transform="rotate(-14 37 44)" />
        {pattern}
        {marks}
      </>
    ),
  };

  const walking = pose === 'walk';
  const sprite = (
    <svg viewBox="0 0 96 96" width={size} height={size} role="img" aria-hidden="true">
      <defs>
        <linearGradient id={`body-${uid}`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" stopColor={light} />
          <stop offset="55%" stopColor={mid} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`shadow-${uid}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#2E2A25" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2E2A25" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="48" cy="90.5" rx="25" ry="4.4" fill={`url(#shadow-${uid})`} />
      {swirl && variant !== 'sprout' && (
        <path
          className="swirl"
          d="M47.5 24 C40.5 21.5 55.5 20 52.5 15.3 C50.8 12.7 43.5 13.5 45.2 9.5"
          fill="none"
          stroke="#9A8F80"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.75"
        />
      )}
      {/* 발 두 개 — 걷는 동안 번갈아 들린다 (CSS foot-step) */}
      <g className={walking ? 'foot foot-a' : 'foot'}>
        <ellipse cx="37.5" cy="87.8" rx="6.4" ry="3.6" fill={dark} stroke={INK} strokeWidth="1.8" />
      </g>
      <g className={walking ? 'foot foot-b' : 'foot'}>
        <ellipse cx="58.5" cy="87.8" rx="6.4" ry="3.6" fill={dark} stroke={INK} strokeWidth="1.8" />
      </g>
      {bodies[variant]}
      {face}
    </svg>
  );

  if (bare) {
    return (
      <span className="character-bare" style={{ width: size, height: size }} aria-hidden="true">
        {sprite}
      </span>
    );
  }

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
      {sprite}
      {nameplate && <span className="nameplate">{label}</span>}
    </button>
  );
}
