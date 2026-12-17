// 포그라운드 앱 분류와 활동 확정 규칙 (MASTER_PLAN §5.3~5.5).
// 원칙: 프로세스 이름만 읽고 창 제목은 읽지 않는다. 분류 직후 원본은 버리고,
// 기기 밖(렌더러 포함)으로 나가는 것은 카테고리 라벨 또는 허용된 앱 라벨뿐이다.
// 활동 히스토리는 어디에도 저장하지 않는다.

export type Category =
  | '브라우징 중'
  | '문서 작업 중'
  | '코딩 중'
  | '회의 중'
  | '음악 듣는 중'
  | '쉬는 중';

interface AppRule {
  category: Category;
  /** 앱 이름 표시를 허용했을 때 쓸 라벨 (화이트리스트) */
  label: string;
}

// 화이트리스트: 여기 없는 앱은 표시를 만들지 않는다 (미등록 앱은 칩 없음)
const APP_RULES: Record<string, AppRule> = {
  chrome: { category: '브라우징 중', label: 'Chrome 하는 중' },
  msedge: { category: '브라우징 중', label: 'Edge 하는 중' },
  firefox: { category: '브라우징 중', label: 'Firefox 하는 중' },
  whale: { category: '브라우징 중', label: 'Whale 하는 중' },
  code: { category: '코딩 중', label: 'VS Code 하는 중' },
  cursor: { category: '코딩 중', label: 'Cursor 하는 중' },
  idea64: { category: '코딩 중', label: 'IntelliJ 하는 중' },
  windowsterminal: { category: '코딩 중', label: '터미널 하는 중' },
  winword: { category: '문서 작업 중', label: 'Word 하는 중' },
  excel: { category: '문서 작업 중', label: 'Excel 하는 중' },
  powerpnt: { category: '문서 작업 중', label: 'PowerPoint 하는 중' },
  hwp: { category: '문서 작업 중', label: '한글 하는 중' },
  notion: { category: '문서 작업 중', label: 'Notion 하는 중' },
  obsidian: { category: '문서 작업 중', label: 'Obsidian 하는 중' },
  zoom: { category: '회의 중', label: 'Zoom 회의 중' },
  teams: { category: '회의 중', label: 'Teams 회의 중' },
  'ms-teams': { category: '회의 중', label: 'Teams 회의 중' },
  spotify: { category: '음악 듣는 중', label: 'Spotify 듣는 중' },
  melon: { category: '음악 듣는 중', label: '멜론 듣는 중' },
  vlc: { category: '쉬는 중', label: '영상 보는 중' },
};

// 민감 카테고리: 사용자가 앱 이름 표시를 켰어도 표시 없음으로 강제 강등, 즉시 제거 (§5.4)
const SENSITIVE = new Set([
  // 금융·결제
  'kakaobank', 'toss', 'kb', 'shinhan', 'hana', 'woori', 'nhbank',
  // 비밀번호 관리자
  '1password', 'bitwarden', 'keepass', 'lastpass',
  // 개인 메신저·메일
  'kakaotalk', 'telegram', 'discord', 'outlook', 'thunderbird',
  // 구직·의료·기타 민감은 웹 내부라 데스크톱 감지 대상이 아니지만, 알려진 실행 파일은 막는다
  'saramin', 'jobkorea',
]);

export type Classification =
  | { kind: 'known'; category: Category; label: string }
  | { kind: 'sensitive' }
  | { kind: 'unknown' };

export function classifyProcess(processName: string | null): Classification {
  if (!processName) return { kind: 'unknown' };
  const name = processName.toLowerCase().replace(/\.exe$/, '').trim();
  if (SENSITIVE.has(name)) return { kind: 'sensitive' };
  const rule = APP_RULES[name];
  if (!rule) return { kind: 'unknown' };
  return { kind: 'known', category: rule.category, label: rule.label };
}

export interface ConfirmerOptions {
  /** 포그라운드 변경 후 이 시간 이상 지속돼야 확정 (§5.5: 60초) */
  confirmMs?: number;
  /** 확정된 표시는 최소 이 시간 유지 (§5.5: 5분). 민감 전이는 예외로 즉시 제거 */
  minHoldMs?: number;
}

/**
 * 활동 확정 상태 기계.
 * - 새 활동은 confirmMs 이상 지속돼야 표시로 확정된다(잠깐 스친 앱은 보이지 않음).
 * - 확정된 표시는 minHoldMs 동안 유지된다.
 * - 민감 카테고리로 전이하면 최소 유지와 무관하게 즉시 제거한다.
 * - 미등록/감지 불가는 표시를 만들지 않으며, 유지 시간이 지나면 사라진다.
 */
export class ActivityConfirmer {
  private confirmed: Classification | null = null;
  private confirmedAt = 0;
  private candidate: Classification | null = null;
  private candidateSince = 0;
  private readonly confirmMs: number;
  private readonly minHoldMs: number;

  constructor(opts: ConfirmerOptions = {}) {
    this.confirmMs = opts.confirmMs ?? 60_000;
    this.minHoldMs = opts.minHoldMs ?? 300_000;
  }

  /** 현재 표시할 분류(없으면 null)를 반환한다. now는 ms epoch. */
  observe(c: Classification, now: number): Classification | null {
    if (c.kind === 'sensitive') {
      this.confirmed = null;
      this.candidate = null;
      return null;
    }
    const same = (a: Classification | null, b: Classification) =>
      a !== null && a.kind === b.kind &&
      (a.kind !== 'known' || (b.kind === 'known' && a.label === b.label));

    if (same(this.confirmed, c)) {
      this.candidate = null;
      return this.confirmed;
    }
    if (!same(this.candidate, c)) {
      this.candidate = c;
      this.candidateSince = now;
    }
    const candidateReady = now - this.candidateSince >= this.confirmMs;
    const holdExpired = this.confirmed === null || now - this.confirmedAt >= this.minHoldMs;
    if (candidateReady && holdExpired) {
      this.confirmed = c.kind === 'known' ? c : null;
      this.confirmedAt = now;
      this.candidate = null;
      return this.confirmed;
    }
    // 아직 확정 전: 기존 표시를 유지한다(없으면 없음)
    return this.confirmed;
  }

  reset(): void {
    this.confirmed = null;
    this.candidate = null;
  }
}

/** 설정에 따라 최종 말풍선 문구를 만든다. 공유 OFF면 수동 상태도 표시하지 않는다. */
export function activityLabel(
  confirmed: Classification | null,
  settings: { sharing: boolean; allowAppName: boolean; manualStatus: string | null },
): string | null {
  if (!settings.sharing) return null;
  if (confirmed && confirmed.kind === 'known') {
    return settings.allowAppName ? confirmed.label : confirmed.category;
  }
  return settings.manualStatus;
}
