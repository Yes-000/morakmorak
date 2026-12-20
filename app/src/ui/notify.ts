// 앱 밖 알림 판정·문구 (전 플랫폼 공통 기준).
// - 채팅·파일·말랑공·커지기를 알린다. 말랑공은 앱 안에서는 문구를
//   남기지 않지만, 앱 밖 알림은 사용자가 켠 경우에만 한 줄로 알린다.
// - 알림에는 채팅 본문·파일명을 넣지 않는다(잠금화면 노출 방지).
//   누가 보냈는지만 알리고 내용은 앱에서 본다.
// - 조용히 모드에서는 알리지 않는다.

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
  permission: NotificationPermission | 'unsupported';
  hidden: boolean;
  quiet: boolean;
}): boolean {
  return (
    input.enabled &&
    input.permission === 'granted' &&
    input.hidden &&
    !input.quiet
  );
}

/** 서비스워커가 있으면 그쪽으로(탭이 뒤에 있어도), 없으면 Notification으로. */
export async function showOutsideNotification(
  event: NotifyEventLike,
): Promise<boolean> {
  const notice = outsideNotification(event);
  if (!notice || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;
  const options: NotificationOptions = {
    body: notice.body,
    tag: notice.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
  };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(notice.title, options);
      return true;
    }
  } catch {
    /* 서비스워커 실패 시 아래 일반 알림으로 넘긴다 */
  }
  try {
    const notification = new Notification(notice.title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}
