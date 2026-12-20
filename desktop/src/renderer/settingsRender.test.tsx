// 설정 창·그룹 카드 렌더링 스모크 테스트(서버 없이 SSR로 확인).
// 로그인 상태 그룹 카드는 실계정 없이 화면 캡처가 어려워 여기서 검증한다.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ServerGroups } from './ServerGroups';
import { Character } from './Character';
import { SettingsPanel } from './SettingsPanel';
import { defaultDesktopSettings } from '../shared/desktopSettings';
import { DEFAULT_SETTINGS } from '../shared/types';
import type { ServerGroup } from './serverApi';

const group: ServerGroup = {
  id: 'group-1',
  name: '옆자리',
  role: 'owner',
  memberCount: 2,
  capacity: 5,
  visible: true,
  inviteCode: 'AB34CD56YZ78',
  members: [
    {
      id: 'me', name: '은상', role: 'owner', presence: 'online',
      characterVariant: 'sprout', characterColor: '#C9D8B6',
    },
    {
      id: 'friend', name: '지은', role: 'member', presence: 'away',
      characterVariant: 'cloud', characterColor: '#BFD3DD',
    },
  ],
};

describe('서버 그룹 카드', () => {
  it('인원·그룹코드·표시 토글·멤버·나가기·삭제를 보여준다', () => {
    const html = renderToString(
      <ServerGroups
        groups={[group]}
        state="ready"
        selectedId="group-1"
        onSelect={() => undefined}
        onGroupsChange={() => undefined}
        onRefresh={() => undefined}
        onNeedLogin={() => undefined}
        myUserId="me"
      />,
    );
    expect(html).toContain('옆자리');
    expect(html.replace(/<!-- -->/g, '')).toContain('2/5명');
    expect(html.replace(/<!-- -->/g, '')).toContain('정원 5명');
    // 멤버마다 캐릭터 그림 + 닉네임, 내 행에는 '나' 표시
    expect(html).toContain('group-member-character');
    expect(html.match(/pixel-sprite/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('은상');
    expect(html).toContain('member-tag-me');
    expect(html).toContain('is-me');
    expect(html).toContain('그룹코드');
    // 고정 코드는 중간 ** 마스킹(AB**YZ 꼴) + 옆 복사 버튼으로만 보인다
    expect(html).toContain('AB**78');
    expect(html).not.toContain('AB34CD56YZ78');
    expect(html).toContain('group-code-copy');
    expect(html).toContain('그룹코드 복사');
    // 재발급·폐기·만료 UI는 없다
    expect(html).not.toContain('재발급');
    expect(html).not.toContain('폐기');
    expect(html).not.toContain('만료');
    // 만들기·그룹코드 가입은 접힘 밖, 그룹 카드보다 위에 항상 보인다
    expect(html.indexOf('그룹 만들기')).toBeLessThan(html.indexOf('group-card'));
    expect(html.indexOf('그룹코드로 참여')).toBeLessThan(html.indexOf('group-card'));
    expect(html).toContain('화면 표시');
    expect(html).toContain('지은');
    expect(html).toContain('방장');
    expect(html).toContain('나가기');
    expect(html).toContain('그룹 삭제');
    expect(html).toContain('그룹 만들기');
    expect(html).toContain('그룹코드로 참여');
    expect(html).not.toContain('웹에서');
  });

  it('로그아웃 상태에서는 웹으로 보내지 않고 로그인 진입점만 보여준다', () => {
    const html = renderToString(
      <ServerGroups
        groups={[]}
        state="logged-out"
        selectedId=""
        onSelect={() => undefined}
        onGroupsChange={() => undefined}
        onRefresh={() => undefined}
        onNeedLogin={() => undefined}
      />,
    );
    expect(html).toContain('로그인하러 가기');
    expect(html).not.toContain('웹에서');
  });
});

describe('설정 창 사이드바', () => {
  it('카테고리가 IA 순서대로 아이콘+라벨로 뜬다', () => {
    const html = renderToString(
      <SettingsPanel
        settings={defaultDesktopSettings()}
        onChange={() => undefined}
        effectivePresence="online"
        autoPresence="online"
        systemIdleAvailable={false}
        myName="은상"
        onSaveNickname={async () => ({ ok: true, message: '' })}
        cushionColor="#F3E5C8"
        onCushionColor={() => undefined}
        activity={{ label: null, previewLabel: null, settings: { ...DEFAULT_SETTINGS } }}
        onActivitySettings={() => undefined}
        onReplayOnboarding={() => undefined}
        onHide={() => undefined}
        onQuit={() => undefined}
        chatHistory={[]}
        onClearChatHistory={() => undefined}
        friends={[]}
        quitCampaignOn={false}
        onQuitCampaignOn={() => undefined}
        quitMode="messenger"
        onQuitMode={() => undefined}
        pacemakerNameplate
        onPacemakerNameplate={() => undefined}
        pacemakerInConceal={false}
        onPacemakerInConceal={() => undefined}
        recordContent={<div>기록 본문</div>}
        serverGroups={[]}
        serverGroupsState="logged-out"
        serverGroupId=""
        onSelectServerGroup={() => undefined}
        onServerGroupsChange={() => undefined}
        onRefreshServerGroups={() => undefined}
      />,
    );
    const labels = ['내 프로필', '그룹', '기록', '일반', '계정'];
    let last = -1;
    for (const label of labels) {
      const index = html.indexOf(label, last + 1);
      expect(index, label).toBeGreaterThan(last);
      last = index;
    }
    // 없는 기능은 만들지 않는다
    for (const absent of ['선물', '상점', '의자', '오브젝트', '배경']) {
      expect(html).not.toContain(absent);
    }
    // 꾸미기 그리드 선택 체크
    expect(html).toContain('kind-check');
    // 사이드바·카드 행 아이콘은 선 아이콘 SVG이고 이모지 아이콘은 없다
    // (상태 이모지·캐릭터는 유지 대상이라 여기서 검사하지 않는다)
    expect(html).toContain('class="line-icon"');
    expect(html).toContain('data-icon="user"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('fill="none"');
    for (const emojiIcon of ['👤', '👥', '📝', '⚙', '🖥', '🧭', '🔊', '⌨', '🔑', '✏️', '🎨', '🟢']) {
      expect(html).not.toContain(emojiIcon);
    }
  });
});

describe('이름표·활동 알약', () => {
  const base = {
    name: '은상',
    bodyColor: '#F3E5C8',
    presence: 'online' as const,
    bubble: null,
    onHoverChange: () => undefined,
    onClick: () => undefined,
  };

  it('내 캐릭터 이름표에는 상태 점과 · 나가 붙는다', () => {
    const html = renderToString(<Character {...base} isMe />);
    expect(html).toContain('dot-online');
    expect(html).toContain('은상');
    expect(html).toContain('· 나');
    expect(html).not.toContain('activity-pill');
  });

  it('활동 알약은 넘겼을 때만 DOM에 있다(호버 전용)', () => {
    const hover = renderToString(<Character {...base} activityPill="문서 작업 중" />);
    expect(hover).toContain('activity-pill');
    expect(hover).toContain('문서 작업 중');
    const idle = renderToString(<Character {...base} activityPill={null} />);
    expect(idle).not.toContain('문서 작업 중');
  });
});

describe('감연 캠페인 설정', () => {
  const renderRecords = (quitCampaignOn: boolean) =>
    renderToString(
      <SettingsPanel
        settings={defaultDesktopSettings()}
        onChange={() => undefined}
        effectivePresence="online"
        autoPresence="online"
        systemIdleAvailable={false}
        myName="은상"
        onSaveNickname={async () => ({ ok: true, message: '' })}
        cushionColor="#F3E5C8"
        onCushionColor={() => undefined}
        activity={{ label: null, previewLabel: null, settings: { ...DEFAULT_SETTINGS } }}
        onActivitySettings={() => undefined}
        onReplayOnboarding={() => undefined}
        onHide={() => undefined}
        onQuit={() => undefined}
        chatHistory={[]}
        onClearChatHistory={() => undefined}
        friends={[]}
        initialCategory="records"
        quitCampaignOn={quitCampaignOn}
        onQuitCampaignOn={() => undefined}
        quitMode={quitCampaignOn ? 'reduce' : 'messenger'}
        onQuitMode={() => undefined}
        pacemakerNameplate
        onPacemakerNameplate={() => undefined}
        pacemakerInConceal={false}
        onPacemakerInConceal={() => undefined}
        recordContent={<div>기록 본문</div>}
        serverGroups={[]}
        serverGroupsState="logged-out"
        serverGroupId=""
        onSelectServerGroup={() => undefined}
        onServerGroupsChange={() => undefined}
        onRefreshServerGroups={() => undefined}
      />,
    );

  it('꺼져 있으면 토글만 있고 세부 방식·페이스메이커 설정은 없다', () => {
    const html = renderRecords(false);
    expect(html).toContain('감연 캠페인');
    expect(html).toContain('기본 꺼짐');
    expect(html).not.toContain('감연 방식');
    expect(html).not.toContain('요즘의 나 이름표 표시');
    expect(html).not.toContain('줄이는 연습 중이에요');
  });

  it('켜져 있으면 세부 방식과 페이스메이커 설정이 나타난다', () => {
    const html = renderRecords(true);
    expect(html).toContain('감연 캠페인');
    expect(html).toContain('감연 방식');
    expect(html).toContain('줄이는 연습 중이에요');
    expect(html).toContain('끊는 중이에요');
    expect(html).toContain('요즘의 나 이름표 표시');
  });
});

describe('설정 항목 배치', () => {
  const renderCategory = (initialCategory: 'profile' | 'general' | 'display' | 'layout' | 'sound' | 'shortcuts' | 'info') =>
    renderToString(
      <SettingsPanel
        settings={defaultDesktopSettings()}
        onChange={() => undefined}
        effectivePresence="online"
        autoPresence="online"
        systemIdleAvailable={false}
        myName="은상"
        onSaveNickname={async () => ({ ok: true, message: '' })}
        cushionColor="#F3E5C8"
        onCushionColor={() => undefined}
        activity={{ label: null, previewLabel: null, settings: { ...DEFAULT_SETTINGS } }}
        onActivitySettings={() => undefined}
        onReplayOnboarding={() => undefined}
        onHide={() => undefined}
        onQuit={() => undefined}
        chatHistory={[]}
        onClearChatHistory={() => undefined}
        friends={[]}
        initialCategory={initialCategory}
        quitCampaignOn={false}
        onQuitCampaignOn={() => undefined}
        quitMode="messenger"
        onQuitMode={() => undefined}
        pacemakerNameplate
        onPacemakerNameplate={() => undefined}
        pacemakerInConceal={false}
        onPacemakerInConceal={() => undefined}
        recordContent={<div>기록 본문</div>}
        serverGroups={[]}
        serverGroupsState="logged-out"
        serverGroupId=""
        onSelectServerGroup={() => undefined}
        onServerGroupsChange={() => undefined}
        onRefreshServerGroups={() => undefined}
      />,
    );

  it('캐릭터 크기·투명도·이름표는 내 프로필에, 실제 크기 미리보기와 함께 있다', () => {
    const html = renderCategory('profile').replace(/<!-- -->/g, '');
    for (const label of [
      '캐릭터 크기 · 투명도', '캐릭터 불투명도', '이름표 표시',
      '머리 위 김', '무대 실제 크기 56px', '캐릭터 탭 열기',
    ]) {
      expect(html, label).toContain(label);
    }
    // 말풍선·위치는 웹과 같이 표시/화면 배치 카테고리다
    expect(html).not.toContain('캐릭터 위치');
  });

  it('말풍선은 표시, 위치·모니터는 화면 배치, 소리·단축키·정보는 각 카테고리에 있다', () => {
    expect(renderCategory('display')).toContain('말풍선');
    const layout = renderCategory('layout');
    expect(layout).toContain('캐릭터 위치');
    expect(layout).toContain('모니터');
    expect(renderCategory('sound')).toContain('효과음');
    const shortcuts = renderCategory('shortcuts');
    expect(shortcuts).toContain('제스처');
    expect(renderCategory('info')).toContain('개인정보처리방침');
    const general = renderCategory('general');
    expect(general).toContain('테마');
    // 테마는 밝게(기본)/어둡게만 고른다
    expect(general).toContain('밝게');
    expect(general).toContain('어둡게');
    expect(general).toContain('기본은 밝게예요');
    expect(general).not.toContain('>시스템<');
    expect(general).not.toContain('>라이트<');
    expect(general).not.toContain('>다크<');
    expect(general).not.toContain('캐릭터 크기 · 투명도');
    expect(general).not.toContain('개인정보처리방침');
  });
});
