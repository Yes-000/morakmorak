// 자체 제작(도트) 캐릭터 공통 모델. 서버 계약과 같은 모양이다:
// { name, size: 14|28|56, palette: #RRGGBB 최대 36색,
//   pixels: 길이 size*size, '.'=투명, 그 외는 팔레트 인덱스 문자
//   ('0'-'9','a'-'z' → 0-35) }.
// 개인 사용(내 복사본 저장·수정·적용)은 심사 없음, 공유판 등록만 심사 대기.

export type CustomCharacterSize = 14 | 28 | 56;
export const CUSTOM_CHARACTER_SIZES: CustomCharacterSize[] = [14, 28, 56];
export const CUSTOM_PALETTE_MAX = 36;
export const CUSTOM_NAME_MAX = 20;
export const PIXEL_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export interface PixelCharacter {
  name: string;
  size: CustomCharacterSize;
  palette: string[];
  pixels: string;
}

/** 적용 중인 커스텀 캐릭터. source는 서버 users.custom_character_source와 같다. */
export interface AppliedCustomCharacter extends PixelCharacter {
  source: 'shared' | 'mine';
  id: string;
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isCustomCharacterSize(v: unknown): v is CustomCharacterSize {
  return v === 14 || v === 28 || v === 56;
}

/** 서버 검증과 같은 규칙으로 정규화한다. 어긋나면 null(프리셋 폴백). */
export function normalizePixelCharacter(raw: unknown): PixelCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string') return null;
  const name = r.name.trim();
  if (name.length < 1 || [...name].length > CUSTOM_NAME_MAX) return null;
  if (/[<>\u0000-\u001f\u007f\u200b-\u200f\ufeff]/.test(name)) return null;
  if (!isCustomCharacterSize(r.size)) return null;
  if (!Array.isArray(r.palette) || r.palette.length < 1 || r.palette.length > CUSTOM_PALETTE_MAX) {
    return null;
  }
  const palette: string[] = [];
  for (const color of r.palette) {
    if (typeof color !== 'string' || !COLOR_RE.test(color)) return null;
    palette.push(color.toUpperCase());
  }
  if (typeof r.pixels !== 'string' || r.pixels.length !== r.size * r.size) return null;
  let colored = 0;
  for (const ch of r.pixels) {
    if (ch === '.') continue;
    const idx = PIXEL_ALPHABET.indexOf(ch);
    if (idx < 0 || idx >= palette.length) return null;
    colored++;
  }
  if (colored === 0) return null;
  return { name, size: r.size, palette, pixels: r.pixels };
}

export function normalizeAppliedCustomCharacter(raw: unknown): AppliedCustomCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.source !== 'shared' && r.source !== 'mine') return null;
  if (typeof r.id !== 'string' || !r.id || r.id.length > 64) return null;
  const base = normalizePixelCharacter(raw);
  if (!base) return null;
  return { ...base, source: r.source, id: r.id };
}

/** 빈 캔버스. 팔레트는 기본색 몇 개로 시작해 바로 찍을 수 있게 한다. */
export const STARTER_PALETTE = [
  '#40322C', '#FFFDF8', '#F3E5C8', '#FAB9BE', '#F08C9B', '#96D09B',
  '#5CA068', '#AFD0EE', '#7AA5D4', '#FCD878', '#E86A6A', '#B79CE0',
];

export function blankPixelCharacter(size: CustomCharacterSize = 28): PixelCharacter {
  return {
    name: '내 캐릭터',
    size,
    palette: [...STARTER_PALETTE],
    pixels: '.'.repeat(size * size),
  };
}

/** 한 칸 찍기/지우기. paletteIndex가 null이면 투명('.')으로 지운다. */
export function paintPixel(
  pixels: string,
  size: CustomCharacterSize,
  x: number,
  y: number,
  paletteIndex: number | null,
): string {
  if (x < 0 || y < 0 || x >= size || y >= size) return pixels;
  if (paletteIndex !== null && (paletteIndex < 0 || paletteIndex >= CUSTOM_PALETTE_MAX)) {
    return pixels;
  }
  const i = y * size + x;
  const ch = paletteIndex === null ? '.' : PIXEL_ALPHABET[paletteIndex];
  if (pixels[i] === ch) return pixels;
  return pixels.slice(0, i) + ch + pixels.slice(i + 1);
}

/** 같은 색으로 이어진 영역 채우기(flood fill). */
export function fillPixels(
  pixels: string,
  size: CustomCharacterSize,
  x: number,
  y: number,
  paletteIndex: number | null,
): string {
  if (x < 0 || y < 0 || x >= size || y >= size) return pixels;
  const target = pixels[y * size + x];
  const replacement = paletteIndex === null ? '.' : PIXEL_ALPHABET[paletteIndex];
  if (target === replacement) return pixels;
  const grid = pixels.split('');
  const stack: [number, number][] = [[x, y]];
  while (stack.length > 0) {
    const [cx, cy] = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) continue;
    const i = cy * size + cx;
    if (grid[i] !== target) continue;
    grid[i] = replacement;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return grid.join('');
}

/**
 * 도트 크기 변경: nearest-neighbor로 늘리고/줄인다.
 * 14→28은 한 칸이 2×2가 되고, 28→14는 왼쪽 위 칸을 대표로 남긴다.
 */
export function resizePixels(
  pixels: string,
  from: CustomCharacterSize,
  to: CustomCharacterSize,
): string {
  if (from === to) return pixels;
  let out = '';
  for (let y = 0; y < to; y++) {
    const sy = Math.min(from - 1, Math.floor((y * from) / to));
    for (let x = 0; x < to; x++) {
      const sx = Math.min(from - 1, Math.floor((x * from) / to));
      out += pixels[sy * from + sx] ?? '.';
    }
  }
  return out;
}

/**
 * 쓰지 않는 팔레트 색을 걷어내고 인덱스를 다시 매긴다(저장·공유 전 정리).
 * 색이 하나도 안 쓰였으면 첫 색만 남겨 서버 검증(팔레트 1개 이상)을 통과한다.
 */
export function compactPalette(character: PixelCharacter): PixelCharacter {
  const used: number[] = [];
  for (const ch of character.pixels) {
    if (ch === '.') continue;
    const idx = PIXEL_ALPHABET.indexOf(ch);
    if (idx >= 0 && !used.includes(idx)) used.push(idx);
  }
  if (used.length === 0) {
    return { ...character, palette: [character.palette[0] ?? '#40322C'] };
  }
  const remap = new Map(used.map((old, next) => [old, next]));
  const pixels = [...character.pixels]
    .map((ch) => (ch === '.' ? '.' : PIXEL_ALPHABET[remap.get(PIXEL_ALPHABET.indexOf(ch)) ?? 0]))
    .join('');
  return {
    ...character,
    palette: used.map((i) => character.palette[i]),
    pixels,
  };
}

/** 색 추가. 이미 있으면 그 인덱스, 36색이 꽉 차면 null. */
export function addPaletteColor(
  palette: string[],
  color: string,
): { palette: string[]; index: number } | null {
  if (!COLOR_RE.test(color)) return null;
  const normalized = color.toUpperCase();
  const existing = palette.findIndex((c) => c.toUpperCase() === normalized);
  if (existing >= 0) return { palette, index: existing };
  if (palette.length >= CUSTOM_PALETTE_MAX) return null;
  return { palette: [...palette, normalized], index: palette.length };
}

export interface PixelRun {
  x: number;
  y: number;
  w: number;
  color: string;
}

/** 렌더링용 가로 런. 투명은 건너뛴다. */
export function pixelRuns(character: PixelCharacter): PixelRun[] {
  const { size, palette, pixels } = character;
  const runs: PixelRun[] = [];
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      const ch = pixels[y * size + x];
      if (ch === '.') {
        x++;
        continue;
      }
      const color = palette[PIXEL_ALPHABET.indexOf(ch)] ?? '#000000';
      let w = 1;
      while (x + w < size && pixels[y * size + x + w] === ch) w++;
      runs.push({ x, y, w, color });
      x += w;
    }
  }
  return runs;
}

export type SharedCharacterStatus =
  | 'pending_review'
  | 'visible'
  | 'rejected'
  | 'hidden'
  | 'deleted';

export function sharedStatusLabel(status: string | undefined): string {
  switch (status) {
    case 'pending_review':
      return '심사 대기 중';
    case 'visible':
      return '공유판에 공개 중';
    case 'rejected':
      return '공개 거절됨';
    case 'hidden':
      return '숨김 처리됨';
    case 'deleted':
      return '삭제됨';
    default:
      return '상태 확인 중';
  }
}
