// 오류 코드 보고.
//
// 수집하는 것은 고정된 오류 코드뿐이다. 오류 본문·스택·사용자 입력은
// 보내지 않는다. 서버는 익명 통계에 동의한 사용자의 보고만 받는다.
// 같은 코드가 반복되면 1분에 한 번만, 한 세션에 최대 5건까지만 보낸다.

export type ErrorReportCode = 'window_error' | 'unhandled_rejection' | 'render_error';

const MIN_INTERVAL_MS = 60_000;
const MAX_PER_SESSION = 5;

export class ErrorReporter {
  private lastSentAt = new Map<string, number>();
  private sentCount = 0;

  constructor(
    private report: (code: string) => Promise<unknown>,
    private isEnabled: () => boolean = () => true,
    private now: () => number = Date.now,
  ) {}

  send(code: ErrorReportCode): void {
    if (!this.isEnabled()) return;
    if (this.sentCount >= MAX_PER_SESSION) return;
    const at = this.now();
    const last = this.lastSentAt.get(code);
    if (last !== undefined && at - last < MIN_INTERVAL_MS) return;
    this.lastSentAt.set(code, at);
    this.sentCount += 1;
    // 보고 실패는 조용히 버린다(오류 보고가 또 오류를 만들지 않게).
    void this.report(code).catch(() => undefined);
  }
}

/**
 * window error / unhandledrejection을 오류 코드로만 보고한다.
 * 반환값은 해제 함수다.
 */
export function installErrorReporting(
  reporter: ErrorReporter,
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
): () => void {
  const onError = () => reporter.send('window_error');
  const onRejection = () => reporter.send('unhandled_rejection');
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
