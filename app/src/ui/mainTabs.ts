// 하단 탭바·홈 카드·프로필 요약의 순수 판정.
// 탭은 홈/그룹/캐릭터/기록/프로필 5개. 캐릭터는 도트 에디터·공유판·
// 내 캐릭터 화면, 기록은 설정의 record 카테고리, 설정 본체는 프로필
// 안에서 들어간다. 가림 모드에서는 개수 숫자를 어디에도 내지 않는다.
import type { Presence } from './prefs';
import type { SettingsTab } from './mainFeel';

export type MainTab = 'home' | 'group' | 'characters' | 'record' | 'profile';
export type MainScreen = 'home' | 'friends' | 'characters' | 'settings' | 'profile';

export const MAIN_TABS: { id: MainTab; label: string }[] = [
  { id: 'home', label: '홈' },
  { id: 'group', label: '그룹' },
  { id: 'characters', label: '캐릭터' },
  { id: 'record', label: '기록' },
  { id: 'profile', label: '프로필' },
];

/** 지금 화면이 하단 탭바에서 어느 탭으로 읽혀야 하는지. */
export function activeMainTab(
  screen: MainScreen,
  settingsTab?: SettingsTab,
): MainTab {
  switch (screen) {
    case 'home':
      return 'home';
    case 'friends':
      return 'group';
    case 'characters':
      return 'characters';
    case 'profile':
      return 'profile';
    case 'settings':
      // 설정 카테고리와 같은 이름의 하단 탭은 그 탭으로 읽는다
      // (그룹/기록/내 프로필). 나머지 설정은 프로필에서 들어온 것으로 읽는다.
      if (settingsTab === 'record') return 'record';
      if (settingsTab === 'group') return 'group';
      return 'profile';
  }
}

/** ms epoch → "14:20" (로컬). */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export interface TodaySummary {
  /** 큰 글씨 한 줄. 가림 모드에서는 숫자가 들어가지 않는다. */
  headline: string;
  /** 보조 한 줄. 없으면 null. */
  detail: string | null;
}

/**
 * 오늘 기록 요약(홈 칩·프로필 카드 공용).
 * - 감연 캠페인 꺼짐(기본 메신저): 개수 층 자체가 없어 대화 기록으로 읽는다.
 * - 가림 모드: 개수·마지막 시각 숫자를 숨긴다.
 * - 미기록(null)과 기록된 0은 구분한다.
 */
export function todaySummary(input: {
  quitCampaign: boolean;
  hide: boolean;
  count: number | null;
  lastAt: number | null;
}): TodaySummary {
  if (!input.quitCampaign) {
    return { headline: '친구와 채팅해요', detail: '대화 기록 보기' };
  }
  if (input.hide) {
    return { headline: '가림 중', detail: '개수는 숨겨져 있어요' };
  }
  if (input.count === null) {
    return { headline: '아직 기록 없음', detail: '피웠을 때 +1' };
  }
  return {
    headline: `오늘 ${input.count}개비`,
    detail: input.lastAt ? `마지막 ${formatClock(input.lastAt)}` : null,
  };
}

/** 표시 그룹 멤버 중 활동중 인원 라벨. 멤버가 없으면 null. */
export function onlineLabel(members: readonly { presence: Presence }[]): string | null {
  if (members.length === 0) return null;
  const online = members.filter((m) => m.presence === 'online').length;
  return online > 0 ? `활동중 ${online}명` : '지금은 다 쉬는 중';
}
