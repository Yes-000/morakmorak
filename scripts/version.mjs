#!/usr/bin/env node
// 버전 단일 원본(release.json) 동기화·검증.
//
// 사용법:
//   node scripts/version.mjs check
//   node scripts/version.mjs sync [--notes="안내 문구"] [--apk-sha256=<hex>]
//                                 [--desktop-sha256=<hex>] [--desktop-size=<n>]
//                                 [--desktop-signature=<base64>]
//                                 [--electron-version=<x.y.z>]
//
// sync가 쓰는 곳 (release.json이 원본):
//   app/package.json, desktop/package.json (+ 각 package-lock 루트 버전)
//   README.md 현재 버전 줄
//   app/public/version.json (versionCode/versionName/notes, sha256 보존)
//   app/public/desktop-version.json (version/notes, 해시·서명 보존)
//   app/public/_worker.js 의 DOWNLOADS 블록 (release.json downloads에서 생성)
// check만 하는 곳 (다른 담당 영역이라 쓰지 않는다):
//   android/app/src/main/AndroidManifest.xml, android/app/build.gradle
//   windows-parts.json 조각 개수·해시 형식 (해시 자체는 업로드 스크립트 몫)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function loadRelease(root = ROOT) {
  const release = JSON.parse(readFileSync(join(root, 'release.json'), 'utf-8'));
  if (!/^\d+\.\d+\.\d+$/.test(release.versionName ?? '')) {
    throw new Error(`release.json versionName 형식 오류: ${release.versionName}`);
  }
  if (!Number.isInteger(release.versionCode) || release.versionCode <= 0) {
    throw new Error(`release.json versionCode 형식 오류: ${release.versionCode}`);
  }
  if (release.storeVersionCode !== undefined &&
      (!Number.isInteger(release.storeVersionCode) || release.storeVersionCode <= 0 ||
       release.storeVersionCode > release.versionCode)) {
    throw new Error(
      `release.json storeVersionCode 형식 오류: ${release.storeVersionCode} ` +
      '(Play 게시 버전은 versionCode 이하여야 함)');
  }
  if (release.storeVersionCode !== undefined &&
      !/^\d+\.\d+\.\d+$/.test(release.storeVersionName ?? '')) {
    throw new Error(
      `release.json storeVersionName 형식 오류: ${release.storeVersionName}`);
  }
  return release;
}

/** _worker.js에 들어갈 DOWNLOADS 블록 문자열을 만든다. */
export function renderDownloadsBlock(downloads) {
  const lines = ['const DOWNLOADS = {'];
  for (const [route, dl] of Object.entries(downloads)) {
    lines.push(`  '${route}': {`);
    lines.push(`    prefix: '${dl.prefix}',`);
    lines.push(`    parts: ${dl.parts},`);
    lines.push(`    total: ${dl.total},`);
    lines.push(`    type: '${dl.type}',`);
    lines.push(`    filename: '${dl.filename}',`);
    lines.push('  },');
  }
  lines.push('};');
  return lines.join('\n');
}

const DOWNLOADS_RE = /const DOWNLOADS = \{[\s\S]*?\n\};/;

function readText(root, rel) {
  return readFileSync(join(root, rel), 'utf-8');
}
function readJson(root, rel) {
  return JSON.parse(readText(root, rel));
}

/**
 * 현재 파일들이 release.json과 어긋나는 지점을 모은다.
 * 반환: [{file, message, fixable}] — fixable이면 sync로 고칠 수 있다.
 */
export function collectMismatches(root = ROOT, release = loadRelease(root)) {
  const out = [];
  const add = (file, message, fixable = true) => out.push({ file, message, fixable });
  const { versionName, versionCode, notes } = release;

  for (const rel of ['app/package.json', 'desktop/package.json']) {
    const pkg = readJson(root, rel);
    if (pkg.version !== versionName) add(rel, `version ${pkg.version} != ${versionName}`);
  }
  for (const rel of ['app/package-lock.json', 'desktop/package-lock.json']) {
    if (!existsSync(join(root, rel))) continue;
    const lock = readJson(root, rel);
    if (lock.version !== versionName) add(rel, `루트 version ${lock.version} != ${versionName}`);
    const rootPkg = lock.packages?.[''];
    if (rootPkg && rootPkg.version !== versionName) {
      add(rel, `packages[""].version ${rootPkg.version} != ${versionName}`);
    }
  }

  const readme = readText(root, 'README.md');
  const readmeMatch = readme.match(/현재 버전: v([0-9.]+)/);
  if (!readmeMatch) add('README.md', '"현재 버전: vX.Y.Z" 줄을 찾지 못함');
  else if (readmeMatch[1] !== versionName) {
    add('README.md', `현재 버전 v${readmeMatch[1]} != v${versionName}`);
  }

  const versionJson = readJson(root, 'app/public/version.json');
  if (versionJson.versionName !== versionName) {
    add('app/public/version.json', `versionName ${versionJson.versionName} != ${versionName}`);
  }
  if (versionJson.versionCode !== versionCode) {
    add('app/public/version.json', `versionCode ${versionJson.versionCode} != ${versionCode}`);
  }
  if (notes && versionJson.notes !== notes) {
    add('app/public/version.json', 'notes가 release.json과 다름');
  }
  if (release.storeVersionCode !== undefined &&
      versionJson.storeVersionCode !== release.storeVersionCode) {
    add('app/public/version.json',
      `storeVersionCode ${versionJson.storeVersionCode} != ${release.storeVersionCode}`);
  }
  if (release.storeVersionName &&
      versionJson.storeVersionName !== release.storeVersionName) {
    add('app/public/version.json',
      `storeVersionName ${versionJson.storeVersionName} != ${release.storeVersionName}`);
  }
  if (release.storeNotes && versionJson.storeNotes !== release.storeNotes) {
    add('app/public/version.json', 'storeNotes가 release.json과 다름');
  }
  if (!/^[0-9a-f]{64}$/.test(versionJson.sha256 ?? '')) {
    add('app/public/version.json', 'sha256 형식 오류 (APK 해시 재계산 필요)', false);
  }

  const desktopJson = readJson(root, 'app/public/desktop-version.json');
  if (desktopJson.version !== versionName) {
    add('app/public/desktop-version.json', `version ${desktopJson.version} != ${versionName}`);
  }
  if (notes && desktopJson.notes !== notes) {
    add('app/public/desktop-version.json', 'notes가 release.json과 다름');
  }
  if (!/^[0-9a-f]{64}$/.test(desktopJson.sha256 ?? '')) {
    add('app/public/desktop-version.json', 'sha256 형식 오류 (asar 해시 재계산 필요)', false);
  }
  if (!desktopJson.signature) {
    add('app/public/desktop-version.json', 'signature 없음 (서명 필요)', false);
  }

  const worker = readText(root, 'app/public/_worker.js');
  const block = worker.match(DOWNLOADS_RE)?.[0];
  if (!block) add('app/public/_worker.js', 'DOWNLOADS 블록을 찾지 못함');
  else if (block !== renderDownloadsBlock(release.downloads ?? {})) {
    add('app/public/_worker.js', 'DOWNLOADS가 release.json downloads와 다름');
  }

  // 다운로드 파일명에 버전이 박혀 있으면 현재 버전과 같아야 한다
  // (구버전 설치 파일을 최신으로 안내하는 사고 방지).
  for (const [route, dl] of Object.entries(release.downloads ?? {})) {
    const m = String(dl.filename ?? '').match(/\d+\.\d+\.\d+/);
    if (m && m[0] !== versionName) {
      add('release.json', `${route} 파일명 버전 ${m[0]} != ${versionName} (새 설치 파일 업로드 필요)`, false);
    }
  }

  // windows-parts.json: 조각 개수와 해시 형식만 본다(해시 값은 업로드 몫).
  if (existsSync(join(root, 'windows-parts.json'))) {
    const parts = readJson(root, 'windows-parts.json');
    for (const [route, dl] of Object.entries(release.downloads ?? {})) {
      for (let i = 0; i < dl.parts; i += 1) {
        const key = dl.prefix + String(i).padStart(2, '0');
        if (!/^[0-9a-f]{32}$/.test(parts[key] ?? '')) {
          add('windows-parts.json', `${route} 조각 ${key} 해시 없음/형식 오류`, false);
        }
      }
    }
  }

  // Android 표기도 release.json과 대조한다(sync가 함께 쓴다).
  const manifestPath = 'android/app/src/main/AndroidManifest.xml';
  if (existsSync(join(root, manifestPath))) {
    const manifest = readText(root, manifestPath);
    const code = manifest.match(/android:versionCode="(\d+)"/)?.[1];
    const name = manifest.match(/android:versionName="([^"]+)"/)?.[1];
    if (Number(code) !== versionCode) {
      add(manifestPath, `versionCode ${code} != ${versionCode}`);
    }
    if (name !== versionName) {
      add(manifestPath, `versionName ${name} != ${versionName}`);
    }
  }
  const gradlePath = 'android/app/build.gradle';
  if (existsSync(join(root, gradlePath))) {
    const gradle = readText(root, gradlePath);
    const code = gradle.match(/versionCode\s+(\d+)/)?.[1];
    const name = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
    if (code && Number(code) !== versionCode) {
      add(gradlePath, `versionCode ${code} != ${versionCode}`);
    }
    if (name && name !== versionName) {
      add(gradlePath, `versionName ${name} != ${versionName}`);
    }
  }
  return out;
}

function writeJson(root, rel, data) {
  writeFileSync(join(root, rel), JSON.stringify(data, null, 2) + '\n');
}

/** package.json은 키 순서를 건드리지 않고 version 값만 바꾼다. */
function syncPackageVersion(root, rel, versionName) {
  const text = readText(root, rel);
  const next = text.replace(/"version":\s*"[^"]*"/, `"version": "${versionName}"`);
  if (next !== text) writeFileSync(join(root, rel), next);
}

export function sync(root = ROOT, options = {}) {
  const release = loadRelease(root);
  if (options.notes !== undefined) release.notes = options.notes;
  const { versionName, versionCode, notes } = release;
  if (options.notes !== undefined) writeJson(root, 'release.json', release);

  syncPackageVersion(root, 'app/package.json', versionName);
  syncPackageVersion(root, 'desktop/package.json', versionName);
  for (const rel of ['app/package-lock.json', 'desktop/package-lock.json']) {
    if (!existsSync(join(root, rel))) continue;
    const lock = readJson(root, rel);
    lock.version = versionName;
    if (lock.packages?.['']) lock.packages[''].version = versionName;
    writeJson(root, rel, lock);
  }

  const readme = readText(root, 'README.md');
  writeFileSync(
    join(root, 'README.md'),
    readme.replace(/현재 버전: v[0-9.]+( \([^)]*\))?/, `현재 버전: v${versionName} (versionCode ${versionCode}, release.json 기준)`),
  );

  const versionJson = readJson(root, 'app/public/version.json');
  versionJson.versionName = versionName;
  versionJson.versionCode = versionCode;
  if (notes) versionJson.notes = notes;
  if (release.storeVersionCode !== undefined) {
    versionJson.storeVersionCode = release.storeVersionCode;
  }
  if (release.storeVersionName) versionJson.storeVersionName = release.storeVersionName;
  if (release.storeNotes) versionJson.storeNotes = release.storeNotes;
  if (options.apkSha256) versionJson.sha256 = options.apkSha256;
  writeJson(root, 'app/public/version.json', versionJson);

  const desktopJson = readJson(root, 'app/public/desktop-version.json');
  desktopJson.version = versionName;
  if (notes) desktopJson.notes = notes;
  if (options.desktopSha256) desktopJson.sha256 = options.desktopSha256;
  if (options.desktopSize) desktopJson.size = Number(options.desktopSize);
  if (options.desktopSignature) desktopJson.signature = options.desktopSignature;
  if (options.electronVersion) desktopJson.electronVersion = options.electronVersion;
  writeJson(root, 'app/public/desktop-version.json', desktopJson);

  const manifestPath = 'android/app/src/main/AndroidManifest.xml';
  if (existsSync(join(root, manifestPath))) {
    writeFileSync(join(root, manifestPath), readText(root, manifestPath)
      .replace(/android:versionCode="\d+"/, `android:versionCode="${versionCode}"`)
      .replace(/android:versionName="[^"]+"/, `android:versionName="${versionName}"`));
  }
  const gradlePath = 'android/app/build.gradle';
  if (existsSync(join(root, gradlePath))) {
    writeFileSync(join(root, gradlePath), readText(root, gradlePath)
      .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`));
  }

  const worker = readText(root, 'app/public/_worker.js');
  if (!DOWNLOADS_RE.test(worker)) throw new Error('_worker.js DOWNLOADS 블록을 찾지 못했어요');
  writeFileSync(
    join(root, 'app/public/_worker.js'),
    worker.replace(DOWNLOADS_RE, renderDownloadsBlock(release.downloads ?? {})),
  );
  return release;
}

function parseOptions(argv) {
  const options = {};
  for (const arg of argv) {
    const m = arg.match(/^--([a-z0-9-]+)=(.*)$/s);
    if (!m) continue;
    const key = {
      notes: 'notes',
      'apk-sha256': 'apkSha256',
      'desktop-sha256': 'desktopSha256',
      'desktop-size': 'desktopSize',
      'desktop-signature': 'desktopSignature',
      'electron-version': 'electronVersion',
    }[m[1]];
    if (key) options[key] = m[2];
  }
  return options;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const command = process.argv[2] ?? 'check';
  if (command === 'sync') {
    const release = sync(ROOT, parseOptions(process.argv.slice(3)));
    console.log(`sync 완료: v${release.versionName} (versionCode ${release.versionCode})`);
  } else if (command === 'check') {
    const mismatches = collectMismatches();
    if (mismatches.length === 0) {
      const release = loadRelease();
      console.log(`버전 일치: v${release.versionName} (versionCode ${release.versionCode})`);
    } else {
      for (const m of mismatches) {
        console.error(`불일치 ${m.file}: ${m.message}${m.fixable ? ' (sync로 해결)' : ''}`);
      }
      process.exit(1);
    }
  } else {
    console.error('사용법: node scripts/version.mjs sync|check');
    process.exit(2);
  }
}
