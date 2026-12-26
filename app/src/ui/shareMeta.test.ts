import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import downloadHtml from '../../public/download.html?raw';
import manifestText from '../../public/manifest.webmanifest?raw';
// CSS는 Vite가 테스트에서 빈 문자열로 처리해 파일로 직접 읽는다.
// @types/node가 없어 이 import만 타입 검사를 건너뛴다(런타임은 Node).
// @ts-expect-error node:fs 타입 없음
import { readFileSync } from 'node:fs';
// @ts-expect-error node:path 타입 없음
import path from 'node:path';
// @ts-expect-error node:url 타입 없음
import { fileURLToPath } from 'node:url';

const stylesCss: string = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'styles.css'),
  'utf-8',
);

// 공유 미리보기(OG)·manifest·접근성 CSS 회귀 방지.
// 카카오톡 등 크롤러는 상대 경로/SVG OG 이미지를 못 읽는 경우가 많다.

describe('공유 미리보기 OG 태그', () => {
  it('index와 다운로드 페이지가 절대 URL PNG를 쓴다', () => {
    for (const html of [indexHtml, downloadHtml]) {
      expect(html).toContain(
        'property="og:image" content="https://morakmorak.pages.dev/og-image.png"',
      );
      expect(html).toContain('property="og:image:width" content="1024"');
      expect(html).toContain('property="og:image:height" content="500"');
      expect(html).toContain('name="twitter:card" content="summary_large_image"');
      expect(html).not.toContain('og:image" content="/');
    }
  });
});

describe('manifest maskable 아이콘', () => {
  it('maskable 192/512 아이콘을 선언한다', () => {
    const manifest = JSON.parse(manifestText) as {
      id?: string;
      scope?: string;
      theme_color?: string;
      icons: { src: string; sizes: string; purpose: string }[];
    };
    expect(manifest.id).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.theme_color).toBe('#f7f3ee');
    const maskable = manifest.icons.filter((i) => i.purpose === 'maskable');
    expect(maskable.map((i) => `${i.src} ${i.sizes}`).sort()).toEqual([
      '/icon-maskable-192.png 192x192',
      '/icon-maskable-512.png 512x512',
    ]);
  });
});

describe('글자 크기 시스템 연동과 터치 영역', () => {
  it('font-size에 px를 박지 않는다(rem이라 기기 글자 설정을 따른다)', () => {
    expect(stylesCss).not.toMatch(/font-size:[^;]*\dpx/);
    expect(stylesCss).toContain('html { color-scheme: light; font-size: 100%; }');
  });

  it('스위치·색상 견본·슬라이더·체크박스 라벨이 44px 히트 영역을 갖는다', () => {
    expect(stylesCss).toContain('.switch::after');
    expect(stylesCss).toContain('.color-swatch::after');
    expect(stylesCss).toContain('.onboarding .color-swatch { width: 44px; height: 44px;');
    expect(stylesCss).toMatch(/\.slider \{\s*\n\s*height: 44px;/);
    expect(stylesCss).toContain("label:has(> input[type='checkbox']) { min-height: 44px; }");
  });
});
