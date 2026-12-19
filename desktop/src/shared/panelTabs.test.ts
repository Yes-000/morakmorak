import { describe, expect, it } from 'vitest';
import {
  defaultPanelTab,
  defaultSettingsCategory,
  panelTabFromParam,
  panelTabsForMode,
  settingsCategories,
  settingsCategoryFromParam,
} from './panelTabs';

describe('패널 탭 홈/그룹/캐릭터/기록/프로필 (웹·Android와 동일)', () => {
  it('모든 모드에서 순서와 이름이 같다', () => {
    for (const mode of ['reduce', 'quit', 'messenger'] as const) {
      expect(panelTabsForMode(mode).map((t) => t.id))
        .toEqual(['home', 'groups', 'characters', 'records', 'profile']);
      expect(panelTabsForMode(mode).map((t) => t.label))
        .toEqual(['홈', '그룹', '캐릭터', '기록', '프로필']);
    }
  });

  it('기본 탭은 홈이다(오늘 기록 요약이 홈에 있다)', () => {
    for (const mode of ['reduce', 'quit', 'messenger'] as const) {
      expect(defaultPanelTab(mode)).toBe('home');
    }
  });

  it('개편 전 ?tab= 이름은 새 탭으로 이어진다', () => {
    expect(panelTabFromParam('today', 'reduce')).toBe('home');
    expect(panelTabFromParam('friends', 'reduce')).toBe('groups');
    expect(panelTabFromParam('settings', 'reduce')).toBe('profile');
    expect(panelTabFromParam('characters', 'reduce')).toBe('characters');
    expect(panelTabFromParam('records', 'reduce')).toBe('records');
    expect(panelTabFromParam('profile', 'messenger')).toBe('profile');
    expect(panelTabFromParam(null, 'quit')).toBe('home');
    expect(panelTabFromParam('없는탭', 'quit')).toBe('home');
  });
});

describe('설정 카테고리 (웹 설정과 같은 순서·이름)', () => {
  it('순서와 이름이 웹 설정 카테고리와 같다(바로 가기 키만 데스크톱 전용)', () => {
    const categories = settingsCategories();
    expect(categories.map((c) => c.id)).toEqual([
      'profile', 'groups', 'records', 'general', 'display',
      'layout', 'sound', 'shortcuts', 'account', 'info',
    ]);
    expect(categories.map((c) => c.label)).toEqual([
      '내 프로필', '그룹', '기록', '일반', '표시',
      '화면 배치', '소리', '바로 가기 키', '계정', '정보',
    ]);
    // 없는 기능(선물/상점/의자/오브젝트/배경)은 카테고리로 만들지 않는다
    for (const c of categories) {
      // 아이콘은 이모지가 아니라 선 아이콘(LineIcon) 이름이다
      expect(c.icon).toMatch(/^[a-z-]+$/);
      expect(c.description.length).toBeGreaterThan(0);
    }
    for (const t of panelTabsForMode('reduce')) {
      expect(t.icon).toMatch(/^[a-z-]+$/);
    }
    expect(defaultSettingsCategory()).toBe('profile');
  });

  it('?settings= 값과 개편 전 이름을 새 카테고리로 잇는다', () => {
    expect(settingsCategoryFromParam('groups')).toBe('groups');
    // 표시/화면 배치/소리/바로 가기 키/정보는 웹과 같은 카테고리다
    expect(settingsCategoryFromParam('display')).toBe('display');
    expect(settingsCategoryFromParam('layout')).toBe('layout');
    expect(settingsCategoryFromParam('sound')).toBe('sound');
    expect(settingsCategoryFromParam('shortcuts')).toBe('shortcuts');
    expect(settingsCategoryFromParam('info')).toBe('info');
    expect(settingsCategoryFromParam('character')).toBe('profile');
    expect(settingsCategoryFromParam('group')).toBe('groups');
    expect(settingsCategoryFromParam('record')).toBe('records');
    expect(settingsCategoryFromParam(null)).toBe('profile');
    expect(settingsCategoryFromParam('없는카테고리')).toBe('profile');
  });
});
