# UnM(유엔엠) 스토어 등록 준비 (Google Play 중심)

작성: 2026-12-19. 앱 표시명은 **UnM(유엔엠)**으로 변경했다. 다만 이미 등록·배포된
식별자(도메인 `morakmorak.pages.dev`, 패키지명 `com.morakmorak.overlay`,
기록 내보내기 코드 `MORAK2.`, 카카오/Google 콘솔에 등록된 앱 이름 "모락모락")는
사실대로 유지해 적었다. 콘솔 표시명은 추후 UnM(유엔엠)으로 변경이 필요하다. **실제 등록·제출·결제는 하지 않았다.** 수익 기능(광고·인앱결제·구독) 없음 전제.
정책 수치는 2026-12-19 웹 확인 기준이며, 제출 직전 Play Console 화면이 최종 기준이다.

## 0. 한눈에: 준비된 것 / 사용자가 해야 하는 것 / 블로커

### 준비 완료 (이 저장소 안)
- 등록 문안 최종본: `store/listing-ko.md` (앱 이름·짧은/긴 설명·출시 노트·심사자 안내문)
- 데이터 안전 답변안: `store/data-safety.md` (실제 스키마·서버 구현 기준)
- 계정 삭제 페이지 초안: `store/account-deletion.html` (이메일만 채워 배포하면 됨)
- 아이콘 512×512: `store/assets/icon-512.png` (app/public/icon.svg에서 생성)
- 피처 그래픽 1024×500: `store/assets/feature-graphic-1024x500.png`
- 휴대전화 스크린샷 8장 1080×1920: `store/assets/screenshots-phone/01~08.png`
- AAB 빌드 스크립트: `android/build-aab.sh` (스토어 빌드에서 자체 업데이트 권한 제거 포함)

### 사용자만 할 수 있는 것 (한 번에 끝내는 순서)
1. Play Console 개인 계정 생성 + 등록비 **$25 1회 결제** + 신원 확인 (아래 1장)
2. 공개 문의 이메일 결정 → listing·privacy.html·account-deletion.html에 기입
3. 업로드 키스토어 생성 시 비밀번호 결정·보관 (아래 4장, 명령어 준비됨)
4. 비공개 테스트 테스터 12명 모집 (아래 1장)
5. 포그라운드 서비스 선언용 시연 영상 촬영·업로드(비공개 링크) (아래 5장)
6. 심사 전용 테스트 계정 발급 (제출 직전)

### 블로커 (제출 전에 반드시 해결)
| # | 블로커 | 상태 |
|---|---|---|
| B1 | **targetSdk 34 → 36**: 2026-08-31부터 신규 앱·업데이트는 Android 16(API 36) 이상 필수. 현재 매니페스트/빌드는 34라 그대로는 업로드 거부 | build-aab.sh가 36으로 빌드하나, **실기기에서 edge-to-edge·포그라운드 서비스 동작 검증 필요** |
| B2 | **자체 업데이트 권한**: REQUEST_INSTALL_PACKAGES는 패키지 설치가 핵심이 아닌 앱에서 심사 거절 사유 | build-aab.sh가 스토어 빌드에서 제거하고, 2026-12-20에 업데이트 버튼 분기(스토어 빌드는 Play 안내, 자체 설치 차단) 구현 완료 |
| B3 | **계정 삭제 웹 URL 없음** | 해결(2026-12-20 확인): https://morakmorak.pages.dev/account-deletion.html 배포됨, 문의 이메일 기재됨 |
| B4 | **개인정보처리방침에 개발자 이름·연락 이메일 없음** | 해결(2026-12-20 확인): privacy.html·terms.html 배포됨, 문의 이메일 기재됨 |
| B5 | **건강 앱 조직 계정 리스크**: 의료·인체연구 앱은 조직 계정 필수. 감연 기록이 건강 앱 선언에서 어떻게 분류되느냐에 따라 개인 계정이 거절될 수 있음 | 아래 1장 참고. 카테고리는 소셜로, 의료 효능 주장 금지 |
| B6 | 버전 불일치 | 2026-12-20 기준 AndroidManifest·app/build.gradle 모두 0.14.22(51)로 동기화됨. 릴리스마다 재확인 |
| B7 | 디버그 키 서명: 현재 APK는 debug.keystore 서명. Play 업로드 불가 | 업로드 키 신규 생성 + Play 앱 서명 사용 (아래 4장) |

---

## 1. Play Console 개인 계정 등록 절차

1. https://play.google.com/console 접속, 개발용으로 쓸 Google 계정으로 로그인.
   - 계정은 나중에 바꾸기 어려우니 오래 쓸 계정으로 정할 것.
2. 계정 유형 **개인(Personal)** 선택.
   - ⚠️ B5: 금융·**건강(의료·인체연구)**·VPN·정부 앱은 조직 계정이 강제된다.
     UnM(유엔엠)은 의료 진단·치료가 아닌 소셜/메신저 + 선택적 자기 기록이므로
     개인 계정으로 가되, 건강 앱 선언(App content > Health apps)은 사실대로 답할 것.
     콘솔이 조직 계정을 요구하면 사업자등록 + D-U-N-S 번호가 필요해지며,
     그 경우 개인 계정으로 우회하려 하지 말고 방향을 다시 결정해야 한다.
3. 개발자 이름(스토어 공개명, 실명과 달라도 됨), 법적 이름·주소, 연락 이메일·전화 입력.
   - 법적 이름·주소는 Google 결제 프로필에서 가져오며, 신분증과 **정확히 일치**해야 한다.
   - 연락 이메일·전화·개발자 이메일은 OTP로 인증한다.
   - 법적 이름·국가·개발자 이메일은 스토어 개발자 프로필에 공개된다.
4. 등록비 **$25 1회** 결제(신용/체크카드, Google Payments). 연간 비용 없음.
   - 신원 정보가 유효하지 않으면 등록비는 환불되지 않는다.
5. 신원 확인: 정부 발급 사진 신분증(가입 국가 발급) + 주소 증빙 업로드.
   - 보통 약 3영업일. 확인 완료 전에는 앱을 게시할 수 없지만 콘솔 준비 작업은 가능하다.
6. **비공개 테스트 요건**: 2023-11-13 이후 만든 개인 계정은 프로덕션 출시 전에
   **테스터 12명 이상이 14일 연속** 비공개(closed) 테스트에 참여(opt-in)해야 한다.
   - 내부 테스트는 인정되지 않는다. 반드시 비공개 테스트 트랙.
   - 신청 시점에 12명 이상이 참여 중이고 직전 14일을 연속 채워야 하며,
     중간에 나갔다 들어오면 그 테스터의 14일은 처음부터 다시 센다.
   - 그래서 **14~15명**을 모집해 두는 것이 안전하다.
   - 요건 충족 후 대시보드에서 프로덕션 액세스를 신청하고, 테스트 내용·앱 준비도에
     관한 질문에 답한다. 검토는 보통 7일 이내.
   - 즉 계정 생성부터 공개 출시까지 최소 14일 + 검토 기간이 걸린다. 테스터 모집을 먼저 시작할 것.

## 2. 스토어 등록 정보

문안 최종본은 `store/listing-ko.md`. 규격만 정리하면:

| 항목 | 규격 | 준비 상태 |
|---|---|---|
| 앱 이름 | 30자 이내 | "UnM(유엔엠)" |
| 짧은 설명 | 80자 이내 | 작성 완료 |
| 긴 설명 | 4,000자 이내 | 작성 완료 |
| 아이콘 | 512×512 PNG, 1MB 이하, 알파 없음 권장 | `store/assets/icon-512.png` |
| 피처 그래픽 | 1024×500 PNG/JPG | `store/assets/feature-graphic-1024x500.png` |
| 휴대전화 스크린샷 | 2~8장, 각 변 320~3840px, 가로세로비 16:9~9:16 | 8장 1080×1920 준비 |
| 태블릿 스크린샷 | 선택 | 없음(휴대전화 전용으로 제출 가능) |
| 개인정보처리방침 URL | 공개 접근 가능해야 함 | https://morakmorak.pages.dev/privacy.html (B4 보완 필요) |

스크린샷 주의:
- 8장은 2026-12-20에 v0.14.22 웹 UI를 실제 캡처한 것으로 교체했다
  (홈/그룹 5명/캐릭터 에디터/랭킹/기록/프로필/다크모드 홈/공유판,
  1080×1920, 테스트 데이터만 사용 — 닉네임 유니·모모·라라·토토·푸푸,
  이메일 demo@unm.example, 그룹코드는 마스킹 표시). 아이콘 512와 피처
  그래픽은 최신 UnM 로고(새싹+떡+말풍선, 웹 icon.svg·Android 런처와 동일
  세대)임을 확인했다.
- Android 앱 화면과 거의 같지만, **제출 전 실기기 Android 캡처로 교체하는
  것을 권장**한다(오버레이 장면은 실기기만 가능). 특히 1번 스크린샷은 다른
  앱 위에 캐릭터가 뜬 오버레이 장면이 가장 설득력 있다.
- 포그라운드 서비스 시연 영상 대본·촬영 체크리스트: `store/demo-video-script.md`
  (촬영·업로드는 실기기에서 사용자 몫).

## 3. 데이터 안전·앱 콘텐츠 선언

- 데이터 안전 답변안: `store/data-safety.md` (계정/닉네임/채팅/첨부/활동 공유 선택 등 구현 기준)
- 콘텐츠 등급(IARC 설문): 사용자 생성 콘텐츠·채팅 있음, 담배 관련 언급 있음(감연),
  폭력·성적 콘텐츠·도박 없음, 디지털 구매 없음 → 사실대로 답하면 등급이 자동 산정된다.
- 대상 연령: 만 18세 이상 권장. 아동을 포함하면 Families 정책이 적용돼 부담이 커진다.
- 광고 선언: 광고 없음. 뉴스/정부/금융/암호화폐 선언: 해당 없음.
- 건강 앱 선언: 감연 자기 기록 기능을 사실대로 선언. 의료 효능·진단·치료 주장 금지.
- 앱 액세스: 로그인 없이 기본 사용 가능 + 심사 전용 테스트 계정 제공(문안 준비됨).

## 4. AAB 빌드와 서명

### 현재 상태
- 수동 파이프라인(`android/build-manual.sh`): aapt2 → kotlinc → d8 → zipalign → apksigner.
  Gradle 래퍼가 없고 이 환경에서 Gradle 데몬 통신이 막혀 수동 방식을 쓴다.
  `app/build.gradle`은 Android Studio용으로만 존재하며 버전이 매니페스트와 어긋나 있다(B6).
- 현재 APK는 `android/build-manual/debug.keystore`(디버그 키)로 서명된다.
  기존 직접 설치자의 인앱 업데이트를 위해 유지 중이며, **Play에는 디버그 키 AAB를 올릴 수 없다.**

### 스토어용으로 준비한 것
- `android/build-aab.sh`: 같은 수동 파이프라인으로 AAB를 만든다.
  - aapt2 proto-format 링크 → base 모듈 조립 → bundletool build-bundle → jarsigner 서명
  - 스토어 빌드 매니페스트에서 REQUEST_INSTALL_PACKAGES 제거(B2)
  - targetSdk 기본값 36(B1)
  - bundletool jar는 `android/tools/bundletool-all.jar`에 받아 뒀다(git 제외 대상인지 확인 필요).
- 검증 결과는 아래 "빌드 검증 기록" 참고.

### 업로드 키 (사용자 작업, 1회)
Play는 "Play 앱 서명"이 기본이라, 개발자는 **업로드 키**로 서명해 올리고
최종 배포 서명은 Google이 관리한다. 업로드 키를 잃어도 재설정 신청이 가능하지만,
그래도 백업해 둘 것. 기존 디버그 키와는 별개이며, 스토어 설치본은 직접 설치본과
서명이 달라 서로 업데이트할 수 없다(스토어 전환 시 재설치 안내 필요).

```bash
# 비밀번호는 본인이 정한다. 키 파일은 저장소 밖에 보관.
keytool -genkeypair -keystore ~/unm-upload.keystore \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=UnM, O=UnM, C=KR"

KEYSTORE=~/unm-upload.keystore KEY_ALIAS=upload \
STORE_PASS='...' KEY_PASS='...' \
  ~/workspace/projects/morakmorak/android/build-aab.sh
```

## 5. 권한 선언 (심사 거절 단골)

| 권한 | 용도 | 준비할 것 |
|---|---|---|
| SYSTEM_ALERT_WINDOW | 화면 가장자리 캐릭터 오버레이(핵심 기능) | 심사자 안내문에 동선 명시(준비됨). 권한 요청 전 앱 내 설명 화면 유지 |
| FOREGROUND_SERVICE_SPECIAL_USE | 오버레이 상주 서비스 | 콘솔 선언 양식: 기능 설명 + 중단 시 영향 + **시연 영상 링크(필수)**. 영상은 실기기 촬영 필요 |
| PACKAGE_USAGE_STATS | 활동 공유 ON 시 현재 앱 감지(선택, 기본 꺼짐) | 앱 내 고지 문구 유지. 데이터 안전에 "설치된 앱" 선택 수집으로 선언(준비됨) |
| POST_NOTIFICATIONS | 상주 알림·종료 버튼 | 일반 권한 |
| WRITE_EXTERNAL_STORAGE (API 28 이하) | 첨부 다운로드 저장 | maxSdkVersion 제한 유지 |
| REQUEST_INSTALL_PACKAGES | 자체 업데이트 | **스토어 빌드에서 제거됨**(B2). 업데이트 버튼 분기 권장 |

포그라운드 서비스 선언 문안 초안:
> UnM(유엔엠)은 사용자가 직접 켠 픽셀 캐릭터를 다른 앱 사용 중에도 화면 가장자리에
> 표시합니다. 캐릭터 표시·이동·채팅 수신을 유지하려면 오버레이 창을 소유한
> 포그라운드 서비스가 계속 실행돼야 하며, 중단되면 캐릭터가 사라져 핵심 기능이
> 동작하지 않습니다. 사용자는 알림의 종료 버튼으로 언제든 끌 수 있습니다.
> (영상: 캐릭터 띄우기 → 다른 앱 실행 → 캐릭터 표시·채팅 → 알림에서 종료)

## 6. 출시 체크리스트

### 계정·정책
- [x] Play Console 개인 계정 생성(yoo00), 신원/주소 서류 제출해 구글 검토 중(2026-12-20). 연락처 전화번호 인증은 미완
- [x] 공개 문의 이메일 결정, privacy/terms/account-deletion에 기입·배포 완료(2026-12-20 확인)
- [ ] 데이터 안전 양식 입력 (`store/data-safety.md` 그대로)
- [ ] 콘텐츠 등급·대상 연령(18+)·광고 없음·건강 앱 선언 완료
- [ ] 포그라운드 서비스 선언 + 시연 영상 링크
- [ ] 카카오/Google 콘솔에 등록된 앱 표시명 "모락모락"을 UnM(유엔엠)으로 변경
  (변경 전까지 소셜 로그인 화면에는 옛 이름이 표시된다. 도메인·API 주소·
  패키지명 등 내부 식별자는 그대로 유지)

### 빌드
- [x] 버전 동기화: AndroidManifest와 app/build.gradle 일치 (0.14.22/51, 2026-12-20). 제출 빌드 때 versionCode 증가 재확인
- [ ] targetSdk 36 실기기 검증: `verification/08-targetsdk36-device-checklist.md` 실행 (edge-to-edge, 오버레이, FGS, 알림, 소셜 로그인 복귀)
- [x] 스토어 빌드에서 업데이트 버튼 분기(Play 안내) — 2026-12-20 구현, 실기기 확인은 위 체크리스트 T5
- [ ] 업로드 키 생성·백업, build-aab.sh로 서명 AAB 생성
- [ ] 심사 전용 테스트 계정 발급, 앱 액세스 안내문에 기입

### 테스트·출시
- [ ] 비공개 테스트 트랙 생성, 테스터 14~15명 초대, 14일 연속 참여 유지
- [ ] 테스트 기간 중 피드백·수정 기록 남기기(프로덕션 신청 질문 대비)
- [ ] 프로덕션 액세스 신청 → 승인 후 단계적 출시(예: 20% → 100%)
- [ ] 직접 설치(APK) 사용자에게 스토어 전환 시 재설치·기록 내보내기(MORAK2.) 안내
- [ ] 출시 후: 리뷰·정책 알림 확인, targetSdk 연간 상향 일정 캘린더 등록

## 7. 무료 대안 비교

| 스토어 | 비용 | 개인 개발자 가능 여부 | 비고 |
|---|---|---|---|
| Google Play | $25 1회 | 가능(건강 앱 분류 리스크 B5) | 비공개 테스트 12명·14일 요건. 사실상 필수 채널 |
| Samsung Galaxy Store | 가입·연회비 없음 | **어려움**: 무료 앱도 상업 셀러(commercial seller) 자격 필요, 중국 외 지역은 법인 셀러 + D-U-N-S 요구 사례가 많음 | APK/AAB 모두 가능, target API 33 이상. 개인에게는 Play보다 진입 장벽이 높을 수 있음 |
| 원스토어(ONE store) | 개발자 등록 무료로 알려짐 | 개인 등록 가능으로 알려짐(제출 전 최신 정책 확인 필요) | 국내 안드로이드 대체 마켓. 심사·정산 정책 별도 확인 |
| 직접 배포(현재 방식) | 무료 | 가능 | 다운로드 페이지 + 인앱 업데이트. 스토어 심사 없음, 대신 설치 마찰·신뢰도 낮음 |

결론: 개인 개발자 기준으로는 Play($25)가 가장 현실적이고, Galaxy Store는
"무료"지만 법인 요건 때문에 대안이 되기 어렵다. 원스토어는 보조 채널 후보로만 검토.

## 빌드 검증 기록

- 2026-12-19: `build-aab.sh`를 디버그 키로 검증 빌드해 AAB 생성 성공
  (`/tmp/morakmorak-test.aab`, 1.1MB, 업로드용 아님).
  - bundletool `validate` 통과, `dump manifest` 확인:
    package `com.morakmorak.overlay`, versionCode 34 / 0.14.5,
    minSdk 26, **targetSdk 36**, REQUEST_INSTALL_PACKAGES 없음.
  - compileSdk는 여전히 34(android.jar)다. targetSdk만 36으로 올린 상태라
    Android 16 동작 변경(edge-to-edge 강제 등) 실기기 검증이 남아 있다(B1).
  - d8이 Kotlin 메타데이터 경고를 대량 출력해 스크립트에서 로그로 돌리도록 했다.

- 2026-12-20: 0.14.22(51) 디버그 키 검증 빌드 성공
  (`/tmp/unm-store-verify.aab`, 1.2MB, 업로드용 아님).
  bundletool `validate` 통과, `dump manifest` 확인: versionCode 51 /
  0.14.22, minSdk 26, **targetSdk 36**, REQUEST_INSTALL_PACKAGES 없음.
  단위 테스트 전부 통과(스토어 분기 판정 `UpdatePolicyTest` 9건 포함).
  compileSdk는 여전히 34라 Android 16 실기기 검증이 남아 있다
  (`verification/08-targetsdk36-device-checklist.md`).

## 출처 (2026-12-19 확인)

- Play Console 계정·신원 확인: https://support.google.com/googleplay/android-developer/answer/13628312 ,
  https://support.google.com/googleplay/android-developer/answer/9198012
- 계정 유형(건강 앱 조직 계정): https://support.google.com/googleplay/android-developer/answer/13634885
- target API 36 요건: https://support.google.com/googleplay/android-developer/answer/11926878
- 건강 앱 카테고리: https://support.google.com/googleplay/android-developer/answer/13996367
- 비공개 테스트 12명·14일: Play Console Help "App testing requirements for new personal developer accounts"
  (2024-12에 20명→12명으로 완화)

## 애플 앱스토어

iOS 준비는 `store/APPLE_PREP.md` 참고(컴패니언 앱 형태, $99/년, Sign in with Apple 필요). 등록·결제는 하지 않았다.
