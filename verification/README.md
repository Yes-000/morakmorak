# UnM 검증·준비 문서 모음 (2026-12-22 최신화)

기준 버전: **v0.14.30 (versionCode 58)** — 버전 단일 원본은 루트
`release.json`이며, `node scripts/version.mjs check`로 표기 일치를,
`node scripts/verify-live.mjs`로 라이브 일치를 확인한다.

이 폴더는 "코드로 확인할 수 있는 것"과 "사용자가 실기기·콘솔에서 직접 해야
하는 것"을 분리해 둔 실행 문서다. 문서 작성 시점에는 배포·등록을
하지 않았으나, **2026-12-22 현재 v0.14.30 Play 비공개 테스트 심사
제출(대한민국만)과 카카오/Google 콘솔명 UnM 변경·실제 로그인 확인이
완료됐다.** 현재 상태 원본은 `../STORE_PREP.md`다.

| 파일 | 내용 | 실행 주체 |
|---|---|---|
| `01-device-checklist.md` | Android/Windows 실기기 확인 체크리스트 (항목별 확인 방법·합격 기준·기록표) | 사용자 (실기기) |
| `02-battery-24h.md` | 배터리 24시간 측정 절차·합격 기준 | 사용자 (폰) |
| `battery-log.csv` | 배터리 측정 기록 양식 | 사용자 기입 |
| `battery-snapshot.sh` | adb로 배터리 상태 스냅샷을 남기는 계측 스크립트 (읽기 전용) | PC+폰 연결 시 |
| `03-usability-test-5.md` | 5명 사용성 테스트 시나리오·관찰 항목·성공 기준·기록표 | 사용자 (진행) |
| `04-social-login-check.md` | 카카오/Google 로그인 서버·엔드포인트 점검 결과 (2026-12-20 기록) | 점검 완료 / 콘솔명·실제 로그인 확인 완료(2026-12-22) |
| `05-console-rename-unm.md` | 카카오(앱 ID 1701468)·Google(프로젝트 morakmorak-518204) 콘솔 표시명 UnM 변경 절차·합격 기준 | **완료(2026-12-22)** / 게시 상태·Client Secret 확정값은 OPS 확인 사항 |
| `06-store-prep-final-check.md` | STORE_PREP.md 기준 스토어 준비 마무리 점검 (2026-12-20 이력) | 이력 문서 / 현재 상태는 STORE_PREP.md |
| `07-key-backup-guide.md` | 키 이중 보관 안내 (PEPPER·서명 키·시크릿) | 사용자 실행 |
| `08-targetsdk36-device-checklist.md` | targetSdk 36 스토어 빌드(AAB) 실기기 검증: edge-to-edge·FGS·스토어 업데이트 분기 (기준 0.14.22/51, 2026-12-20 추가) | 사용자 (실기기) |
| `09-device-checklist-integrated.md` | **실기기 통합본**: Android targetSdk 36(오버레이/알림/키보드/패널/테마/그룹코드/기록채팅, 가장자리 밀착/자유이동/이름표/눈·공/오프라인/속도)·Windows·Mac·배터리 24h·FGS 영상·5명 사용성 (기준 0.14.30/58, 2026-12-22) | 사용자 (실기기) |

## 사용자가 직접 해야 하는 일 (전부 모으면)

1. 실기기 통합 체크리스트 실행 (`09`) — Android targetSdk 36 + Windows + Mac, 각 30~60분. 세부 절차는 `01`/`08`.
2. 배터리 24시간 측정 2일 (`02`, `09` §4) — 켠 날 / 끈 날 비교.
3. FGS 시연 영상 확인·일부 공개 업로드 (`store/demo-video-script.md`, `09` §5).
4. 사용성 테스트 5명 모집·진행 (`03`, `09` §6) — 1인 25분.
5. ~~콘솔 표시명 변경 + 실제 로그인~~ 완료(2026-12-22). 남은 확인:
   Google 게시 상태·카카오 Client Secret ON/OFF (`../server/OPS.md` §1·§7).
6. 키 이중 보관 실행 (`07`) — 비밀번호 관리자 + 암호화 USB, 15분.
7. Play 비공개 테스트 심사 승인 후 테스터 모집·14일 기록
   (`../store/release/제출-체크리스트.md`, `../store/feedback-plan.md` §4).

## 이미 확인된 것 (2026-12-20, 코드·라이브 점검)

- 서버 `/health` 정상, `/auth/providers` = 이메일·카카오·구글 모두 활성.
- (2026-12-20 당시) 라이브 `version.json` 0.14.20/code 49 일치 확인. 현재 기준은 위 v0.14.30.
- 스토어 자산 규격: 아이콘 512×512, 피처 그래픽 1024×500,
  스크린샷 8장 1080×1920 — 2026-12-22 라이브 v0.14.30 화면으로 교체,
  오버레이 장면만 실기기 캡처 권장 (`../store/screenshot-checklist.md`).
- 버전 불일치 블로커(STORE_PREP B6)는 해소됨. 현재 블로커·상태는
  `../STORE_PREP.md` §0·§6 참조.
