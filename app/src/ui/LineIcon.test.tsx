// 선 아이콘 통일 회귀 방지: 모든 아이콘이 채움 없는 얇은 선(currentColor,
// strokeWidth 1.7)으로만 그려지고, 설정 레일·탭바가 쓰는 이름이 존재한다.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LINE_ICON_NAMES, LineIcon } from './LineIcon';

describe('LineIcon', () => {
  it('설정 레일·탭바·채팅 크롬 아이콘 이름이 전부 있다', () => {
    for (const name of [
      'user', 'users', 'note', 'gear', 'monitor', 'compass', 'volume',
      'key', 'info', 'home', 'list', 'paperclip', 'smile', 'history',
      'arrowUp', 'chevronRight', 'more', 'pin', 'camera',
      'download', 'copy', 'share',
    ] as const) {
      expect(LINE_ICON_NAMES).toContain(name);
    }
    expect(new Set(LINE_ICON_NAMES).size).toBe(LINE_ICON_NAMES.length);
  });

  it('모든 아이콘이 fill none + currentColor + strokeWidth 1.7 선으로 그려진다', () => {
    for (const name of LINE_ICON_NAMES) {
      const html = renderToStaticMarkup(<LineIcon name={name} />);
      expect(html).toContain('fill="none"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toContain('stroke-width="1.7"');
      // 채워진 색 아이콘으로 되돌아가지 않는다(점 표현도 선으로만).
      expect(html).not.toMatch(/fill="(?!none")[^"]+"/);
      expect(html).toContain('aria-hidden="true"');
    }
  });

  it('size를 바꾸면 width/height만 바뀐다', () => {
    const html = renderToStaticMarkup(<LineIcon name="home" size={22} />);
    expect(html).toContain('width="22"');
    expect(html).toContain('height="22"');
  });
});
