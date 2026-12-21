import { describe, expect, it, vi } from 'vitest';
import { ErrorReporter, installErrorReporting } from './errorReport';

describe('ErrorReporter', () => {
  it('코드만 보내고 같은 코드는 1분에 한 번으로 제한한다', () => {
    const report = vi.fn(async () => undefined);
    let now = 0;
    const reporter = new ErrorReporter(report, () => true, () => now);
    reporter.send('window_error');
    reporter.send('window_error');
    now += 61_000;
    reporter.send('window_error');
    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledWith('window_error');
  });

  it('비활성이면 보내지 않고 세션 상한을 지킨다', () => {
    const report = vi.fn(async () => undefined);
    const off = new ErrorReporter(report, () => false);
    off.send('render_error');
    expect(report).not.toHaveBeenCalled();

    let now = 0;
    const reporter = new ErrorReporter(report, () => true, () => now);
    for (let i = 0; i < 10; i += 1) {
      now += 61_000;
      reporter.send(i % 2 ? 'window_error' : 'unhandled_rejection');
    }
    expect(report).toHaveBeenCalledTimes(5);
  });

  it('unhandledrejection을 코드로 보고하고 해제할 수 있다', () => {
    const report = vi.fn(async () => undefined);
    const reporter = new ErrorReporter(report);
    const listeners = new Map<string, () => void>();
    const target = {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    const uninstall = installErrorReporting(reporter, target as never);
    listeners.get('unhandledrejection')?.();
    expect(report).toHaveBeenCalledWith('unhandled_rejection');
    uninstall();
    expect(listeners.size).toBe(0);
  });
});
