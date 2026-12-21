#!/usr/bin/env node
// 데스크톱 자동 업데이트 배포 파일 만들기.
//
// 사용법:
//   npm run build
//   npx electron-builder --win --dir   # dist/win-unpacked/resources/app.asar 생성
//   node scripts/make-desktop-update.mjs "업데이트 안내 문구"
//   # -> ../app/public/UnM-app.asar + ../app/public/desktop-version.json
//   # 이후 웹 배포(python3 ../deploy-pages.py)에 함께 실려 나간다.
//
// 옵션:
//   --asar <경로>     app.asar 경로 (기본 dist/win-unpacked/resources/app.asar)
//   --out-dir <경로>  출력 폴더 (기본 ../app/public)
//   --key <경로>      서명 개인키 (기본 $UNM_UPDATE_KEY 또는
//                     ~/.config/unm/update-signing-key.pem)
//   --init-key        개인키가 없을 때 새로 만들고 공개키를 출력한다.
//                     출력된 공개키를 src/main/updatePolicy.ts의
//                     UPDATE_PUBLIC_KEY_PEM에 넣어야 앱이 검증할 수 있다.
//
// 개인키는 레포·GitHub에 절대 올리지 않는다. 잃어버리면 asar
// 업데이트를 더 만들 수 없어, 새 공개키를 심은 전체 ZIP을 다시
// 배포해야 한다. 백업해 둘 것.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const positional = [];
const opts = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--init-key') opts.initKey = true;
  else if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i];
  else positional.push(args[i]);
}
const notesArg = positional.join(' ');
const keyPath =
  opts.key ||
  process.env.UNM_UPDATE_KEY ||
  path.join(os.homedir(), '.config', 'unm', 'update-signing-key.pem');

if (opts.initKey) {
  if (fs.existsSync(keyPath)) {
    console.error(`개인키가 이미 있어요: ${keyPath} (덮어쓰지 않습니다)`);
    process.exit(1);
  }
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  fs.writeFileSync(
    keyPath,
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600 },
  );
  console.log(`개인키를 만들었어요: ${keyPath} (백업 필수, 업로드 금지)`);
  console.log('아래 공개키를 src/main/updatePolicy.ts에 넣으세요:\n');
  console.log(publicKey.export({ type: 'spki', format: 'pem' }));
  process.exit(0);
}

const asarPath =
  opts.asar ||
  path.join(desktopDir, 'dist', 'win-unpacked', 'resources', 'app.asar');
const outDir = opts['out-dir'] || path.join(desktopDir, '..', 'app', 'public');

if (!fs.existsSync(keyPath)) {
  console.error(`서명 개인키가 없어요: ${keyPath}`);
  console.error('처음이면: node scripts/make-desktop-update.mjs --init-key');
  process.exit(1);
}
if (!fs.existsSync(asarPath)) {
  console.error(`app.asar가 없어요: ${asarPath}`);
  console.error('먼저: npm run build && npx electron-builder --win --dir');
  process.exit(1);
}

const pkg = JSON.parse(
  fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf-8'),
);
// 버전 단일 원본(release.json)과 어긋난 채 서명하지 않는다.
const release = JSON.parse(
  fs.readFileSync(path.join(desktopDir, '..', 'release.json'), 'utf-8'),
);
if (pkg.version !== release.versionName) {
  console.error(
    `버전 불일치: desktop/package.json ${pkg.version} != release.json ${release.versionName}`,
  );
  console.error('release.json을 고치고 node ../scripts/version.mjs sync를 먼저 실행하세요.');
  process.exit(1);
}
const electronPkg = JSON.parse(
  fs.readFileSync(
    path.join(desktopDir, 'node_modules', 'electron', 'package.json'),
    'utf-8',
  ),
);
const asar = fs.readFileSync(asarPath);
const manifest = {
  version: pkg.version,
  asarUrl: 'https://morakmorak.pages.dev/UnM-app.asar',
  sha256: createHash('sha256').update(asar).digest('hex'),
  size: asar.byteLength,
  electronVersion: electronPkg.version,
  notes: notesArg || release.notes || '새 버전이 나왔어요.',
};
// 서명 대상 문자열 규격은 src/main/updatePolicy.ts의
// canonicalManifestPayload와 같아야 한다.
const payload = [
  'unm-desktop-update-v1',
  manifest.version,
  manifest.asarUrl,
  manifest.sha256,
  String(manifest.size),
  manifest.electronVersion,
  manifest.notes,
].join('\n');
const privateKey = createPrivateKey(fs.readFileSync(keyPath, 'utf-8'));
manifest.signature = sign(
  null,
  Buffer.from(payload, 'utf-8'),
  privateKey,
).toString('base64');

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'UnM-app.asar'), asar);
fs.writeFileSync(
  path.join(outDir, 'desktop-version.json'),
  JSON.stringify(manifest, null, 2) + '\n',
);
console.log(
  `데스크톱 업데이트 준비 완료: v${manifest.version} ` +
    `(asar ${(manifest.size / 1024).toFixed(0)}KB, Electron ${manifest.electronVersion})`,
);
console.log(`  ${path.join(outDir, 'UnM-app.asar')}`);
console.log(`  ${path.join(outDir, 'desktop-version.json')}`);
console.log('배포는 웹 배포와 함께: python3 deploy-pages.py (프로젝트 루트에서)');
