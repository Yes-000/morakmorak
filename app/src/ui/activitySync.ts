// 내 현재 활동 문구 동기화 규칙(웹). 활동은 2단계다.
//
// - 상위 활동(activity): 앱 이름·상태처럼 큰 단위(예: "Chrome 하는 중").
//   설정 탭 "현재 활동 공유" 토글로 켜고 끈다. 켜면 기본으로 보인다.
// - 세부 활동(detail): 곡명·영상 제목 같은 구체적인 내용. 눈 토글
//   (activityDetailShare, 기본 숨김=눈 감음)을 뜬 경우에만 보이고,
//   감겨 있으면 서버로 보내지도 않는다.
//
// 서버 계약(PUT /me/activity): share=true면 상위 문구(최대 40자)를,
// detailShare=true일 때만 세부 문구(최대 40자)를 저장한다. share=false면
// 두 문구 모두 삭제되고 눈 선호만 남는다. 앱·데스크톱은 자동 감지
// 문구를 같은 엔드포인트로 보내므로, 웹은 사용자가 웹에서 직접
// 토글/문구를 바꿨을 때만 PUT을 보내야 한다. 로그인할 때마다 로컬
// 토글(기본 꺼짐)을 밀어 넣으면 다른 기기의 자동 감지 공유가 꺼진다.

/** 서버 activity_text/activity_detail_text 상한(코드포인트 기준). */
export const ACTIVITY_TEXT_MAX = 40;

// 서버 FORBIDDEN_TEXT_RE와 같은 집합: 꺾쇠, 제어문자(줄바꿈·탭 포함),
// DEL/C1, 양방향 제어·제로폭 문자.
const FORBIDDEN_ACTIVITY_RE =
  /[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

export interface ActivityTextParts {
  statusEmoji: string;
  statusMessage: string;
  musicShare: boolean;
  musicTitle: string;
  /** 세부 링크(선택). 미디어 세션/직접 입력으로 얻은 주소. */
  musicUrl?: string;
}

function cleanActivityText(raw: string): string {
  const cleaned = raw
    .replace(FORBIDDEN_ACTIVITY_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...cleaned].slice(0, ACTIVITY_TEXT_MAX).join('').trimEnd();
}

/**
 * 상위 활동 문구. 웹에서는 상태 이모지+메시지가 상위다(자동 감지
 * 기기에서는 "○○ 하는 중"). 음악 곡명은 상위에 섞지 않는다 — 세부다.
 */
export function buildActivityText(parts: ActivityTextParts): string {
  const status = parts.statusMessage.trim() || '옆자리를 지키는 중';
  return cleanActivityText(`${parts.statusEmoji} ${status}`);
}

/**
 * 세부 활동 문구. 웹의 세부 원천은 직접 적은 곡명이다. 음악 공유를
 * 끄거나 곡이 비어 있으면 세부 자체가 없다(null). 눈 토글은 호출 쪽이
 * 따로 판단한다 — 이 함수는 "보여줄 세부가 있는가"만 정한다.
 */
export function buildActivityDetail(parts: ActivityTextParts): string | null {
  if (!parts.musicShare || !parts.musicTitle.trim()) return null;
  const detail = cleanActivityText(`♪ ${parts.musicTitle.trim()}`);
  return detail === '♪' ? null : detail;
}

/**
 * 세부 링크로 쓸 수 있는 주소인지. http/https만 허용한다
 * (javascript: 등 위험한 스킴과 자격증명 포함 주소는 버린다).
 */
export function validDetailUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    return value;
  } catch {
    return null;
  }
}

/**
 * 세부 이름을 눌렀을 때 열 링크. 실제 링크가 있으면 그걸, 없으면
 * 세부 이름으로 여는 검색 링크를 폴백으로 준다. 세부가 없으면
 * 링크도 없다 — 세부 숨김이면 호출 쪽이 detail을 넘기지 않아
 * 링크도 함께 숨는다.
 */
export function detailLinkFor(
  detail: string | null | undefined,
  url: string | null | undefined,
): string | null {
  const name = detail?.trim().replace(/^[♪▶]\s*/, '');
  if (!name) return null;
  return (
    validDetailUrl(url) ??
    `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}`
  );
}

/**
 * 상대 화면·내 미리보기에 실제로 보이는 한 줄. 상위가 없으면 세부만,
 * 세부 허용(detail)이 없으면 상위만 보여준다.
 */
export function composeActivityText(
  activity: string | null | undefined,
  detail: string | null | undefined,
): string | null {
  const upper = activity?.trim();
  const lower = detail?.trim();
  if (upper && lower) return `${upper} · ${lower}`;
  return upper || lower || null;
}

/** 활동 문구를 바꾸는 prefs 패치인지(상태 메시지·이모지·음악). */
export function isActivityTextPatch(patch: object): boolean {
  return (
    'statusMessage' in patch ||
    'statusEmoji' in patch ||
    'musicShare' in patch ||
    'musicTitle' in patch ||
    'musicUrl' in patch
  );
}

export type ActivityDirty = 'toggle' | 'text' | null;

/**
 * 지금 서버로 PUT을 보내야 하는지.
 * - 사용자가 웹에서 건드리지 않았으면(dirty=null) 절대 보내지 않는다.
 *   로그인·화면 전환만으로 다른 기기 자동 감지를 덮지 않기 위해서다.
 * - 상위 토글을 바꿨으면 켜짐/꺼짐 모두 보낸다(꺼짐이면 서버가 문구 삭제).
 * - 문구·눈 토글만 바꿨으면 상위 공유가 켜진 경우에만 보낸다. 꺼진
 *   상태에서 share:false를 보내면 다른 기기 공유가 꺼지기 때문이다.
 *   눈 선호는 로컬에 남아 다음에 상위를 켤 때 함께 동기화된다.
 */
export function shouldPushActivity(dirty: ActivityDirty, share: boolean): boolean {
  if (dirty === 'toggle') return true;
  if (dirty === 'text') return share;
  return false;
}
