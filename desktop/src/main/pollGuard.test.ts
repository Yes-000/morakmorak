import { describe, expect, it } from 'vitest';
import { POLL_INTERVAL_MS, PollGate } from './pollGuard';

describe('PowerShell 폴링 가드', () => {
  it('진행 중에는 다음 폴링을 건너뛴다(in-flight 가드)', () => {
    const gate = new PollGate();
    const first = gate.tryBegin();
    expect(first).not.toBeNull();
    expect(gate.tryBegin()).toBeNull();
    gate.finish(first!);
    expect(gate.tryBegin()).not.toBeNull();
  });

  it('멈춤(invalidate) 뒤 도착한 오래된 결과는 최신이 아니다', () => {
    const gate = new PollGate();
    const seq = gate.tryBegin()!;
    gate.invalidate();
    expect(gate.isCurrent(seq)).toBe(false);
    // 재시작한 폴링은 새 순번으로 진행된다
    const next = gate.tryBegin()!;
    expect(next).not.toBe(seq);
    expect(gate.isCurrent(next)).toBe(true);
    // 오래된 폴링의 finish가 새 폴링을 풀지 않는다
    gate.finish(seq);
    expect(gate.isCurrent(next)).toBe(true);
    expect(gate.tryBegin()).toBeNull();
  });

  it('폴링 간격은 5초다', () => {
    expect(POLL_INTERVAL_MS).toBe(5000);
  });
});
