import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// 글자 크기 시스템 연동(rem)과 터치/클릭 영역 44px 회귀 방지.
const desktopRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const css = readFileSync(
  path.join(desktopRoot, 'src/renderer/styles.css'),
  'utf-8',
);

describe('데스크톱 접근성 CSS', () => {
  it('font-size에 px를 박지 않는다(rem이라 시스템 글자 설정을 따른다)', () => {
    expect(css).not.toMatch(/font-size:[^;]*\dpx/);
    expect(css).toContain('html { font-size: 100%; }');
  });

  it('스위치·체크박스 라벨·슬라이더·선택 상자가 44px 히트 영역을 갖는다', () => {
    expect(css).toContain('input.switch::before');
    expect(css).toContain("label:has(> input[type='checkbox'])");
    expect(css).toContain("input[type='range'] { min-height: 44px; }");
    expect(css).toContain('select { min-height: 44px; }');
  });
});
