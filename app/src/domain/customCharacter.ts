// 자체 도트 캐릭터(커스텀 캐릭터) 순수 로직.
// 서버 계약(server/worker.js parseCustomCharacter)과 같은 규칙을 클라이언트에서
// 먼저 검증한다: size 14|28|56, palette #RRGGBB 최대 36색,
// pixels 길이 size², '.'은 투명, 나머지는 팔레트 인덱스 문자(0-9a-z).
// 개인 사용(내 복사본 저장·적용)은 심사·내용 제한이 없고, 공유판 등록만
// 심사 대기(pending_review)를 거친다(server/CHARACTER_MODERATION.md).

export type CustomCharacterSize = 14 | 28 | 56;
export const CUSTOM_CHARACTER_SIZES: CustomCharacterSize[] = [14, 28, 56];
export const CUSTOM_PALETTE_MAX = 36;
export const PIXEL_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 캐릭터 본문(서버에 보내는 형태). */
export interface CustomCharacterData {
  name: string;
  size: CustomCharacterSize;
  palette: string[];
  pixels: string;
}

/** 적용 중인 커스텀 캐릭터. local은 비로그인 상태로 이 기기에만 적용한 것. */
export interface AppliedCustomCharacter extends CustomCharacterData {
  source: 'shared' | 'mine' | 'local';
  id: string;
}

export type SharedCharacterStatus =
  | 'pending_review'
  | 'visible'
  | 'rejected'
  | 'hidden'
  | 'deleted';

/** 공유판 캐릭터(서버 shapeSharedCharacter). 상태 필드는 본인에게만 온다. */
export interface SharedCharacter extends CustomCharacterData {
  id: string;
  author: { id: string; name: string };
  mine: boolean;
  likeCount: number;
  favoriteCount: number;
  /** 다른 사용자가 적용/복사본으로 가져간 수(랭킹 동점 기준).
   *  구서버 응답에는 없을 수 있어 표시할 때 0으로 폴백한다. */
  shareCount?: number;
  liked: boolean;
  favorited: boolean;
  rank: number | null;
  status?: SharedCharacterStatus;
  openReportCount?: number;
  moderationNote?: string | null;
  createdAt: number;
  updatedAt: number;
}

/** 내 복사본(서버 shapeMyCharacter). */
export interface MyCustomCharacter extends CustomCharacterData {
  id: string;
  sourceSharedCharacterId: string | null;
  applied: boolean;
  createdAt: number;
  updatedAt: number;
}

/** 이 기기에만 저장한 복사본(비로그인). 로그인하면 서버로 옮길 수 있다. */
export interface LocalCustomCharacter extends CustomCharacterData {
  id: string;
  createdAt: number;
  updatedAt: number;
}

export const SHARED_STATUS_LABEL: Record<SharedCharacterStatus, string> = {
  pending_review: '심사 대기 중',
  visible: '공개 중',
  rejected: '거절됨',
  hidden: '숨김 처리됨',
  deleted: '삭제됨',
};

const COLOR_RE = /^#[0-9a-f]{6}$/i;
// 서버 validName과 같은 표시 안전 문자 규칙(꺾쇠·제어·제로폭 금지).
const FORBIDDEN_TEXT_RE =
  /[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;

export function isCustomCharacterSize(v: unknown): v is CustomCharacterSize {
  return v === 14 || v === 28 || v === 56;
}

export function normalizeHexColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : null;
}

/** 이름 검증. 통과하면 다듬은 이름, 아니면 사람이 읽는 이유를 돌려준다. */
export function validateCharacterName(
  raw: string,
): { ok: true; name: string } | { ok: false; reason: string } {
  const name = raw.trim();
  const len = [...name].length;
  if (len < 1) return { ok: false, reason: '캐릭터 이름을 지어 주세요.' };
  if (len > 20) return { ok: false, reason: '이름은 20자까지예요.' };
  if (FORBIDDEN_TEXT_RE.test(name)) {
    return { ok: false, reason: '이름에 쓸 수 없는 문자가 있어요.' };
  }
  return { ok: true, name };
}

/**
 * 서버/저장소에서 온 캐릭터 본문을 방어적으로 정규화한다.
 * 규칙을 어기면 null(프리셋 폴백). 팔레트 색은 대문자로 맞춘다.
 */
export function normalizeCustomCharacterData(
  raw: unknown,
): CustomCharacterData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isCustomCharacterSize(r.size)) return null;
  if (typeof r.name !== 'string' || !validateCharacterName(r.name).ok) return null;
  if (!Array.isArray(r.palette) || r.palette.length < 1 || r.palette.length > CUSTOM_PALETTE_MAX) {
    return null;
  }
  const palette: string[] = [];
  for (const color of r.palette) {
    const normalized = normalizeHexColor(color);
    if (!normalized) return null;
    palette.push(normalized);
  }
  if (typeof r.pixels !== 'string' || r.pixels.length !== r.size * r.size) return null;
  let colored = 0;
  for (const ch of r.pixels) {
    if (ch === '.') continue;
    const idx = PIXEL_ALPHABET.indexOf(ch);
    if (idx < 0 || idx >= palette.length) return null;
    colored += 1;
  }
  if (colored === 0) return null;
  return { name: r.name.trim(), size: r.size, palette, pixels: r.pixels };
}

/** 적용 중 캐릭터(서버 customCharacter 필드) 정규화. 깨졌으면 null. */
export function normalizeAppliedCustomCharacter(
  raw: unknown,
): AppliedCustomCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.source !== 'shared' && r.source !== 'mine' && r.source !== 'local') return null;
  if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 80) return null;
  const data = normalizeCustomCharacterData(raw);
  if (!data) return null;
  return { ...data, source: r.source, id: r.id };
}

/* ── 에디터 셀 모델 ────────────────────────────────────────────────
 * 에디터는 인덱스가 아니라 색상값(hex) 또는 null(투명) 셀 배열로 그린다.
 * 저장할 때 쓰는 색만 모아 팔레트를 만들고 인덱스 문자열로 인코딩한다.
 * 덕분에 색 교체·채우기·크기 변경이 팔레트 인덱스 관리 없이 단순해진다. */
export type EditorCell = string | null;

export function emptyCells(size: CustomCharacterSize): EditorCell[] {
  return new Array<EditorCell>(size * size).fill(null);
}

/** 캐릭터 본문 → 에디터 셀 배열. */
export function cellsFromCharacter(data: CustomCharacterData): EditorCell[] {
  const cells: EditorCell[] = new Array(data.size * data.size).fill(null);
  for (let i = 0; i < data.pixels.length; i += 1) {
    const ch = data.pixels[i];
    if (ch === '.') continue;
    cells[i] = data.palette[PIXEL_ALPHABET.indexOf(ch)] ?? null;
  }
  return cells;
}

/** 그림에 쓰인 색 목록(처음 등장한 순서). */
export function usedColors(cells: readonly EditorCell[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const cell of cells) {
    if (cell && !seen.has(cell)) {
      seen.add(cell);
      out.push(cell);
    }
  }
  return out;
}

export function coloredCount(cells: readonly EditorCell[]): number {
  let n = 0;
  for (const cell of cells) if (cell) n += 1;
  return n;
}

/**
 * 에디터 셀 → 서버 본문. 빈 그림이거나 색이 36개를 넘으면 이유와 함께 실패.
 * 안 쓰는 색은 팔레트에 남기지 않는다(압축).
 */
export function encodeCharacter(
  name: string,
  size: CustomCharacterSize,
  cells: readonly EditorCell[],
): { ok: true; data: CustomCharacterData } | { ok: false; reason: string } {
  const checked = validateCharacterName(name);
  if (!checked.ok) return checked;
  if (cells.length !== size * size) {
    return { ok: false, reason: '그림 크기가 맞지 않아요. 다시 열어 주세요.' };
  }
  const palette = usedColors(cells);
  if (palette.length === 0) {
    return { ok: false, reason: '도트를 하나 이상 찍어 주세요.' };
  }
  if (palette.length > CUSTOM_PALETTE_MAX) {
    return {
      ok: false,
      reason: `색은 ${CUSTOM_PALETTE_MAX}개까지 쓸 수 있어요. 지금 ${palette.length}개예요.`,
    };
  }
  const indexOf = new Map(palette.map((color, i) => [color, i]));
  let pixels = '';
  for (const cell of cells) {
    pixels += cell ? PIXEL_ALPHABET[indexOf.get(cell)!] : '.';
  }
  return { ok: true, data: { name: checked.name, size, palette, pixels } };
}

/**
 * 도트 크기 변경: nearest-neighbor로 다시 샘플링한다.
 * 14→28은 한 도트가 2×2로, 28→14는 대표 도트만 남는 식이라 모양이 유지된다.
 * (작은 도트=큰 격자일수록 정교하다.)
 */
export function resampleCells(
  cells: readonly EditorCell[],
  from: CustomCharacterSize,
  to: CustomCharacterSize,
): EditorCell[] {
  if (from === to) return [...cells];
  const out = emptyCells(to);
  for (let y = 0; y < to; y += 1) {
    const sy = Math.min(from - 1, Math.floor(((y + 0.5) * from) / to));
    for (let x = 0; x < to; x += 1) {
      const sx = Math.min(from - 1, Math.floor(((x + 0.5) * from) / to));
      out[y * to + x] = cells[sy * from + sx] ?? null;
    }
  }
  return out;
}

/** 채우기(버킷): 시작 셀과 같은 색으로 이어진 영역을 새 색으로 바꾼다. */
export function floodFill(
  cells: readonly EditorCell[],
  size: CustomCharacterSize,
  startX: number,
  startY: number,
  color: EditorCell,
): EditorCell[] {
  const out = [...cells];
  if (startX < 0 || startY < 0 || startX >= size || startY >= size) return out;
  const target = cells[startY * size + startX] ?? null;
  if (target === color) return out;
  const queue: [number, number][] = [[startX, startY]];
  while (queue.length) {
    const [x, y] = queue.pop()!;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const idx = y * size + x;
    if (out[idx] !== target) continue;
    out[idx] = color;
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return out;
}

/**
 * 두 셀 사이를 잇는 직선 셀 목록(Bresenham). 빠르게 드래그해도
 * 도트가 끊기지 않게 포인터 이동 사이를 메운다.
 */
export function lineCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number][] {
  const points: [number, number][] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    points.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return points;
}

/** 좌우 뒤집기. */
export function flipCellsHorizontal(
  cells: readonly EditorCell[],
  size: CustomCharacterSize,
): EditorCell[] {
  const out = emptyCells(size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      out[y * size + (size - 1 - x)] = cells[y * size + x] ?? null;
    }
  }
  return out;
}

/** 한 색을 다른 색으로 전부 교체(팔레트 색 바꾸기). */
export function replaceColor(
  cells: readonly EditorCell[],
  from: string,
  to: string,
): EditorCell[] {
  if (from === to) return [...cells];
  return cells.map((cell) => (cell === from ? to : cell));
}

/** 채도를 낮춘 색. 페이스메이커("요즘의 나") 구분용 — 투명도는 건드리지 않는다. */
export function desaturateHex(hex: string, amount = 0.62): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return hex;
  const n = parseInt(normalized.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (v: number) =>
    Math.round(v + (gray - v) * amount)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

/** 페이스메이커용으로 팔레트 전체 채도를 낮춘 복사본. */
export function desaturatedCharacter<T extends CustomCharacterData>(data: T): T {
  return { ...data, palette: data.palette.map((c) => desaturateHex(c)) };
}

/** 같은 그림인지(중복 등록 안내·적용 중 판정). */
export function sameCharacterDrawing(
  a: CustomCharacterData,
  b: CustomCharacterData,
): boolean {
  return a.size === b.size && a.pixels === b.pixels &&
    a.palette.length === b.palette.length &&
    a.palette.every((c, i) => c === b.palette[i]);
}
