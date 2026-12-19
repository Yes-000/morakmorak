// 무대 스냅샷 카드 계획: 개수·페이스메이커는 기본 제외이고
// 명시 선택했을 때만 포함한다. 개수·시각·활동이 기본 공유에
// 새어 나가지 않게 포함 여부를 여기서 한 번에 결정한다.

export interface SnapshotOptions {
  /** 개수 포함(명시 선택 시만 true) */
  includeCount?: boolean;
  /** 요즘의 나 포함(명시 선택 시만 true) */
  includePacemaker?: boolean;
}

export interface SnapshotPlan {
  includeCount: boolean;
  includePacemaker: boolean;
}

export function snapshotPlan(options: SnapshotOptions = {}): SnapshotPlan {
  return {
    includeCount: options.includeCount === true,
    includePacemaker: options.includePacemaker === true,
  };
}
