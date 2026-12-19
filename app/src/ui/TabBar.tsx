// 하단 탭바: 홈/그룹/캐릭터/기록/프로필. 얇은 선 아이콘+짧은 라벨만 둔다(Sidey식).
// 활성 탭만 색으로 구분하고 아이콘 자체는 채우지 않는다.
// 온보딩·링크 수신 화면에서는 App이 렌더링하지 않는다.
import { MAIN_TABS, type MainTab } from './mainTabs';
import { LineIcon, type LineIconName } from './LineIcon';

const TAB_ICON: Record<MainTab, LineIconName> = {
  home: 'home',
  group: 'users',
  characters: 'palette',
  record: 'list',
  profile: 'user',
};

export function TabBar(props: {
  active: MainTab;
  onSelect: (tab: MainTab) => void;
}) {
  return (
    <nav className="tabbar" aria-label="주요 화면">
      {MAIN_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`tabbar-btn${props.active === t.id ? ' picked' : ''}`}
          aria-label={`${t.label} 탭`}
          aria-current={props.active === t.id ? 'page' : undefined}
          onClick={() => props.onSelect(t.id)}
        >
          <LineIcon name={TAB_ICON[t.id]} size={22} />
          <span className="tabbar-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
