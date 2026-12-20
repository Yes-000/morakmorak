// 도트 에디터·공유 스튜디오와 커스텀 렌더링 SSR 스모크 테스트.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { CustomCharacterStudio } from './CustomCharacterStudio';
import { Character, CustomPixelArt } from './Character';
import type { PixelCharacter } from '../shared/customCharacter';

const dot: PixelCharacter = {
  name: '떡',
  size: 14,
  palette: ['#FAB9BE', '#40322C'],
  pixels: '0'.repeat(14) + '01'.repeat(7) + '.'.repeat(14 * 12),
};

describe('도트 에디터 스튜디오', () => {
  it('찍기·색상·도트크기·확대축소와 공유 탭을 보여준다', () => {
    const html = renderToString(
      <CustomCharacterStudio
        applied={null}
        onAppliedChange={() => undefined}
        onNeedLogin={() => undefined}
      />,
    );
    for (const label of [
      '내 캐릭터', '공유', '랭킹', '즐겨찾기', '내 공유',
      '찍기', '지우개', '채우기', '14×14', '28×28', '56×56',
      '확대', '축소', '색 추가', '내 복사본으로 저장', '저장하고 적용',
      '공유 등록', '심사',
    ]) {
      expect(html.replace(/<!-- -->/g, ''), label).toContain(label);
    }
  });

  it('탭 순서는 내 캐릭터·공유·랭킹·즐겨찾기·내 공유다', () => {
    const html = renderToString(
      <CustomCharacterStudio
        applied={null}
        onAppliedChange={() => undefined}
        onNeedLogin={() => undefined}
      />,
    ).replace(/<!-- -->/g, '');
    const order = ['내 캐릭터', '공유', '랭킹', '즐겨찾기', '내 공유'].map((label) =>
      html.indexOf(`>${label}</button>`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('적용 중인 캐릭터와 해제 버튼을 보여준다', () => {
    const html = renderToString(
      <CustomCharacterStudio
        applied={{ ...dot, source: 'shared', id: 'char-1' }}
        onAppliedChange={() => undefined}
        onNeedLogin={() => undefined}
      />,
    );
    expect(html).toContain('떡');
    expect(html).toContain('적용 해제');
  });
});

describe('커스텀 렌더링', () => {
  it('도트 캐릭터는 팔레트 색 런으로 그려지고 투명은 비운다', () => {
    const html = renderToString(<CustomPixelArt character={dot} pixelSize={4} />);
    expect(html).toContain('#FAB9BE');
    expect(html).toContain('#40322C');
    expect(html).toContain('viewBox="0 0 14 14"');
  });

  it('Character에 custom이 있으면 프리셋 대신 도트를 그린다', () => {
    const html = renderToString(
      <Character
        name="나"
        bodyColor="#F3E5C8"
        kind="cushion"
        custom={dot}
        presence="online"
        bubble={null}
        mini
        onHoverChange={() => undefined}
        onClick={() => undefined}
      />,
    );
    expect(html).toContain('custom-pixel-art');
    expect(html).toContain('#FAB9BE');
  });
});
