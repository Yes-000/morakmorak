#!/usr/bin/env bash
# Gradle 없이 APK를 만드는 수동 파이프라인 (이 환경에서 Gradle 데몬 통신이 막혀 사용).
# 전제: tools/ 아래 JDK 17, SDK(platforms/android-34, build-tools/34.0.0), kotlinc.
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/tools/sdk/build-tools/34.0.0"
AJ="$PWD/tools/sdk/platforms/android-34/android.jar"
rm -rf build-manual/gen build-manual/classes build-manual/dex
mkdir -p build-manual/gen build-manual/classes build-manual/dex
"$BT/aapt2" compile --dir app/src/main/res -o build-manual/res.zip
sed 's/<manifest /<manifest package="com.morakmorak.overlay" /' \
  app/src/main/AndroidManifest.xml > build-manual/AndroidManifest.xml
"$BT/aapt2" link -o build-manual/base.apk -I "$AJ" \
  --manifest build-manual/AndroidManifest.xml --java build-manual/gen \
  --min-sdk-version 26 --target-sdk-version 34 build-manual/res.zip
tools/kotlinc/bin/kotlinc -jvm-target 17 -cp "$AJ" -d build-manual/classes \
  $(find app/src/main/java -name "*.kt") $(find build-manual/gen -name "*.java")
# 패키징 전에 단위 테스트를 실행한다. 실패하면 여기서 빌드가 멈춘다.
./run-unit-tests.sh build-manual/classes
"$BT/d8" --lib "$AJ" --min-api 26 --output build-manual/dex \
  $(find build-manual/classes -name "*.class") tools/kotlinc/lib/kotlin-stdlib.jar
cp build-manual/base.apk build-manual/unsigned.apk
(cd build-manual/dex && zip -q ../unsigned.apk classes.dex)
"$BT/zipalign" -f 4 build-manual/unsigned.apk build-manual/aligned.apk
[ -f build-manual/debug.keystore ] || keytool -genkeypair \
  -keystore build-manual/debug.keystore -storepass android -keypass android \
  -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"
"$BT/apksigner" sign --ks build-manual/debug.keystore \
  --ks-pass pass:android --key-pass pass:android \
  --out morakmorak-debug.apk build-manual/aligned.apk
"$BT/apksigner" verify morakmorak-debug.apk
ls -lh morakmorak-debug.apk
