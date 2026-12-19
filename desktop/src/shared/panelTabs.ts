// 패널 탭은 웹/Android 하단 탭과 같은 홈/그룹/기록/프로필로 고정한다.
// 감연 캠페인 온/오프와 무관하게 순서가 같아야 기기 간 이동이 헷갈리지
// 않고, 기본 탭은 언제나 홈이다.
//
// 프로필 탭 안쪽은 Sidey 구조의 설정이다(SIDEY_IA.md). 카테고리 순서와
// 이름은 데스크톱·모바일·Android가 동일하고, 데스크톱은 왼쪽 아이콘+라벨
// 사이드바로 보여준다. 없는 기능(선물/상점/의자/오브젝트/배경)은 카테고리에도
// 행에도 만들지 않는다.
import type { QuitMode } from './quit';

export type PanelTab = 'home' | 'groups' | 'records' | 'profile';

export type SettingsCategory =
  | 'profile'
  | 'groups'
  | 'records'
  | 'general'
  | 'display'
  | 'layout'
  | 'sound'
  | 'shortcuts'
  | 'account'
  | 'info';

/**
 * UI 아이콘 이름. 이모지가 아니라 renderer/LineIcon의 선 아이콘 이름이다.
 * shared는 renderer를 import하지 않으므로 이름만 여기서 고정하고,
 * LineIconName이 이 이름들을 모두 포함하는지 타입으로 맞춘다.
 */
export type PanelIconName =
  | 'home' | 'users' | 'list' | 'user' | 'note' | 'settings'
  | 'monitor' | 'layout' | 'volume' | 'keyboard' | 'key' | 'info';

export interface TabDef<T extends string> {
  id: T;
  label: string;
  icon: PanelIconName;
}

export interface SettingsCategoryDef extends TabDef<SettingsCategory> {
  /** 카테고리 큰 제목 아래 한 줄 설명 */
  description: string;
}

const PANEL_TABS: TabDef<PanelTab>[] = [
  { id: 'home', label: '홈', icon: 'home' },
  { id: 'groups', label: '그룹', icon: 'users' },
  { id: 'records', label: '기록', icon: 'list' },
  { id: 'profile', label: '프로필', icon: 'user' },
];

const SETTINGS_CATEGORIES: SettingsCategoryDef[] = [
  { id: 'profile', label: '내 프로필', icon: 'user', description: '닉네임·상태·활동과 캐릭터 꾸미기를 정해요.' },
  { id: 'groups', label: '그룹', icon: 'users', description: '그룹을 만들고, 그룹코드로 참여하고, 표시를 정해요.' },
  { id: 'records', label: '기록', icon: 'note', description: '대화 기록을 확인해요. 감연 캠페인을 켜면 오늘 기록과 페이스도 보여요.' },
  { id: 'general', label: '일반', icon: 'settings', description: '테마와 조용히·가림 모드, 자동 실행을 정해요.' },
  { id: 'display', label: '표시', icon: 'monitor', description: '이름표·캐릭터·말풍선이 보이는 방식을 정해요.' },
  { id: 'layout', label: '화면 배치', icon: 'layout', description: '캐릭터가 앉을 가장자리와 모니터를 골라요.' },
  { id: 'sound', label: '소리', icon: 'volume', description: '말풍선·던지기 소리와 볼륨을 정해요.' },
  { id: 'shortcuts', label: '바로 가기 키', icon: 'keyboard', description: '실제로 등록된 단축키와 제스처예요.' },
  { id: 'account', label: '계정', icon: 'key', description: '로그인과 내 데이터, 계정 삭제를 관리해요.' },
  { id: 'info', label: '정보', icon: 'info', description: '버전과 연결 상태, 정책을 확인해요.' },
];

/** 패널(도크 포함) 탭 순서. 모드와 무관하게 홈/그룹/기록/프로필이다. */
export function panelTabsForMode(_mode: QuitMode): TabDef<PanelTab>[] {
  return PANEL_TABS;
}

/** 패널을 열 때 기본으로 뜨는 탭. */
export function defaultPanelTab(_mode: QuitMode): PanelTab {
  return 'home';
}

/** ?tab= 값 해석. 개편 전 이름(today/friends/settings)도 새 탭으로 잇는다. */
export function panelTabFromParam(param: string | null, mode: QuitMode): PanelTab {
  switch (param) {
    case 'home':
    case 'today':
      return 'home';
    case 'groups':
    case 'friends':
      return 'groups';
    case 'records':
      return 'records';
    case 'profile':
    case 'settings':
      return 'profile';
    default:
      return defaultPanelTab(mode);
  }
}

/** 설정 카테고리 순서(SIDEY_IA.md 공통 순서). 모드와 무관하게 같다. */
export function settingsCategories(): SettingsCategoryDef[] {
  return SETTINGS_CATEGORIES;
}

/** 설정을 열 때 기본으로 뜨는 카테고리. 내 프로필이 먼저다. */
export function defaultSettingsCategory(): SettingsCategory {
  return 'profile';
}

/** ?settings= 값 해석. 개편 전 안쪽 탭 이름도 새 카테고리로 잇는다. */
export function settingsCategoryFromParam(param: string | null): SettingsCategory {
  switch (param) {
    case 'character':
      return 'profile';
    case 'group':
      return 'groups';
    case 'record':
      return 'records';
    default:
      return SETTINGS_CATEGORIES.some((c) => c.id === param)
        ? (param as SettingsCategory)
        : defaultSettingsCategory();
  }
}
