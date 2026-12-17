import { describe, expect, it } from 'vitest';
import {
  HideController,
  boundsFromAnchor,
  clampAnchor,
  defaultAnchor,
  isFullscreenCover,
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
