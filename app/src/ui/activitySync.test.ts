import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_TEXT_MAX,
  buildActivityText,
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

  it('음악을 켜면 줄바꿈 없이 이어 붙인다(서버 400 방지)', () => {
    const text = buildActivityText({
      ...base,
      musicShare: true,
      musicTitle: '잔잔한 피아노 모음',
    });
    expect(text).toBe('🌿 옆자리를 지키는 중 · ♪ 잔잔한 피아노 모음');
    expect(text).not.toContain('\n');
  });

  it('상태 30자+음악 40자여도 40자 상한을 지킨다', () => {
    const text = buildActivityText({
      statusEmoji: '🌿',
      statusMessage: '가'.repeat(30),
      musicShare: true,
      musicTitle: '나'.repeat(40),
    });
    expect([...text].length).toBeLessThanOrEqual(ACTIVITY_TEXT_MAX);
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
