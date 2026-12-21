import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectMismatches, loadRelease, renderDownloadsBlock } from './version.mjs';

test('release.json 버전 형식이 올바르다', () => {
  const release = loadRelease();
  assert.match(release.versionName, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(release.versionCode) && release.versionCode > 0);
});

test('모든 버전 표기가 release.json과 일치한다', () => {
  assert.deepEqual(collectMismatches(), []);
});

test('DOWNLOADS 블록 생성은 결정적이다', () => {
  const block = renderDownloadsBlock({
    '/a.zip': { prefix: '/a/part-', parts: 2, total: 10, type: 'application/zip', filename: 'a.zip' },
  });
  assert.match(block, /const DOWNLOADS = \{/);
  assert.match(block, /parts: 2/);
  assert.ok(block.endsWith('};'));
});
