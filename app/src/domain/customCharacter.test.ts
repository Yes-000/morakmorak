import { describe, expect, it } from 'vitest';
import {
  cellsFromCharacter,
  coloredCount,
  desaturateHex,
  emptyCells,
  encodeCharacter,
  flipCellsHorizontal,
  floodFill,
  lineCells,
  normalizeAppliedCustomCharacter,
  normalizeCustomCharacterData,
  replaceColor,
  resampleCells,
  usedColors,
  validateCharacterName,
  type EditorCell,
} from './customCharacter';

function cellsWith(
  size: 14 | 28 | 56,
  paints: [number, number, string][],
): EditorCell[] {
  const cells = emptyCells(size);
  for (const [x, y, color] of paints) cells[y * size + x] = color;
  return cells;
}

describe('validateCharacterName', () => {
  it('1~20자만 받고 꺾쇠·제어문자를 막는다', () => {
    expect(validateCharacterName('  몽실이 ')).toEqual({ ok: true, name: '몽실이' });
    expect(validateCharacterName('').ok).toBe(false);
    expect(validateCharacterName('가'.repeat(21)).ok).toBe(false);
    expect(validateCharacterName('<b>').ok).toBe(false);
  });
});

describe('encodeCharacter / cellsFromCharacter', () => {
  it('쓰는 색만 팔레트에 모아 인덱스 문자열로 인코딩하고 되돌린다', () => {
    const cells = cellsWith(14, [
      [0, 0, '#FF0000'],
      [1, 0, '#00FF00'],
      [2, 0, '#FF0000'],
    ]);
    const encoded = encodeCharacter('테스트', 14, cells);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    expect(encoded.data.palette).toEqual(['#FF0000', '#00FF00']);
    expect(encoded.data.pixels.slice(0, 4)).toBe('010.');
    expect(encoded.data.pixels).toHaveLength(14 * 14);
    expect(cellsFromCharacter(encoded.data)).toEqual(cells);
  });

  it('빈 그림과 36색 초과를 막는다', () => {
    expect(encodeCharacter('빈것', 14, emptyCells(14)).ok).toBe(false);
    const many = emptyCells(14);
    for (let i = 0; i < 37; i += 1) {
      many[i] = `#${i.toString(16).padStart(6, '0').toUpperCase()}`;
    }
    const result = encodeCharacter('많은색', 14, many);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('36');
  });

  it('36색이면 마지막 인덱스 z까지 쓴다', () => {
    const cells = emptyCells(14);
    for (let i = 0; i < 36; i += 1) {
      cells[i] = `#${(i + 1).toString(16).padStart(6, '0').toUpperCase()}`;
    }
    const encoded = encodeCharacter('꽉찬색', 14, cells);
    expect(encoded.ok).toBe(true);
    if (encoded.ok) expect(encoded.data.pixels[35]).toBe('z');
  });
});

describe('normalizeCustomCharacterData', () => {
  const good = {
    name: '몽실이',
    size: 14,
    palette: ['#ff0000'],
    pixels: '0' + '.'.repeat(14 * 14 - 1),
  };
  it('정상 본문은 팔레트를 대문자로 정규화한다', () => {
    expect(normalizeCustomCharacterData(good)?.palette).toEqual(['#FF0000']);
  });
  it('크기·길이·인덱스 범위·빈 그림을 거른다', () => {
    expect(normalizeCustomCharacterData({ ...good, size: 15 })).toBeNull();
    expect(normalizeCustomCharacterData({ ...good, pixels: '0' })).toBeNull();
    expect(
      normalizeCustomCharacterData({ ...good, pixels: '1' + '.'.repeat(195) }),
    ).toBeNull();
    expect(
      normalizeCustomCharacterData({ ...good, pixels: '.'.repeat(196) }),
    ).toBeNull();
    expect(normalizeCustomCharacterData(null)).toBeNull();
    expect(normalizeCustomCharacterData('x')).toBeNull();
  });
  it('적용 캐릭터는 source/id까지 검증한다', () => {
    expect(
      normalizeAppliedCustomCharacter({ ...good, source: 'mine', id: 'abc-123' })?.source,
    ).toBe('mine');
    expect(
      normalizeAppliedCustomCharacter({ ...good, source: 'other', id: 'abc' }),
    ).toBeNull();
    expect(normalizeAppliedCustomCharacter(good)).toBeNull();
  });
});

describe('resampleCells', () => {
  it('14→28은 한 도트가 2×2로 커지고 28→14로 돌아온다', () => {
    const cells = cellsWith(14, [[3, 2, '#FF0000']]);
    const big = resampleCells(cells, 14, 28);
    expect(coloredCount(big)).toBe(4);
    expect(big[4 * 28 + 6]).toBe('#FF0000');
    expect(big[5 * 28 + 7]).toBe('#FF0000');
    expect(resampleCells(big, 28, 14)).toEqual(cells);
  });
  it('56→14 축소에서도 모양의 대표 도트가 남는다', () => {
    const cells = emptyCells(56);
    for (let y = 0; y < 56; y += 1) {
      for (let x = 0; x < 28; x += 1) cells[y * 56 + x] = '#00FF00';
    }
    const small = resampleCells(cells, 56, 14);
    expect(coloredCount(small)).toBe(7 * 14);
  });
});

describe('floodFill / lineCells / flip / replaceColor', () => {
  it('이어진 같은 색 영역만 채운다', () => {
    const cells = emptyCells(14);
    // 세로 벽으로 좌우를 가른다
    for (let y = 0; y < 14; y += 1) cells[y * 14 + 7] = '#000000';
    const filled = floodFill(cells, 14, 0, 0, '#FF0000');
    expect(filled[0]).toBe('#FF0000');
    expect(filled[13]).toBeNull();
    expect(coloredCount(filled)).toBe(7 * 14 + 14);
    // 같은 색으로 다시 채우면 그대로
    expect(floodFill(filled, 14, 0, 0, '#FF0000')).toEqual(filled);
  });
  it('드래그 사이를 직선으로 메운다', () => {
    expect(lineCells(0, 0, 3, 0)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
    const diag = lineCells(0, 0, 3, 3);
    expect(diag).toHaveLength(4);
    expect(diag[3]).toEqual([3, 3]);
  });
  it('좌우 뒤집기와 색 교체를 한다', () => {
    const cells = cellsWith(14, [[0, 0, '#FF0000'], [13, 0, '#00FF00']]);
    const flipped = flipCellsHorizontal(cells, 14);
    expect(flipped[0]).toBe('#00FF00');
    expect(flipped[13]).toBe('#FF0000');
    expect(replaceColor(cells, '#FF0000', '#0000FF')[0]).toBe('#0000FF');
    expect(usedColors(cells)).toEqual(['#FF0000', '#00FF00']);
  });
});

describe('desaturateHex', () => {
  it('채도만 낮추고 회색은 그대로다', () => {
    expect(desaturateHex('#808080')).toBe('#808080');
    const faded = desaturateHex('#FF0000');
    expect(faded).not.toBe('#FF0000');
    expect(desaturateHex('nope')).toBe('nope');
  });
});
