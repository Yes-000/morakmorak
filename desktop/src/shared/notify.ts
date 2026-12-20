// 앱 밖 알림 판정·문구 (전 플랫폼 공통 기준).
// 채팅·파일·말랑공·커지기를 알리되 본문·파일명은 넣지 않는다
// (잠금화면 노출 방지). 조용히 모드에서는 알리지 않는다.

export interface NotifyEventLike {
  type: string;
  fromName: string;
  groupName?: string | null;
}

export interface OutsideNotification {
  title: string;
  body: string;
  tag: string;
}

export function outsideNotification(
  event: NotifyEventLike,
): OutsideNotification | null {
  const name = event.fromName.trim() || '친구';
  const where = event.groupName?.trim() ? ` (${event.groupName.trim()})` : '';
  const body = (() => {
    switch (event.type) {
      case 'chat':
        return `${name} 님이${where} 메시지를 보냈어요.`;
      case 'file':
        return `${name} 님이${where} 파일을 보냈어요.`;
      case 'ball':
        return `${name} 님이${where} 말랑공을 던졌어요.`;
      case 'grow':
        return `${name} 님이${where} 커졌다 작아졌어요.`;
      default:
        return null;
    }
  })();
  if (!body) return null;
  return { title: 'UnM', body, tag: `unm-${event.type}-${name}` };
}

export function shouldNotifyOutside(input: {
  enabled: boolean;
  /** 사용자가 지금 패널을 보고 있지 않은지(패널 닫힘·창 숨김). */
  notLooking: boolean;
  quiet: boolean;
}): boolean {
  return input.enabled && input.notLooking && !input.quiet;
}
