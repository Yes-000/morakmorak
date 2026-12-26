#!/usr/bin/env node
// Android App Links용 assetlinks.json 생성기 (준비 단계 도구).
//
// App Link가 검증되려면 두 가지가 모두 있어야 한다:
// 1) 웹: https://morakmorak.pages.dev/.well-known/assetlinks.json 에
//    패키지명 + 서명 인증서 SHA-256 지문이 게시돼 있을 것 (이 스크립트)
// 2) 앱: AndroidManifest에 android:autoVerify="true"인 https 인텐트
//    필터가 있을 것 (아직 없음 — 지문 확정 후 추가, server/OPS.md 12번)
//
// 지문은 배포 서명마다 다르다. Play 배포본은 Play Console의 앱 서명
// 인증서 지문, 직접 설치 APK는 그 APK 서명 키 지문을 써야 하며,
// 둘 다 지원하려면 지문을 둘 다 넣는다. 지문은 공개 정보라 문서에
// 적어도 되지만, 잘못된/자리표시자 지문을 게시하면 검증이 깨지므로
// 실제 값을 받은 뒤에만 --write 한다.
//
// 사용법:
//   node scripts/make-assetlinks.mjs --fingerprint AA:BB:... [--fingerprint CC:DD:...]
//   node scripts/make-assetlinks.mjs --fingerprint AA:BB:... --write
//     → app/public/.well-known/assetlinks.json 에 쓴다(배포는 별도).
// 환경변수 UNM_APP_LINK_FINGERPRINTS(쉼표 구분)로도 줄 수 있다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PACKAGE_NAME = 'com.morakmorak.overlay';
const FINGERPRINT_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function normalizeFingerprint(raw) {
  const compact = String(raw).trim().toUpperCase().replace(/[\s-]/g, '');
  const colon = compact.includes(':')
    ? compact
    : compact.replace(/(..)(?=.)/g, '$1:');
  if (!FINGERPRINT_RE.test(colon)) {
    throw new Error(`invalid SHA-256 fingerprint (32 bytes hex expected): ${String(raw).slice(0, 80)}`);
  }
  return colon;
}

export function buildAssetLinks(fingerprints, packageName = PACKAGE_NAME) {
  const normalized = [...new Set(fingerprints.map(normalizeFingerprint))];
  if (!normalized.length) throw new Error('at least one fingerprint is required');
  return [{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: packageName,
      sha256_cert_fingerprints: normalized,
    },
  }];
}

function main() {
  const fromArgs = process.argv.flatMap((a, i) =>
    a === '--fingerprint' && process.argv[i + 1] ? [process.argv[i + 1]] : []);
  const fromEnv = (process.env.UNM_APP_LINK_FINGERPRINTS ?? '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const fingerprints = [...fromArgs, ...fromEnv];
  if (!fingerprints.length) {
    console.error('지문이 없어요. --fingerprint <SHA-256> 또는 UNM_APP_LINK_FINGERPRINTS로 주세요. 절차는 server/OPS.md 12번.');
    process.exit(2);
  }
  const json = JSON.stringify(buildAssetLinks(fingerprints), null, 2) + '\n';
  if (process.argv.includes('--write')) {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const dest = join(root, 'app', 'public', '.well-known', 'assetlinks.json');
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, json);
    console.log(`assetlinks.json 작성: ${dest}`);
    console.log('다음: 웹 배포 후 https://morakmorak.pages.dev/.well-known/assetlinks.json 확인,');
    console.log('AndroidManifest autoVerify 인텐트 필터 추가 후 새 APK/AAB 배포(server/OPS.md 12번).');
  } else {
    process.stdout.write(json);
    console.error('(미리보기만 했어요. 파일로 쓰려면 --write)');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(String(e?.message ?? e));
    process.exit(2);
  }
}
