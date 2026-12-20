#!/usr/bin/env bash
# UnM 배터리 측정용 adb 스냅샷 (읽기 전용, 통계 초기화만 선택).
# 사용법: ./battery-snapshot.sh start|end
# 산출물: battery-snapshot-<label>-<YYYYMMDD-HHMM>.txt (현재 폴더)
set -euo pipefail

LABEL="${1:-snapshot}"
PKG="com.morakmorak.overlay"
OUT="battery-snapshot-${LABEL}-$(date +%Y%m%d-%H%M).txt"

if ! command -v adb >/dev/null 2>&1; then
  echo "adb가 없습니다. 02-battery-24h.md 3번 절차(설정 화면 수치)로 측정하세요." >&2
  exit 1
fi
if ! adb get-state >/dev/null 2>&1; then
  echo "연결된 기기가 없습니다. USB 디버깅을 켜고 케이블을 연결하세요." >&2
  exit 1
fi

if [[ "$LABEL" == "start" ]]; then
  read -r -p "배터리 통계를 초기화할까요? 다른 앱 통계도 함께 지워집니다. [y/N] " ans
  if [[ "$ans" == "y" || "$ans" == "Y" ]]; then
    adb shell dumpsys batterystats --reset >/dev/null
    echo "통계 초기화 완료."
  fi
fi

{
  echo "label: $LABEL"
  echo "time: $(date -Is)"
  echo "device: $(adb shell getprop ro.product.model | tr -d '\r') / Android $(adb shell getprop ro.build.version.release | tr -d '\r')"
  echo "--- dumpsys battery ---"
  adb shell dumpsys battery
  echo "--- dumpsys batterystats $PKG ---"
  adb shell dumpsys batterystats "$PKG"
} > "$OUT"

echo "저장됨: $OUT"
grep -m1 "level:" "$OUT" || true
