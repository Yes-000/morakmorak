// 감연 메인감 위계 (PLAN_MAIN_FEEL_2026-12-18): 기능을 늘리지 않고
// 순서·기본값·빈도·연출만 재배열하는 순수 판정 모음.
// 옆 사람에게 보이는 무대 숨김(숫자 비표시·가림)은 건드리지 않는다.

// 설정 카테고리는 SIDEY_IA.md의 공통 순서를 따른다(바로 가기 키는
// 데스크톱 전용이라 모바일 웹에서는 제외). 순서는 모드와 무관하게
// 고정이고, 예전 "고급 설정" 접기에 있던 항목도 각 카테고리로 펼쳤다.
export type SettingsTab =
  | 'profile' | 'group' | 'record' | 'general' | 'display'
  | 'layout' | 'sound' | 'account' | 'info';
/** 예전 탭 id. 기존 호출부가 남아 있어도 새 카테고리로 이어준다. */
export type LegacySettingsTab =
  | SettingsTab | 'character' | 'history' | 'friends' | 'bubble' | 'stage';

const TAB_LABEL: Record<SettingsTab, string> = {
  profile: '내 프로필',
  group: '그룹',
  // 옆 사람이 볼 수 있는 화면이라 "감연"을 박지 않는다. 오늘 개수와
  // 대화 기록이 이 카테고리 안에 함께 있다.
  record: '기록',
  general: '일반',
  display: '표시',
  layout: '화면 배치',
  sound: '소리',
  account: '계정',
  info: '정보',
};

/** SIDEY_IA 공통 카테고리 순서. */
export const SETTINGS_CATEGORY_ORDER: SettingsTab[] = [
  'profile', 'group', 'record', 'general', 'display',
  'layout', 'sound', 'account', 'info',
];

const LEGACY_TAB: Record<string, SettingsTab> = {
  character: 'profile', history: 'record', friends: 'group',
  bubble: 'display', stage: 'layout',
};

/** 설정 카테고리 목록. 순서는 캠페인 온/오프와 무관하게 SIDEY_IA 공통 순서다. */
export function settingsTabs(): { id: SettingsTab; label: string }[] {
  return SETTINGS_CATEGORY_ORDER.map((id) => ({ id, label: TAB_LABEL[id] }));
}

/**
 * 설정을 열 때 기본 카테고리. 명시 지정(기록 버튼 등)이 있으면 그
 * 카테고리, 없으면 감연 캠페인이 켜져 있을 때만 기록, 기본(메신저)은 내 프로필.
 */
export function defaultSettingsTab(
  quitCampaign: boolean,
  initialTab?: LegacySettingsTab,
): SettingsTab {
  if (initialTab) return LEGACY_TAB[initialTab] ?? (initialTab as SettingsTab);
  return quitCampaign ? 'record' : 'profile';
}

/* ── 주민 자율 행동 빈도 하향 (F) ──────────────────────────────────
 * 요즘의 나를 시끄럽게 만드는 대신 주민을 조용하게 해 상대 위계를
 * 바꾼다. 조용히 모드(전부 끔)와는 별개의 빈도 상한이다. */

/** 주민 자율 말풍선 간격(ms, 주민별). 이전 24~42초에서 하향. */
export const AMBIENT_CHAT_INTERVAL_MS: readonly [number, number] = [48_000, 84_000];
/** 첫 자율 말풍선까지(ms). 이전 12~20초에서 하향, 시작 말풍선은 없음. */
export const AMBIENT_FIRST_CHAT_MS: readonly [number, number] = [24_000, 40_000];
/** 시그니처 행동 판정 주기(ms). 이전 9초에서 하향. */
export const SIGNATURE_TICK_MS = 18_000;
/** 시그니처 행동 발동 확률(판정 1회). 이전 0.6에서 하향. */
export const SIGNATURE_CHANCE = 0.35;
/** 시그니처 행동 주민별 쿨다운(ms). 이전 45~80초에서 하향. */
export const SIGNATURE_COOLDOWN_MS: readonly [number, number] = [90_000, 150_000];
/** 주민 생활(옆에 앉기·공 주워 오기) 시도 주기(ms). 이전 50초에서 하향. */
export const RESIDENT_LIFE_ATTEMPT_MS = 90_000;
/** 주민 생활 첫 시도까지(ms). 이전 14초에서 하향. */
export const RESIDENT_LIFE_FIRST_MS = 30_000;
/** 공 먼저 주워 오기 확률(시도 1회). 이전 0.35에서 하향. */
export const BALL_FETCH_CHANCE = 0.2;
/** 옆에 앉기 확률 배율. 친밀감 곡선 자체는 그대로 두고 상한만 낮춘다. */
export const SIT_BESIDE_CHANCE_SCALE = 0.6;

/* ── +1 직후 장면 비우기 (G) ─────────────────────────────────────── */

/** +1 직후 주민 자율 말풍선·고유행동을 멈추는 시간(ms). */
export const PLUS_QUIET_MS = 4_000;

/** 지금이 +1 직후 조용한 구간인가. 사용자 채팅 답장은 막지 않는다. */
export function residentAmbientPaused(nowMs: number, plusQuietUntilMs: number): boolean {
  return nowMs < plusQuietUntilMs;
}

/**
 * 페이스메이커 거리 이동 이징 (G). 남은 거리에 비례해 빠르게 출발해
 * 부드럽게 붙는 지수 이징이라, +1로 한 너비(약 56px) 좁혀지는 이동이
 * 약 1초 걸어 좁혀지는 장면으로 읽힌다. 속도 상한으로 방향 전환 같은
 * 큰 이동이 순간이동처럼 보이지 않게 하고, 최소 속도로 끝까지 붙는다.
 * 반환값은 이번 프레임 이동량(px), 남은 거리를 넘지 않는다.
 */
export function paceEaseStep(distPx: number, dtSec: number): number {
  if (distPx <= 0 || dtSec <= 0) return 0;
  const eased = distPx * (1 - Math.exp(-2.6 * dtSec));
  const capped = Math.min(eased, 260 * dtSec);
  const floored = Math.max(capped, Math.min(distPx, 55 * dtSec));
  return Math.min(distPx, floored);
}
