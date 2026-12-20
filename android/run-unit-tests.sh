#!/usr/bin/env bash
# Android 순수 로직 단위 테스트 실행 (JUnit 없이 각 테스트 파일의 main 실행).
# 빌드 스크립트(build-manual.sh/build-aab.sh)가 패키징 전에 부르며,
# 하나라도 실패하면 빌드가 중단된다.
#
# 사용법:
#   ./run-unit-tests.sh                 # 메인 소스까지 새로 컴파일해 실행
#   ./run-unit-tests.sh <classes-dir>   # 이미 컴파일된 메인 클래스를 재사용
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="$PWD/tools/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"
AJ="$PWD/tools/sdk/platforms/android-34/android.jar"
STDLIB="$PWD/tools/kotlinc/lib/kotlin-stdlib.jar"

MAIN_CLASSES="${1:-}"
if [[ -z "$MAIN_CLASSES" ]]; then
  MAIN_CLASSES="build-manual/test-main-classes"
  rm -rf "$MAIN_CLASSES"
  mkdir -p "$MAIN_CLASSES"
  echo "[unit-tests] 메인 소스 컴파일"
  tools/kotlinc/bin/kotlinc -jvm-target 17 -cp "$AJ" -d "$MAIN_CLASSES" \
    $(find app/src/main/java -name "*.kt")
fi

TEST_CLASSES="build-manual/test-classes"
rm -rf "$TEST_CLASSES"
mkdir -p "$TEST_CLASSES"
echo "[unit-tests] 테스트 소스 컴파일"
tools/kotlinc/bin/kotlinc -jvm-target 17 -cp "$AJ:$MAIN_CLASSES" \
  -d "$TEST_CLASSES" $(find app/src/test/java -name "*.kt")

fail=0
for f in app/src/test/java/com/morakmorak/overlay/*Test.kt; do
  name="$(basename "$f" .kt)"
  echo "[unit-tests] $name"
  if ! java -cp "$TEST_CLASSES:$MAIN_CLASSES:$STDLIB:$AJ" \
      "com.morakmorak.overlay.${name}Kt"; then
    echo "[unit-tests] FAIL $name" >&2
    fail=1
  fi
done
if [[ "$fail" -ne 0 ]]; then
  echo "[unit-tests] 실패한 테스트가 있어 빌드를 중단합니다." >&2
  exit 1
fi
echo "[unit-tests] 전부 통과"
