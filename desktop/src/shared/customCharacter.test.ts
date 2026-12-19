import { describe, expect, it } from 'vitest';
import {
  addPaletteColor,
  blankPixelCharacter,
  compactPalette,
  fillPixels,
  normalizeAppliedCustomCharacter,
  normalizePixelCharacter,
  paintPixel,
  pixelRuns,
  resizePixels,
  sharedStatusLabel,
} from './customCharacter';

describe('normalizePixelCharacter', () => {
  it('서버 계약 모양만 통과시키고 색을 대문자로 정규화한다', () => {
    const ok = normalizePixelCharacter({
      name: ' 떡 ',
      size: 14,
      palette: ['#fab9be'],
      pixels: '0' + '.'.repeat(14 * 14 - 1),
    });
    expect(ok).toEqual({
      name: '떡',
      size: 14,
      palette: ['#FAB9BE'],
      pixels: '0' + '.'.repeat(195),
    });
  });

  it('크기·길이·팔레트 범위·빈 그림을 거른다', () => {
    const base = { name: 'x', size: 14, palette: ['#000000'], pixels: '0'.repeat(196) };
    expect(normalizePixelCharacter({ ...base, size: 15 })).toBeNull();
    expect(normalizePixelCharacter({ ...base, pixels: '0'.repeat(195) })).toBeNull();
    expect(normalizePixelCharacter({ ...base, pixels: '1'.repeat(196) })).toBeNull();
    expect(normalizePixelCharacter({ ...base, pixels: '.'.repeat(196) })).toBeNull();
    expect(
      normalizePixelCharacter({ ...base, palette: Array(37).fill('#000000') }),
    ).toBeNull();
    expect(normalizePixelCharacter({ ...base, name: '가'.repeat(21) })).toBeNull();
  });

  it('적용 캐릭터는 source shared/mine만 받는다', () => {
    const body = { name: 'x', size: 14, palette: ['#000000'], pixels: '0'.repeat(196) };
    expect(normalizeAppliedCustomCharacter({ ...body, source: 'mine', id: 'a1' })?.source).toBe('mine');
    expect(normalizeAppliedCustomCharacter({ ...body, source: 'custom', id: 'a1' })).toBeNull();
    expect(normalizeAppliedCustomCharacter({ ...body, source: 'shared', id: '' })).toBeNull();
  });
});

describe('도트 편집 연산', () => {
  it('찍기·지우기·범위 밖 무시', () => {
    const blank = blankPixelCharacter(14);
    const painted = paintPixel(blank.pixels, 14, 2, 3, 4);
    expect(painted[3 * 14 + 2]).toBe('4');
    expect(paintPixel(painted, 14, 2, 3, null)).toBe(blank.pixels);
    expect(paintPixel(blank.pixels, 14, 14, 0, 0)).toBe(blank.pixels);
    expect(paintPixel(blank.pixels, 14, 0, 0, 36)).toBe(blank.pixels);
  });

  it('채우기는 이어진 영역만 바꾼다', () => {
    // 14칸 중 첫 행만 0, 나머지는 투명 → 첫 행 채우면 첫 행만 바뀐다
    const pixels = '0'.repeat(14) + '.'.repeat(14 * 13);
    const filled = fillPixels(pixels, 14, 0, 0, 1);
    expect(filled.slice(0, 14)).toBe('1'.repeat(14));
    expect(filled.slice(14)).toBe('.'.repeat(14 * 13));
  });

  it('크기 변경은 nearest로 늘리고 줄인다', () => {
    const small = '0' + '.'.repeat(195);
    const big = resizePixels(small, 14, 28);
    expect(big.length).toBe(28 * 28);
    expect(big.slice(0, 2)).toBe('00');
    expect(big.slice(28, 30)).toBe('00');
    expect(resizePixels(big, 28, 14)).toBe(small);
    expect(resizePixels(small, 14, 14)).toBe(small);
  });

  it('compactPalette는 안 쓰는 색을 걷어내고 인덱스를 다시 매긴다', () => {
    const character = {
      name: 'x',
      size: 14 as const,
      palette: ['#111111', '#222222', '#333333'],
      pixels: '2' + '0'.repeat(195),
    };
    const compact = compactPalette(character);
    expect(compact.palette).toEqual(['#333333', '#111111']);
    expect(compact.pixels[0]).toBe('0');
    expect(compact.pixels[1]).toBe('1');
  });

  it('팔레트 추가는 중복·36색 상한을 지킨다', () => {
    expect(addPaletteColor(['#111111'], '#111111')).toEqual({ palette: ['#111111'], index: 0 });
    expect(addPaletteColor(['#111111'], '#222222')).toEqual({
      palette: ['#111111', '#222222'],
      index: 1,
    });
    expect(addPaletteColor(Array(36).fill('#111111'), '#222222')).toBeNull();
    expect(addPaletteColor([], 'red')).toBeNull();
  });

  it('pixelRuns는 투명을 건너뛰고 같은 색을 묶는다', () => {
    const runs = pixelRuns({
      name: 'x',
      size: 14,
      palette: ['#111111'],
      pixels: '..000.' + '.'.repeat(196 - 6),
    });
    expect(runs).toEqual([{ x: 2, y: 0, w: 3, color: '#111111' }]);
  });

  it('심사 상태 라벨', () => {
    expect(sharedStatusLabel('pending_review')).toBe('심사 대기 중');
    expect(sharedStatusLabel('visible')).toContain('공개');
    expect(sharedStatusLabel(undefined)).toBe('상태 확인 중');
  });
});
