# UnM(유엔엠) 아키텍처

최종 갱신: 2026-12-22 (v0.14.30, versionCode 58 기준).
2026-12-22 로컬 변경(인앱 문의, 접근성 rem/44px, OG/maskable,
강제 업데이트 배선, 공유판 담합 방지, 초대 문구, `OPERATIONS_D.md`)은
아직 배포·버전 인상 전이다. 이 문서는 그 로컬 코드 상태를 적는다.
운영 기준선은 `OPERATIONS_D.md`, 서버 운영 절차는 `server/OPS.md`,
설정 정보 구조는 `SIDEY_IA.md`가 본선이다.

## 구성

| 영역 | 경로 | 역할 |
|---|---|---|
| 웹앱 | `app/` (React+Vite+TS) | 모바일 웹/PWA, 다운로드 페이지, APK·version.json 배포 원본(`app/public/`). 도메인 `src/domain/`, 애플리케이션 `src/application/`, UI `src/ui/` |
| 서버 | `server/` (Cloudflare Workers + D1) | 계정/소셜 로그인, 그룹, 이벤트, 첨부, 공유 캐릭터, 어드민/분석. 진입점 `worker.js` + `lib/` 모듈(config·crypto·http·rate-limit·validate·attachment-files·character-png), 외부 npm 의존성 없음 |
| Android | `android/` (Kotlin) | SYSTEM_ALERT_WINDOW 오버레이 앱 + 앱 홈. 인앱 업데이트(직접배포)/스토어 안내(Play 설치본) |
| 데스크톱 | `desktop/` (Electron) | 투명 오버레이. `src/main/`(창·업데이트·활동), `src/renderer/`(패널·무대), `src/shared/`(순수 로직). Windows 실기기 검증 대기 |
| 운영 스크립트 | `scripts/` | 버전 동기화·검사, 라이브 검증, 헬스/사용량 알림, 백업, 데이터 권리 점검 |

## 경계 규칙

- **도메인 순수 로직**은 UI와 분리한다. 웹은 `app/src/domain/`
  (model.ts: 카운터/페이스메이커/기록, customCharacter.ts, interaction.ts 등),
  데스크톱은 `desktop/src/shared/`, Android는 `QuitDomain.kt`,
  `GroupLogic.kt`, `NowPackage.kt`, `UpdatePolicy.kt`, `ContactLogic.kt`
  같은 순수 파일에 둔다. 순수 로직은 테스트 파일이 짝으로 있어야 한다.
  플랫폼 간 같은 문구·판정(문의, 초대, 업데이트 판정 등)은 각 플랫폼에
  같은 규칙으로 복제하고 테스트로 고정한다(공유 패키지 없음, 아래 부채 참고).
- **서버가 진실의 원천**인 것: 계정, 그룹 멤버십/표시 여부, 닉네임,
  활동 공유, 이벤트, 공유 캐릭터 심사·랭킹. 클라이언트는 캐시만 들고
  서버 응답으로 맞춘다.
- **로컬 전용**인 것: 내 캐릭터 위치/고정, 개수 기록(공유 동의 전),
  채팅 기록(최근 3일). 서버로 보내지 않는다. 기록 백업(`/me/backup`)은
  암호문으로만 저장한다(종단간 암호화 아님, `server/worker.js` 머리말 참고).
- **개인정보 기본값**: 개수 비공개, 활동 공유 꺼짐, 소셜 로그인은
  닉네임만 수집. 어드민도 개수·채팅 원본을 볼 수 없다.
- **활동 2단계**: 상위 활동(앱 이름 "○○ 하는 중")은 설정 탭 토글
  (기본 꺼짐)로 켜면 기본 표시되고, 세부 활동(곡명·영상 제목·링크)은
  눈 토글(기본 켜짐=눈 뜸)이 켜진 경우에만 보인다. 눈이 감겨 있으면
  세부 문구·링크를 서버에 저장하지도, 기기에서 읽지도 않는다
  (Android 미디어 세션 포함). 세부 이름을 누르면 실제 링크로,
  없으면 이름 검색 링크로 이동한다. 내 미리보기는 상대 시점 그대로다.
- **제스처 규칙**(전 플랫폼 동일): 친구 탭=공 던지기, 내 캐릭터
  더블탭=커지기, 길게 누르기=내 화면에서만 고정. 설정 버튼으로
  대체하지 않는다.
- **주민 규칙**: 표시 켠 그룹의 실제 멤버가 보이면 상주 주민 숨김.
  그룹이 없거나 표시를 끄면 주민 복귀. 상주 주민은 개수·시간·활동
  데이터를 갖지 않는다.
- **코드 체계**: 그룹코드 하나만. 초대코드/친구 코드를 따로 만들지 않는다.
  그룹코드는 그룹마다 고정(만료·재발급·폐기 없음)이고 **-마스킹 표시 +
  복사 버튼을 둔다. 초대 문구에는 코드만이 아니라 다운로드 주소와
  가입 단계를 함께 넣는다(아래 초대 참고).
- **자체 도트 캐릭터**: 개인 사용(내 복사본 저장·적용)은 심사 없이 제한 없이 쓴다(비로그인은 기기 로컬 저장).
  공유판 등록만 심사 대기 → 통과 전 비노출이며, 즐겨찾기·공유 캐릭터 수정본은 내 복사본으로 저장해 원본에
  영향을 주지 않는다. 형식·심사 정책은 `server/CHARACTER_MODERATION.md`, 웹 구현은 캐릭터 탭
  (공유판/내 캐릭터/만들기: `app/src/ui/CharacterStudio.tsx`, `app/src/ui/DotEditor.tsx`,
  도메인 `app/src/domain/customCharacter.ts`). 적용된 캐릭터는 무대·홈·프로필·설정·스냅샷·페이스메이커
  (채도만 낮춤, 투명도는 사용자 설정 유지)에 같은 그림으로 그린다.
- **공유판 담합 방지**(서버 `worker.js`): 본인 좋아요는 400으로 막고
  기존 본인 좋아요 행도 랭킹 집계에서 제외한다. 좋아요 하루 100개·
  신고 하루 20개 상한. 자동 숨김(서로 다른 신고자 5명)은 가입 후
  24시간 지난 신고자만 집계하고, 신규 계정 신고는 관리자 큐에만 보인다.
  같은 사용자 반복 적용은 공유 수 1회만, 차단 관계는 서로의 캐릭터가
  안 보인다. 오래된 다계정 품앗이는 코드로 완전히 못 막는다
  (`OPERATIONS_D.md` 4장).
- **인앱 문의**: 서버 수집 없이 사용자 메일 앱으로 여는 mailto다.
  웹 `app/src/ui/contact.ts`, 데스크톱 `desktop/src/shared/contact.ts`,
  Android `ContactLogic.kt`가 같은 문구를 쓰고, 제목·본문에 자동으로
  넣는 정보는 앱 버전·플랫폼뿐이다(계정·기록·기기 식별자 없음, 보내기 전
  사용자가 고칠 수 있음). 진입점은 웹/데스크톱 설정 정보 카테고리와
  Android 앱 홈·오버레이 프로필의 "메일로 문의하기"다. 데스크톱은
  `windowLogic.ts`가 mailto를 개발자 문의 주소 하나로만 허용한다.

## 공지·점검·강제 업데이트

- 서버 `GET /app-config`가 공지, `minVersionCode`/`latestVersionCode`,
  `maintenance`(env `MAINTENANCE_MODE=1`)를 내려준다. 기준과 절차는
  `OPERATIONS_D.md` 2장.
- Android는 시작 시 `/app-config`를 읽어(`Auth.appConfig()`) 판정
  순수 함수 `UpdatePolicy.decideUpdate`로 강제(닫을 수 없는 업데이트
  안내)/권장/점검·공지 다이얼로그를 표시한다. 버전을 못 읽은 기기는
  강제하지 않는다. 2026-12-22 이전에는 이 호출이 없어 최소 버전 강제가
  실제로 동작하지 않았다.
- 웹은 항상 최신이라 강제 대상이 아니고, 공지·점검 배너만 보여준다.
  공지 닫음은 공지 id 단위로 저장해 새로고침해도 다시 뜨지 않으며
  (`app/src/application/appConfig.ts`), 점검 모드 공지는 다음 실행에
  다시 보인다. 로컬 기록은 점검 중에도 막지 않는다.
- 채널 분리: Android 직접배포는 `version.json` 인앱 업데이트, Play
  설치본은 스토어 안내, 데스크톱은 `desktop-version.json`+서명 asar.

## 배포

- 웹+APK: `./release.sh "안내 문구"` → `python3 deploy-pages.py`
  (version.json/APK 해시 검증 포함, 버전 후퇴 방지)
- 서버: `node server/deploy.mjs` (기존 secret은 keep_bindings로 유지,
  `worker.js`가 import하는 `lib/*.js`를 다중 모듈로 함께 올리고
  상대 import 누락 시 배포 전에 중단)
- 버전 단일 원본은 루트 `release.json`이다. 버전을 올릴 때는
  release.json만 고치고 `node scripts/version.mjs sync`를 실행하면
  AndroidManifest/build.gradle, package.json들(+package-lock 루트 버전),
  README, version.json, desktop-version.json, _worker.js DOWNLOADS까지
  함께 맞춘다. 뒤이어 `node scripts/version.mjs check`로 확인한다.
- 배포 스크립트는 배포 ID를 `releases/deployments.jsonl`에 기록한다.
  롤백 절차는 `releases/README.md`, 배포 후 확인은
  `node scripts/verify-live.mjs`.
- 모니터링·운영 점검: `node scripts/health-check.mjs`,
  `node scripts/usage-alert.mjs`(사용량 주의/위험 시 웹훅·메일 알림,
  환경변수는 스크립트 머리말 참고),
  `node scripts/data-rights-check.mjs`(내보내기·삭제·복구 경로 정적 점검),
  `node scripts/backup-offsite.mjs --check`(백업 최신성).
  월간 루틴은 `OPERATIONS_D.md` 3장.
- 배포하면 같은 작업 안에서 GitHub에 업로드한다(`AGENTS.md`).
  이 문서 갱신 자체는 배포가 아니다.

## 알려진 부채 (우선순위순, 줄 수는 2026-12-22 로컬 기준)

1. `android/.../OverlayService.kt` 약 8,600줄, `MainActivity.kt` 약 3,400줄 — 오버레이 창, 제스처,
   그룹 동기화, 채팅 입력, 설정 패널이 한 파일. 자립 뷰·스타일 헬퍼는
   `OverlayViews.kt`/`OverlayPanelViews.kt`/`MainActivityUi.kt`로,
   순수 판정은 `UpdatePolicy.kt`/`ContactLogic.kt` 등으로 분리했다.
   남은 분리 후보: GroupSync, ChatInput, SettingsPanel, ActorTouch.
   실기기 검증 없이 대규모 분리는 위험하므로 기능 단위로 하나씩, 빌드 확인하며 진행.
2. `app/src/ui/Stage.tsx` 약 2,900줄 — 무대 렌더링+물리+반응 큐.
   헬퍼·모델·규칙은 `stageHelpers.ts`/`stageModel.ts`/`stageRules.ts`/
   `collision.ts`로 일부 분리됐다. 남은 후보: useStagePhysics, residentReactions, miniPanel.
3. `desktop/src/renderer/App.tsx` 약 3,100줄, `SettingsPanel.tsx` 약 1,500줄 —
   웹과 도메인 로직 중복. 두 구현은 이미 다르게 자라 파일 병합은 동작 변경이 된다. 같아야 하는
   규격 상수(그룹 정원, 페이스메이커, 첨부 상한 등)는
   `desktop/src/shared/crossPlatformContract.test.ts`가 양쪽을 대조해
   어긋남을 막는다. 장기적으로 `app/src/domain` 공유 패키지화가 정답이나
   빌드 구조 변경이 필요해 보류.
4. `server/worker.js` 약 3,800줄 — 한도·암호·검증 등은 `server/lib/`로
   분리됐지만 라우트 본체는 여전히 한 파일이다. 섹션 주석으로 구분 유지.
   라우트 단위 분리는 deploy.mjs의 다중 모듈 업로드 목록과 함께 바꿔야 한다.
5. 데스크톱 자동 업데이트: 전체 ZIP(약 125MB) 대신 앱 코드만 든
   `app.asar`(약 0.8MB)만 교체한다. 매니페스트
   `desktop-version.json`+`UnM-app.asar`를 Pages에 올리고
   (`desktop/scripts/make-desktop-update.mjs`가 Ed25519 서명),
   앱이 허용목록 호스트·서명·SHA-256을 검증해 staging한 뒤 재시작 때
   교체한다(`desktop/src/main/updater.ts`, `updatePolicy.ts`).
   Electron 런타임이 바뀌거나 설치 폴더에 쓸 수 없으면(portable·
   Program Files) 다운로드 페이지 ZIP으로 안내한다. 서명 개인키는
   레포 밖(`~/.config/unm/update-signing-key.pem`)에 보관하며 잃으면
   전체 ZIP 재배포로 새 공개키를 심어야 한다. Windows 실기기 검증 대기.
6. 푸시 인프라 없음(Web Push/FCM 미도입). 종료 상태 알림 공백과
   FCM 도입 설계·결정 지점은 `OPERATIONS_D.md` 1장.

## 테스트

- 웹: `app`에서 `npm test` (vitest), 커버리지는 `npm run test:coverage`.
  공유 메타·접근성 CSS 회귀는 `app/src/ui/shareMeta.test.ts`,
  문의·초대·공지 판정은 `contact.test.ts`/`inviteShare.test.ts`/
  `appConfig.test.ts`가 고정한다.
- 데스크톱: `desktop`에서 `npm test`, 커버리지는 `npm run test:coverage`.
  접근성 CSS 회귀는 `desktop/src/shared/accessibilityCss.test.ts`.
- 스크립트: 루트에서 `node --test scripts/*.test.mjs`
  (버전 동기화, 데이터 권리 점검 등).
- e2e 스모크: 웹 빌드 후 루트에서 `node e2e/smoke.mjs`
  (다운로드/온보딩/기록 채팅 산출물 확인, 브라우저 의존성 없음)
- CI: `.github/workflows/ci.yml`·`audit.yml` 파일이 로컬에 있다
  (버전 검사·타입·테스트·커버리지·빌드·스모크 / 주간 npm audit).
  GitHub 반영·실행 여부는 이 문서로 보장하지 않으며, 로컬 테스트가 본선이다.
- 서버: `server`에서 `node --test worker.test.mjs`
- Android: `android/build-manual.sh`·`build-aab.sh`가 패키징 전에
  `android/run-unit-tests.sh`로 `android/app/src/test/`의 순수 로직
  단위 테스트(main 실행 방식)를 전부 실행하고, 실패하면 빌드가 멈춘다.
  Gradle `assembleDebug/Release`도 같은 스크립트를 먼저 실행한다.
  실기기 확인은 별도.

## 알림·접근성·초대·공유 메타 (전 플랫폼 공통 기준)

- 친구와 만나는 길은 그룹코드 하나뿐이다. 카드로 캐릭터를 보내는
  기능은 제거됐고, 옛 카드 링크는 그룹코드 안내로 대체된다.
  그룹이 없으면 로그인 → 그룹 만들기/코드 입력 → 그룹코드 보내기
  3단계 안내를 보여준다.
- 초대 문구(웹 `app/src/ui/inviteShare.ts`, 데스크톱/Android 동일 문구)는
  그룹명·그룹코드에 다운로드 주소(Android·Windows·Mac·웹)와
  "로그인한 뒤 그룹코드로 가입하기" 단계를 함께 넣는다. 웹 공유
  폴백은 코드만이 아니라 초대 문구 전체를 복사한다. 그룹코드 자동 입력
  딥링크는 없다(App Link 지문 미적용, `OPERATIONS_D.md` 5장).
- 앱 밖 알림은 채팅·파일·말랑공·커지기를 알리되 본문·파일명은
  넣지 않고, 조용히 모드에서는 알리지 않는다. 푸시 인프라
  (Web Push/FCM)가 없어 웹 탭·데스크톱 앱·Android 오버레이가
  완전히 종료된 상태에서는 오지 않는다. 수신은 적응형 폴링
  (웹 활성 15초→조용하면 60초, 숨김 탭은 앱 밖 알림 켠 경우만 60초;
  `app/src/application/polling.ts`)이고, Android는 화면 꺼짐에도
  60초 간격으로 확인한다(Doze에서는 더 늦어질 수 있음).
  첫 이벤트 폴링은 `GET /events?since=latest`로 커서만 맞춰
  과거 이벤트를 재생·알림하지 않는다.
- 접근성: 테마 시스템/라이트/다크(기본 밝게), 글자 크기 보통/크게/아주 크게
  (1/1.125/1.25), 움직임 줄이기(기기 설정 연동)를 전 플랫폼 설정에서 제공한다.
  웹·데스크톱 CSS는 font-size에 px를 박지 않고 rem을 써서 기기·브라우저
  글자 크기 설정을 따르고, 앱 안 글자 크기 설정은 그 위에 곱해진다.
  스위치·색상 견본·슬라이더·체크박스 라벨·선택 상자 등 작은 컨트롤은
  44px 히트 영역을 갖는다(`shareMeta.test.ts`/`accessibilityCss.test.ts`로 고정).
  Android는 `AccessibilityLogic.kt`가 같은 배율·움직임 규칙을 판정한다.
- 공유 미리보기: 웹 `app/index.html`과 다운로드 페이지
  `app/public/download.html`은 OG/Twitter 태그에 절대 URL PNG
  (`https://morakmorak.pages.dev/og-image.png`, 1024×500)를 쓴다
  (카카오톡 등 크롤러가 상대 경로·SVG를 못 읽는 경우 대비).
  PWA manifest(`app/public/manifest.webmanifest`)는 any 아이콘과 별도로
  maskable 192/512 아이콘을 선언하고, 서비스워커 셸 캐시에 포함한다.
