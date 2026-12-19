// 닉네임 검증 (전 플랫폼 공통). 이름표·초대 카드·서버 프로필에 같은
// 값을 쓴다. 저장 시 앞뒤 공백을 다듬고, 비었거나 너무 길거나 제어
// 문자가 있으면 저장하지 않는다.

export const NICKNAME_MAX_LENGTH = 20;

export type NicknameCheck =
  | { ok: true; value: string }
  | { ok: false; message: string };

export function checkNickname(raw: string): NicknameCheck {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return { ok: false, message: '닉네임을 입력해 주세요.' };
  if ([...value].length > NICKNAME_MAX_LENGTH) {
    return { ok: false, message: `닉네임은 ${NICKNAME_MAX_LENGTH}자까지 쓸 수 있어요.` };
  }
  // 제어 문자·줄바꿈은 이름표를 깨뜨리므로 막는다.
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { ok: false, message: '닉네임에 쓸 수 없는 문자가 있어요.' };
  }
  return { ok: true, value };
}
