// 내 현재 활동 문구 동기화 규칙(웹).
//
// 서버 계약(PUT /me/activity): share=true면 activity_text(최대 40자,
// 줄바꿈·꺾쇠·제어문자 금지)를 저장하고, share=false면 문구를 삭제한다.
// 앱·데스크톱은 자동 감지 문구(예: "카카오톡 하는 중")를 같은 엔드포인트로
// 보낸다. 그래서 웹은 사용자가 웹에서 직접 토글/문구를 바꿨을 때만
// PUT을 보내야 한다. 로그인할 때마다 로컬 토글(기본 꺼짐)을 밀어 넣으면
// 다른 기기의 자동 감지 공유가 꺼지고 문구가 지워진다.

/** 서버 activity_text 상한(코드포인트 기준). */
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
}

/**
 * 웹에서 직접 적는 활동 문구를 서버가 받는 한 줄 문구로 만든다.
 * 상태 메시지(30자)+음악(40자)을 줄바꿈으로 이으면 서버가 400으로
 * 거절해 공유가 조용히 실패하므로, 한 줄로 잇고 금칙 문자를 빼고
 * 40자로 자른다. 미리보기와 실제 전송이 같은 문구를 쓰게 한다.
 */
export function buildActivityText(parts: ActivityTextParts): string {
  const status = parts.statusMessage.trim() || '옆자리를 지키는 중';
  const segments = [`${parts.statusEmoji} ${status}`];
  if (parts.musicShare && parts.musicTitle.trim()) {
    segments.push(`♪ ${parts.musicTitle.trim()}`);
  }
  const cleaned = segments
    .join(' · ')
    .replace(FORBIDDEN_ACTIVITY_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...cleaned].slice(0, ACTIVITY_TEXT_MAX).join('').trimEnd();
}

/** 활동 문구를 바꾸는 prefs 패치인지(상태 메시지·이모지·음악). */
export function isActivityTextPatch(patch: object): boolean {
  return (
    'statusMessage' in patch ||
    'statusEmoji' in patch ||
    'musicShare' in patch ||
    'musicTitle' in patch
  );
}

export type ActivityDirty = 'toggle' | 'text' | null;

/**
 * 지금 서버로 PUT을 보내야 하는지.
 * - 사용자가 웹에서 건드리지 않았으면(dirty=null) 절대 보내지 않는다.
 *   로그인·화면 전환만으로 다른 기기 자동 감지를 덮지 않기 위해서다.
 * - 토글을 바꿨으면 켜짐/꺼짐 모두 보낸다(꺼짐이면 서버가 문구 삭제).
 * - 문구만 바꿨으면 공유가 켜진 경우에만 보낸다. 꺼진 상태에서 문구를
 *   고치는 것만으로 share:false를 보내면 다른 기기 공유가 꺼진다.
 */
export function shouldPushActivity(dirty: ActivityDirty, share: boolean): boolean {
  if (dirty === 'toggle') return true;
  if (dirty === 'text') return share;
  return false;
}
