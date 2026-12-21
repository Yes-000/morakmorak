#!/usr/bin/env node
// e2e 스모크(무거운 브라우저 의존성 없이).
//
// app/dist를 로컬 HTTP로 띄워 핵심 동선의 산출물이 실제로 서빙되는지 본다.
// - 다운로드 페이지: 플랫폼 탭·설치 파일 링크
// - 온보딩: 번들에 온보딩 문구가 들어 있음
// - 기록 채팅: 번들에 기록 채팅 입력 문구가 들어 있음
// - version.json/desktop-version.json이 release.json과 일치
// - 개인정보처리방침·약관 고지(알림 접근·EXIF·연령) 포함
//
// 사용법: (cd app && npm run build) 후 node e2e/smoke.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'app', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

async function main() {
  if (!existsSync(join(DIST, 'index.html'))) {
    console.error('app/dist가 없어요. 먼저 (cd app && npm run build)를 실행하세요.');
    process.exit(2);
  }
  const release = JSON.parse(readFileSync(join(ROOT, 'release.json'), 'utf-8'));
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const rel = url.pathname === '/' ? '/index.html' : url.pathname;
      const filePath = join(DIST, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
      const data = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const failures = [];
  const check = (name, ok) => {
    console.log(`${ok ? 'ok' : 'FAIL'} - ${name}`);
    if (!ok) failures.push(name);
  };
  const getText = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, text: await res.text() };
  };

  try {
    const index = await getText('/');
    check('메인 페이지 200', index.status === 200);
    const bundleMatch = index.text.match(/\/assets\/[^"']+\.js/);
    check('JS 번들 참조', Boolean(bundleMatch));

    // 코드 분할된 청크까지 모두 모아 문구를 찾는다.
    const { readdirSync } = await import('node:fs');
    const assetsDir = join(DIST, 'assets');
    let bundleText = '';
    for (const name of readdirSync(assetsDir)) {
      if (name.endsWith('.js')) bundleText += readFileSync(join(assetsDir, name), 'utf-8');
    }
    check('온보딩 문구 포함', bundleText.includes('혼자가 아니라'));
    check('기록 채팅 문구 포함', bundleText.includes('표시 중인 그룹에 말하기'));
    check('채팅 재전송 큐 포함', bundleText.includes('보내지 못한 채팅'));

    const download = await getText('/download.html');
    check('다운로드 페이지 200', download.status === 200);
    check('다운로드 Windows 링크', download.text.includes('/UnM-Setup.exe'));
    check('다운로드 Android 링크', download.text.includes('morakmorak.apk'));
    check('다운로드 맥 링크', download.text.includes('/UnM-mac-arm64.zip'));

    const version = JSON.parse((await getText('/version.json')).text);
    check(
      'version.json이 release.json과 일치',
      version.versionName === release.versionName && version.versionCode === release.versionCode,
    );
    const desktop = JSON.parse((await getText('/desktop-version.json')).text);
    check('desktop-version.json이 release.json과 일치', desktop.version === release.versionName);

    const privacy = await getText('/privacy.html');
    check('개인정보처리방침 알림 접근 고지', privacy.text.includes('알림 접근'));
    check('개인정보처리방침 EXIF 고지', privacy.text.includes('EXIF'));
    const terms = await getText('/terms.html');
    check('약관 연령 기준 고지', terms.text.includes('만 19세'));
  } finally {
    server.close();
  }

  if (failures.length > 0) {
    console.error(`스모크 실패 ${failures.length}건: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('e2e 스모크 통과');
}

main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exit(2);
});
