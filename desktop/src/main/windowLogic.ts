// 창 위치 복원·다중 모니터 보정·전체 화면 감지 판정 (MASTER_PLAN §6.5).
// Electron에 의존하지 않는 순수 로직만 둬서 단위 테스트한다.
import { CONTACT_EMAIL } from '../shared/contact';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 저장하는 창 위치: 오른쪽 아래 모서리(앵커). 패널이 열려 높이가 커져도 바닥선이 유지된다. */
export interface WindowAnchor {
  right: number;
  bottom: number;
}

export function anchorFromBounds(bounds: Rect): WindowAnchor {
  return { right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
}

export function boundsFromAnchor(anchor: WindowAnchor, width: number, height: number): Rect {
  return { x: anchor.right - width, y: anchor.bottom - height, width, height };
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * 저장된 앵커를 현재 모니터 구성에서 보이는 영역으로 보정한다.
 * - 앵커가 어떤 작업 영역 안에 있으면 그대로 둔다.
 * - 모니터가 사라져 앵커가 허공이면, 창과 가장 많이 겹치는(없으면 첫 번째) 작업 영역 안으로 끌어온다.
 * 작업 영역이 창보다 작으면 왼쪽/위쪽에 맞춘다.
 */
export function clampAnchor(
  anchor: WindowAnchor,
  width: number,
  height: number,
  workAreas: Rect[],
): WindowAnchor {
  if (workAreas.length === 0) return anchor;
  const bounds = boundsFromAnchor(anchor, width, height);
  let best = workAreas[0];
  let bestOverlap = -1;
  for (const area of workAreas) {
    const overlap = overlapArea(bounds, area);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = area;
    }
  }
  const right = clamp(anchor.right, best.x + Math.min(width, best.width), best.x + best.width);
  const bottom = clamp(anchor.bottom, best.y + Math.min(height, best.height), best.y + best.height);
  return { right, bottom };
}

/** 기본 위치: 주 모니터 작업 영역 오른쪽 아래(여백 12/8). */
export function defaultAnchor(workArea: Rect): WindowAnchor {
  return { right: workArea.x + workArea.width - 12, bottom: workArea.y + workArea.height - 8 };
}

// ---------- 전체 너비 하단 띠 무대 (배경 없는 투명 오버레이) ----------

/** 채팅 입력 알약이 차지하는 높이. 알약은 띠 안에 항상 보인다. */
export const CHAT_BAR_HEIGHT = 44;
/**
 * 무대 띠 높이. 말풍선·픽셀 캐릭터(56px)·이름표가 들어가는 영역(124) +
 * 채팅 알약. 띠 자체는 투명하고 클릭이 통과하므로 높이는 말풍선이
 * 잘리지 않을 만큼만 둔다.
 */
export const STAGE_STRIP_HEIGHT = 144 + CHAT_BAR_HEIGHT;
/** 패널이 열렸을 때 창 높이. 너비는 무대와 같은 전체 너비이고, 패널은 오른쪽 위에 뜬다. */
export const PANEL_WINDOW_HEIGHT = 780;
/** 좌·우 무대 띠 너비(말풍선·캐릭터·이름표가 들어가는 폭). */
export const STAGE_STRIP_WIDTH = 188;
/** 패널이 열렸을 때 좌·우 무대 창 너비. 패널은 안쪽에 뜬다. */
export const PANEL_WINDOW_WIDTH = 700;

/**
 * 저장된 앵커가 가리키는 모니터의 작업 영역을 고른다.
 * - 앵커(오른쪽 아래 모서리)가 어떤 작업 영역 안에 있으면 그 모니터에 무대를 둔다.
 *   구버전(오른쪽 아래 작은 창)에서 옮긴 위치도 그대로 그 모니터로 이어진다.
 * - 모니터가 사라져 앵커가 어떤 영역에도 없으면 주 모니터로 돌아온다.
 */
export function pickWorkArea(anchor: WindowAnchor, workAreas: Rect[], primary: Rect): Rect {
  // 앵커는 모서리 좌표라 영역 경계와 같을 수 있어 1px 안쪽 점으로 판정한다.
  const px = anchor.right - 1;
  const py = anchor.bottom - 1;
  for (const area of workAreas) {
    if (px >= area.x && px < area.x + area.width && py >= area.y && py < area.y + area.height) {
      return area;
    }
  }
  return primary;
}

/**
 * 무대 창 경계: 고른 모니터 작업 영역의 전체 너비, 바닥에 붙는 띠.
 * 패널이 열리면 같은 너비·바닥선으로 위로만 자란다(투명 영역은 클릭 통과).
 * 작업 영역이 원하는 높이보다 낮으면 작업 영역 높이에 맞춘다.
 */
export type StageEdge = 'bottom' | 'top' | 'left' | 'right';

export function stripBounds(workArea: Rect, panelOpen: boolean, edge: StageEdge = 'bottom'): Rect {
  if (edge === 'left' || edge === 'right') {
    const wanted = panelOpen ? PANEL_WINDOW_WIDTH : STAGE_STRIP_WIDTH;
    const width = Math.min(wanted, workArea.width);
    return {
      // 왼쪽 가장자리면 왼쪽선 고정으로 오른쪽으로, 오른쪽이면 오른쪽선 고정으로 왼쪽으로 자란다.
      x: edge === 'left' ? workArea.x : workArea.x + workArea.width - width,
      y: workArea.y,
      width,
      height: workArea.height,
    };
  }
  const wanted = panelOpen ? PANEL_WINDOW_HEIGHT : STAGE_STRIP_HEIGHT;
  const height = Math.min(wanted, workArea.height);
  return {
    x: workArea.x,
    // 아래 가장자리면 바닥선 고정으로 위로 자라고, 위 가장자리면 천장선 고정으로 아래로 자란다.
    y: edge === 'top' ? workArea.y : workArea.y + workArea.height - height,
    width: workArea.width,
    height,
  };
}

/** 앵커가 가리키는 모니터를 골라 무대 창 경계와 그 작업 영역을 함께 돌려준다. */
export function stageWindowBounds(
  anchor: WindowAnchor,
  workAreas: Rect[],
  primary: Rect,
  panelOpen: boolean,
  edge: StageEdge = 'bottom',
): { bounds: Rect; workArea: Rect } {
  const workArea = pickWorkArea(anchor, workAreas, primary);
  return { bounds: stripBounds(workArea, panelOpen, edge), workArea };
}

// ---------- 전체 화면 감지 ----------

/** 데스크톱/작업 표시줄 등 셸 창의 클래스. 화면 전체를 덮어도 전체 화면 앱으로 보지 않는다. */
export const SHELL_WINDOW_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  // Windows 캡처 도구(Win+Shift+S) 오버레이. 화면 전체를 덮지만
  // 전체 화면 앱이 아니므로 캐릭터를 숨기면 안 된다(스크린샷에 찍혀야 함).
  'ScreenClippingHost',
  'SnippingTool',
]);

export interface ForegroundWindow {
  rect: Rect;
  className: string;
}

/**
 * 포그라운드 창이 어떤 모니터의 전체 영역(bounds)을 덮으면 전체 화면으로 본다.
 * 허용 오차 2px(테두리·DPI 반올림). 감지 실패(null)면 false — 실패해도 무해하게 아무 일도 하지 않는다.
 */
export function isFullscreenCover(
  fg: ForegroundWindow | null,
  displayBounds: Rect[],
  tolerance = 2,
): boolean {
  if (!fg) return false;
  if (SHELL_WINDOW_CLASSES.has(fg.className)) return false;
  if (fg.rect.width <= 0 || fg.rect.height <= 0) return false;
  return displayBounds.some(
    (d) =>
      fg.rect.x <= d.x + tolerance &&
      fg.rect.y <= d.y + tolerance &&
      fg.rect.x + fg.rect.width >= d.x + d.width - tolerance &&
      fg.rect.y + fg.rect.height >= d.y + d.height - tolerance,
  );
}

export type HideReason = 'manual' | 'fullscreen' | null;

/**
 * 가림 상태 기계.
 * - 수동 가림(단축키/트레이)은 전체 화면이 끝나도 풀리지 않는다.
 * - 전체 화면 자동 가림은 전체 화면이 끝나면 자동으로 돌아온다.
 * - 자동 가림 중에 단축키로 다시 보이면 그 전체 화면 세션에서는 다시 숨기지 않는다.
 */
export class HideController {
  private reason: HideReason = null;
  private fullscreenActive = false;
  private userOverrodeFullscreen = false;

  get hidden(): boolean {
    return this.reason !== null;
  }

  get hideReason(): HideReason {
    return this.reason;
  }

  /** 단축키/트레이 토글. 반환값은 토글 후 숨김 여부. */
  toggleManual(): boolean {
    if (this.reason === null) {
      this.reason = 'manual';
    } else if (this.reason === 'manual') {
      this.reason = null;
    } else {
      // 자동 가림 중 수동으로 보이기: 이번 전체 화면 세션에서는 다시 숨기지 않는다
      this.reason = null;
      this.userOverrodeFullscreen = true;
    }
    return this.hidden;
  }

  /** 전체 화면 감지 결과 반영. 반환값은 반영 후 숨김 여부. */
  observeFullscreen(isFullscreen: boolean): boolean {
    if (isFullscreen && !this.fullscreenActive) {
      this.userOverrodeFullscreen = false;
    }
    this.fullscreenActive = isFullscreen;
    if (isFullscreen) {
      if (this.reason === null && !this.userOverrodeFullscreen) {
        this.reason = 'fullscreen';
      }
    } else if (this.reason === 'fullscreen') {
      this.reason = null;
    }
    return this.hidden;
  }
}

/**
 * 렌더러 탐색 허용 판정. 무대 창은 자기 화면(개발 서버 또는 패키징된
 * file) 밖으로 나가지 않는다. 외부 링크·임의 URL 탐색은 막는다.
 */
export function isAllowedNavigation(url: string, devUrl: string | undefined): boolean {
  try {
    const target = new URL(url);
    if (devUrl) {
      return target.origin === new URL(devUrl).origin;
    }
    return target.protocol === 'file:';
  } catch {
    return false;
  }
}


/** 앱 안 소셜 로그인 창이 복귀를 감지하는 주소(서버 allowlist와 같다). */
export const SOCIAL_AUTH_CALLBACK_URL = 'https://morakmorak.pages.dev/auth-callback';

/**
 * 소셜 로그인 복귀 주소 판정. 복귀 주소면 1회용 코드 또는 오류를 뽑고,
 * 아니면 null이다. 호스트가 비슷한 가짜 주소는 복귀가 아니다.
 */
export function parseSocialAuthCallback(
  url: string,
): { code: string } | { error: string } | null {
  try {
    const target = new URL(url);
    const callback = new URL(SOCIAL_AUTH_CALLBACK_URL);
    if (target.origin !== callback.origin || target.pathname !== callback.pathname) {
      return null;
    }
    const code = target.searchParams.get('code');
    if (code) return { code };
    const error = target.searchParams.get('login_error');
    return { error: error || 'unknown' };
  } catch {
    return null;
  }
}

/** 앱 안 소셜 로그인 창 탐색 허용: https만(제공자·서버 경유). */
export function isAllowedSocialLoginNavigation(url: string): boolean {
  try {
    const target = new URL(url);
    return target.protocol === 'https:' && !target.username && !target.password;
  } catch {
    return false;
  }
}

/**
 * 기본 브라우저로 열어도 되는 외부 주소.
 * - 세부 활동 링크 등 사용자가 직접 누른 주소는 https/http만 허용한다.
 *   (소셜 로그인은 외부 브라우저로 보내지 않고 앱 안 창에서 한다.)
 * - 세부 활동 링크(상대가 보던 영상·듣던 곡)는 사용자가 직접 눌렀을
 *   때만 열리며, http/https이면서 자격증명이 없는 주소만 허용한다.
 *   javascript: 같은 위험한 스킴은 열지 않는다.
 * - mailto는 설정 문의하기가 쓰는 개발자 주소 하나로만 허용한다.
 *   임의 수신자·cc/bcc를 붙인 mailto는 열지 않는다.
 */
export function isAllowedExternalUrl(url: string): boolean {
  try {
    const target = new URL(url);
    if (target.protocol === 'mailto:') {
      if (decodeURIComponent(target.pathname).toLowerCase() !== CONTACT_EMAIL) {
        return false;
      }
      for (const key of target.searchParams.keys()) {
        if (key !== 'subject' && key !== 'body') return false;
      }
      return true;
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return false;
    if (target.username || target.password) return false;
    if (!target.hostname.includes('.')) return false;
    return true;
  } catch {
    return false;
  }
}
