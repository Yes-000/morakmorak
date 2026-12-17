import { describe, expect, it } from 'vitest';
import {
  activeGroup,
  defaultDesktopSettings,
  normalizeDesktopSettings,
  stageMemberIds,
} from './desktopSettings';

describe('데스크톱 설정 정규화', () => {
  it('깨진 값이면 기본값을 돌려준다', () => {
    expect(normalizeDesktopSettings(null)).toEqual(defaultDesktopSettings());
    expect(normalizeDesktopSettings('x')).toEqual(defaultDesktopSettings());
  });

  it('범위를 넘는 숫자와 모르는 열거값은 보정한다', () => {
    const s = normalizeDesktopSettings({
      charSize: 9,
      bubbleOpacity: 0.1,
      soundVolume: -1,
      characterKind: 'dragon',
      stageEdge: 'left',
      darkMode: 'yes',
    });
    expect(s.charSize).toBe(1.5);
    expect(s.bubbleOpacity).toBe(0.55);
    expect(s.soundVolume).toBe(0);
    expect(s.characterKind).toBe('cushion');
    expect(s.stageEdge).toBe('bottom');
    expect(s.darkMode).toBe(false);
  });

  it('구버전 배경 테마 값은 무시한다(무대는 항상 투명)', () => {
    const s = normalizeDesktopSettings({ bgTheme: 'meadow', stageOpacity: 0.8 });
    expect(s).not.toHaveProperty('bgTheme');
    expect(s).not.toHaveProperty('stageOpacity');
  });

  it('그룹은 최대 3개, 활성 그룹이 없으면 첫 그룹으로 맞춘다', () => {
    const s = normalizeDesktopSettings({
      groups: [
        { id: 'a', name: '하나', memberIds: ['x', 3, 'y'] },
        { id: 'b', name: '둘', memberIds: [] },
        { id: 'c', name: '셋', memberIds: [] },
        { id: 'd', name: '넷', memberIds: [] },
      ],
      activeGroupId: '없음',
    });
    expect(s.groups).toHaveLength(3);
    expect(s.groups[0].memberIds).toEqual(['x', 'y']);
    expect(activeGroup(s).id).toBe('a');
  });
});

describe('그룹별 무대 멤버', () => {
  it('활성 그룹 멤버만 무대에 앉는다', () => {
    const s = defaultDesktopSettings();
    s.activeGroupId = 'group-2';
    expect(stageMemberIds(s, ['seoyeon', 'jiho', 'minjun'], false)).toEqual(['jiho', 'minjun']);
  });

  it('등록 친구가 그룹에 없으면 등록 친구 전체를 보여준다', () => {
    const s = defaultDesktopSettings();
    expect(stageMemberIds(s, ['friend-1'], true)).toEqual(['friend-1']);
    // 데모만 있을 때 그룹이 비면 빈 무대 그대로 (사용자가 비운 선택 존중)
    s.groups[0].memberIds = [];
    expect(stageMemberIds(s, ['seoyeon'], false)).toEqual([]);
  });
});
