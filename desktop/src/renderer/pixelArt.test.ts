import { describe, expect, it } from 'vitest';
import { buildSprite, shadeColor } from './pixelArt';
import type { CharacterKind } from '../shared/desktopSettings';

const KINDS: CharacterKind[] = ['cushion', 'tteok', 'cloud', 'sprout'];

function cellColor(kind: CharacterKind, x: number, y: number, bodyColor = '#F3E5C8') {
  const sprite = buildSprite(kind, { bodyColor });
  const run = sprite.runs.find((r) => r.y === y && x >= r.x && x < r.x + r.w);
  return run?.color;
}

describe('픽셀 스프라이트', () => {
  it('네 종류 모두 28칸 너비이고 새싹만 잎 때문에 27행이다', () => {
    for (const kind of KINDS) {
      const sprite = buildSprite(kind, { bodyColor: '#F3E5C8' });
      expect(sprite.width).toBe(28);
      expect(sprite.height).toBe(kind === 'sprout' ? 27 : 26);
      expect(sprite.runs.length).toBeGreaterThan(40);
    }
  });

  it('몸통 내부 빈칸은 얼굴색으로 채우고 바깥은 투명하게 둔다', () => {
    // 방석 입 주변 내부 빈칸(11,15)은 얼굴색 W, 바깥 모서리는 런이 없다
    expect(cellColor('cushion', 11, 15)).toBe('#fffdf8');
    expect(cellColor('cushion', 0, 0)).toBeUndefined();
    expect(cellColor('cloud', 9, 17)).toBe('#F3E5C8'); // 구름 얼굴색은 몸통 주색이라 교체값을 따른다
  });

  it('bodyColor가 몸통 주색과 그림자색을 교체한다', () => {
    expect(cellColor('cloud', 14, 10, '#BFD3DD')).toBe('#BFD3DD');
    expect(cellColor('cloud', 18, 19, '#BFD3DD')).toBe(shadeColor('#BFD3DD', -0.16));
    // 새싹 잎은 몸통 색과 무관하게 초록 유지
    expect(cellColor('sprout', 5, 5, '#F3E5C8')).toBe('#96d09b');
    expect(cellColor('sprout', 14, 14, '#F3E5C8')).toBe('#F3E5C8');
  });

  it('김은 별도 파트로 분리된다', () => {
    const sprite = buildSprite('cushion', { bodyColor: '#F3E5C8' });
    const steam = sprite.runs.filter((r) => r.part === 'steam');
    expect(steam).toHaveLength(3);
    expect(steam.every((r) => r.color === '#bec4cd')).toBe(true);
  });

  it('졸기는 눈 아랫줄만, 잠자기는 가로줄만 남는다', () => {
    const eyeCells = (eyes: 'open' | 'doze' | 'sleep') =>
      buildSprite('tteok', { bodyColor: '#EBC7A8', eyes }).runs
        .filter((r) => r.color === '#342824')
        .reduce((n, r) => n + r.w, 0);
    expect(eyeCells('open')).toBe(12); // 2칸 x 3행 x 2눈
    expect(eyeCells('doze')).toBe(4); // 2칸 x 1행 x 2눈
    expect(eyeCells('sleep')).toBe(8); // 4칸 가로줄 x 2눈
  });

  it('걷기 프레임은 발을 번갈아 한 칸 들어 올린다', () => {
    const footTopY = (frame: 0 | 1) => {
      const sprite = buildSprite('cushion', { bodyColor: '#F3E5C8', walkFrame: frame });
      const left = sprite.runs.filter((r) => r.y >= 21 && r.x < 14);
      const right = sprite.runs.filter((r) => r.y >= 21 && r.x >= 14);
      return {
        left: Math.min(...left.map((r) => r.y)),
        right: Math.min(...right.map((r) => r.y)),
      };
    };
    expect(footTopY(0)).toEqual({ left: 21, right: 22 });
    expect(footTopY(1)).toEqual({ left: 22, right: 21 });
  });
});
