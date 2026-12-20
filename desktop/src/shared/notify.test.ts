import { describe, expect, it } from 'vitest';
import { outsideNotification, shouldNotifyOutside } from './notify';

describe('앱 밖 알림', () => {
  it('채팅·파일·말랑공·커지기를 본문 없이 알린다', () => {
    expect(outsideNotification({ type: 'chat', fromName: '민지' })?.body).toBe(
      '민지 님이 메시지를 보냈어요.',
    );
    expect(
      outsideNotification({ type: 'ball', fromName: '민지', groupName: '점심' })?.body,
    ).toBe('민지 님이 (점심) 말랑공을 던졌어요.');
    expect(outsideNotification({ type: 'unknown', fromName: '민지' })).toBeNull();
  });

  it('켠 경우에만, 보고 있지 않을 때만, 조용히 모드가 아닐 때만 알린다', () => {
    const base = { enabled: true, notLooking: true, quiet: false };
    expect(shouldNotifyOutside(base)).toBe(true);
    expect(shouldNotifyOutside({ ...base, enabled: false })).toBe(false);
    expect(shouldNotifyOutside({ ...base, notLooking: false })).toBe(false);
    expect(shouldNotifyOutside({ ...base, quiet: true })).toBe(false);
  });
});
