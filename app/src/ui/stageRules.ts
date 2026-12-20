// 무대 제스처·닉네임·첨부 파일의 순수 판정 모음.
// 화면 컴포넌트는 이 판정대로 상태 전이만 수행한다(테스트 대상).

/** 단일/더블 탭 판정 창. 내 캐릭터·상대 캐릭터 모두 같은 창을 쓴다. */
export const TAP_WINDOW_MS = 260;
/** 길게 누르기(고정/해제) 판정 시간. */
export const LONG_PRESS_MS = 600;

export type TapDecision =
  /** 내 캐릭터 첫 탭: 판정 창을 기다렸다가 기록/채팅 패널을 토글한다. */
  | 'arm-me'
  /** 내 캐릭터 두 번째 탭: 내가 커지고 grow 이벤트를 보낸다. */
  | 'grow-me'
  /** 상대 캐릭터 첫 탭: 판정 창 뒤에 공을 한 번 던진다. */
  | 'arm-ball'
  /** 상대 캐릭터 두 번째 탭: 커지기도, 공 중복 전송도 없이 무시한다. */
  | 'ignore';

/**
 * 탭 판정. pendingIndex는 판정 창 안에 대기 중인 첫 탭의 actor 인덱스다.
 * - 내 캐릭터 더블탭만 커지기다. 상대 더블탭은 아무것도 하지 않는다
 *   (대기 중인 공은 그대로 한 번만 날아간다).
 * - 다른 캐릭터를 탭하면 앞 대기는 호출 쪽에서 먼저 확정/취소한다.
 */
export function tapDecision(input: {
  index: number;
  pendingIndex: number | null;
}): TapDecision {
  const { index, pendingIndex } = input;
  if (index === 0) return pendingIndex === 0 ? 'grow-me' : 'arm-me';
  return pendingIndex === index ? 'ignore' : 'arm-ball';
}

/* ── 닉네임 ─────────────────────────────────────────────────────── */

export const NICKNAME_MIN = 1;
export const NICKNAME_MAX = 20;

// 사칭·욕설 금칙어. 부분 일치로 거른다(대소문자 무시).
const NICKNAME_FORBIDDEN = [
  '관리자',
  '운영자',
  '운영팀',
  'admin',
  'administrator',
  '시발',
  '씨발',
  '병신',
  '개새끼',
  '좆',
  'fuck',
  'shit',
];

export type NicknameResult =
  | { ok: true; value: string }
  | { ok: false; reason: string };

/** 닉네임 검증: 앞뒤 공백 제거 후 1~20자, 제어문자·금칙어 금지. */
export function validateNickname(raw: string): NicknameResult {
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return { ok: false, reason: '닉네임에 쓸 수 없는 문자가 있어요.' };
  }
  const value = raw.trim().replace(/\s+/g, ' ');
  const length = [...value].length;
  if (length < NICKNAME_MIN) return { ok: false, reason: '닉네임을 입력해 주세요.' };
  if (length > NICKNAME_MAX) {
    return { ok: false, reason: `닉네임은 ${NICKNAME_MAX}자까지예요.` };
  }
  // 제어문자·줄바꿈·꺾쇠는 이름표/채팅 표시를 깨뜨리므로 막는다.
  if (/[\u0000-\u001f\u007f<>]/.test(value)) {
    return { ok: false, reason: '닉네임에 쓸 수 없는 문자가 있어요.' };
  }
  const lowered = value.toLowerCase();
  if (NICKNAME_FORBIDDEN.some((word) => lowered.includes(word))) {
    return { ok: false, reason: '그 닉네임은 쓸 수 없어요. 다른 이름을 골라 주세요.' };
  }
  return { ok: true, value };
}

/* ── 첨부 파일 ──────────────────────────────────────────────────── */

export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024; // 2MB
// + 메뉴에서 사진·영상/파일을 나눠 고르므로 accept도 입력별로 분리한다.
// 사진·영상은 image/*,video/*로 넓게 열어 고르게 하고, 실제 허용 형식
// (png/jpg/gif/webp, mp4/webm/mov)은 아래 validateAttachment가 전송 전에 다시 거른다.
export const ATTACHMENT_PHOTO_ACCEPT = 'image/*,video/*';
export const ATTACHMENT_FILE_ACCEPT = 'application/pdf,text/plain,.pdf,.txt';

const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/gif': 'image/gif',
  'image/webp': 'image/webp',
  'video/mp4': 'video/mp4',
  'video/webm': 'video/webm',
  'video/quicktime': 'video/quicktime',
  'application/pdf': 'application/pdf',
  'text/plain': 'text/plain',
};

const EXTENSION_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  txt: 'text/plain',
};

export type AttachmentResult =
  | { ok: true; mimeType: string }
  | { ok: false; reason: string };

/**
 * 첨부 사전 검증: 사진(png/jpg/gif/webp)·영상(mp4/webm/mov)·PDF·txt만, 2MB 이하.
 * 브라우저가 mime을 비워 주는 경우 확장자로 보정한다.
 */
export function validateAttachment(input: {
  name: string;
  type: string;
  size: number;
}): AttachmentResult {
  if (input.size <= 0) return { ok: false, reason: '빈 파일은 보낼 수 없어요.' };
  if (input.size > ATTACHMENT_MAX_BYTES) {
    return { ok: false, reason: '파일은 2MB까지 보낼 수 있어요.' };
  }
  const declared = input.type.trim().toLowerCase().split(';')[0];
  const ext = input.name.includes('.')
    ? input.name.split('.').pop()!.trim().toLowerCase()
    : '';
  const mimeType = ALLOWED_MIME[declared] ?? EXTENSION_MIME[ext];
  if (!mimeType) {
    return { ok: false, reason: '사진·영상·PDF·txt 파일만 보낼 수 있어요.' };
  }
  // 선언된 형식이 허용 목록 밖인데 확장자만 맞는 경우(위장)는 막는다.
  if (declared && !ALLOWED_MIME[declared]) {
    return { ok: false, reason: '사진·영상·PDF·txt 파일만 보낼 수 있어요.' };
  }
  return { ok: true, mimeType };
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export function isVideoMime(mimeType: string): boolean {
  return mimeType.startsWith('video/');
}

/** 첨부 말풍선 표시 방식: 사진 썸네일 / 영상 플레이어 / 파일 다운로드 칩. */
export type AttachmentPreviewKind = 'image' | 'video' | 'file';

export function attachmentPreviewKind(mimeType: string): AttachmentPreviewKind {
  if (isImageMime(mimeType)) return 'image';
  if (isVideoMime(mimeType)) return 'video';
  return 'file';
}

/* ── 무대 배치: 가장자리 밀착·자유 이동·이름표 방향 ─────────────── */

/**
 * 가장자리를 따라가는 축에서 캐릭터 중심이 갈 수 있는 범위(%).
 * 보이지 않는 벽 없이 몸통이 화면 끝에 딱 붙는 지점까지 허용한다.
 * 이름표·말풍선 잘림은 plate/bubble shift와 방향 전환이 맡으므로
 * 여기서 여유를 더 빼지 않는다(잘림 방지 최소 클램프).
 */
export function axisBoundsPct(
  axisPx: number,
  charPx: number,
): { min: number; max: number } {
  if (!Number.isFinite(axisPx) || axisPx <= 0) return { min: 0, max: 100 };
  const halfPct = Math.min(50, (Math.max(0, charPx) / 2 / axisPx) * 100);
  return { min: halfPct, max: 100 - halfPct };
}

/**
 * 가장자리에서 안쪽으로 띄운 거리(laneOffset px)의 범위.
 * 0이면 선택한 가장자리에 딱 붙고, max면 반대쪽 가장자리에 딱 붙는다.
 * 화면 어디든 놓을 수 있게 그 사이 전부를 허용한다.
 */
export function laneBoundsPx(
  perpPx: number,
  charPx: number,
): { min: number; max: number } {
  const max = Number.isFinite(perpPx) ? Math.max(0, perpPx - Math.max(0, charPx)) : 0;
  return { min: 0, max };
}

/** 범위 안으로 클램프하고, 끝 근처(threshold 이내)면 끝에 딱 붙인다. */
export function snapClamp(
  value: number,
  min: number,
  max: number,
  snapThreshold: number,
): number {
  const clamped = Math.min(max, Math.max(min, value));
  if (clamped - min <= snapThreshold) return min;
  if (max - clamped <= snapThreshold) return max;
  return clamped;
}

export type PlateSide = 'above' | 'below';

/**
 * 이름표·활동·말풍선을 캐릭터 위/아래 중 어디에 띄울지.
 * 기본은 위, 화면 위쪽 공간이 모자라면 아래로 뒤집는다.
 * 드래그 중 경계에서 깜빡이지 않게 이전 방향에 히스테리시스를 둔다.
 */
export function plateSide(
  spaceAbovePx: number,
  neededPx: number,
  prev: PlateSide = 'above',
): PlateSide {
  const hysteresis = 10;
  if (prev === 'below') return spaceAbovePx >= neededPx + hysteresis ? 'above' : 'below';
  return spaceAbovePx < neededPx ? 'below' : 'above';
}

/* ── 눈덩이 던지기 궤적 ─────────────────────────────────────────── */

export interface BallFlight {
  /** 비행 시간(ms). 거리에 비례한다. */
  durationMs: number;
  /** 포물선 정점 높이(px). 거리에 비례한다. */
  apexPx: number;
  /** 비행 중 회전 각도(deg, 부호=방향). */
  spinDeg: number;
}

/** 거리 비례 비행 시간·정점 높이·회전. 가까우면 낮고 짧게, 멀면 높고 길게. */
export function ballFlight(dxPx: number, dyPx: number): BallFlight {
  const dist = Math.hypot(dxPx, dyPx);
  const durationMs = Math.round(Math.min(980, Math.max(430, 400 + dist * 1.25)));
  const apexPx = Math.round(Math.min(150, Math.max(34, 30 + dist * 0.34)));
  const dir = dxPx !== 0 ? Math.sign(dxPx) : dyPx >= 0 ? 1 : -1;
  const spinDeg = Math.round(dir * Math.min(540, Math.max(170, dist * 1.35)));
  return { durationMs, apexPx, spinDeg };
}

/**
 * 포물선 위 t(0..1) 지점의 오프셋. 가로는 등속, 세로는 중력 포물선이라
 * 정점에서 느려지고 떨어질 때 빨라지는 자연스러운 궤적이 된다.
 */
export function ballPointAt(
  dxPx: number,
  dyPx: number,
  apexPx: number,
  t: number,
): { x: number; y: number } {
  const clamped = Math.min(1, Math.max(0, t));
  return {
    x: dxPx * clamped,
    y: dyPx * clamped - 4 * apexPx * clamped * (1 - clamped),
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
