# UnM (유엔엠)

친구·회사 동료·연인·가족 캐릭터가 화면 가장자리에서 채팅하고 응원하는 캐릭터 메신저.
혼자가 아니라, 옆자리에서 함께해요. 감연 캠페인은 설정에서 켜는 선택 기능이에요.

- 웹/다운로드: https://morakmorak.pages.dev/download (Android APK·Windows·Mac·웹). iPhone 앱은 아직 없어요.
- Google Play: 비공개 테스트 심사 제출 상태(대한민국만 개방, 승인·출시 아님)
- 현재 버전: v0.14.36 (versionCode 64, release.json 기준)
- 구성: `app/`(웹/PWA) · `android/`(오버레이 앱) · `desktop/`(Electron) · `server/`(Cloudflare Workers + D1)
- 옛 이름 모락모락은 내부 식별자·도메인·패키지에만 남아 있어요.

## 지금 동작하는 것

- 서버·로그인: 이메일/카카오/구글 로그인, 그룹코드로 그룹 만들기/참여(정원 5명, 화면 표시 최대 2개 그룹)
- 채팅: 말풍선, 사진/영상 인라인 첨부, 파일 첨부, 기록 탭 채팅, 말랑공 던지기·커지기·고정 제스처
- 캐릭터: 기본 16종×10색, 자체 도트 에디터(개인 사용 제한 없음), 공유판 랭킹·좋아요·즐겨찾기(공개 등록만 심사)
- 활동 2단계: 상위 활동("○○ 하는 중")은 호버/탭할 때만, 세부 활동은 눈 토글 기본 켜짐(감으면 숨김). 상위 공유 기본 OFF
- 감연 캠페인(설정 온/오프, 기본 OFF): +1/-1 카운터, "요즘의 나" 페이스메이커, 간격 발자국, 기록 탭. 개수 기본 비공개

## 문서

| 문서 | 용도 |
|---|---|
| [ALADDINX_PROMPTS.md](ALADDINX_PROMPTS.md) | 매경 AladdinX AI 창업경진대회 제출 실행본 (일정 고정표 정본: 2027-01-04 크레딧 700X=계획 500X+예비 200X / 01-07 기능 동결 / 01-08 게시 URL / 01-17 제출 마감) |
| [QUIT_PLAN.md](QUIT_PLAN.md) | 감연 캠페인 기획 (요즘의 나 페이스메이커) |
| [DEMO_SCRIPT.md](DEMO_SCRIPT.md) | 대회 30초 데모 대본·제출 설명문 |
| [QA_CHECKLIST.md](QA_CHECKLIST.md) | 제출 QA 게이트 |
| [DESIGN_SPEC.md](DESIGN_SPEC.md) | 현행 디자인 명세 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 구조 경계·배포 |
| [SIDEY_IA.md](SIDEY_IA.md) | 설정 정보 구조 |
| [STORE_PREP.md](STORE_PREP.md) | 스토어 등록 준비 |
| [server/OPS.md](server/OPS.md) | 운영 절차: 백업·offsite 복사·키·알림·남은 사용자 액션(12번) |
| [OPERATIONS_D.md](OPERATIONS_D.md) | 푸시 설계·강제 업데이트 기준·데이터 권리 루틴·장애/롤백 리허설·담합 방지·수익/한국 범위 |

폐기 배너가 붙은 문서(MASTER_PLAN 등 한 칸/흔들려/봉인 기획)는 기획 이력으로만 보존하며 제작 기준으로 쓰지 않는다.

## 작업 규칙

- **배포 시 GitHub 업로드 필수**: 배포가 끝나면 같은 작업 안에서 최신 소스·문서를
  이 레포(`Yes-000/morakmorak`)에 반드시 업로드한다. 자세한 규칙은 [AGENTS.md](AGENTS.md) 참고.
- **버전 단일 원본**: `release.json`만 고치고 `node scripts/version.mjs sync`
  → `node scripts/version.mjs check`. 배포 기록·롤백은 `releases/README.md`.
