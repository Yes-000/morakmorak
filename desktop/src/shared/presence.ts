// 캐릭터 상태(활동중/자리비움/오프라인) 판정. 렌더러·메인 프로세스와 분리한
// 순수 함수라 단위 테스트한다.
//
// 규칙:
// - 기본은 자동(presenceMode: 'auto'). 수동으로 고르면 그 값을 유지한다.
// - 자동: 무입력(유휴)이 awayMinutes(기본 5분)에 닿으면 자리비움,
//   1시간에 닿으면 오프라인. awayMinutes가 0이면 자리비움 전환만 끄고
//   1시간 오프라인은 그대로 적용한다.
// - 유휴 시간은 "가장 최근 활동" 기준이다. 시스템 전체 입력
//   (Electron powerMonitor.getSystemIdleTime)과 이 창 안 상호작용 중
//   더 최근인 쪽을 쓴다. 다른 앱에서 일하는 동안 이 창을 안 건드려도
//   활동중으로 남고, 이 창을 건드리면 시스템 값이 늦게 와도 바로 복귀한다.
// - 시스템 유휴를 못 받는 환경(웹 미리보기 등)에서는 이 창 안 상호작용만으로
//   판정한다. 그 경우 다른 앱 작업은 보이지 않는 한계가 있다.

export type PresenceState = 'online' | 'away' | 'offline';
export type PresenceMode = 'auto' | 'manual';

export const PRESENCE_LABEL: Record<PresenceState, string> = {
  online: '활동중',
  away: '자리비움',
  offline: '오프라인',
};

/** 자동 판정에서 오프라인으로 넘어가는 무입력 시간(1시간) */
export const OFFLINE_IDLE_MS = 60 * 60_000;

export interface IdleInput {
  nowMs: number;
  /** 이 창 안에서 마지막으로 상호작용한 시각(ms). 없으면 null */
  lastInteractionAtMs: number | null;
  /** powerMonitor.getSystemIdleTime() 값(초). 못 받았으면 null */
  systemIdleSeconds: number | null;
  /** systemIdleSeconds를 받은 시각(ms). 받은 뒤 지난 시간만큼 유휴를 이어 센다 */
  systemIdleReceivedAtMs: number | null;
}

/**
 * 유효 유휴 시간(ms). 아는 신호가 하나도 없으면 Infinity(오래 비운 것으로 본다).
 * 미래 시각·깨진 값은 0/무시로 보정한다.
 */
export function effectiveIdleMs(input: IdleInput): number {
  const candidates: number[] = [];

  if (input.lastInteractionAtMs !== null && Number.isFinite(input.lastInteractionAtMs)) {
    candidates.push(Math.max(0, input.nowMs - input.lastInteractionAtMs));
  }

  if (
    input.systemIdleSeconds !== null &&
    Number.isFinite(input.systemIdleSeconds) &&
    input.systemIdleSeconds >= 0
  ) {
    const receivedAt =
      input.systemIdleReceivedAtMs !== null && Number.isFinite(input.systemIdleReceivedAtMs)
        ? input.systemIdleReceivedAtMs
        : input.nowMs;
    const sinceReceived = Math.max(0, input.nowMs - receivedAt);
    candidates.push(input.systemIdleSeconds * 1000 + sinceReceived);
  }

  if (candidates.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...candidates);
}

/** 유휴 시간으로 자동 상태를 판정한다. 경계값(정확히 기준 시간)은 전환된 쪽이다. */
export function judgeAutoPresence(idleMs: number, awayMinutes: number): PresenceState {
  if (idleMs >= OFFLINE_IDLE_MS) return 'offline';
  if (awayMinutes > 0 && idleMs >= awayMinutes * 60_000) return 'away';
  return 'online';
}

export interface ResolvePresenceInput {
  mode: PresenceMode;
  /** 수동으로 골라 둔 상태. 자동 모드에서도 보존돼 수동 복귀 시 그대로 쓴다 */
  manualPresence: PresenceState;
  /** judgeAutoPresence 결과 */
  autoPresence: PresenceState;
}

/** 실제로 캐릭터에 표시할 유효 상태. 수동 모드에서는 자동 판정이 끼어들지 않는다. */
export function resolveEffectivePresence(input: ResolvePresenceInput): PresenceState {
  return input.mode === 'manual' ? input.manualPresence : input.autoPresence;
}
