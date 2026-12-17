// 캐릭터 4종(방석/떡/구름/새싹) — 28x26 픽셀 아트.
// Sidey 실물 기준: 배경 없이 캐릭터만, 작게, 또렷한 픽셀.
// 렌더링은 SVG rect, 표시 너비는 28의 정수 배율로 맞춘다.
// 머리 위 김(a 픽셀)은 전원 동일, 개수·한 땀·결과와 무관하다. 담배 그림 없음.
// 방석 무늬는 누적 한 땀 단계(0/7/21/50)마다 테두리 점 픽셀로 달라진다.
// pose: walk(발 교대+몸통 1px 바운스), idle(뜬 눈), doze(가로선 눈),
//       sleep(감긴 눈 + Zzz).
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

const PALETTE: Record<string, string> = {
  K: '#40322c',
  W: '#fffdf8',
  w: '#e9e1d3',
  P: '#fab9be',
  p: '#f08c9b',
  G: '#96d09b',
  g: '#5ca068',
  B: '#afd0ee',
  b: '#7aa5d4',
  Y: '#fcd878',
  S: '#fdeeda',
  s: '#f0d2a8',
  E: '#342824',
  a: '#bec4cd',
  N: '#8c6950',
  L: '#ffffff',
};

// 28x26 픽셀 맵 (직접 디자인·검수 완료본 그대로). '.'은 투명,
// 단 몸통 내부의 '.'은 테두리 flood fill로 구분해 얼굴색으로 채운다.
const PIXEL_MAPS: Record<CharacterVariant, string[]> = {
  cushion: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '.......KKKKKKKKKKKKKK.......',
    '.....KKSSSSSSSSSSSSSSKK.....',
    '....KSSLLSSSSSSSSSSSSsSK....',
    '...KSLSSSSSSSSSSSSSSSSsSK...',
    '..KSs.KKKKKKKKKKKKKKKK.sSK..',
    '..KS.KWWWWWWWWWWWWWWWWK.SK..',
    '..KS.KWWWWWWWWWWWWWWWWK.SK..',
    '.KYKWKWWEEWWWWWWEEWWWWKWKYK.',
    '.KYYKKWWEEWWWWWWEEWWWWKKYYK.',
    '..KKWKWWEEWWWWWWEEWWWWKWKK..',
    '.....KWWWWW..KK..WWWWWK.....',
    '.....KWW.PP......PP.WWK.....',
    '..KSs.KWWWWWWWWWWWWWWK.sSK..',
    '...KSsKKKKKKKKKKKKKKKKsSK...',
    '....KSSssssssssssssssSSK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  tteok: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '..........KKKKKKKK..........',
    '........KKPPPPPPPPKK........',
    '.......KPPpPPPPPPpPPK.......',
    '......KPPPPPPPPPPPPPPK......',
    '.....KWWWWWWWWWWWWWWWWK.....',
    '....KWWLLWWWWWWWWWWWWWWK....',
    '...KWWLWWWWWWWWWWWWWWWWWK...',
    '..KWWWWWWWWWWWWWWWWWWWWWWK..',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWEEWWWWWWEEWWWWWWWK.',
    '..KWWWWWWWW..KK..WWWWWWWWK..',
    '..KWWWW.PP........PP.WWWWWK.',
    '...KWWWWWWWWWWWWWWWWWWWWK...',
    '....KwwwwwwwwwwwwwwwwwwK....',
    '.....KKKKKKKKKKKKKKKKKK.....',
    '............................',
    '.......KKK......KKK.........',
    '......KNNNK....KNNNK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  cloud: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '............................',
    '..........KKKKKKKK..........',
    '........KKBBBBBBBBKK........',
    '.......KBBLBBBBBBBBBK.......',
    '..KKKKKBBBBBBBBBBBBBBKKKKK..',
    '.KBBBBKBBBBBBBBBBBBBBKBBBBK.',
    '.KBLLBBBBBBBBBBBBBBBBBBBbBK.',
    'KBLBBBBBBBBBBBBBBBBBBBBBbbBK',
    'KBKBBBBBBBBBBBBBBBBBBBBBbbBK',
    'KBKBBBBBEEBBBBBBEEBBBBBBbBK.',
    '.KBBBBBBEEBBBBBBEEBBBBBbBK..',
    '.KBBBBBBEEBBBBBBEEBBBBbBK...',
    '..KBBBBB....KK....BBbBK.....',
    '..KBB..PP........PP.bBK.....',
    '...KBBBBBBBBBBBBBBBbBK......',
    '....KbbbbbbbbbbbbbbK........',
    '.....KKKKKKKKKKKKKK.........',
    '............................',
    '.......KKK......KKK.........',
    '......KbbbK....KbbbK........',
    '.......KKK......KKK.........',
    '............................',
  ],
  sprout: [
    '............................',
    '...............a............',
    '..............a.............',
    '...............a............',
    '.....KKK..........KKK.......',
    '....KGGGK........KGGGK......',
    '...KGLGGGK......KGGgGGK.....',
    '...KGGGGGGK....KGGGGgK......',
    '....KGGgGGGKKKKGGGgK........',
    '.....KKKGG.KK.GGKKK.........',
    '..........KggK..............',
    '...........KK...............',
    '.......KKKKKKKKKKKK.........',
    '.....KKGGGGGGGGGGGGKK.......',
    '....KGLLGGGGGGGGGGGGGGK.....',
    '...KGLGGGGGGGGGGGGGGGGGK....',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGEEGGGGGGEEGGGGGGK..',
    '..KGGGGGGG...KK...GGGGGGK...',
    '..KGGG.PP........PP.GGGGK...',
    '...KggggggggggggggggggK.....',
    '....KKKKKKKKKKKKKKKKKK......',
    '.......KKK......KKK.........',
    '......KgggK....KgggK........',
    '.......KKK......KKK.........',
    '............................',
  ],
};

const MAP_W = 28;

/** 변형별 몸통 주색/음영 글자. bodyColor는 주색을 교체하고 음영은 파생한다. */
const BODY_CHARS: Record<CharacterVariant, { main: string; shade: string; face: string }> = {
  cushion: { main: 'S', shade: 's', face: 'W' },
  tteok: { main: 'W', shade: 'w', face: 'W' },
  cloud: { main: 'B', shade: 'b', face: 'B' },
  sprout: { main: 'G', shade: 'g', face: 'G' },
};

/** 구 파스텔 색상값을 픽셀 팔레트 색으로 옮긴다 (저장된 설정·초대 링크 호환). */
const LEGACY_COLORS: Record<string, string> = {
  '#f3e5c8': '#fdeeda',
  '#dce8d4': '#96d09b',
  '#d4e3f0': '#afd0ee',
  '#f2dcd6': '#fab9be',
  '#e2dcf0': '#cdbce8',
  '#f5dfc4': '#f9c89b',
  '#dce7ef': '#afd0ee',
  '#e4ebe2': '#96d09b',
};

/** 저장된 색상값을 픽셀 팔레트 색으로 옮긴 값 (설정·친구 화면 표시용). */
export function pixelColor(hex: string): string {
  const key = hex.trim().toLowerCase();
  return LEGACY_COLORS[key] ?? hex;
}

/** HSL 명도를 delta만큼 옮긴 색. 음영 파생용 (채도는 유지). */
export function shade(hex: string, delta: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const nl = Math.min(0.97, Math.max(0.05, l + delta));
  const c = (1 - Math.abs(2 * nl - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m2 = nl - c / 2;
  const [rr, gg, bb] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) =>
    Math.round((v + m2) * 255).toString(16).padStart(2, '0');
  return `#${to(rr)}${to(gg)}${to(bb)}`;
}

interface Pixel {
  x: number;
  y: number;
  fill: string;
}

/**
 * 픽셀 맵을 색이 확정된 픽셀 목록으로 바꾼다.
 * - 테두리에서 flood fill로 닿지 않는 내부 '.'은 얼굴색으로 채운다.
 * - bodyColor가 몸통 주색을 교체하고 음영 글자는 명도를 낮춰 파생한다.
 *   (새싹 잎·줄기는 원래 초록을 유지한다: 12행 위쪽 G/g는 교체하지 않음)
 * - doze/sleep은 눈(E)을 한 줄만 남기고 나머지는 얼굴색으로 덮는다.
 * - 김(a)은 따로 모아 천천히 떠오르게 한다.
 */
function resolvePixels(
  variant: CharacterVariant,
  bodyColor: string,
  pose: CharacterPose,
  swirl: boolean,
  stitches: number,
): { body: Pixel[]; steam: Pixel[]; footL: Pixel[]; footR: Pixel[] } {
  const map = PIXEL_MAPS[variant];
  const mapH = map.length; // 방석/떡/구름 26행, 새싹은 잎 때문에 27행
  const chars = BODY_CHARS[variant];
  const main = pixelColor(bodyColor);
  const mainShade = shade(main, -0.14);
  const faceFill = chars.face === chars.main ? main : PALETTE[chars.face];

  const colorOf = (ch: string, y: number): string => {
    if (ch === chars.main && !(variant === 'sprout' && y < 12)) return main;
    if (ch === chars.shade && !(variant === 'sprout' && y < 12)) return mainShade;
    return PALETTE[ch] ?? '#000000';
  };

  // 테두리에서 '.'만 따라 flood fill — 닿은 '.'은 바깥(투명), 못 닿은 '.'은 내부.
  const outside = new Set<string>();
  const queue: [number, number][] = [];
  for (let x = 0; x < MAP_W; x++) queue.push([x, 0], [x, mapH - 1]);
  for (let y = 0; y < mapH; y++) queue.push([0, y], [MAP_W - 1, y]);
  while (queue.length) {
    const [x, y] = queue.pop()!;
    const key = `${x},${y}`;
    if (outside.has(key) || x < 0 || y < 0 || x >= MAP_W || y >= mapH) continue;
    if (map[y][x] !== '.') continue;
    outside.add(key);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }

  // 눈 클러스터(좌/우)마다 남길 행: doze는 가운데 줄, sleep은 아래 줄.
  const eyeKeepRow = new Map<string, number>();
  if (pose === 'doze' || pose === 'sleep') {
    for (const side of ['L', 'R'] as const) {
      const ys: number[] = [];
      for (let y = 0; y < mapH; y++)
        for (let x = 0; x < MAP_W; x++)
          if (map[y][x] === 'E' && (x < MAP_W / 2) === (side === 'L')) ys.push(y);
      if (ys.length) {
        const min = Math.min(...ys);
        const max = Math.max(...ys);
        eyeKeepRow.set(side, pose === 'doze' ? Math.round((min + max) / 2) : max);
      }
    }
  }

  const body: Pixel[] = [];
  const steam: Pixel[] = [];
  const footL: Pixel[] = [];
  const footR: Pixel[] = [];
  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = map[y][x];
      if (ch === '.') {
        if (!outside.has(`${x},${y}`)) body.push({ x, y, fill: faceFill });
        continue;
      }
      if (ch === 'a') {
        if (swirl) steam.push({ x, y, fill: PALETTE.a });
        continue;
      }
      if (ch === 'E' && eyeKeepRow.size) {
        const side = x < MAP_W / 2 ? 'L' : 'R';
        if (y !== eyeKeepRow.get(side)) {
          body.push({ x, y, fill: faceFill });
          continue;
        }
      }
      const pixel = { x, y, fill: colorOf(ch, y) };
      // 발 행(아래에서 2~4번째 행)은 걷기 교대 오프셋을 위해 좌/우로 나눈다.
      if (y >= mapH - 4 && y <= mapH - 2) (x < MAP_W / 2 ? footL : footR).push(pixel);
      else body.push(pixel);
    }
  }

  // season 무늬: 방석 테두리 점 픽셀만 최소 반영 (남은 수·빈칸 표시 없음).
  if (variant === 'cushion') {
    const stage = seasonStage(stitches).stage;
    const dots: { x: number; y: number; fill: string }[] = [];
    if (stage >= 1)
      for (let x = 7; x <= 20; x += 3) dots.push({ x, y: 19, fill: PALETTE.g });
    if (stage >= 2)
      for (let x = 8; x <= 20; x += 3) dots.push({ x, y: 6, fill: PALETTE.g });
    if (stage >= 3)
      for (let x = 7; x <= 20; x += 3) dots.push({ x, y: 19, fill: PALETTE.p });
    for (const d of dots) {
      const i = body.findIndex((p) => p.x === d.x && p.y === d.y);
      if (i >= 0) body[i] = d;
    }
  }

  return { body, steam, footL, footR };
}

/** 같은 행·같은 색의 연속 픽셀을 rect 하나로 합친다. */
function rects(pixels: Pixel[]) {
  const sorted = [...pixels].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: React.ReactNode[] = [];
  let run: Pixel | null = null;
  let width = 0;
  const flush = () => {
    if (run)
      out.push(
        <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={width} height={1} fill={run.fill} />,
      );
  };
  for (const p of sorted) {
    if (run && p.y === run.y && p.fill === run.fill && p.x === run.x + width) {
      width += 1;
    } else {
      flush();
      run = p;
      width = 1;
    }
  }
  flush();
  return out;
}

export function Character({
  size = 168,
  bodyColor = '#fdeeda',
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
  // 정수 배율로만 키운다 (28px 원본의 1x/2x/3x…).
  const scale = Math.max(1, Math.round(size / MAP_W));
  const width = MAP_W * scale;
  const height = PIXEL_MAPS[variant].length * scale;
  const { body, steam, footL, footR } = resolvePixels(variant, bodyColor, pose, swirl, stitches);
  const walking = pose === 'walk';

  const sprite = (
    <span className="pixel-sprite" style={{ width, height }}>
      <svg
        viewBox={`0 0 ${MAP_W} ${PIXEL_MAPS[variant].length}`}
        width={width}
        height={height}
        shapeRendering="crispEdges"
        role="img"
        aria-hidden="true"
      >
        {steam.length > 0 && <g className="pixel-steam">{rects(steam)}</g>}
        <g className={walking ? 'pixel-body pixel-walk-bounce' : 'pixel-body'}>{rects(body)}</g>
        <g className={walking ? 'pixel-foot pixel-foot-l' : 'pixel-foot'}>{rects(footL)}</g>
        <g className={walking ? 'pixel-foot pixel-foot-r' : 'pixel-foot'}>{rects(footR)}</g>
      </svg>
      {pose === 'sleep' && (
        <span className="zzz" aria-hidden="true">
          <i>Z</i>
          <i>z</i>
          <i>z</i>
        </span>
      )}
    </span>
  );

  if (bare) {
    return (
      <span className="character-bare" style={{ width, height }} aria-hidden="true">
        {sprite}
      </span>
    );
  }

  return (
    <button
      type="button"
      className="character"
      style={{ width: Math.max(width, 64) }}
      aria-label={bubble ? `${label}, ${bubble}` : label}
      onClick={onTap}
    >
      <span className="bubble-slot" aria-hidden={!bubble}>
        {bubble ? <span className="bubble">{bubble}</span> : null}
      </span>
      {sprite}
      {nameplate && (
        <span className="nameplate">
          <span className="presence-dot presence-online" aria-hidden="true" />
          {label}
        </span>
      )}
    </button>
  );
}
