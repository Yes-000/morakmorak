// 서버 그룹코드 표시·검증 순수 로직. 그룹코드는 그룹마다 고정된 평문으로
// 그룹 목록 응답(group.inviteCode)에 실려 오고 만료·재발급·폐기가 없다.
// 화면에는 중간을 가린 마스킹만 보여주고, 복사는 전체 코드를 쓴다.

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
 * 그룹코드 마스킹 표기(모바일 groupLogic.maskGroupCode와 동일).
 * 처음 두 글자와 마지막 두 글자만 남기고 중간은 *로 가리며,
 * 구분자(-)는 그대로 둔다(예: AB**-****-**YZ).
 * 옆 사람이 화면을 봐도 코드 전체가 드러나지 않게 하기 위함이다.
 * 복사 버튼은 마스킹과 무관하게 전체 코드를 복사한다.
 */
export function maskGroupCode(code: string): string {
  const chars = [...code.trim()];
  if (chars.length === 0) return '**-****-**';
  const total = chars.filter((c) => c !== '-').length;
  let seen = 0;
  return chars
    .map((c) => {
      if (c === '-') return '-';
      seen += 1;
      return seen <= 2 || seen > total - 2 ? c : '*';
    })
    .join('');
}

/** 그룹코드를 4자씩 끊어 읽기 좋게 만든다(복사용). */
export function formatGroupCode(code: string): string {
  const normalized = normalizeGroupCode(code);
  return (normalized.match(/.{1,4}/g) ?? []).join('-');
}

/** 서버 그룹 API 오류 코드를 사용자 문구로 바꾼다. */
export function groupErrorMessage(code: string): string {
  switch (code) {
    case 'invalid_input':
      return '입력값을 확인해 주세요. 그룹 이름은 1~30자예요.';
    case 'invalid_invite':
      return '그룹코드를 확인해 주세요.';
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
