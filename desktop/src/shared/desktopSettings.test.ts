import { describe, expect, it } from 'vitest';
import {
  CHARACTER_COLORS,
  CHARACTER_KINDS,
  activeGroup,
  defaultDesktopSettings,
  normalizeDesktopSettings,
  resolveTheme,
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
      stageEdge: 'diagonal',
      darkMode: 'yes',
    });
    expect(s.charSize).toBe(1.6); // 모바일과 같은 60~160%
    expect(s.bubbleOpacity).toBe(0.55);
    expect(s.soundVolume).toBe(0);
    expect(s.characterKind).toBe('cushion');
    expect(s.stageEdge).toBe('bottom');
    expect(s.darkMode).toBe(false);
  });

  it('캐릭터 종류 16종과 새 색상 4종을 제공하고 저장값을 유지한다', () => {
    expect(CHARACTER_KINDS.map((k) => k.id)).toEqual([
      'cushion', 'tteok', 'cloud', 'sprout', 'bun', 'pudding', 'potato', 'chestnut', 'fishbread', 'hotteok', 'yakgwa', 'macaron', 'donut', 'cupcake', 'jelly', 'cottoncandy',
    ]);
    expect(CHARACTER_KINDS.map((k) => k.label)).toEqual([
      '방석', '떡', '구름', '새싹', '찐빵', '푸딩', '감자', '밤', '붕어빵', '호떡', '약과', '마카롱', '도넛', '컵케이크', '젤리', '솜사탕',
    ]);
    for (const c of ['#fcd878', '#9fd8c9', '#f6a08c', '#d9b48f']) {
      expect(CHARACTER_COLORS).toContain(c);
    }
    for (const kind of ['bun', 'pudding', 'potato', 'chestnut']) {
      expect(normalizeDesktopSettings({ characterKind: kind }).characterKind).toBe(kind);
    }
    // 알 수 없는 종류는 방석으로 폴백한다(기존 저장값 호환)
    expect(normalizeDesktopSettings({ characterKind: 'dragon' }).characterKind).toBe('cushion');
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
    // 주민만 있을 때 그룹이 비면 빈 무대 그대로 (사용자가 비운 선택 존중)
    s.groups[0].memberIds = [];
    expect(stageMemberIds(s, ['seoyeon'], false)).toEqual([]);
  });
});

describe('상태 자동/수동 설정', () => {
  it('기본값은 자동이다', () => {
    expect(defaultDesktopSettings().presenceMode).toBe('auto');
    expect(normalizeDesktopSettings(null).presenceMode).toBe('auto');
  });

  it('presenceMode가 없는 구버전 설정은 자동이 되고 기존 수동 값은 보존한다', () => {
    const s = normalizeDesktopSettings({ manualPresence: 'offline' });
    expect(s.presenceMode).toBe('auto');
    expect(s.manualPresence).toBe('offline');
  });

  it('수동으로 바꿔 둔 설정은 그대로 유지한다', () => {
    const s = normalizeDesktopSettings({ presenceMode: 'manual', manualPresence: 'away' });
    expect(s.presenceMode).toBe('manual');
    expect(s.manualPresence).toBe('away');
  });

  it('모르는 presenceMode 값은 자동으로 보정한다', () => {
    expect(normalizeDesktopSettings({ presenceMode: 'sometimes' }).presenceMode).toBe('auto');
  });
});

describe('캐릭터 크기 범위', () => {
  it('모바일과 같은 60~160% 범위로 보정한다', () => {
    expect(normalizeDesktopSettings({ charSize: 1.5 }).charSize).toBe(1.5);
    expect(normalizeDesktopSettings({ charSize: 2 }).charSize).toBe(1.6);
    expect(normalizeDesktopSettings({ charSize: 0.5 }).charSize).toBe(0.6);
  });
});

describe('가림 모드', () => {
  it('기본값은 꺼짐이고 저장된 값은 유지한다', () => {
    expect(defaultDesktopSettings().conceal).toBe(false);
    expect(normalizeDesktopSettings({ conceal: true }).conceal).toBe(true);
    expect(normalizeDesktopSettings({ conceal: 'yes' }).conceal).toBe(false);
  });
});

describe('테마(밝게/어둡게/시스템)와 머리 위 김', () => {
  it('새 설치 기본값은 밝게, 김 표시 켜짐이다', () => {
    const d = defaultDesktopSettings();
    expect(d.themeMode).toBe('light');
    expect(d.darkMode).toBe(false);
    expect(d.showSteam).toBe(true);
  });

  it('밝게/어둡게/시스템 선택을 모바일과 같이 유지한다', () => {
    expect(normalizeDesktopSettings({ themeMode: 'dark' }).themeMode).toBe('dark');
    expect(normalizeDesktopSettings({ themeMode: 'dark' }).darkMode).toBe(true);
    expect(normalizeDesktopSettings({ themeMode: 'light' }).themeMode).toBe('light');
    expect(normalizeDesktopSettings({ themeMode: 'system', darkMode: true }).themeMode)
      .toBe('system');
    expect(normalizeDesktopSettings({ themeMode: 'neon' }).themeMode).toBe('light');
  });

  it('구버전 darkMode 선택을 themeMode로 이어받는다', () => {
    expect(normalizeDesktopSettings({ darkMode: true }).themeMode).toBe('dark');
    expect(normalizeDesktopSettings({ darkMode: false }).themeMode).toBe('light');
  });

  it('resolveTheme는 선택값을 그대로 적용한다', () => {
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('좌·우 가장자리 배치를 저장값 그대로 유지한다', () => {
    expect(normalizeDesktopSettings({ stageEdge: 'left' }).stageEdge).toBe('left');
    expect(normalizeDesktopSettings({ stageEdge: 'right' }).stageEdge).toBe('right');
    expect(normalizeDesktopSettings({ stageEdge: 'diagonal' }).stageEdge).toBe('bottom');
  });

  it('던지기 소리는 기본 켜짐이고 끈 저장값을 유지한다', () => {
    expect(normalizeDesktopSettings({}).throwSound).toBe(true);
    expect(normalizeDesktopSettings({ throwSound: false }).throwSound).toBe(false);
    expect(normalizeDesktopSettings({ throwSound: 'no' }).throwSound).toBe(true);
  });

  it('showSteam 저장값을 유지하고 깨진 값은 켜짐으로 보정한다', () => {
    expect(normalizeDesktopSettings({ showSteam: false }).showSteam).toBe(false);
    expect(normalizeDesktopSettings({ showSteam: 'no' }).showSteam).toBe(true);
  });
});
