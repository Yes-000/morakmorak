# UnM(유엔엠) 아키텍처

최종 갱신: 2026-12-20 (v0.14.17 기준, 감사: AUDIT_2026-12-20.md)

## 구성

| 영역 | 경로 | 역할 |
|---|---|---|
| 웹앱 | `app/` (React+Vite+TS) | 모바일 웹/PWA, 다운로드 페이지, APK·version.json 배포 원본(`app/public/`) |
| 서버 | `server/` (Cloudflare Workers + D1) | 계정/소셜 로그인, 그룹, 이벤트, 첨부, 어드민/분석. 의존성 0 |
| Android | `android/` (Kotlin) | SYSTEM_ALERT_WINDOW 오버레이 앱. 인앱 업데이트 |
| 데스크톱 | `desktop/` (Electron) | 투명 오버레이. Windows 실기기 검증 대기 |

## 경계 규칙

- **도메인 순수 로직**은 UI와 분리한다. 웹은 `app/src/domain/`
  (model.ts: 카운터/페이스메이커/기록), Android는 `QuitDomain.kt`,
  `GroupLogic.kt`, `NowPackage.kt` 같은 순수 파일에 둔다. 순수 로직은
  테스트 파일이 짝으로 있어야 한다.
- **서버가 진실의 원천**인 것: 계정, 그룹 멤버십/표시 여부, 닉네임,
  활동 공유, 이벤트. 클라이언트는 캐시만 들고 서버 응답으로 맞춘다.
- **로컬 전용**인 것: 내 캐릭터 위치/고정, 개수 기록(공유 동의 전),
  채팅 기록(최근 3일). 서버로 보내지 않는다.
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
  그룹이 없거나 표시를 끄면 주민 복귀.
- **코드 체계**: 그룹코드 하나만. 초대코드/친구 코드를 따로 만들지 않는다.
- **자체 도트 캐릭터**: 개인 사용(내 복사본 저장·적용)은 심사 없이 제한 없이 쓴다(비로그인은 기기 로컬 저장).
  공유판 등록만 심사 대기 → 통과 전 비노출이며, 즐겨찾기·공유 캐릭터 수정본은 내 복사본으로 저장해 원본에
  영향을 주지 않는다. 형식·심사 정책은 `server/CHARACTER_MODERATION.md`, 웹 구현은 캐릭터 탭
  (공유판/내 캐릭터/만들기: `app/src/ui/CharacterStudio.tsx`, `app/src/ui/DotEditor.tsx`,
  도메인 `app/src/domain/customCharacter.ts`). 적용된 캐릭터는 무대·홈·프로필·설정·스냅샷·페이스메이커
  (채도만 낮춤, 투명도는 사용자 설정 유지)에 같은 그림으로 그린다.

## 배포

- 웹+APK: `./release.sh "안내 문구"` → `python3 deploy-pages.py`
  (version.json/APK 해시 검증 포함, 버전 후퇴 방지)
- 서버: `node server/deploy.mjs` (기존 secret은 keep_bindings로 유지)
- 버전 단일 원본은 루트 `release.json`이다. 버전을 올릴 때는
  release.json과 AndroidManifest/build.gradle을 맞추고
  `node scripts/version.mjs sync`로 나머지 표기(package.json들,
  README, version.json, desktop-version.json, _worker.js DOWNLOADS)를
  맞춘 뒤 `node scripts/version.mjs check`로 확인한다.
- 배포 스크립트는 배포 ID를 `releases/deployments.jsonl`에 기록한다.
  롤백 절차는 `releases/README.md`, 배포 후 확인은
  `node scripts/verify-live.mjs`.
- 모니터링: `node scripts/health-check.mjs`,
  `node scripts/usage-alert.mjs`(사용량 주의/위험 시 웹훅·메일 알림,
  환경변수는 스크립트 머리말 참고).

## 알려진 부채 (우선순위순)

1. `android/.../OverlayService.kt` 약 8,500줄, `MainActivity.kt` 약 3,400줄 — 오버레이 창, 제스처,
   그룹 동기화, 채팅 입력, 설정 패널이 한 파일. 자립 뷰·스타일 헬퍼는
   `OverlayViews.kt`/`MainActivityUi.kt`로 분리했다(2026-12-20, 동작 변경 없음).
   남은 분리 후보: GroupSync, ChatInput, SettingsPanel, ActorTouch.
   실기기 검증 없이 대규모 분리는 위험하므로 기능 단위로 하나씩, 빌드 확인하며 진행.
2. `app/src/ui/Stage.tsx` 약 3,100줄 — 무대 렌더링+물리+반응 큐.
   분리 후보: useStagePhysics, residentReactions, miniPanel.
3. `desktop/src/renderer/App.tsx` 약 2,900줄 — 웹과 도메인 로직 중복.
   두 구현은 이미 다르게 자라 파일 병합은 동작 변경이 된다. 같아야 하는
   규격 상수(그룹 정원, 페이스메이커, 첨부 상한 등)는
   `desktop/src/shared/crossPlatformContract.test.ts`가 양쪽을 대조해
   어긋남을 막는다. 장기적으로 `app/src/domain` 공유 패키지화가 정답이나
   빌드 구조 변경이 필요해 보류.
4. `server/worker.js` 약 3,100줄 단일 파일 — Workers 단일 모듈 배포
   편의와 맞바꾼 구조. 라우트 단위 섹션 주석으로 구분 유지.
   분리 시 deploy.mjs의 번들 방식부터 바꿔야 한다.
5. 데스크톱 자동 업데이트: 전체 ZIP(138MB) 대신 앱 코드만 든
   `app.asar`(약 715KB, react 중복 제거 후)만 교체한다. 매니페스트
   `desktop-version.json`+`UnM-app.asar`를 Pages에 올리고
   (`desktop/scripts/make-desktop-update.mjs`가 Ed25519 서명),
   앱이 허용목록 호스트·서명·SHA-256을 검증해 staging한 뒤 재시작 때
   교체한다(`desktop/src/main/updater.ts`, `updatePolicy.ts`).
   Electron 런타임이 바뀌거나 설치 폴더에 쓸 수 없으면(portable·
   Program Files) 다운로드 페이지 ZIP으로 안내한다. 서명 개인키는
   레포 밖(`~/.config/unm/update-signing-key.pem`)에 보관하며 잃으면
   전체 ZIP 재배포로 새 공개키를 심어야 한다. Windows 실기기 검증 대기.

## 테스트

- 웹: `app`에서 `npm test` (vitest), 커버리지는 `npm run test:coverage`
- 데스크톱: `desktop`에서 `npm test`, 커버리지는 `npm run test:coverage`
- e2e 스모크: 웹 빌드 후 루트에서 `node e2e/smoke.mjs`
  (다운로드/온보딩/기록 채팅 산출물 확인, 브라우저 의존성 없음)
- CI: `.github/workflows/ci.yml` (버전 검사·타입·테스트·커버리지·빌드·스모크)
- 서버: `server`에서 `node --test worker.test.mjs`
- Android: `android/build-manual.sh`·`build-aab.sh`가 패키징 전에
  `android/run-unit-tests.sh`로 `android/app/src/test/`의 순수 로직
  단위 테스트(main 실행 방식)를 전부 실행하고, 실패하면 빌드가 멈춘다.
  Gradle `assembleDebug/Release`도 같은 스크립트를 먼저 실행한다.
  실기기 확인은 별도.

## 알림·접근성·초대 (전 플랫폼 공통 기준)

- 친구와 만나는 길은 그룹코드 하나뿐이다. 카드로 캐릭터를 보내는
  기능은 제거됐고, 옛 카드 링크는 그룹코드 안내로 대체된다.
  그룹이 없으면 로그인 → 그룹 만들기/코드 입력 → 그룹코드 보내기
  3단계 안내를 보여준다.
- 앱 밖 알림은 채팅·파일·말랑공·커지기를 알리되 본문·파일명은
  넣지 않고, 조용히 모드에서는 알리지 않는다. 푸시 인프라
  (Web Push/FCM)가 없어 웹 탭·데스크톱 앱·Android 오버레이가
  완전히 종료된 상태에서는 오지 않는다. Android는 화면 꺼짐에도
  60초 간격으로 확인한다(Doze에서는 더 늦어질 수 있음).
- 접근성: 테마 시스템/라이트/다크, 글자 크기 보통/크게/아주 크게,
  움직임 줄이기(기기 설정 연동)를 전 플랫폼 설정에서 제공한다.
  첫 이벤트 폴링은 `GET /events?since=latest`로 커서만 맞춰
  과거 이벤트를 재생·알림하지 않는다.
