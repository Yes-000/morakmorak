// 서버 그룹코드 표시·검증 순수 로직. 그룹코드 평문은 생성/재발급 응답에서만
// 오고 서버에는 해시만 있어, 이 기기가 아는 코드만 마스킹해 보여준다.

/** 그룹 정원(서버 GROUP_CAPACITY와 같다) */
export const GROUP_CAPACITY = 5;
/** 화면에 동시에 표시할 수 있는 그룹 수(서버 GROUP_VISIBLE_LIMIT와 같다) */
export const GROUP_VISIBLE_LIMIT = 2;

/** 입력한 그룹코드를 서버 규격(공백·하이픈 제거, 대문자)으로 정규화한다. */
export function normalizeGroupCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** 가입을 시도할 만한 형식인지(영숫자 12자). 서버도 같은 규격으로 검증한다. */
export function isGroupCodeFormat(code: string): boolean {
  return /^[A-Z0-9]{12}$/.test(normalizeGroupCode(code));
}

/**
 * 그룹코드 마스킹: 뒤 4자만 보이고 나머지는 가린다.
 * 예: ABCD-EFGH-1234 → ••••-••••-1234
 */
export function maskGroupCode(code: string): string {
  const normalized = normalizeGroupCode(code);
  if (normalized.length <= 4) return '••••';
  const tail = normalized.slice(-4);
  const head = normalized.slice(0, -4);
  const masked = head.replace(/./g, '•');
  const groups = (masked + tail).match(/.{1,4}/g) ?? [];
  return groups.join('-');
}

/** 그룹코드를 4자씩 끊어 읽기 좋게 만든다. */
export function formatGroupCode(code: string): string {
  const normalized = normalizeGroupCode(code);
  return (normalized.match(/.{1,4}/g) ?? []).join('-');
}

/**
 * 그룹코드 만료 표시. 만료 시각이 없으면 null(코드 없음),
 * 지났으면 '만료됨', 아니면 사람이 읽는 남은 기간 문구.
 */
export function inviteExpiryLabel(
  expiresAt: number | null | undefined,
  nowMs: number,
): string | null {
  if (!expiresAt || !Number.isFinite(expiresAt)) return null;
  const diff = expiresAt - nowMs;
  if (diff <= 0) return '만료됨';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}분 뒤 만료`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 뒤 만료`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '내일 만료';
  return `${days}일 뒤 만료`;
}

/** 서버 그룹 API 오류 코드를 사용자 문구로 바꾼다. */
export function groupErrorMessage(code: string): string {
  switch (code) {
    case 'invalid_input':
      return '입력값을 확인해 주세요. 그룹 이름은 1~30자예요.';
    case 'invalid_invite':
      return '그룹코드를 확인해 주세요. 만료됐거나 폐기된 코드일 수 있어요.';
    case 'invite_expired':
      return '그룹코드가 만료됐어요. 방장에게 새 그룹코드를 받아 주세요.';
    case 'already_member':
      return '이미 이 그룹에 참여하고 있어요.';
    case 'group_full':
      return `그룹 정원(${GROUP_CAPACITY}명)이 찼어요.`;
    case 'membership_limit':
      return '참여할 수 있는 그룹 수를 넘었어요.';
    case 'visible_limit':
      return `화면에는 그룹을 최대 ${GROUP_VISIBLE_LIMIT}개까지 표시할 수 있어요. 다른 그룹 표시를 먼저 꺼 주세요.`;
    case 'join_locked':
      return '그룹코드 입력이 여러 번 틀려 잠시 잠겼어요. 15분 뒤에 다시 해 주세요.';
    case 'rate_limited':
      return '요청이 많아 잠시 막혔어요. 조금 뒤에 다시 해 주세요.';
    case 'forbidden':
      return '방장만 할 수 있어요.';
    case 'blocked':
      return '참여할 수 없는 그룹이에요.';
    case 'not_found':
      return '그룹을 찾지 못했어요. 새로고침해 주세요.';
    case 'already_created':
      return '이미 만들어진 그룹이에요. 목록을 새로고침해 주세요.';
    default:
      return '문제가 생겼어요. 연결을 확인하고 다시 해 주세요.';
  }
}
