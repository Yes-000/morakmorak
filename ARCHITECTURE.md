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
  눈 토글(기본 숨김=눈 감음)을 뜬 경우에만 보인다. 눈이 감겨 있으면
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
- 버전은 AndroidManifest와 build.gradle 두 곳을 함께 올린다.

## 알려진 부채 (우선순위순)

1. `android/.../OverlayService.kt` 약 9,000줄, `MainActivity.kt` 약 3,800줄 — 오버레이 창, 제스처,
   그룹 동기화, 채팅 입력, 설정 패널이 한 파일. 분리 후보:
   GroupSync, ChatInput, SettingsPanel, ActorTouch. 실기기 검증 없이
   대규모 분리는 위험하므로 기능 단위로 하나씩, 빌드 확인하며 진행.
2. `app/src/ui/Stage.tsx` 약 3,100줄 — 무대 렌더링+물리+반응 큐.
   분리 후보: useStagePhysics, residentReactions, miniPanel.
3. `desktop/src/renderer/App.tsx` 약 2,900줄 — 웹과 도메인 로직 중복.
   장기적으로 `app/src/domain` 공유 패키지화가 정답이나 빌드 구조 변경이
   필요해 보류.
4. `server/worker.js` 약 3,100줄 단일 파일 — Workers 단일 모듈 배포
   편의와 맞바꾼 구조. 라우트 단위 섹션 주석으로 구분 유지.
   분리 시 deploy.mjs의 번들 방식부터 바꿔야 한다.
5. 데스크톱은 자동 업데이트가 없다(다운로드 페이지 ZIP 재설치).
   Android 인앱 업데이트와 패리티 차이로 명시.

## 테스트

- 웹: `app`에서 `npm test` (vitest)
- 데스크톱: `desktop`에서 `npm test`
- 서버: `server`에서 `node --test worker.test.mjs`
- Android: `android/build-manual.sh` 빌드 + 실기기 확인(순수 로직 단위 테스트는 `android/app/src/test/`에 있으나 수동 빌드 경로에서는 실행되지 않음)
