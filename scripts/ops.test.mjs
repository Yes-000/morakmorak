// 운영 스크립트 테스트: offsite 복사, 알림 웹훅 형태, assetlinks 생성.
// 실행: node --test scripts/ops.test.mjs (CI version 잡이 scripts/*.test.mjs 전부 실행)
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { webhookPayload } from './alert.mjs';
import { backupStatus, copyOffsite } from './backup-offsite.mjs';
import { buildAssetLinks, normalizeFingerprint } from './make-assetlinks.mjs';
import { checkDataRights } from './data-rights-check.mjs';

function tmp() {
  return mkdtempSync(join(tmpdir(), 'unm-ops-test-'));
}
function fakeBackup(dir, name, content = 'ciphertext') {
  const p = join(dir, name);
  writeFileSync(p, content, { mode: 0o600 });
  return p;
}

test('copyOffsite: 암호화 파일만 복사·검증하고 오래된 복사본을 정리한다', () => {
  const src = tmp();
  const dest = join(tmp(), 'offsite');
  const file = fakeBackup(src, 'morakmorak-backup-20261222.json.enc', 'abc123');
  const r = copyOffsite(file, dest, { keep: 1 });
  assert.equal(readFileSync(r.dest, 'utf8'), 'abc123');
  assert.equal(r.sha256.length, 64);
  const newer = fakeBackup(src, 'morakmorak-backup-20261223.json.enc', 'def456');
  const r2 = copyOffsite(newer, dest, { keep: 1 });
  assert.deepEqual(r2.pruned, ['morakmorak-backup-20261222.json.enc']);
  assert.deepEqual(readdirSync(dest), ['morakmorak-backup-20261223.json.enc']);
});

test('copyOffsite: 평문 백업과 백업 디렉터리 안 목적지를 거부한다', () => {
  const src = tmp();
  const plain = fakeBackup(src, 'morakmorak-backup-20261222.json', '{}');
  assert.throws(() => copyOffsite(plain, tmp()), /not an encrypted backup/);
  const enc = fakeBackup(src, 'morakmorak-backup-20261222.json.enc');
  assert.throws(() => copyOffsite(enc, join(src, 'inner')), /inside the backup directory/);
  assert.throws(() => copyOffsite(enc, src), /inside the backup directory/);
});

test('backupStatus: offsite 미설정/오래된 복사본을 문제로 보고한다', () => {
  const src = tmp();
  const file = fakeBackup(src, 'morakmorak-backup-20261222.json.enc');
  const now = Date.now();
  const unset = backupStatus({ dir: src, offsiteDir: null, now });
  assert.ok(unset.problems.some((p) => p.includes('offsite 미설정')));
  const dest = join(tmp(), 'offsite');
  copyOffsite(file, dest);
  const ok = backupStatus({ dir: src, offsiteDir: dest, now });
  assert.deepEqual(ok.problems, []);
  const old = new Date(now - 72 * 3_600_000);
  utimesSync(join(dest, 'morakmorak-backup-20261222.json.enc'), old, old);
  const stale = backupStatus({ dir: src, offsiteDir: dest, now });
  assert.ok(stale.problems.some((p) => p.includes('offsite 복사본이')));
});

test('webhookPayload: Discord는 content, 그 외는 text', () => {
  assert.deepEqual(
    webhookPayload('https://discord.com/api/webhooks/1/abc', '제목', '본문'),
    { content: '제목\n본문' });
  assert.deepEqual(
    webhookPayload('https://hooks.slack.com/services/x', '제목', '본문'),
    { text: '제목\n본문' });
  const long = webhookPayload('https://discord.com/api/webhooks/1/abc', 't', 'x'.repeat(3000));
  assert.equal(long.content.length, 2000);
});

test('assetlinks: 지문 정규화·검증', () => {
  const hex = 'ab'.repeat(32);
  assert.equal(normalizeFingerprint(hex), Array(32).fill('AB').join(':'));
  assert.equal(normalizeFingerprint(Array(32).fill('ab').join(':')),
    Array(32).fill('AB').join(':'));
  assert.throws(() => normalizeFingerprint('AA:BB'), /invalid SHA-256/);
  assert.throws(() => buildAssetLinks([]), /at least one/);
  const links = buildAssetLinks([hex, hex]);
  assert.equal(links[0].target.package_name, 'com.morakmorak.overlay');
  assert.equal(links[0].target.sha256_cert_fingerprints.length, 1);
});

test('data-rights-check: 내보내기·삭제·복구 경로가 살아 있다', () => {
  assert.deepEqual(checkDataRights(new URL('..', import.meta.url).pathname), []);
  const empty = tmp();
  assert.ok(checkDataRights(empty).length > 0);
});
