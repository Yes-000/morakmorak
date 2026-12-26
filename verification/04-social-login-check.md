# 카카오/Google 로그인 점검 (확인 가능한 범위 + 사용자 확인 항목)

> **현행화 (2026-12-22): 카카오/Google 콘솔 표시명 UnM 변경과 실제
> 로그인 확인이 완료됐다.** 아래 §3의 "표시명 옛 이름" 항목은 해소됐다.
> Google 게시 상태와 카카오 Client Secret ON/OFF는 확정 기록이 없어
> `server/OPS.md` §1·§7 확인 사항으로 남아 있다. 본문은 2026-12-20
> 점검 당시 기록이다.

점검일: 2026-12-20. 실제 계정 로그인은 하지 않았다(사용자 항목 §4).
로그인 시작 주소(`/auth/oauth/*/start`)도 호출하지 않았다 — 호출하면
서버에 OAuth state 행이 생기므로, 설정 확인은 아래 무해한 엔드포인트와
코드 대조로만 했다.

## 1. 라이브 엔드포인트 확인 결과

| 확인 | 결과 |
|---|---|
| `GET https://morakmorak-api.minminy1346.workers.dev/health` | `{"ok":true}` |
| `GET .../auth/providers` | `{"email":true,"kakao":true,"google":true}` — 카카오 REST 키, 구글 클라이언트 ID/시크릿이 서버에 등록돼 있음 |
| `GET .../app-config` | `latestVersionCode: 49`, 공지 없음 |
| `GET https://morakmorak.pages.dev/version.json` | 0.14.20 / code 49, APK 주소·해시 포함 |

즉 "준비 중" 상태가 아니라 두 소셜 로그인 모두 서버 설정이 들어간
상태다. 남은 변수는 콘솔 쪽 설정(표시명, 게시 상태, Client Secret)과
실제 로그인 왕복뿐이다.

## 2. 코드 대조 (server/worker.js)

- 카카오: scope `profile_nickname`만(닉네임만, 이메일 미수신).
  `KAKAO_CLIENT_SECRET`이 서버에 있으면 토큰 교환에 포함, 없으면
  시크릿 없이 교환 — 콘솔에서 Client Secret을 켜기 전에 서버 등록이
  먼저여야 하는 순서 규칙은 `server/OPS.md` §1 그대로다.
- 구글: scope `openid profile`만(이메일 scope 없음), PKCE(S256) 적용.
  카카오는 PKCE 미적용(카카오 인가 서버가 요구하지 않음).
- 공통: state는 해시로 저장, 10분 만료, 콜백에서 1회 사용 후 삭제.
  로그인 완료 후 교환 코드(exchange code) 2분 만료·1회용으로 세션 발급.
  실패 시 JSON 화면이 아니라 앱으로 `login_error=<단계>`를 붙여 복귀,
  원인은 서버 로그에만 남고 키·토큰 값은 로그에 넣지 않음.
- 복귀 주소 허용목록(3개만): 웹 `https://morakmorak.pages.dev/auth-callback`,
  Android 딥링크 `morakmorak://auth`, 로컬 개발 `http://localhost:5173/auth-callback`.
  목록 밖 주소는 `bad_redirect`로 거부.
- 콘솔에 등록돼 있어야 하는 콜백 주소(정확히 이 값):
  - 카카오: `https://morakmorak-api.minminy1346.workers.dev/auth/oauth/kakao/callback`
  - 구글: `https://morakmorak-api.minminy1346.workers.dev/auth/oauth/google/callback`
- Android 딥링크는 매니페스트에 `morakmorak://auth`로 선언돼 있음
  (스킴은 옛 이름이지만 내부 식별자라 바꾸면 기존 설치본 복귀가 깨진다.
  표시명 변경 대상이 아님 — `05-console-rename-unm.md` 참고).

## 3. 문서 간 불일치 — 콘솔에서 직접 확인 필요

- **구글 게시 상태**: `server/OPS.md` §7은 "OAuth 동의 화면이 아직
  테스트 상태라 테스트 사용자만 로그인 가능"이라고 적혀 있다. 이후
  프로덕션으로 게시했다는 기록도 있어 어느 쪽이 현재인지 코드로는
  알 수 없다. §4 확인 때 본인 계정이 아닌 다른 구글 계정으로 로그인해
  보면 바로 판별된다(테스트 상태면 "액세스 차단됨" 화면이 뜬다).
- **카카오 Client Secret 사용 여부**: 서버 코드는 양쪽 다 지원하므로
  코드만으로는 켜졌는지 알 수 없다. 콘솔에서 상태만 확인하면 된다.
  켜져 있지 않다면 `server/OPS.md` §1 순서(서버 등록 먼저, 콘솔 켜기
  나중)로 진행할 것. 순서를 바꾸면 KOE010으로 로그인이 막힌다.
- **콘솔 표시명** (2026-12-20 당시): 양쪽 다 "모락모락"으로 등록돼
  있었다. → **2026-12-22 UnM 변경·실제 로그인 확인 완료** (`05`).

## 4. 사용자 실제 로그인 확인 항목 (플랫폼 × 제공자)

각 칸에서 확인할 것: ① 로그인 화면 앱 이름(현재는 옛 이름이 정상,
변경 후 UnM) ② 동의 항목이 닉네임/프로필뿐인지(이메일 요구 없음)
③ 완료 후 원래 앱으로 자동 복귀 ④ 닉네임이 이름표에 반영
⑤ 로그아웃 후 재로그인 시 같은 계정으로 들어가는지(그룹 유지).

| | 카카오 | 구글 |
|---|---|---|
| 웹 (morakmorak.pages.dev) | □ | □ (다른 계정으로도 1회 — 게시 상태 판별) |
| Android 앱 | □ (카카오톡 앱 연동/브라우저 중 어느 쪽으로 뜨는지 기록) | □ |
| Windows 앱 | □ | □ |

실패하면 화면에 뜬 문구와 `login_error=` 값을 그대로 기록할 것.
단계값 의미: `provider_not_configured`(서버 키 없음 — 현재 아님),
`bad_state`(10분 초과/중복 콜백), `token_exchange`(콘솔 설정·시크릿 문제),
`profile_fetch`(프로필 조회 실패).

## 5. 판정

- 서버·엔드포인트·코드 경로는 정상 범위. 출시 전 남은 것은
  §3 콘솔 상태 2건 확인 + §4 왕복 6칸 + 표시명 변경뿐이다.
