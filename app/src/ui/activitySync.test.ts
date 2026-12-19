import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_TEXT_MAX,
  buildActivityDetail,
  buildActivityText,
  composeActivityText,
  detailLinkFor,
  isActivityTextPatch,
  shouldPushActivity,
} from './activitySync';

const base = {
  statusEmoji: '🌿',
  statusMessage: '옆자리를 지키는 중',
  musicShare: false,
  musicTitle: '',
};

describe('buildActivityText', () => {
  it('상태 이모지+메시지를 한 줄로 만든다', () => {
    expect(buildActivityText(base)).toBe('🌿 옆자리를 지키는 중');
    expect(buildActivityText({ ...base, statusMessage: '  ' })).toBe(
      '🌿 옆자리를 지키는 중',
    );
  });

  it('곡명은 상위에 섞지 않는다(세부로 분리)', () => {
    const parts = { ...base, musicShare: true, musicTitle: '잔잔한 피아노 모음' };
    expect(buildActivityText(parts)).toBe('🌿 옆자리를 지키는 중');
    expect(buildActivityDetail(parts)).toBe('♪ 잔잔한 피아노 모음');
  });

  it('음악을 끄거나 곡이 비면 세부가 없다', () => {
    expect(buildActivityDetail({ ...base, musicTitle: '곡' })).toBeNull();
    expect(
      buildActivityDetail({ ...base, musicShare: true, musicTitle: '  ' }),
    ).toBeNull();
  });

  it('상위·세부 각각 40자 상한을 지킨다', () => {
    const parts = {
      statusEmoji: '🌿',
      statusMessage: '가'.repeat(30),
      musicShare: true,
      musicTitle: '나'.repeat(40),
    };
    expect([...buildActivityText(parts)].length).toBeLessThanOrEqual(ACTIVITY_TEXT_MAX);
    expect([...(buildActivityDetail(parts) ?? '')].length).toBeLessThanOrEqual(
      ACTIVITY_TEXT_MAX,
    );
  });

  it('꺾쇠·줄바꿈 등 서버 금칙 문자를 뺀다', () => {
    const text = buildActivityText({
      ...base,
      statusMessage: '<b>코딩</b>\n중',
    });
    expect(text).not.toMatch(/[<>\n]/);
    expect(text).toContain('코딩');
  });
});

describe('composeActivityText', () => {
  it('세부 허용이 없으면 상위만, 있으면 세부까지 보여준다', () => {
    expect(composeActivityText('Chrome 하는 중', null)).toBe('Chrome 하는 중');
    expect(composeActivityText('YouTube 하는 중', '♪ 어떤 영상')).toBe(
      'YouTube 하는 중 · ♪ 어떤 영상',
    );
    expect(composeActivityText(null, '♪ 곡명')).toBe('♪ 곡명');
    expect(composeActivityText('  ', null)).toBeNull();
    expect(composeActivityText(null, null)).toBeNull();
  });
});

describe('detailLinkFor', () => {
  it('실제 링크가 있으면 그걸, 없으면 이름 검색 링크를 준다', () => {
    expect(detailLinkFor('♪ 밤편지', 'https://example.com/song')).toBe(
      'https://example.com/song',
    );
    expect(detailLinkFor('♪ 밤편지', null)).toBe(
      'https://www.youtube.com/results?search_query=' +
        encodeURIComponent('밤편지'),
    );
    expect(detailLinkFor('▶ 어떤 영상', 'javascript:alert(1)')).toContain(
      'youtube.com/results',
    );
  });

  it('세부가 없으면 링크도 없다(숨김 연동)', () => {
    expect(detailLinkFor(null, 'https://example.com/song')).toBeNull();
    expect(detailLinkFor('  ', null)).toBeNull();
  });
});

describe('shouldPushActivity', () => {
  it('웹에서 건드리지 않았으면 로그인만으로 보내지 않는다(자동 감지 보호)', () => {
    expect(shouldPushActivity(null, false)).toBe(false);
    expect(shouldPushActivity(null, true)).toBe(false);
  });

  it('토글을 바꾸면 켜짐/꺼짐 모두 보낸다', () => {
    expect(shouldPushActivity('toggle', true)).toBe(true);
    expect(shouldPushActivity('toggle', false)).toBe(true);
  });

  it('문구만 바꿨으면 공유가 켜진 경우에만 보낸다', () => {
    expect(shouldPushActivity('text', true)).toBe(true);
    expect(shouldPushActivity('text', false)).toBe(false);
  });
});

describe('isActivityTextPatch', () => {
  it('상태·음악 패치만 활동 문구 변경으로 본다', () => {
    expect(isActivityTextPatch({ statusMessage: 'x' })).toBe(true);
    expect(isActivityTextPatch({ musicTitle: 'x' })).toBe(true);
    expect(isActivityTextPatch({ variant: 'cushion' })).toBe(false);
    expect(isActivityTextPatch({})).toBe(false);
  });
});
