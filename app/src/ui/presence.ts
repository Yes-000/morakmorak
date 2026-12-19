// 내 캐릭터 상태(활동중/자리비움/오프라인) 자동 판정.
// 기본값은 자동: 탭이 보이고 최근에 만졌으면 활동중, 탭을 숨기거나
// awayMinutes 동안 무상호작용이면 자리비움, 1시간 무상호작용이면
// 오프라인. 사용자가 상태 버튼을 직접 누르면 수동으로 고정되고
// (prefs.presenceMode='manual'), '자동'을 다시 누를 때까지 유지된다.
// 판정 자체는 순수 함수(judgePresence)로 분리해 테스트하고, 브라우저
// 신호 수집(상호작용·visibilitychange·주기 타이머)은 훅이 맡는다.
import { useEffect, useRef, useState } from 'react';
import type { Presence, PresenceMode } from './prefs';

/** 무상호작용이 이만큼 이어지면 오프라인으로 판정한다. */
export const OFFLINE_AFTER_MS = 60 * 60 * 1000;

export interface JudgePresenceInput {
  /** 탭이 지금 보이는지 (document.visibilityState === 'visible'). */
  visible: boolean;
  /** 마지막 상호작용 시각(ms epoch). */
  lastInteractAt: number;
  /** 현재 시각(ms epoch). */
  now: number;
  /**
   * 무상호작용 몇 분부터 자리비움으로 볼지(기존 설정 재사용, 기본 5).
   * 0이면 무상호작용만으로는 자리비움이 되지 않는다.
   * 단, 탭을 숨긴 경우의 자리비움과 1시간 오프라인은 0이어도 적용된다.
   */
  awayMinutes: number;
}

/**
 * 자동 판정 규칙(순수 함수):
 * - 무상호작용 1시간 이상 → 오프라인 (보이는 탭이어도, awayMinutes=0이어도)
 * - 탭 hidden → 자리비움 (숨긴 직후부터)
 * - 보이는 탭 + 무상호작용 awayMinutes 이상(awayMinutes>0일 때만) → 자리비움
 * - 그 외(보이는 탭 + 최근 상호작용) → 활동중
 */
export function judgePresence(input: JudgePresenceInput): Presence {
  const idleMs = Math.max(0, input.now - input.lastInteractAt);
  if (idleMs >= OFFLINE_AFTER_MS) return 'offline';
  if (!input.visible) return 'away';
  if (
    Number.isFinite(input.awayMinutes) &&
    input.awayMinutes > 0 &&
    idleMs >= input.awayMinutes * 60_000
  ) {
    return 'away';
  }
  return 'online';
}

/** 자동 판정값과 수동 고정값 중 지금 유효한 상태를 고른다. */
export function resolvePresence(
  mode: PresenceMode,
  manualPresence: Presence,
  autoPresence: Presence,
): Presence {
  return mode === 'manual' ? manualPresence : autoPresence;
}

function judgeNow(lastInteractAt: number, awayMinutes: number): Presence {
  return judgePresence({
    visible: typeof document === 'undefined' || document.visibilityState === 'visible',
    lastInteractAt,
    now: Date.now(),
    awayMinutes,
  });
}

/**
 * 유효 상태를 돌려주는 훅. 앱 최상위에서 한 번만 호출해 무대·설정·
 * 친구 화면이 같은 값을 공유한다.
 *
 * - 상호작용(pointerdown/keydown/wheel)은 앱 어디에서든 활동으로 센다.
 * - 탭으로 돌아오는 것(visibilitychange → visible) 자체도 활동으로
 *   센다. 오래 숨겨 오프라인이었어도 돌아오면 바로 활동중이 된다.
 * - 수동 모드에서도 판정은 계속 갱신해, 자동으로 복귀하면 즉시 맞는다.
 */
export function useEffectivePresence(prefs: {
  presenceMode: PresenceMode;
  presence: Presence;
  awayMinutes: number;
}): Presence {
  const lastInteractRef = useRef(Date.now());
  const awayMinutesRef = useRef(prefs.awayMinutes);
  awayMinutesRef.current = prefs.awayMinutes;
  const [autoPresence, setAutoPresence] = useState<Presence>(() =>
    judgeNow(lastInteractRef.current, prefs.awayMinutes),
  );
  const autoRef = useRef(autoPresence);

  useEffect(() => {
    const evaluate = () => {
      const next = judgeNow(lastInteractRef.current, awayMinutesRef.current);
      if (next !== autoRef.current) {
        autoRef.current = next;
        setAutoPresence(next);
      }
    };
    const interact = () => {
      lastInteractRef.current = Date.now();
      evaluate();
    };
    const onVisibility = () => {
      // 돌아온 순간은 활동으로 센다. 숨긴 순간은 즉시 자리비움 재판정.
      if (document.visibilityState === 'visible') lastInteractRef.current = Date.now();
      evaluate();
    };
    window.addEventListener('pointerdown', interact, { passive: true });
    window.addEventListener('keydown', interact);
    window.addEventListener('wheel', interact, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    // 무상호작용 경과(자리비움/오프라인 전환)는 주기적으로 재판정한다.
    const timer = window.setInterval(evaluate, 5_000);
    evaluate();
    return () => {
      window.removeEventListener('pointerdown', interact);
      window.removeEventListener('keydown', interact);
      window.removeEventListener('wheel', interact);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, []);

  // awayMinutes 설정을 바꾸면 타이머를 기다리지 않고 바로 재판정한다.
  useEffect(() => {
    const next = judgeNow(lastInteractRef.current, prefs.awayMinutes);
    if (next !== autoRef.current) {
      autoRef.current = next;
      setAutoPresence(next);
    }
  }, [prefs.awayMinutes]);

  return resolvePresence(prefs.presenceMode, prefs.presence, autoPresence);
}
