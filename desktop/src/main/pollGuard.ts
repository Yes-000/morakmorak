// 포그라운드 폴링(PowerShell) 동시 실행 방지와 오래된 결과 폐기.
//
// 폴링 한 번이 간격보다 오래 걸리면 다음 폴링을 건너뛰고(in-flight
// 가드), 폴링을 멈추거나 다시 시작하면 진행 중이던 결과는 오래된
// 것으로 보고 버린다(상태가 과거로 되돌아가지 않게).

export class PollGate {
  private sequence = 0;
  private inFlight: number | null = null;

  /** 폴링 시작을 시도한다. 이미 진행 중이면 null(이번 차례 건너뜀). */
  tryBegin(): number | null {
    if (this.inFlight !== null) return null;
    this.sequence += 1;
    this.inFlight = this.sequence;
    return this.sequence;
  }

  /** 이 순번의 결과가 아직 최신인지(멈춤/재시작으로 무효화되지 않았는지). */
  isCurrent(sequence: number): boolean {
    return this.inFlight === sequence;
  }

  /** 폴링 종료. 자기 순번일 때만 in-flight를 푼다. */
  finish(sequence: number): void {
    if (this.inFlight === sequence) this.inFlight = null;
  }

  /** 진행 중인 폴링 결과를 오래된 것으로 무효화한다(멈춤/재시작 시). */
  invalidate(): void {
    this.inFlight = null;
    this.sequence += 1;
  }
}

/** PowerShell 폴링 간격. 프로세스 생성 비용을 감안해 5초로 둔다. */
export const POLL_INTERVAL_MS = 5000;
