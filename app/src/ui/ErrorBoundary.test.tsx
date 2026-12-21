// 루트 에러 경계: 정상일 땐 자식을 그대로, 오류면 한국어 안내와
// 다시 시도/새로고침 버튼을 보여주는지 확인한다.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ErrorBoundary, ErrorFallback } from './ErrorBoundary';

describe('ErrorBoundary', () => {
  it('오류가 없으면 자식을 그대로 그린다', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary>
        <p>옆자리</p>
      </ErrorBoundary>,
    );
    expect(html).toContain('옆자리');
    expect(html).not.toContain('문제가 생겼어요');
  });

  it('렌더링 예외를 오류 상태로 바꾼다', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({
      hasError: true,
    });
  });

  it('오류 화면은 한국어 안내와 다시 시도/새로고침 버튼을 보여준다', () => {
    const html = renderToStaticMarkup(
      <ErrorFallback onRetry={() => undefined} onReload={() => undefined} />,
    );
    expect(html).toContain('문제가 생겼어요');
    expect(html).toContain('다시 시도');
    expect(html).toContain('새로고침');
    expect(html).toContain('role="alert"');
  });

  it('다시 시도는 오류 상태를 초기화한다', () => {
    const boundary = new ErrorBoundary({ children: null });
    boundary.state = { hasError: true };
    const setState = vi.fn((patch: { hasError: boolean }) => {
      boundary.state = { ...boundary.state, ...patch };
    });
    boundary.setState = setState as typeof boundary.setState;
    boundary.retry();
    expect(setState).toHaveBeenCalledWith({ hasError: false });
    expect(boundary.state.hasError).toBe(false);
  });

  it('새로고침은 주입된 reload를 부른다', () => {
    const reload = vi.fn();
    const boundary = new ErrorBoundary({ children: null, reload });
    boundary.reload();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
