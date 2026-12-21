#!/usr/bin/env bash
# UnM 릴리스 절차 고정 스크립트.
# 버전 단일 원본은 release.json이다. 버전을 올릴 때는 release.json과
# AndroidManifest/build.gradle(Android 담당)을 먼저 맞춘 뒤 실행한다.
# 순서: 버전 일치 확인 -> Android 빌드 -> APK 복사 -> version.mjs sync
# (notes/APK 해시 반영) -> 웹 빌드 -> dist 검증.
# dist에 수동으로 얹는 단계는 없다. 재빌드해도 버전이 후퇴하지 않는다.
# 사용법: ./release.sh "업데이트 안내 문구"
set -euo pipefail
cd "$(dirname "$0")"
NOTES="${1:-새 버전이 나왔어요.}"

echo "== 0/4 버전 표기 일치 확인 (release.json 기준) =="
node scripts/version.mjs check

echo "== 1/4 Android 빌드 =="
(cd android && ./build-manual.sh)

echo "== 2/4 APK + version.json 을 app/public/ 원본에 반영 =="
cp android/morakmorak-debug.apk app/public/morakmorak.apk
APK_SHA=$(python3 -c "import hashlib;print(hashlib.sha256(open('app/public/morakmorak.apk','rb').read()).hexdigest())")
node scripts/version.mjs sync --notes="$NOTES" --apk-sha256="$APK_SHA"
node scripts/version.mjs check

echo "== 3/4 웹 빌드 =="
(cd app && npm run build)

echo "== 4/4 dist 검증 (public과 일치해야 함) =="
python3 - <<'PY'
import hashlib, json
release = json.load(open("release.json", encoding="utf-8"))
pub = json.load(open("app/public/version.json", encoding="utf-8"))
dist = json.load(open("app/dist/version.json", encoding="utf-8"))
assert pub == dist, f"version.json 불일치 public={pub} dist={dist}"
assert dist["versionCode"] == release["versionCode"] and dist["versionName"] == release["versionName"], "release.json과 version.json 불일치"
h = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
assert h("app/public/morakmorak.apk") == h("app/dist/morakmorak.apk") == h("android/morakmorak-debug.apk") == dist["sha256"], "APK 해시 불일치"
print(f"검증 통과: {release['versionName']} (versionCode {release['versionCode']}), APK 해시 일치")
PY
echo "릴리스 준비 완료. 배포는 별도로: python3 deploy-pages.py (배포 ID는 releases/deployments.jsonl에 기록됨)"
echo "배포 후 확인: node scripts/verify-live.mjs"
