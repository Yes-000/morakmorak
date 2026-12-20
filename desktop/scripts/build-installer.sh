#!/usr/bin/env bash
# UnM Windows 설치 파일(NSIS exe) 빌드.
# electron-builder nsis 타깃은 Linux에서 wine 32비트가 필요해서,
# win-unpacked를 만든 뒤 makensis로 build/installer.nsi를 직접 컴파일한다.
# 사용법: bash scripts/build-installer.sh
# 결과: dist/UnM Setup <버전>.exe
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
echo "== 앱 빌드 + win-unpacked (버전 $VERSION) =="
npm run build
npx electron-builder --win --dir

MAKENSIS=$(find "$HOME/.cache/electron-builder" -path "*nsis*/linux/makensis" -type f 2>/dev/null | head -1)
if [ -z "$MAKENSIS" ]; then
  echo "makensis를 찾지 못했어요. electron-builder 캐시가 필요합니다." >&2
  exit 1
fi
echo "== NSIS 설치 파일 생성: $MAKENSIS =="
rm -f "dist/UnM Setup $VERSION.exe"
"$MAKENSIS" -DVERSION="$VERSION" build/installer.nsi
ls -la "dist/UnM Setup $VERSION.exe"
sha256sum "dist/UnM Setup $VERSION.exe"
