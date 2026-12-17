// 픽셀 아트 캐릭터 스프라이트. 28칸 너비 픽셀 맵 4종(방석/떡/구름/새싹)을
// SVG rect 런(run)으로 변환한다. 배경 없는 투명 오버레이 위에 캐릭터만
// 떠 보이도록, 스프라이트 밖은 전부 투명하다. 정수 배율로만 확대한다.
//
// 맵 규칙:
// - '.'은 투명. 단 몸통 내부에 갇힌 '.'(입 주변 등)은 flood fill로 구분해
//   얼굴색으로 채운다.
// - 'a'는 머리 위 김 한 줄. 전원 동일하고 개수·상태와 무관하다(§6.3).
// - bodyColor는 몸통 주색(과 그 그림자색)을 교체한다. 새싹 잎은 몸통이
//   아니므로 원래 초록을 유지한다.
// - 새싹만 잎 때문에 27행, 나머지는 26행이다.

import type { CharacterKind } from '../shared/desktopSettings';
import { seasonPattern } from '../shared/season';

export const PIXEL_PALETTE: Record<string, string> = {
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

const MAPS: Record<CharacterKind, string[]> = {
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

interface KindSpec {
  /** 몸통 주색 글자 */
  main: string;
  /** 몸통 그림자 글자 */
  shade: string;
  /** 내부 빈칸·눈을 지울 때 쓰는 얼굴색 글자 */
  face: string;
  /** bodyColor 교체를 시작하는 행(새싹 잎·줄기 보호) */
  bodyFromRow: number;
}

const SPECS: Record<CharacterKind, KindSpec> = {
  cushion: { main: 'S', shade: 's', face: 'W', bodyFromRow: 0 },
  tteok: { main: 'W', shade: 'w', face: 'W', bodyFromRow: 0 },
  cloud: { main: 'B', shade: 'b', face: 'B', bodyFromRow: 0 },
  sprout: { main: 'G', shade: 'g', face: 'G', bodyFromRow: 13 },
};

export type EyeState = 'open' | 'doze' | 'sleep';

export interface PixelRun {
  x: number;
  y: number;
  /** 가로 런 길이(칸) */
  w: number;
  color: string;
  /** 김은 따로 떠오르는 애니메이션을 받는다 */
  part: 'body' | 'steam';
}

export interface Sprite {
  width: number;
  height: number;
  runs: PixelRun[];
}

/** #RRGGBB 색을 amount(-1~1)만큼 밝게/어둡게. 몸통 그림자색 파생용. */
export function shadeColor(hex: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const next = amount >= 0 ? c + (255 - c) * amount : c * (1 + amount);
    return Math.round(Math.min(255, Math.max(0, next)));
  });
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 몸통 내부에 갇힌 '.'을 얼굴색으로 채운 격자를 돌려준다.
 * 바깥과 이어진 '.'(투명)은 그대로 둔다.
 */
function filledGrid(kind: CharacterKind): string[][] {
  const rows = MAPS[kind];
  const h = rows.length;
  const w = rows[0].length;
  const grid = rows.map((r) => r.split(''));
  const outside = Array.from({ length: h }, () => new Array<boolean>(w).fill(false));
  const queue: [number, number][] = [];
  const seed = (x: number, y: number) => {
    if (grid[y][x] === '.' && !outside[y][x]) {
      outside[y][x] = true;
      queue.push([x, y]);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  while (queue.length > 0) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) seed(nx, ny);
    }
  }
  const face = SPECS[kind].face;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (grid[y][x] === '.' && !outside[y][x]) grid[y][x] = face;
    }
  }
  return grid;
}

/** 눈 상태 적용: 졸기는 아랫줄만 남기고(반쯤 감김), 잠자기는 가로줄로 감는다. */
function applyEyes(grid: string[][], face: string, eyes: EyeState): void {
  if (eyes === 'open') return;
  const cells: [number, number][] = [];
  grid.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c === 'E') cells.push([x, y]);
    }),
  );
  if (cells.length === 0) return;
  const ys = [...new Set(cells.map(([, y]) => y))].sort((a, b) => a - b);
  if (eyes === 'doze') {
    const keepY = ys[ys.length - 1];
    for (const [x, y] of cells) if (y !== keepY) grid[y][x] = face;
    return;
  }
  // sleep: 눈을 지우고 가운데 행에 한 칸씩 넓힌 가로줄을 긋는다
  for (const [x, y] of cells) grid[y][x] = face;
  const midY = ys[Math.floor(ys.length / 2)];
  const xs = [...new Set(cells.map(([x]) => x))].sort((a, b) => a - b);
  const clusters: number[][] = [[xs[0]]];
  for (const x of xs.slice(1)) {
    const last = clusters[clusters.length - 1];
    if (x === last[last.length - 1] + 1) last.push(x);
    else clusters.push([x]);
  }
  for (const cluster of clusters) {
    for (let x = cluster[0] - 1; x <= cluster[cluster.length - 1] + 1; x++) {
      if (x >= 0 && x < grid[midY].length) grid[midY][x] = 'E';
    }
  }
}

export interface SpriteOptions {
  bodyColor: string;
  eyes?: EyeState;
  /** 걷기 프레임 0/1. null이면 발을 모은 기본 자세 */
  walkFrame?: 0 | 1 | null;
  /** 내 캐릭터의 누적 한 땀. 시즌 무늬(테두리·실 자국)를 수놓는다 */
  stitches?: number;
}

export function buildSprite(kind: CharacterKind, options: SpriteOptions): Sprite {
  const spec = SPECS[kind];
  const grid = filledGrid(kind);
  const height = grid.length;
  const width = grid[0].length;
  applyEyes(grid, spec.face, options.eyes ?? 'open');

  const pattern = options.stitches === undefined ? null : seasonPattern(options.stitches);
  const feetTop = height - 4;
  const bodyShade = shadeColor(options.bodyColor, -0.16);

  // 시즌 실 자국: 몸통 아래 그림자 띠 위에 결정적으로 흩뿌린다(§3.4).
  const stitchCells = new Set<string>();
  if (pattern && options.stitches !== undefined && options.stitches > 0) {
    let bandY = -1;
    for (let y = feetTop - 1; y >= spec.bodyFromRow; y--) {
      if (grid[y].filter((c) => c === spec.shade).length >= 8) {
        bandY = y;
        break;
      }
    }
    if (bandY >= 0) {
      const bandXs = grid[bandY]
        .map((c, x) => (c === spec.shade ? x : -1))
        .filter((x) => x >= 0);
      const count = Math.min(options.stitches, 14, bandXs.length);
      for (let i = 0; i < count; i++) {
        const x = bandXs[Math.floor(((i * 0.6180339887) % 1) * bandXs.length)];
        stitchCells.add(`${x},${bandY}`);
      }
    }
  }

  const colorOf = (letter: string, x: number, y: number): string => {
    if (stitchCells.has(`${x},${y}`) && pattern) return pattern.threadColor;
    if (y >= spec.bodyFromRow && letter === spec.main) return options.bodyColor;
    if (y >= spec.bodyFromRow && letter === spec.shade) return bodyShade;
    // 시즌 테두리: 단계가 오르면 몸통 외곽선 색이 바뀐다(발·김 제외)
    if (letter === 'K' && pattern && pattern.stage > 0 && y < feetTop) {
      return pattern.borderColor;
    }
    return PIXEL_PALETTE[letter] ?? '#000000';
  };

  const runs: PixelRun[] = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const letter = grid[y][x];
      if (letter === '.') {
        x++;
        continue;
      }
      const part: PixelRun['part'] = letter === 'a' ? 'steam' : 'body';
      // 걷기: 발 교대. 프레임마다 한쪽 발만 한 칸 들어 올린다.
      let dy = 0;
      if (options.walkFrame != null && y >= feetTop) {
        const leftFoot = x < width / 2;
        if ((options.walkFrame === 0) === leftFoot) dy = -1;
      }
      const color = colorOf(letter, x, y);
      let w = 1;
      while (x + w < width) {
        const next = grid[y][x + w];
        if (next === '.' || (next === 'a') !== (part === 'steam')) break;
        if (y >= feetTop && options.walkFrame != null && (x + w < width / 2) !== x < width / 2) break;
        if (colorOf(next, x + w, y) !== color) break;
        w++;
      }
      runs.push({ x, y: y + dy, w, color, part });
      x += w;
    }
  }
  return { width, height, runs };
}
