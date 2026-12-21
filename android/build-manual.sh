#!/usr/bin/env bash
# Gradle 없이 APK를 만드는 수동 파이프라인 (이 환경에서 Gradle 데몬 통신이 막혀 사용).
# 전제: tools/ 아래 JDK 17, SDK(platforms/android-34, build-tools/34.0.0), kotlinc.
#
# 서명(비밀번호를 스크립트에 적지 않는다):
#   배포 서명:
#     KEYSTORE=<키스토어> KEY_ALIAS=<별칭> \
#     STORE_PASS=<비밀번호> KEY_PASS=<비밀번호> ./build-manual.sh
#     비밀번호는 STORE_PASS_FILE / KEY_PASS_FILE(파일 경로)로도 줄 수 있다.
#   명시적 디버그 서명(로컬 확인용):
#     UNM_DEBUG_SIGNING=1 ./build-manual.sh
#     build-manual/debug.keystore를 쓴다. 비밀번호는
#     DEBUG_STORE_PASS 환경변수나 build-manual/debug.keystore.pass
#     파일에서 읽고, 키스토어가 없으면 무작위 비밀번호를 만들어
#     그 파일(권한 600)에 저장한다.
#     주의: 기존 배포 APK와 서명이 달라지면 인앱 업데이트 설치가
#     거부된다. 기존 키스토어를 지우거나 새로 만들지 말 것.
#   둘 다 지정하지 않으면 빌드 전에 명확히 실패한다.
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$PWD/tools/sdk/build-tools/34.0.0"
AJ="$PWD/tools/sdk/platforms/android-34/android.jar"

# --- 서명 설정 검증(빌드 전에 실패시킨다) ---
read_pass_file() { # $1=환경변수 이름, $2=파일 경로
  if [[ -n "${2:-}" ]]; then
    [[ -f "$2" ]] || { echo "비밀번호 파일이 없습니다: $2" >&2; exit 1; }
    # 파일 끝 줄바꿈만 제거하고 값을 환경변수로 옮긴다(출력하지 않음).
    local value
    value="$(cat "$2")"
    export "$1=${value%$'\n'}"
  fi
}
read_pass_file STORE_PASS "${STORE_PASS_FILE:-}"
read_pass_file KEY_PASS "${KEY_PASS_FILE:-}"
read_pass_file DEBUG_STORE_PASS "${DEBUG_STORE_PASS_FILE:-}"

SIGN_KEYSTORE=""
SIGN_ALIAS=""
if [[ -n "${KEYSTORE:-}" ]]; then
  [[ -f "$KEYSTORE" ]] || { echo "KEYSTORE 파일이 없습니다: $KEYSTORE" >&2; exit 1; }
  : "${KEY_ALIAS:?KEY_ALIAS 환경변수에 키 별칭을 지정하세요}"
  : "${STORE_PASS:?STORE_PASS(또는 STORE_PASS_FILE)가 필요합니다}"
  : "${KEY_PASS:?KEY_PASS(또는 KEY_PASS_FILE)가 필요합니다}"
  SIGN_KEYSTORE="$KEYSTORE"
  SIGN_ALIAS="$KEY_ALIAS"
  export STORE_PASS KEY_PASS
elif [[ "${UNM_DEBUG_SIGNING:-}" == "1" ]]; then
  SIGN_KEYSTORE="build-manual/debug.keystore"
  SIGN_ALIAS="androiddebugkey"
  echo "경고: 명시적 디버그 서명 모드입니다. 배포용이 아닙니다." >&2
else
  echo "서명 방법이 지정되지 않았습니다." >&2
  echo "배포: KEYSTORE/KEY_ALIAS/STORE_PASS/KEY_PASS 환경변수를 지정하세요." >&2
  echo "로컬 확인: UNM_DEBUG_SIGNING=1 ./build-manual.sh" >&2
  exit 1
fi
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
if [[ -z "${KEYSTORE:-}" ]]; then
  # 디버그 모드: 비밀번호를 파일/환경변수에서 읽는다.
  DEBUG_PASS_FILE="build-manual/debug.keystore.pass"
  if [[ -z "${DEBUG_STORE_PASS:-}" && -f "$DEBUG_PASS_FILE" ]]; then
    read_pass_file DEBUG_STORE_PASS "$DEBUG_PASS_FILE"
  fi
  if [[ ! -f "$SIGN_KEYSTORE" ]]; then
    if [[ -z "${DEBUG_STORE_PASS:-}" ]]; then
      DEBUG_STORE_PASS="$(head -c 24 /dev/urandom | base64 | tr -d '\n')"
      (umask 077; printf '%s' "$DEBUG_STORE_PASS" > "$DEBUG_PASS_FILE")
      echo "디버그 키스토어 비밀번호를 $DEBUG_PASS_FILE 에 저장했습니다." >&2
    fi
    export DEBUG_STORE_PASS
    keytool -genkeypair \
      -keystore "$SIGN_KEYSTORE" \
      -storepass:env DEBUG_STORE_PASS -keypass:env DEBUG_STORE_PASS \
      -alias "$SIGN_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Android Debug,O=Android,C=US"
  elif [[ -z "${DEBUG_STORE_PASS:-}" ]]; then
    echo "기존 디버그 키스토어의 비밀번호가 필요합니다." >&2
    echo "DEBUG_STORE_PASS 환경변수나 $DEBUG_PASS_FILE 파일로 주세요." >&2
    echo "키스토어를 새로 만들면 기존 설치본과 서명이 달라져" >&2
    echo "인앱 업데이트가 거부되니 지우지 마세요." >&2
    exit 1
  fi
  export STORE_PASS="$DEBUG_STORE_PASS"
  export KEY_PASS="$DEBUG_STORE_PASS"
fi
# 비밀번호는 명령행 인자가 아니라 환경변수로 넘긴다(ps 노출 방지).
"$BT/apksigner" sign --ks "$SIGN_KEYSTORE" --ks-key-alias "$SIGN_ALIAS" \
  --ks-pass env:STORE_PASS --key-pass env:KEY_PASS \
  --out morakmorak-debug.apk build-manual/aligned.apk
"$BT/apksigner" verify morakmorak-debug.apk
ls -lh morakmorak-debug.apk
