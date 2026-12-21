// 업데이트 직후 크래시 루프 감지(순수 로직).
//
// asar 교체 직후 도우미가 부팅 마커(boot-marker.json)를 남긴다.
// 앱이 정상 실행되면(렌더러 로드 후 일정 시간 생존, 또는 정상 종료)
// 마커를 지운다. 마커가 남은 채 프로세스가 죽으면 도우미가 attempts를
// 올리고 다시 켜며, MAX_BOOT_ATTEMPTS에 닿으면 .bak(이전 asar)으로
// 자동 복원한다. 도우미가 먼저 죽은 경우를 대비해 앱 시작 때도
// attempts를 확인해 복원 여부를 정한다.

export const MAX_BOOT_ATTEMPTS = 3;
/** 렌더러 로드 뒤 이만큼 살아 있으면 정상 실행으로 본다. */
export const BOOT_HEALTHY_AFTER_MS = 15_000;

export interface BootMarker {
  version: string;
  appliedAt: number;
  attempts: number;
}

export function parseBootMarker(raw: string | null): BootMarker | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BootMarker>;
    if (
      typeof parsed.version !== 'string' ||
      typeof parsed.appliedAt !== 'number' ||
      typeof parsed.attempts !== 'number'
    ) {
      return null;
    }
    return {
      version: parsed.version,
      appliedAt: parsed.appliedAt,
      attempts: Math.max(0, Math.floor(parsed.attempts)),
    };
  } catch {
    return null;
  }
}

export type BootDecision = 'none' | 'watch' | 'restore';

/**
 * 시작 시점 판단.
 * - 마커 없음/깨짐: none
 * - attempts가 상한 도달: restore (.bak 복원)
 * - 그 외: watch (정상 실행 확인 전까지 마커 유지)
 * 마커 버전과 현재 버전이 다르면 이미 복원됐거나 다른 업데이트가
 * 적용된 것으로 보고 none(마커는 호출 쪽이 정리한다).
 */
export function decideBoot(
  marker: BootMarker | null,
  currentVersion: string,
): BootDecision {
  if (!marker) return 'none';
  if (marker.version !== currentVersion) return 'none';
  if (marker.attempts >= MAX_BOOT_ATTEMPTS) return 'restore';
  return 'watch';
}
