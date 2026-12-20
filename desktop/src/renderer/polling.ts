// 적응형 폴링 + 이벤트 수신 transport 추상화.
//
// 목적: 무료 티어 요청 수를 줄이되, 대화가 오가는 동안의 체감 지연은
// 지금(15초)과 같게 유지한다.
// - 최근 변화(이벤트 수신)나 내 활동(탭/키 입력·포커스·온라인 복귀)이
//   있으면 빠른 간격을 유지하고, 조용해지면 단계적으로 간격을 넓힌다.
// - 화면이 숨으면(document.hidden) 폴링을 멈춘다. 단, 앱 밖 알림을
//   켠 경우에만 느린 간격으로 계속 받아 알림이 닿게 한다.
// - 복귀(visible)하면 즉시 1회 받는다.
// - 실패하면 지수 백오프하고, 온라인 복귀 시 즉시 재시도한다.
// - 같은 동기화 요청이 겹치면 하나로 합친다(CoalescedRunner).
//
// presence heartbeat: 별도 heartbeat 요청은 없다. 인증된 요청 자체가
// 서버의 마지막 활동 시각을 갱신하므로(서버는 5분 이상 지났을 때만
// 기록), 이벤트/동기화 폴링이 heartbeat를 겸한다. 그래서 모든 간격
// 상한은 서버 online 판정 창(15분)보다 훨씬 짧게 잡혀 있다. 숨김
// 상태로 멈추면 15분 뒤 자리비움으로 보이는 것이 의도된 동작이다.
//
// 유료 전환 시에는 POLLING_CONFIG 값만 바꾸면 된다(예: 상한 축소).
// 웹소켓(Durable Objects)으로 바꿀 때는 createEventTransport 팩토리만
// WebSocket 구현으로 교체한다. 호출 쪽은 EventTransport 인터페이스만
// 알고, 폴링 세부사항을 모른다.

/** 무신호 시간(idle) 구간별 폴링 간격. idleUntilMs 오름차순. */
export interface PollTier {
  /** 마지막 신호(변화/활동) 후 이 시간 미만이면 intervalMs로 돈다. */
  idleUntilMs: number;
  intervalMs: number;
}

export interface PollScheduleConfig {
  tiers: readonly PollTier[];
  /**
   * 숨김 상태 간격. null이면 숨김에서 완전히 멈춘다.
   * 숫자가 있어도 shouldPollHidden()이 false면 멈춘다(알림 끈 경우).
   */
  hiddenIntervalMs: number | null;
  /** 연속 실패 시 백오프 상한. */
  errorBackoffMaxMs: number;
  /** 동시 접속 클라이언트가 같은 순간에 몰리지 않게 ±비율로 흔든다. */
  jitterRatio: number;
}

export const POLLING_CONFIG = {
  /** 채팅·공·커지기 이벤트. 활성 구간은 기존 15초 그대로다. */
  events: {
    tiers: [
      { idleUntilMs: 60_000, intervalMs: 15_000 },
      { idleUntilMs: 180_000, intervalMs: 30_000 },
      { idleUntilMs: Infinity, intervalMs: 60_000 },
    ],
    // 앱 밖 알림을 켠 경우에만 이 간격으로 숨김 중에도 받는다.
    // 브라우저의 숨김 탭 타이머 제한(최소 1분)과도 맞는다.
    hiddenIntervalMs: 60_000,
    errorBackoffMaxMs: 120_000,
    jitterRatio: 0.1,
  },
  /** 그룹 멤버·presence·친구 목록 동기화. 활성 구간은 기존 30초 그대로다. */
  sync: {
    tiers: [
      { idleUntilMs: 60_000, intervalMs: 30_000 },
      { idleUntilMs: 180_000, intervalMs: 60_000 },
      { idleUntilMs: Infinity, intervalMs: 120_000 },
    ],
    hiddenIntervalMs: null,
    errorBackoffMaxMs: 120_000,
    jitterRatio: 0.1,
  },
  /** 서버 presence online 판정 창. 모든 간격 상한은 이보다 짧아야 한다. */
  presenceOnlineWindowMs: 15 * 60_000,
} as const satisfies {
  events: PollScheduleConfig;
  sync: PollScheduleConfig;
  presenceOnlineWindowMs: number;
};

/** 마지막 신호 후 idleMs가 지났을 때의 기본 간격(단계 확대 + 상한). */
export function intervalForIdle(
  config: PollScheduleConfig,
  idleMs: number,
): number {
  for (const tier of config.tiers) {
    if (idleMs < tier.idleUntilMs) return tier.intervalMs;
  }
  return config.tiers[config.tiers.length - 1].intervalMs;
}

function applyJitter(ms: number, ratio: number, random: () => number): number {
  if (ratio <= 0) return ms;
  const factor = 1 + (random() * 2 - 1) * ratio;
  return Math.max(0, Math.round(ms * factor));
}

/**
 * 다음 폴링까지의 지연. null이면 다음 폴링을 예약하지 않는다(숨김 중단).
 * 실패가 이어지면 기본 간격보다 짧아지지 않게 지수 백오프한다.
 */
export function nextPollDelay(args: {
  config: PollScheduleConfig;
  idleMs: number;
  hidden: boolean;
  pollHidden: boolean;
  errorStreak: number;
  random?: () => number;
}): number | null {
  const { config } = args;
  const random = args.random ?? Math.random;
  if (args.hidden) {
    if (!args.pollHidden || config.hiddenIntervalMs === null) return null;
    return applyJitter(config.hiddenIntervalMs, config.jitterRatio, random);
  }
  let delay = intervalForIdle(config, args.idleMs);
  if (args.errorStreak > 0) {
    const backoff = Math.min(
      config.errorBackoffMaxMs,
      config.tiers[0].intervalMs * 2 ** args.errorStreak,
    );
    delay = Math.max(delay, backoff);
  }
  return applyJitter(delay, config.jitterRatio, random);
}

/** 타이머·가시성·활동 신호를 주입 가능하게 분리한 실행 환경(테스트용). */
export interface PollerEnv {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  isHidden(): boolean;
  /** visibilitychange 구독. 해제 함수를 돌려준다. */
  onVisibilityChange(cb: () => void): () => void;
  /** 내 활동 신호(포인터/키 입력·포커스·온라인 복귀) 구독. */
  onActivity(cb: () => void): () => void;
  random(): number;
}

export function browserPollerEnv(): PollerEnv {
  return {
    now: () => Date.now(),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    isHidden: () => document.hidden,
    onVisibilityChange: (cb) => {
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    onActivity: (cb) => {
      const opts = { capture: true, passive: true } as const;
      window.addEventListener('pointerdown', cb, opts);
      window.addEventListener('keydown', cb, opts);
      window.addEventListener('focus', cb);
      window.addEventListener('online', cb);
      return () => {
        window.removeEventListener('pointerdown', cb, opts);
        window.removeEventListener('keydown', cb, opts);
        window.removeEventListener('focus', cb);
        window.removeEventListener('online', cb);
      };
    },
    random: () => Math.random(),
  };
}

export interface AdaptivePollerOptions {
  /** 한 번의 폴링. 변화가 있었으면 true(빠른 간격으로 복귀). 던지면 실패로 백오프. */
  task: () => Promise<boolean>;
  config: PollScheduleConfig;
  /** 숨김 상태에서도 느리게 계속 받을지(앱 밖 알림 켠 경우). 기본 false. */
  shouldPollHidden?: () => boolean;
  env?: PollerEnv;
}

/**
 * 적응형 폴링 루프. setInterval이 아니라 완료 후 다음을 예약하므로
 * 요청이 겹쳐 쌓이지 않는다(in-flight 1개 보장).
 */
export class AdaptivePoller {
  private readonly task: () => Promise<boolean>;
  private readonly config: PollScheduleConfig;
  private readonly shouldPollHidden: () => boolean;
  private readonly env: PollerEnv;
  private running = false;
  private inFlight = false;
  private wakeQueued = false;
  private timer: unknown = null;
  private scheduledAt: number | null = null;
  private lastSignalAt = 0;
  private lastRunStartedAt: number | null = null;
  private errorStreak = 0;
  private disposers: Array<() => void> = [];

  constructor(opts: AdaptivePollerOptions) {
    this.task = opts.task;
    this.config = opts.config;
    this.shouldPollHidden = opts.shouldPollHidden ?? (() => false);
    this.env = opts.env ?? browserPollerEnv();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastSignalAt = this.env.now();
    this.errorStreak = 0;
    this.disposers = [
      this.env.onVisibilityChange(() => this.handleVisibility()),
      this.env.onActivity(() => this.noteActivity()),
    ];
    void this.run();
  }

  stop(): void {
    this.running = false;
    this.wakeQueued = false;
    this.clearTimer();
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
  }

  /** 즉시 1회 실행한다(화면 복귀·로그인·온라인 복귀 등). 겹치면 1회로 합친다. */
  wake(): void {
    this.lastSignalAt = this.env.now();
    if (!this.running) return;
    if (this.inFlight) {
      this.wakeQueued = true;
      return;
    }
    this.clearTimer();
    void this.run();
  }

  /**
   * 내 활동 신호. 빠른 간격 기준으로 이미 늦었으면 즉시 받고,
   * 아니면 예정된 느린 예약을 빠른 간격 시점으로 앞당긴다.
   */
  noteActivity(): void {
    const now = this.env.now();
    this.lastSignalAt = now;
    if (!this.running || this.inFlight || this.env.isHidden()) return;
    const activeMs = this.config.tiers[0].intervalMs;
    const dueAt =
      this.lastRunStartedAt === null ? now : this.lastRunStartedAt + activeMs;
    if (this.scheduledAt === null) {
      // 숨김 중단 등으로 예약이 없는데 보이게 된 경우 등.
      this.scheduleAt(dueAt);
    } else if (this.scheduledAt > dueAt) {
      this.scheduleAt(dueAt);
    }
  }

  private handleVisibility(): void {
    if (!this.running) return;
    if (this.env.isHidden()) {
      // 진행 중이면 끝나고 나서 숨김 규칙으로 예약한다.
      if (!this.inFlight) {
        this.clearTimer();
        this.scheduleNext();
      }
    } else {
      this.wake();
    }
  }

  private async run(): Promise<void> {
    if (!this.running) return;
    if (this.inFlight) {
      this.wakeQueued = true;
      return;
    }
    this.inFlight = true;
    this.clearTimer();
    this.lastRunStartedAt = this.env.now();
    let changed = false;
    try {
      changed = await this.task();
      this.errorStreak = 0;
    } catch {
      this.errorStreak += 1;
    }
    this.inFlight = false;
    if (!this.running) return;
    if (changed) this.lastSignalAt = this.env.now();
    if (this.wakeQueued) {
      this.wakeQueued = false;
      // 숨김 중단 상태에서는 복귀 때 wake가 다시 오므로 여기서 버린다.
      if (!this.env.isHidden() || this.shouldPollHidden()) {
        void this.run();
        return;
      }
    }
    this.scheduleNext();
  }

  private scheduleNext(): void {
    const now = this.env.now();
    const delay = nextPollDelay({
      config: this.config,
      idleMs: now - this.lastSignalAt,
      hidden: this.env.isHidden(),
      pollHidden: this.shouldPollHidden(),
      errorStreak: this.errorStreak,
      random: this.env.random,
    });
    if (delay === null) {
      this.scheduledAt = null;
      return;
    }
    this.scheduleAt(now + delay);
  }

  private scheduleAt(at: number): void {
    this.clearTimer();
    this.scheduledAt = at;
    this.timer = this.env.setTimeout(
      () => {
        this.timer = null;
        this.scheduledAt = null;
        void this.run();
      },
      Math.max(0, at - this.env.now()),
    );
  }

  private clearTimer(): void {
    if (this.timer !== null) this.env.clearTimeout(this.timer);
    this.timer = null;
    this.scheduledAt = null;
  }
}

/**
 * 같은 동기화 요청 합치기. 진행 중일 때 또 부르면:
 * - trailing=false(주기 폴링): 진행 중인 요청에 합류한다(새 요청 없음).
 * - trailing=true(기본, 명시적 새로고침): 끝나고 정확히 1회 더 실행해
 *   호출 시점 이후의 상태를 보장한다. 여러 번 불러도 추가 실행은 1회다.
 */
export class CoalescedRunner<T> {
  private current: Promise<T> | null = null;
  private trailing: Promise<T> | null = null;

  constructor(private readonly fn: () => Promise<T>) {}

  get inFlight(): boolean {
    return this.current !== null;
  }

  run(opts: { trailing?: boolean } = {}): Promise<T> {
    if (!this.current) return this.start();
    if (opts.trailing === false) return this.current;
    if (!this.trailing) {
      const rerun = () => {
        this.trailing = null;
        return this.start();
      };
      this.trailing = this.current.then(rerun, rerun);
    }
    return this.trailing;
  }

  private start(): Promise<T> {
    const promise = (async () => this.fn())();
    this.current = promise;
    const clear = () => {
      if (this.current === promise) this.current = null;
    };
    promise.then(clear, clear);
    return promise;
  }
}

/**
 * 이벤트 수신 transport. 지금은 폴링 구현이지만, 호출 쪽은 이
 * 인터페이스만 보므로 나중에 웹소켓(Durable Objects) 구현으로
 * createEventTransport 팩토리만 바꿔 교체할 수 있다.
 */
export interface EventTransport<E> {
  start(onEvents: (events: E[]) => void): void;
  stop(): void;
  /** 즉시 1회 수신 시도(복귀·로그인 등). 웹소켓에서는 재연결/동기화에 해당. */
  wake(): void;
  /** 내 활동 신호(빠른 수신 유지). 웹소켓에서는 무시해도 된다. */
  noteActivity(): void;
}

export interface PollingEventTransportOptions<E> {
  fetchEvents: () => Promise<E[]>;
  config?: PollScheduleConfig;
  shouldPollHidden?: () => boolean;
  env?: PollerEnv;
}

export class PollingEventTransport<E> implements EventTransport<E> {
  private poller: AdaptivePoller | null = null;

  constructor(private readonly opts: PollingEventTransportOptions<E>) {}

  start(onEvents: (events: E[]) => void): void {
    this.stop();
    this.poller = new AdaptivePoller({
      config: this.opts.config ?? POLLING_CONFIG.events,
      shouldPollHidden: this.opts.shouldPollHidden,
      env: this.opts.env,
      task: async () => {
        const events = await this.opts.fetchEvents();
        if (events.length > 0) {
          try {
            onEvents(events);
          } catch {
            // 핸들러 오류로 폴링 루프까지 멈추지 않는다(커서는 이미 전진).
          }
        }
        return events.length > 0;
      },
    });
    this.poller.start();
  }

  stop(): void {
    this.poller?.stop();
    this.poller = null;
  }

  wake(): void {
    this.poller?.wake();
  }

  noteActivity(): void {
    this.poller?.noteActivity();
  }
}

/** 이벤트 transport 교체 지점. 웹소켓 도입 시 여기만 바꾼다. */
export function createEventTransport<E>(
  opts: PollingEventTransportOptions<E>,
): EventTransport<E> {
  return new PollingEventTransport(opts);
}
