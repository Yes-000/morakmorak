import { describe, expect, it } from 'vitest';
import {
  HideController,
  CHAT_BAR_HEIGHT,
  PANEL_WINDOW_HEIGHT,
  PANEL_WINDOW_WIDTH,
  STAGE_STRIP_HEIGHT,
  STAGE_STRIP_WIDTH,
  boundsFromAnchor,
  clampAnchor,
  defaultAnchor,
  isAllowedExternalUrl,
  isAllowedNavigation,
  isAllowedSocialLoginNavigation,
  parseSocialAuthCallback,
  isFullscreenCover,
  pickWorkArea,
  stageWindowBounds,
  stripBounds,
} from './windowLogic';

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const secondary = { x: 1920, y: 0, width: 1920, height: 1040 };
const W = 620;
const H = 252;

describe('다중 모니터 위치 복원', () => {
  it('보이는 영역 안의 앵커는 그대로 둔다', () => {
    const anchor = { right: 3800, bottom: 1000 };
    expect(clampAnchor(anchor, W, H, [primary, secondary])).toEqual(anchor);
  });

  it('모니터가 사라져 허공에 있으면 남은 작업 영역 안으로 끌어온다', () => {
    const anchor = { right: 3800, bottom: 1000 }; // 보조 모니터가 있던 자리
    const clamped = clampAnchor(anchor, W, H, [primary]);
    const bounds = boundsFromAnchor(clamped, W, H);
    expect(bounds.x).toBeGreaterThanOrEqual(primary.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(primary.x + primary.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(primary.y + primary.height);
  });

  it('작업 영역보다 창이 크면 왼쪽·위쪽에 맞춘다', () => {
    const tiny = { x: 0, y: 0, width: 400, height: 200 };
    const clamped = clampAnchor({ right: 5000, bottom: 5000 }, W, H, [tiny]);
    expect(clamped).toEqual({ right: 400, bottom: 200 });
  });

  it('기본 위치는 작업 영역 오른쪽 아래다', () => {
    expect(defaultAnchor(primary)).toEqual({ right: 1908, bottom: 1032 });
  });
});

describe('전체 너비 하단 띠 무대', () => {
  it('무대는 작업 영역 전체 너비로 바닥에 붙는다', () => {
    expect(stripBounds(primary, false)).toEqual({
      x: 0,
      y: primary.height - STAGE_STRIP_HEIGHT,
      width: primary.width,
      height: STAGE_STRIP_HEIGHT,
    });
    // 보조 모니터(왼쪽 오프셋)에서도 그 모니터 너비 전체를 쓴다
    expect(stripBounds(secondary, false)).toEqual({
      x: secondary.x,
      y: secondary.height - STAGE_STRIP_HEIGHT,
      width: secondary.width,
      height: STAGE_STRIP_HEIGHT,
    });
  });

  it('패널이 열리면 같은 너비·바닥선으로 위로만 자란다', () => {
    const stage = stripBounds(primary, false);
    const panel = stripBounds(primary, true);
    expect(panel.width).toBe(stage.width);
    expect(panel.x).toBe(stage.x);
    expect(panel.y + panel.height).toBe(stage.y + stage.height);
    expect(panel.height).toBe(PANEL_WINDOW_HEIGHT);
  });

  it('무대 띠에는 채팅 입력창 높이가 포함된다', () => {
    expect(STAGE_STRIP_HEIGHT).toBe(144 + CHAT_BAR_HEIGHT);
  });

  it('위 가장자리 무대는 천장에 붙고 패널이 아래로 자란다', () => {
    const stage = stripBounds(primary, false, 'top');
    expect(stage).toEqual({ x: 0, y: 0, width: primary.width, height: STAGE_STRIP_HEIGHT });
    const panel = stripBounds(primary, true, 'top');
    expect(panel.y).toBe(0);
    expect(panel.height).toBe(PANEL_WINDOW_HEIGHT);
  });

  it('좌·우 가장자리 무대는 전체 높이 세로 띠로 붙고 패널이 안쪽으로 자란다', () => {
    expect(stripBounds(primary, false, 'left')).toEqual({
      x: 0, y: 0, width: STAGE_STRIP_WIDTH, height: primary.height,
    });
    expect(stripBounds(primary, false, 'right')).toEqual({
      x: primary.width - STAGE_STRIP_WIDTH, y: 0,
      width: STAGE_STRIP_WIDTH, height: primary.height,
    });
    const leftPanel = stripBounds(primary, true, 'left');
    expect(leftPanel.x).toBe(0);
    expect(leftPanel.width).toBe(PANEL_WINDOW_WIDTH);
    const rightPanel = stripBounds(primary, true, 'right');
    expect(rightPanel.x + rightPanel.width).toBe(primary.width);
    expect(rightPanel.width).toBe(PANEL_WINDOW_WIDTH);
    // 보조 모니터에서도 그 모니터 가장자리에 붙는다
    expect(stripBounds(secondary, false, 'left').x).toBe(secondary.x);
    expect(stripBounds(secondary, false, 'right').x)
      .toBe(secondary.x + secondary.width - STAGE_STRIP_WIDTH);
  });

  it('작업 영역이 낮으면 그 높이를 넘지 않는다', () => {
    const short = { x: 0, y: 0, width: 1280, height: 120 };
    expect(stripBounds(short, false)).toEqual({ x: 0, y: 0, width: 1280, height: 120 });
    expect(stripBounds(short, true).height).toBe(120);
  });

  it('저장된 앵커가 보조 모니터에 있으면 무대도 그 모니터에 뜬다', () => {
    // 구버전에서 보조 모니터 오른쪽 아래에 뒀던 위치
    const anchor = { right: 3828, bottom: 1032 };
    expect(pickWorkArea(anchor, [primary, secondary], primary)).toEqual(secondary);
    const { bounds, workArea } = stageWindowBounds(anchor, [primary, secondary], primary, false);
    expect(workArea).toEqual(secondary);
    expect(bounds.x).toBe(secondary.x);
    expect(bounds.width).toBe(secondary.width);
  });

  it('모니터가 사라져 앵커가 허공이면 주 모니터로 돌아온다', () => {
    const anchor = { right: 3828, bottom: 1032 }; // 사라진 보조 모니터 자리
    expect(pickWorkArea(anchor, [primary], primary)).toEqual(primary);
    const { bounds } = stageWindowBounds(anchor, [primary], primary, false);
    expect(bounds).toEqual(stripBounds(primary, false));
  });

  it('띠 오른쪽 아래 모서리를 앵커로 저장하면 같은 모니터로 복원된다', () => {
    const bounds = stripBounds(secondary, false);
    const anchor = { right: bounds.x + bounds.width, bottom: bounds.y + bounds.height };
    expect(pickWorkArea(anchor, [primary, secondary], primary)).toEqual(secondary);
  });
});

describe('전체 화면 감지 판정', () => {
  const displays = [{ x: 0, y: 0, width: 1920, height: 1080 }];

  it('화면 전체를 덮는 창은 전체 화면으로 본다', () => {
    expect(
      isFullscreenCover({ rect: { x: 0, y: 0, width: 1920, height: 1080 }, className: 'UnityWndClass' }, displays),
    ).toBe(true);
    // 1px 오차 허용
    expect(
      isFullscreenCover({ rect: { x: -1, y: -1, width: 1922, height: 1082 }, className: 'Chrome_WidgetWin_1' }, displays),
    ).toBe(true);
  });

  it('작업 영역만 덮는 최대화 창은 전체 화면이 아니다', () => {
    expect(
      isFullscreenCover({ rect: { x: 0, y: 0, width: 1920, height: 1040 }, className: 'Chrome_WidgetWin_1' }, displays),
    ).toBe(false);
  });

  it('데스크톱·작업 표시줄 셸 창은 제외한다', () => {
    expect(
      isFullscreenCover({ rect: { x: 0, y: 0, width: 1920, height: 1080 }, className: 'Progman' }, displays),
    ).toBe(false);
    expect(
      isFullscreenCover({ rect: { x: 0, y: 0, width: 1920, height: 1080 }, className: 'WorkerW' }, displays),
    ).toBe(false);
  });

  it('캡처 도구 오버레이는 전체 화면으로 보지 않는다(스크린샷에 캐릭터가 찍혀야 함)', () => {
    expect(
      isFullscreenCover({ rect: { x: 0, y: 0, width: 1920, height: 1080 }, className: 'ScreenClippingHost' }, displays),
    ).toBe(false);
  });

  it('감지 실패(null)면 숨기지 않는다', () => {
    expect(isFullscreenCover(null, displays)).toBe(false);
  });
});

describe('가림 상태 기계', () => {
  it('수동 가림은 전체 화면이 끝나도 풀리지 않는다', () => {
    const c = new HideController();
    expect(c.toggleManual()).toBe(true);
    expect(c.observeFullscreen(true)).toBe(true);
    expect(c.observeFullscreen(false)).toBe(true);
    expect(c.toggleManual()).toBe(false);
  });

  it('전체 화면 자동 가림은 끝나면 돌아온다', () => {
    const c = new HideController();
    expect(c.observeFullscreen(true)).toBe(true);
    expect(c.hideReason).toBe('fullscreen');
    expect(c.observeFullscreen(false)).toBe(false);
  });

  it('자동 가림 중 단축키로 보이면 그 세션에서는 다시 숨기지 않는다', () => {
    const c = new HideController();
    c.observeFullscreen(true);
    expect(c.toggleManual()).toBe(false);
    expect(c.observeFullscreen(true)).toBe(false);
    // 전체 화면이 끝났다가 새로 시작하면 다시 자동 가림
    c.observeFullscreen(false);
    expect(c.observeFullscreen(true)).toBe(true);
  });
});

describe('탐색 가드', () => {
  it('패키징 상태에서는 file 탐색만 허용한다', () => {
    expect(isAllowedNavigation('file:///app/dist-renderer/index.html', undefined)).toBe(true);
    expect(isAllowedNavigation('https://example.com/', undefined)).toBe(false);
    expect(isAllowedNavigation('javascript:alert(1)', undefined)).toBe(false);
  });

  it('개발 서버에서는 같은 origin만 허용한다', () => {
    const dev = 'http://localhost:5174/';
    expect(isAllowedNavigation('http://localhost:5174/?panel=1', dev)).toBe(true);
    expect(isAllowedNavigation('http://localhost:9999/', dev)).toBe(false);
    expect(isAllowedNavigation('https://example.com/', dev)).toBe(false);
    expect(isAllowedNavigation('not a url', dev)).toBe(false);
  });
});

describe('외부 브라우저 허용 목록', () => {
  it('UnM 웹·API와 세부 링크(http/https)만 연다', () => {
    expect(isAllowedExternalUrl('https://morakmorak.pages.dev/')).toBe(true);
    expect(
      isAllowedExternalUrl('https://morakmorak-api.minminy1346.workers.dev/auth/oauth/kakao/start'),
    ).toBe(true);
    // 세부 링크: 상대가 보던 영상 주소도 사용자가 누르면 열린다.
    expect(isAllowedExternalUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isAllowedExternalUrl('http://example.com/song')).toBe(true);
    // 문의하기 mailto는 개발자 주소 + 제목·본문만 허용한다.
    expect(
      isAllowedExternalUrl(
        'mailto:minminy1346@gmail.com?subject=%5BUnM%20%EB%AC%B8%EC%9D%98%5D&body=hi',
      ),
    ).toBe(true);
    expect(isAllowedExternalUrl('mailto:someone@example.com?subject=hi')).toBe(false);
    expect(
      isAllowedExternalUrl('mailto:minminy1346@gmail.com?cc=someone@example.com'),
    ).toBe(false);
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('https://user:pw@example.com/')).toBe(false);
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isAllowedExternalUrl('not-a-url')).toBe(false);
  });
});

describe('앱 안 소셜 로그인 복귀 판정', () => {
  it('복귀 주소에서 1회용 코드와 오류를 뽑는다', () => {
    expect(parseSocialAuthCallback(
      'https://morakmorak.pages.dev/auth-callback?code=abc123',
    )).toEqual({ code: 'abc123' });
    expect(parseSocialAuthCallback(
      'https://morakmorak.pages.dev/auth-callback?login_error=access_denied',
    )).toEqual({ error: 'access_denied' });
    expect(parseSocialAuthCallback('https://morakmorak.pages.dev/auth-callback'))
      .toEqual({ error: 'unknown' });
  });

  it('비슷한 가짜 주소와 제공자 페이지는 복귀가 아니다', () => {
    expect(parseSocialAuthCallback(
      'https://morakmorak.pages.dev.evil.com/auth-callback?code=abc',
    )).toBeNull();
    expect(parseSocialAuthCallback(
      'https://morakmorak.pages.dev/auth-callback/extra?code=abc',
    )).toBeNull();
    expect(parseSocialAuthCallback('https://kauth.kakao.com/oauth/authorize')).toBeNull();
    expect(parseSocialAuthCallback('not a url')).toBeNull();
  });

  it('로그인 창 탐색은 https만 허용한다', () => {
    expect(isAllowedSocialLoginNavigation('https://accounts.google.com/')).toBe(true);
    expect(isAllowedSocialLoginNavigation('https://kauth.kakao.com/')).toBe(true);
    expect(isAllowedSocialLoginNavigation('http://accounts.google.com/')).toBe(false);
    expect(isAllowedSocialLoginNavigation('javascript:alert(1)')).toBe(false);
    expect(isAllowedSocialLoginNavigation('https://user:pw@example.com/')).toBe(false);
  });
});
