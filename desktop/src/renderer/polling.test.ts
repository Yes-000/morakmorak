import { describe, expect, it } from 'vitest';
import {
  AdaptivePoller,
  CoalescedRunner,
  POLLING_CONFIG,
  PollingEventTransport,
  createEventTransport,
  intervalForIdle,
  nextPollDelay,
  type PollerEnv,
} from './polling';

/** 수동 시계 + 타이머 큐. advance로 시간을 흘리고 마이크로태스크를 비운다. */
class FakeEnv implements PollerEnv {
  nowMs = 0;
  hidden = false;
  private seq = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  private visibilityCbs = new Set<() => void>();
  private activityCbs = new Set<() => void>();

  now(): number {
    return this.nowMs;
  }
  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq;
    this.timers.set(id, { at: this.nowMs + ms, fn });
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }
  isHidden(): boolean {
    return this.hidden;
  }
  onVisibilityChange(cb: () => void): () => void {
    this.visibilityCbs.add(cb);
    return () => this.visibilityCbs.delete(cb);
  }
  onActivity(cb: () => void): () => void {
    this.activityCbs.add(cb);
    return () => this.activityCbs.delete(cb);
  }
  random(): number {
    return 0.5; // 지터 factor 1.0
  }
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    for (const cb of this.visibilityCbs) cb();
  }
  emitActivity(): void {
    for (const cb of this.activityCbs) cb();
  }
  async advance(ms: number): Promise<void> {
    const target = this.nowMs + ms;
    for (;;) {
      let nextId: number | null = null;
      let nextAt = Infinity;
      for (const [id, t] of this.timers) {
        if (t.at <= target && t.at < nextAt) {
          nextId = id;
          nextAt = t.at;
        }
      }
      if (nextId === null) break;
      const timer = this.timers.get(nextId)!;
      this.timers.delete(nextId);
      this.nowMs = timer.at;
      timer.fn();
      await flush();
    }
    this.nowMs = target;
    await flush();
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('POLLING_CONFIG', () => {
  it('활성 구간 간격은 기존과 같다(이벤트 15초, 동기화 30초)', () => {
    expect(POLLING_CONFIG.events.tiers[0].intervalMs).toBe(15_000);
    expect(POLLING_CONFIG.sync.tiers[0].intervalMs).toBe(30_000);
  });

  it('모든 간격 상한이 presence online 창(15분)보다 짧다(heartbeat 겸용)', () => {
    for (const config of [POLLING_CONFIG.events, POLLING_CONFIG.sync]) {
      for (const tier of config.tiers) {
        expect(tier.intervalMs).toBeLessThan(POLLING_CONFIG.presenceOnlineWindowMs);
      }
      if (config.hiddenIntervalMs !== null) {
        expect(config.hiddenIntervalMs).toBeLessThan(
          POLLING_CONFIG.presenceOnlineWindowMs,
        );
      }
      expect(config.errorBackoffMaxMs).toBeLessThan(
        POLLING_CONFIG.presenceOnlineWindowMs,
      );
    }
  });
});

describe('intervalForIdle / nextPollDelay', () => {
  const events = POLLING_CONFIG.events;

  it('조용해지면 단계적으로 넓어지고 상한에서 멈춘다', () => {
    expect(intervalForIdle(events, 0)).toBe(15_000);
    expect(intervalForIdle(events, 59_999)).toBe(15_000);
    expect(intervalForIdle(events, 60_000)).toBe(30_000);
    expect(intervalForIdle(events, 179_999)).toBe(30_000);
    expect(intervalForIdle(events, 180_000)).toBe(60_000);
    expect(intervalForIdle(events, 86_400_000)).toBe(60_000);
  });

  it('숨김이면 중단(null), 알림 허용 시에만 느린 간격', () => {
    const base = { config: events, idleMs: 0, hidden: true, errorStreak: 0 };
    expect(nextPollDelay({ ...base, pollHidden: false })).toBeNull();
    expect(
      nextPollDelay({ ...base, pollHidden: true, random: () => 0.5 }),
    ).toBe(60_000);
    // 동기화는 숨김 간격 자체가 없어 알림과 무관하게 멈춘다.
    expect(
      nextPollDelay({ ...base, config: POLLING_CONFIG.sync, pollHidden: true }),
    ).toBeNull();
  });

  it('연속 실패 시 지수 백오프하고 상한을 넘지 않는다', () => {
    const delay = (errorStreak: number) =>
      nextPollDelay({
        config: events,
        idleMs: 0,
        hidden: false,
        pollHidden: false,
        errorStreak,
        random: () => 0.5,
      });
    expect(delay(1)).toBe(30_000);
    expect(delay(2)).toBe(60_000);
    expect(delay(3)).toBe(120_000);
    expect(delay(10)).toBe(120_000);
  });

  it('백오프가 idle 간격보다 짧아지지 않는다', () => {
    expect(
      nextPollDelay({
        config: events,
        idleMs: 999_999,
        hidden: false,
        pollHidden: false,
        errorStreak: 1,
        random: () => 0.5,
      }),
    ).toBe(60_000);
  });

  it('지터는 ±비율 안에 있다', () => {
    const base = {
      config: events,
      idleMs: 0,
      hidden: false,
      pollHidden: false,
      errorStreak: 0,
    };
    expect(nextPollDelay({ ...base, random: () => 0 })).toBe(13_500);
    expect(nextPollDelay({ ...base, random: () => 1 })).toBe(16_500);
  });
});

describe('AdaptivePoller', () => {
  it('시작 즉시 1회, 변화 없으면 간격이 점진 확대돼 상한에 닿는다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        return false;
      },
    });
    poller.start();
    await flush();
    await env.advance(600_000);
    poller.stop();
    // 0~60초: 15초 간격, 이후 30초, 180초 무신호부터 60초 상한.
    expect(runs).toEqual([
      0, 15_000, 30_000, 45_000, 60_000, 90_000, 120_000, 150_000, 180_000,
      240_000, 300_000, 360_000, 420_000, 480_000, 540_000, 600_000,
    ]);
  });

  it('변화가 있으면 빠른 간격으로 돌아온다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    let changedAt: number | null = null;
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        return env.now() === changedAt;
      },
    });
    poller.start();
    await flush();
    await env.advance(180_000); // 상한 구간 진입
    changedAt = 240_000;
    await env.advance(60_000); // 240초 실행에서 변화 수신
    await env.advance(45_000);
    poller.stop();
    expect(runs.slice(-4)).toEqual([240_000, 255_000, 270_000, 285_000]);
  });

  it('내 활동이 있으면 빠른 간격을 유지하고, 늦었으면 즉시 받는다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        return false;
      },
    });
    poller.start();
    await flush();
    // 10분 동안 30초마다 활동하면 계속 15초 간격이다.
    for (let i = 0; i < 20; i++) {
      await env.advance(30_000);
      env.emitActivity();
      await flush();
    }
    const activeRuns = runs.length;
    expect(activeRuns).toBeGreaterThanOrEqual(40);
    // 활동을 멈추면 다시 느려진다(고정 15초였다면 20회).
    await env.advance(300_000);
    const idleRuns = runs.length - activeRuns;
    expect(idleRuns).toBeLessThanOrEqual(10);
    // 느린 예약 중 활동하면 빠른 간격 시점으로 앞당겨 받는다(60초를 다 기다리지 않음).
    const before = runs.length;
    env.emitActivity();
    await flush();
    await env.advance(15_000);
    expect(runs.length).toBe(before + 1);
    poller.stop();
  });

  it('빠른 간격 기준으로 이미 늦은 뒤 활동하면 즉시 받는다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        return false;
      },
    });
    poller.start();
    await flush();
    await env.advance(230_000); // 상한 구간, 다음 예약은 240초
    env.emitActivity();
    await env.advance(0);
    expect(runs[runs.length - 1]).toBe(230_000);
    poller.stop();
  });

  it('숨기면 멈추고, 복귀하면 즉시 1회 받는다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        return false;
      },
    });
    poller.start();
    await flush();
    await env.advance(15_000);
    env.setHidden(true);
    await env.advance(600_000);
    expect(runs).toEqual([0, 15_000]);
    env.setHidden(false);
    await flush();
    expect(runs).toEqual([0, 15_000, 615_000]);
    poller.stop();
  });

  it('앱 밖 알림 허용 시 숨김 중에도 느린 간격으로 받는다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      shouldPollHidden: () => true,
      task: async () => {
        runs.push(env.now());
        return false;
      },
    });
    poller.start();
    await flush();
    env.setHidden(true);
    await env.advance(180_000);
    poller.stop();
    expect(runs).toEqual([0, 60_000, 120_000, 180_000]);
  });

  it('진행 중 wake 여러 번은 추가 실행 1회로 합쳐진다', async () => {
    const env = new FakeEnv();
    let calls = 0;
    let release: (() => void) | null = null;
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: () => {
        calls += 1;
        return new Promise<boolean>((resolve) => {
          release = () => resolve(false);
        });
      },
    });
    poller.start();
    await flush();
    poller.wake();
    poller.wake();
    poller.wake();
    release!();
    await flush();
    expect(calls).toBe(2);
    release!();
    await flush();
    await env.advance(15_000);
    expect(calls).toBe(3);
    poller.stop();
  });

  it('실패하면 백오프하고 성공하면 빠른 간격으로 복귀한다', async () => {
    const env = new FakeEnv();
    const runs: number[] = [];
    let failuresLeft = 3;
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        runs.push(env.now());
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          throw new Error('offline');
        }
        return false;
      },
    });
    poller.start();
    await flush();
    await env.advance(300_000);
    poller.stop();
    // 실패 3회: 30→60→120초 백오프, 성공 뒤 idle 기준(신호 없음)으로 예약.
    expect(runs.slice(0, 4)).toEqual([0, 30_000, 90_000, 210_000]);
  });

  it('stop 뒤에는 더 실행되지 않는다', async () => {
    const env = new FakeEnv();
    let calls = 0;
    const poller = new AdaptivePoller({
      config: POLLING_CONFIG.events,
      env,
      task: async () => {
        calls += 1;
        return false;
      },
    });
    poller.start();
    await flush();
    poller.stop();
    await env.advance(600_000);
    env.setHidden(false);
    env.emitActivity();
    await flush();
    expect(calls).toBe(1);
  });
});

describe('CoalescedRunner', () => {
  it('trailing=false 동시 호출은 진행 중 요청에 합류한다', async () => {
    let calls = 0;
    let release: ((v: number) => void) | null = null;
    const runner = new CoalescedRunner(
      () =>
        new Promise<number>((resolve) => {
          calls += 1;
          release = resolve;
        }),
    );
    const a = runner.run({ trailing: false });
    const b = runner.run({ trailing: false });
    expect(calls).toBe(1);
    release!(7);
    await expect(a).resolves.toBe(7);
    await expect(b).resolves.toBe(7);
    expect(runner.inFlight).toBe(false);
  });

  it('명시적 호출이 겹치면 끝나고 정확히 1회 더 실행한다', async () => {
    let calls = 0;
    const releases: Array<(v: number) => void> = [];
    const runner = new CoalescedRunner(
      () =>
        new Promise<number>((resolve) => {
          calls += 1;
          releases.push(resolve);
        }),
    );
    const first = runner.run();
    const second = runner.run();
    const third = runner.run();
    expect(calls).toBe(1);
    releases[0](1);
    await expect(first).resolves.toBe(1);
    await flush();
    expect(calls).toBe(2);
    releases[1](2);
    await expect(second).resolves.toBe(2);
    await expect(third).resolves.toBe(2);
    // 끝난 뒤 새 호출은 새로 실행한다.
    const fourth = runner.run();
    expect(calls).toBe(3);
    releases[2](3);
    await expect(fourth).resolves.toBe(3);
  });

  it('실패해도 trailing 실행은 이어진다', async () => {
    let calls = 0;
    const runner = new CoalescedRunner(async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return calls;
    });
    const first = runner.run();
    const second = runner.run();
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe(2);
  });
});

describe('PollingEventTransport', () => {
  it('이벤트가 있을 때만 핸들러를 부르고 빠른 간격을 유지한다', async () => {
    const env = new FakeEnv();
    const received: number[][] = [];
    let batch = 0;
    const transport = createEventTransport({
      env,
      fetchEvents: async () => {
        batch += 1;
        return batch <= 2 ? [batch] : [];
      },
    });
    transport.start((events) => received.push(events));
    await flush();
    await env.advance(45_000);
    transport.stop();
    expect(received).toEqual([[1], [2]]);
  });

  it('핸들러가 던져도 폴링은 계속된다', async () => {
    const env = new FakeEnv();
    let fetches = 0;
    const transport = new PollingEventTransport({
      env,
      fetchEvents: async () => {
        fetches += 1;
        return [fetches];
      },
    });
    transport.start(() => {
      throw new Error('handler boom');
    });
    await flush();
    await env.advance(30_000);
    transport.stop();
    expect(fetches).toBe(3);
  });

  it('wake는 즉시 1회 받는다', async () => {
    const env = new FakeEnv();
    let fetches = 0;
    const transport = createEventTransport({
      env,
      fetchEvents: async () => {
        fetches += 1;
        return [];
      },
    });
    transport.start(() => {});
    await flush();
    await env.advance(300_000); // 상한 구간
    const before = fetches;
    transport.wake();
    await flush();
    expect(fetches).toBe(before + 1);
    transport.stop();
  });
});
