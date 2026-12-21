// 입력 검증 유틸(이메일/비밀번호/이름/활동 문구/그룹명). worker.js에서 분리(동작 변경 없음).

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export function validEmail(v) { return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v); }
export function validPassword(v) { return typeof v === 'string' && v.length >= 8 && v.length <= 128; }
// 닉네임/활동 문구 공통 금칙: 꺾쇠, 제어문자(줄바꿈·탭 포함), DEL/C1,
// 양방향 제어·제로폭 문자(표시 위장 방지).
export const FORBIDDEN_TEXT_RE = /[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
export function validName(v) {
  if (typeof v !== 'string' || FORBIDDEN_TEXT_RE.test(v)) return false;
  const len = [...v.trim()].length;
  return len >= 1 && len <= 20;
}
export function cleanName(v) { return String(v).trim(); }
export function validActivityText(v) {
  if (typeof v !== 'string' || FORBIDDEN_TEXT_RE.test(v)) return false;
  const len = [...v.trim()].length;
  return len >= 1 && len <= 40;
}
// 세부 링크: http/https만, 자격증명 포함 주소·공백·금칙문자 금지.
export function validDetailUrl(v) {
  if (typeof v !== 'string' || v.length > 500 || FORBIDDEN_TEXT_RE.test(v)) return false;
  try {
    const url = new URL(v.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username && !url.password && url.hostname.includes('.');
  } catch { return false; }
}
export function validGroupName(v) {
  return typeof v === 'string' && v.trim().length >= 1 && v.trim().length <= 30 &&
    !FORBIDDEN_TEXT_RE.test(v);
}
export function cleanGroupName(v) { return String(v).trim().slice(0, 30); }
