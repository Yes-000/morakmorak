# 모락모락 안드로이드 오버레이

다른 앱 위에 픽셀 캐릭터가 떠서 화면 하단 가장자리를 돌아다니는 안드로이드 앱입니다.
웹/PWA로는 다른 앱 위에 띄울 수 없어서 네이티브 앱 + "다른 앱 위에 표시"
권한(`SYSTEM_ALERT_WINDOW`)으로 만들었습니다.

## 되는 것

- 캐릭터 4명(나 + 데모 친구 서연·지호·민준)이 화면 하단을 걸어 다님
  (걷기 발 교대, 졸기, 잠자기 Zzz, 상태 순환)
- 이름표(상태 점 + 이름, 데모 배지), 말풍선
- 캐릭터 탭 → 활동 표시("Chrome 하는 중" 등), 자는 친구를 누르면 깸
- 하단 알약 채팅 입력 → 내 캐릭터 말풍선 + 데모 친구 답장
- 배경 완전 투명. 캐릭터마다 작은 창을 따로 만들어 터치는 캐릭터/입력
  영역만 받고 나머지는 아래 앱으로 통과
- 메인 화면: 권한 안내, 띄우기/내리기, 캐릭터 크기, 이름표, 조용히 모드
- 포그라운드 서비스 + 알림에서 끄기

## 안 되는 것 / 한계

- **iOS는 불가능합니다.** iOS는 다른 앱 위에 오버레이를 띄우는 API를
  제공하지 않습니다. 안드로이드 전용입니다.
- 친구는 데모입니다. 실제 친구 실시간 채팅·동기화는 서버가 필요합니다.
- 실기기 검증 전입니다. 제조사별 배터리 최적화가 서비스를 죽일 수 있어,
  안 뜨면 설정에서 배터리 최적화 제외가 필요할 수 있습니다.

## 설치 (APK)

`morakmorak-debug.apk`를 폰으로 옮겨 설치하세요. "출처를 알 수 없는 앱"
설치 허용이 필요할 수 있습니다. 설치 후 앱을 열어
"다른 앱 위에 표시" 권한을 허용하고 "캐릭터 띄우기"를 누르세요.

## 빌드

### Android Studio

이 폴더를 Android Studio로 열고 Run 하면 됩니다 (compileSdk 34, minSdk 26).

### 명령줄 (Gradle)

```bash
./gradlew assembleDebug   # 또는 gradle assembleDebug
```

### 이 환경에서 실제로 쓴 방법

이 빌드 환경에서는 Gradle 데몬이 클라이언트와 통신하지 못해
("Could not receive a message from the daemon") 수동 파이프라인으로
APK를 만들었습니다: `aapt2 compile/link` → `kotlinc` → `d8` →
`zipalign` → `apksigner`(디버그 키). 도구(JDK 17, Android SDK 34,
Kotlin 2.0.20)는 `tools/` 아래에 받아 뒀고 git에는 올리지 않습니다.
재빌드 스크립트는 `build-manual.sh`입니다.

## 구조

- `app/src/main/java/com/morakmorak/overlay/MainActivity.kt` — 권한·설정 화면
- `.../OverlayService.kt` — 포그라운드 서비스, 캐릭터 창·이동·채팅
- `.../CharacterView.kt` — 픽셀 캐릭터·이름표·말풍선 Canvas 렌더링
- `.../PixelData.kt` — 웹 앱 `app/src/ui/Character.tsx`의 픽셀 맵·팔레트 복사본
- `.../Prefs.kt` — 크기·이름표·조용히 모드 설정
