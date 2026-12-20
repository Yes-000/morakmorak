#!/usr/bin/env bash
# 스토어(Google Play)용 AAB 수동 빌드. build-manual.sh(APK/인앱 업데이트용)와 별개다.
#
# 왜 별개인가:
#  - Play는 APK가 아니라 AAB(Android App Bundle)만 받는다.
#  - Play 빌드에는 REQUEST_INSTALL_PACKAGES(자체 업데이트 설치)를 넣으면 안 된다.
#    패키지 설치가 핵심 목적이 아닌 앱은 이 권한으로 심사 거절된다.
#    그래서 이 스크립트는 매니페스트 복사본에서 해당 권한만 제거한다.
#    (Updater 코드 자체는 남아 있지만 권한이 없어 설치 단계로 못 간다.
#     스토어 빌드에서는 업데이트 버튼을 숨기는 분기를 넣는 것이 정석이다. STORE_PREP.md 참고)
#  - Play 신규 앱은 targetSdk 36(Android 16) 이상이어야 한다(2026-08-31부터).
#
# 사용법:
#   # 1) 업로드 키가 없으면 먼저 만든다(비밀번호는 본인이 정하고 따로 보관할 것).
#   #    keytool -genkeypair -keystore ~/morakmorak-upload.keystore \
#   #      -alias upload -keyalg RSA -keysize 2048 -validity 10000
#   # 2) 빌드:
#   KEYSTORE=~/morakmorak-upload.keystore KEY_ALIAS=upload \
#   STORE_PASS='...' KEY_PASS='...' ./build-aab.sh
#
# 환경변수:
#   KEYSTORE   서명 키스토어 경로 (필수. 디버그 키는 Play가 거부한다)
#   KEY_ALIAS  키 별칭 (기본 upload)
#   STORE_PASS / KEY_PASS  비밀번호. 셸 히스토리에 남지 않게 주의.
#   TARGET_SDK 기본 36. 낮추면 Play 업로드가 거부된다.
#   OUT        산출물 경로 (기본 morakmorak-release.aab)
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/tools/sdk/build-tools/34.0.0"
AJ="$PWD/tools/sdk/platforms/android-34/android.jar"
TARGET_SDK="${TARGET_SDK:-36}"
OUT="${OUT:-morakmorak-release.aab}"
KEY_ALIAS="${KEY_ALIAS:-upload}"
BUNDLETOOL="$PWD/tools/bundletool-all.jar"

: "${KEYSTORE:?KEYSTORE 환경변수에 업로드 키스토어 경로를 지정하세요}"
if [[ "$KEYSTORE" == *"debug.keystore"* ]]; then
  echo "경고: 디버그 키로 서명한 AAB는 Play에 업로드할 수 없습니다(파이프라인 검증용으로만 사용)." >&2
fi
if [[ ! -f "$BUNDLETOOL" ]]; then
  echo "bundletool이 없습니다. 한 번만 받아 두세요:" >&2
  echo "  curl -L -o tools/bundletool-all.jar https://github.com/google/bundletool/releases/download/1.18.1/bundletool-all-1.18.1.jar" >&2
  exit 1
fi

WORK=build-aab
rm -rf "$WORK"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/module/dex" "$WORK/module/manifest"

# 1) 리소스 컴파일
"$BT/aapt2" compile --dir app/src/main/res -o "$WORK/res.zip"

# 2) 스토어용 매니페스트: 패키지명 주입 + REQUEST_INSTALL_PACKAGES 제거
sed -e 's/<manifest /<manifest package="com.morakmorak.overlay" /' \
    -e '/REQUEST_INSTALL_PACKAGES/d' \
  app/src/main/AndroidManifest.xml > "$WORK/AndroidManifest.xml"
grep -q REQUEST_INSTALL_PACKAGES "$WORK/AndroidManifest.xml" && {
  echo "REQUEST_INSTALL_PACKAGES 제거 실패" >&2; exit 1; } || true

# 3) proto 형식으로 링크 (AAB 모듈 구성에 필요)
"$BT/aapt2" link --proto-format -o "$WORK/base.zip" -I "$AJ" \
  --manifest "$WORK/AndroidManifest.xml" --java "$WORK/gen" \
  --min-sdk-version 26 --target-sdk-version "$TARGET_SDK" "$WORK/res.zip"

# 4) Kotlin 컴파일 + dex
tools/kotlinc/bin/kotlinc -jvm-target 17 -cp "$AJ" -d "$WORK/classes" \
  $(find app/src/main/java -name "*.kt") $(find "$WORK/gen" -name "*.java")
# 패키징 전에 단위 테스트를 실행한다. 실패하면 여기서 빌드가 멈춘다.
./run-unit-tests.sh "$WORK/classes"
# d8(build-tools 34)이 Kotlin 2.0 메타데이터 경고를 클래스마다 쏟아내므로 로그로 돌린다.
"$BT/d8" --lib "$AJ" --min-api 26 --output "$WORK/module/dex" \
  $(find "$WORK/classes" -name "*.class") tools/kotlinc/lib/kotlin-stdlib.jar \
  >"$WORK/d8.log" 2>&1 || { tail -n 50 "$WORK/d8.log" >&2; exit 1; }

# 5) base 모듈 zip 조립: manifest/AndroidManifest.xml + resources.pb + res/ + dex/
(cd "$WORK" && unzip -q -o base.zip -d module-extract)
cp "$WORK/module-extract/AndroidManifest.xml" "$WORK/module/manifest/AndroidManifest.xml"
cp "$WORK/module-extract/resources.pb" "$WORK/module/resources.pb"
if [[ -d "$WORK/module-extract/res" ]]; then cp -r "$WORK/module-extract/res" "$WORK/module/res"; fi
(cd "$WORK/module" && zip -q -r ../base-module.zip manifest resources.pb dex $( [[ -d res ]] && echo res ))

# 6) AAB 생성 + 서명(jarsigner, 업로드 키)
java -jar "$BUNDLETOOL" build-bundle \
  --modules="$WORK/base-module.zip" --output="$WORK/unsigned.aab" --overwrite
cp "$WORK/unsigned.aab" "$OUT"
jarsigner -keystore "$KEYSTORE" -storepass "${STORE_PASS:?STORE_PASS 필요}" \
  -keypass "${KEY_PASS:-$STORE_PASS}" -signedjar "$OUT.signed" "$OUT" "$KEY_ALIAS" >/dev/null
mv "$OUT.signed" "$OUT"

echo "완료: $OUT (targetSdk $TARGET_SDK)"
java -jar "$BUNDLETOOL" dump manifest --bundle="$OUT" | head -n 5
ls -lh "$OUT"
