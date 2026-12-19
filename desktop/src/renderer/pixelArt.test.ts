import { describe, expect, it } from 'vitest';
import { PIXEL_PALETTE, buildSprite, shadeColor } from './pixelArt';
import type { CharacterKind } from '../shared/desktopSettings';

const KINDS: CharacterKind[] = [
  'cushion', 'tteok', 'cloud', 'sprout', 'bun', 'pudding', 'potato', 'chestnut',
];

function cellColor(kind: CharacterKind, x: number, y: number, bodyColor = '#F3E5C8') {
  const sprite = buildSprite(kind, { bodyColor });
  const run = sprite.runs.find((r) => r.y === y && x >= r.x && x < r.x + r.w);
  return run?.color;
}

describe('픽셀 스프라이트', () => {
  it('열여섯 종류 모두 28칸 너비이고 새싹·밤만 27행이다', () => {
    for (const kind of KINDS) {
      const sprite = buildSprite(kind, { bodyColor: '#F3E5C8' });
      expect(sprite.width).toBe(28);
      expect(sprite.height).toBe(kind === 'sprout' || kind === 'chestnut' ? 27 : 26);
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

  it('새 4종(찐빵/푸딩/감자/밤) 팔레트와 몸통 교체', () => {
    expect(PIXEL_PALETTE).toMatchObject({
      C: '#d99a4e', c: '#b5762f', T: '#e3b77e', t: '#c08a4e', y: '#eab54f',
    });
    // 찐빵 W/w, 푸딩 Y/y, 감자·밤 T/t가 몸통 주색/그림자색으로 교체된다
    for (const kind of ['bun', 'pudding', 'potato', 'chestnut'] as const) {
      expect(cellColor(kind, 14, 12, '#9fd8c9')).toBe('#9fd8c9');
    }
    expect(cellColor('bun', 5, 19, '#9fd8c9')).toBe(shadeColor('#9fd8c9', -0.16));
    expect(cellColor('pudding', 6, 19, '#fcd878')).toBe(shadeColor('#fcd878', -0.16));
    expect(cellColor('potato', 10, 8, '#d9b48f')).toBe(shadeColor('#d9b48f', -0.16)); // 감자 반점
    expect(cellColor('chestnut', 5, 21, '#d9b48f')).toBe(shadeColor('#d9b48f', -0.16));
    // 푸딩 캐러멜(C)과 밤 꼭지 음영(c)은 몸통 색과 무관하게 유지된다
    expect(cellColor('pudding', 9, 6, '#9fd8c9')).toBe('#d99a4e');
    expect(cellColor('chestnut', 13, 7, '#9fd8c9')).toBe('#b5762f');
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

  it('steam을 끄면 김 파트가 없다(페이스메이커 구분)', () => {
    const sprite = buildSprite('cushion', { bodyColor: '#F3E5C8', steam: false });
    expect(sprite.runs.filter((r) => r.part === 'steam')).toHaveLength(0);
    expect(sprite.runs.length).toBeGreaterThan(40);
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
