// D1 백업 공용 로직 (backup.mjs/restore.mjs, Node 전용).
// - 전 테이블 동적 포함: sqlite_master에서 발견한 테이블을 전부 덤프하고,
//   복원 순서는 FK 안전 순서(알려진 테이블 우선, 새 테이블은 뒤에 이름순).
// - 암호화 기본: AES-256-GCM + scrypt 패스프레이즈 유도.
//   평문 덤프는 backup.mjs --plain 을 명시할 때만 만든다.
import {
  createCipheriv, createDecipheriv, randomBytes, scryptSync,
} from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// FK 안전 복원 순서(부모 → 자식). 여기 없는 새 테이블도 버리지 않고
// 뒤에 이름순으로 붙이며, backup.mjs가 경고를 출력한다.
export const TABLE_ORDER = [
  'schema_migrations', 'users', 'identities', 'user_consents', 'groups', 'group_members',
  'group_bans', 'friendships', 'share_grants', 'counts', 'blocks', 'reports',
  'shared_characters', 'my_custom_characters', 'shared_character_likes',
  'shared_character_favorites', 'shared_character_shares',
  'shared_character_reports', 'attachments', 'events', 'notices', 'backups',
  'activity_days', 'feature_daily', 'error_daily', 'audit_log',
  'sessions', 'oauth_states', 'exchange_codes', 'email_tokens',
  'login_attempts', 'group_join_attempts',
];

export function orderTables(discovered) {
  const known = TABLE_ORDER.filter((t) => discovered.includes(t));
  const unknown = discovered.filter((t) => !TABLE_ORDER.includes(t)).sort();
  return { ordered: [...known, ...unknown], unknown };
}

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export function encryptBackupText(plainText, passphrase) {
  if (!passphrase || passphrase.length < 12) {
    throw new Error('backup passphrase must be at least 12 characters');
  }
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, SCRYPT);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plainText, 'utf8'), cipher.final(),
  ]);
  return JSON.stringify({
    format: 'unm-backup-enc-v1',
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    scrypt: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p },
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }, null, 2);
}

export function decryptBackupText(fileText, passphrase) {
  let parsed;
  try { parsed = JSON.parse(fileText); } catch { throw new Error('backup file is not JSON'); }
  if (parsed?.format !== 'unm-backup-enc-v1') {
    // 평문 덤프(v2/구버전)는 그대로 돌려준다.
    return fileText;
  }
  if (!passphrase) throw new Error('encrypted backup: passphrase required');
  const key = scryptSync(passphrase, Buffer.from(parsed.salt, 'base64'), 32, {
    N: parsed.scrypt?.N ?? SCRYPT.N,
    r: parsed.scrypt?.r ?? SCRYPT.r,
    p: parsed.scrypt?.p ?? SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  });
  const decipher = createDecipheriv(
    'aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  try {
    return Buffer.concat([
      decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('backup decryption failed (wrong passphrase or corrupted file)');
  }
}

// 패스프레이즈 출처: env BACKUP_PASSPHRASE → BACKUP_PASSPHRASE_FILE → 로컬 기본 보관 파일.
// 값 자체는 어디에도 출력하지 않는다.
export function loadBackupPassphrase(env = process.env) {
  if (env.BACKUP_PASSPHRASE) return env.BACKUP_PASSPHRASE;
  const path = env.BACKUP_PASSPHRASE_FILE ?? join(homedir(), '.morakmorak-backup-passphrase');
  if (existsSync(path)) {
    const value = readFileSync(path, 'utf8').trim();
    if (value) return value;
  }
  return null;
}

// 보관 정리: 같은 디렉터리의 morakmorak-backup-*.json(.enc) 중 최신 keep개만 남긴다.
export function pruneBackups(dir, keep) {
  if (!Number.isInteger(keep) || keep < 1) return [];
  const files = readdirSync(dir)
    .filter((name) => /^morakmorak-backup-.*\.json(\.enc)?$/.test(name))
    .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  const removed = [];
  for (const file of files.slice(keep)) {
    unlinkSync(join(dir, file.name));
    removed.push(file.name);
  }
  return removed;
}
