// 서버 /app-config(공지·최소 버전·점검 모드) 판정 순수 로직.
// 기준은 OPERATIONS_D.md 2장. 핵심 원칙:
// - minVersionCode는 Android versionCode 기준이다. 웹은 항상 최신
//   배포를 받으므로 강제 업데이트 대상이 아니고, 공지·점검만 표시한다.
// - latestVersionKnown=false면 업데이트 안내를 띄우지 않는다
//   (서버가 최신 버전을 모른다고 정직하게 말한 상태).
// - 공지는 id 단위로 닫으면 다시 띄우지 않는다. 점검 모드에서는
//   닫아도 다음 실행에 다시 보인다(장애 안내를 놓치지 않게).

export interface AppConfigNotice {
  id: number;
  title: string;
  body: string;
}

export interface AppConfig {
  minVersionCode: number;
  latestVersionCode: number;
  latestVersionKnown?: boolean;
  maintenance?: boolean;
  notice: AppConfigNotice | null;
}

export type UpdateDecision = 'none' | 'recommended' | 'forced';

/** currentVersionCode가 null이면(웹 등) 강제/권장 모두 없음. */
export function decideUpdate(
  currentVersionCode: number | null,
  cfg: Pick<AppConfig, 'minVersionCode' | 'latestVersionCode' | 'latestVersionKnown'>,
): UpdateDecision {
  if (currentVersionCode === null || !Number.isInteger(currentVersionCode) || currentVersionCode <= 0) {
    return 'none';
  }
  if (cfg.minVersionCode > 0 && currentVersionCode < cfg.minVersionCode) return 'forced';
  if (
    cfg.latestVersionKnown === true &&
    cfg.latestVersionCode > currentVersionCode
  ) {
    return 'recommended';
  }
  return 'none';
}

export const DISMISSED_NOTICE_KEY = 'unm:dismissed-notice-id';

export function shouldShowNotice(
  cfg: Pick<AppConfig, 'notice' | 'maintenance'>,
  dismissedNoticeId: number | null,
): boolean {
  if (!cfg.notice) return cfg.maintenance === true;
  if (cfg.maintenance === true) return true;
  return cfg.notice.id !== dismissedNoticeId;
}

export function loadDismissedNoticeId(
  storage: Pick<Storage, 'getItem'>,
): number | null {
  try {
    const raw = storage.getItem(DISMISSED_NOTICE_KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function saveDismissedNoticeId(
  storage: Pick<Storage, 'setItem'>,
  id: number,
): void {
  try {
    storage.setItem(DISMISSED_NOTICE_KEY, String(id));
  } catch {
    /* 저장 실패해도 이번 실행에서만 닫힌 것으로 충분하다 */
  }
}
