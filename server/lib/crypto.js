// 토큰/해시/비밀번호/복구 코드/백업 암호화 유틸. worker.js에서 분리(동작 변경 없음).
import { PBKDF2_ITERATIONS, BACKUP_CIPHER_PREFIX } from './config.js';

export const enc = new TextEncoder();
export const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export function randomToken(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// 비밀번호 해시 포맷 v2: pbkdf2-sha256$v2$<반복횟수>$<salt>$<digest>.
// 구 포맷(pbkdf2-sha256$<반복횟수>$<salt>$<digest>)도 검증하되, 검증은
// 저장된 반복횟수를 그대로 쓰고(현재 상수로 강제하지 않음) 로그인 성공 시
// 호출부가 needsPasswordUpgrade로 보고 v2로 다시 해시해 업그레이드한다.
async function derivePasswordBits(password, pepper, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(password + '\0' + pepper), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}
export async function hashPassword(password, pepper, saltB64) {
  const salt = saltB64 ? fromB64url(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const bits = await derivePasswordBits(password, pepper, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$v2$${PBKDF2_ITERATIONS}$${b64url(salt)}$${b64url(bits)}`;
}
export function parsePasswordHash(stored) {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  let version; let iterationsRaw; let salt; let digest;
  if (parts.length === 5 && parts[0] === 'pbkdf2-sha256' && parts[1] === 'v2') {
    version = 2; [, , iterationsRaw, salt, digest] = parts;
  } else if (parts.length === 4 && parts[0] === 'pbkdf2-sha256') {
    version = 1; [, iterationsRaw, salt, digest] = parts;
  } else return null;
  const iterations = Number(iterationsRaw);
  // 비정상 반복횟수(0/음수/과대)는 검증 비용 공격이 되지 않게 거부한다.
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 600_000) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(salt) || !/^[A-Za-z0-9_-]{16,128}$/.test(digest)) return null;
  return { version, iterations, salt, digest };
}
export function needsPasswordUpgrade(stored) {
  const parsed = parsePasswordHash(stored);
  return !!parsed && (parsed.version < 2 || parsed.iterations < PBKDF2_ITERATIONS);
}
export async function verifyPassword(password, pepper, stored) {
  const parsed = parsePasswordHash(stored);
  if (!parsed) return false;
  let salt;
  try { salt = fromB64url(parsed.salt); } catch { return false; }
  const bits = await derivePasswordBits(password, pepper, salt, parsed.iterations);
  return timingSafeEqual(b64url(bits), parsed.digest);
}

// 복구 코드: 헷갈리는 문자(0/O, 1/I/L)를 뺀 20자(약 99비트)를 4자씩 끊어
// 보여준다. 저장은 정규화(하이픈/공백 제거, 대문자)한 값의 해시만.
// 구버전 16자 코드도 정규화가 같아 그대로 동작한다.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRecoveryCode() {
  let raw = '';
  while (raw.length < 20) {
    // 248=31*8 이상 바이트는 버려 모듈로 편향을 없앤다.
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && raw.length < 20) raw += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length];
    }
  }
  return raw.replace(/(.{4})(?=.)/g, '$1-');
}
function normalizeRecoveryCode(v) {
  return String(v).replace(/[\s-]/g, '').toUpperCase();
}
export async function recoveryHash(code, pepper) {
  return sha256Hex(normalizeRecoveryCode(code) + '\0' + pepper);
}

// ---------- 기록 백업 암호화 (AES-256-GCM, 사용자 id를 AAD로 묶음) ----------
async function backupKey(env) {
  const material = env.BACKUP_ENCRYPTION_KEY || env.PEPPER;
  const digest = await crypto.subtle.digest('SHA-256', enc.encode('unm-backup-v1\0' + material));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptBackup(env, userId, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(userId) },
    await backupKey(env), enc.encode(plain));
  return BACKUP_CIPHER_PREFIX + b64url(iv) + ':' + b64url(ct);
}
// 암호문이 아니면 null(구버전 평문으로 취급). 복호화 실패도 null이라
// 호출 쪽이 평문 마이그레이션과 키 교체 사고를 구분해야 한다.
export async function decryptBackup(env, userId, stored) {
  if (!stored.startsWith(BACKUP_CIPHER_PREFIX)) return null;
  const parts = stored.slice(BACKUP_CIPHER_PREFIX.length).split(':');
  if (parts.length !== 2) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64url(parts[0]), additionalData: enc.encode(userId) },
      await backupKey(env), fromB64url(parts[1]));
    return dec.decode(pt);
  } catch { return null; }
}
