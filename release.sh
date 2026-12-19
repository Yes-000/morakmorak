#!/usr/bin/env bash
# 모락모락 릴리스 절차 고정 스크립트 (ECC 감사 치명 1 수정).
# 순서: Android 빌드 -> APK를 app/public/ 원본 위치로 복사 -> version.json을
# AndroidManifest의 versionCode/versionName에서 생성 -> 웹 빌드 -> dist 검증.
# dist에 수동으로 얹는 단계는 없다. 재빌드해도 버전이 후퇴하지 않는다.
# 사용법: ./release.sh "업데이트 안내 문구"
set -euo pipefail
cd "$(dirname "$0")"
NOTES="${1:-새 버전이 나왔어요.}"

echo "== 1/4 Android 빌드 =="
(cd android && ./build-manual.sh)

VC=$(grep -o 'android:versionCode="[0-9]*"' android/app/src/main/AndroidManifest.xml | grep -o '[0-9]*')
VN=$(grep -o 'android:versionName="[^"]*"' android/app/src/main/AndroidManifest.xml | sed 's/.*="//;s/"//')
echo "Android versionCode=$VC versionName=$VN"

echo "== 2/4 APK + version.json 을 app/public/ 원본에 반영 =="
cp android/morakmorak-debug.apk app/public/morakmorak.apk
python3 - "$VC" "$VN" "$NOTES" <<'PY'
import hashlib, json, sys
vc, vn, notes = int(sys.argv[1]), sys.argv[2], sys.argv[3]
sha = hashlib.sha256(open("app/public/morakmorak.apk","rb").read()).hexdigest()
data = {"apkUrl": "https://morakmorak.pages.dev/morakmorak.apk",
        "notes": notes, "versionCode": vc, "versionName": vn, "sha256": sha}
with open("app/public/version.json", "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False)
    f.write("\n")
print("version.json:", data)
PY

echo "== 3/4 웹 빌드 =="
(cd app && npm run build)

echo "== 4/4 dist 검증 (public과 일치해야 함) =="
python3 - "$VC" "$VN" <<'PY'
import hashlib, json, sys
vc, vn = int(sys.argv[1]), sys.argv[2]
pub = json.load(open("app/public/version.json", encoding="utf-8"))
dist = json.load(open("app/dist/version.json", encoding="utf-8"))
assert pub == dist, f"version.json 불일치 public={pub} dist={dist}"
assert dist["versionCode"] == vc and dist["versionName"] == vn, "manifest와 version.json 불일치"
h = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
assert h("app/public/morakmorak.apk") == h("app/dist/morakmorak.apk") == h("android/morakmorak-debug.apk"), "APK 해시 불일치"
print(f"검증 통과: {vn} (versionCode {vc}), APK 해시 일치")
PY
echo "릴리스 준비 완료. 배포는 별도로: python3 deploy-pages.py"
