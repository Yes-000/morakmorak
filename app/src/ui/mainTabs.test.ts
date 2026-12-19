import { describe, expect, it } from 'vitest';
import { activeMainTab, formatClock, onlineLabel, todaySummary } from './mainTabs';

describe('activeMainTab', () => {
  it('화면을 탭으로 읽는다', () => {
    expect(activeMainTab('home')).toBe('home');
    expect(activeMainTab('friends')).toBe('group');
    expect(activeMainTab('characters')).toBe('characters');
    expect(activeMainTab('profile')).toBe('profile');
  });
  it('설정 record/group 카테고리는 기록/그룹, 나머지 설정은 프로필로 읽는다', () => {
    expect(activeMainTab('settings', 'record')).toBe('record');
    expect(activeMainTab('settings', 'group')).toBe('group');
    expect(activeMainTab('settings', 'profile')).toBe('profile');
    expect(activeMainTab('settings', 'account')).toBe('profile');
    expect(activeMainTab('settings')).toBe('profile');
  });
});

describe('todaySummary', () => {
  const lastAt = new Date(2026, 11, 19, 14, 20).getTime();
  it('개수와 마지막 시각을 보여준다', () => {
    expect(todaySummary({ quitCampaign: true, hide: false, count: 3, lastAt })).toEqual({
      headline: '오늘 3개비',
      detail: '마지막 14:20',
    });
  });
  it('미기록과 0을 구분한다', () => {
    expect(todaySummary({ quitCampaign: true, hide: false, count: null, lastAt: null }).headline)
      .toBe('아직 기록 없음');
    expect(todaySummary({ quitCampaign: true, hide: false, count: 0, lastAt: null }).headline)
      .toBe('오늘 0개비');
  });
  it('가림 모드에서는 숫자를 내지 않는다', () => {
    const s = todaySummary({ quitCampaign: true, hide: true, count: 7, lastAt });
    expect(s.headline).not.toMatch(/\d/);
    expect(s.detail ?? '').not.toMatch(/\d/);
  });
  it('감연 캠페인 꺼짐(기본 메신저)에서는 개수를 만들지 않고 대화 기록으로 읽는다', () => {
    const s = todaySummary({ quitCampaign: false, hide: false, count: 7, lastAt });
    expect(s.headline).toBe('친구와 채팅해요');
    expect(s.headline).not.toMatch(/\d/);
    expect(s.detail ?? '').not.toMatch(/\d/);
  });
});

describe('onlineLabel / formatClock', () => {
  it('활동중 인원을 센다', () => {
    expect(onlineLabel([])).toBeNull();
    expect(onlineLabel([{ presence: 'online' }, { presence: 'away' }, { presence: 'online' }]))
      .toBe('활동중 2명');
    expect(onlineLabel([{ presence: 'offline' }])).toBe('지금은 다 쉬는 중');
  });
  it('시각을 HH:MM으로 적는다', () => {
    expect(formatClock(new Date(2026, 0, 1, 9, 5).getTime())).toBe('09:05');
  });
});
