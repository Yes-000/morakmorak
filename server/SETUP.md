# UnM(유엔엠) 계정 서버 설정 안내

앱 표시명은 UnM(유엔엠)으로 변경했다. 아래 서버·API 주소·도메인은 이미
등록·배포된 식별자라 그대로 유지한다.

서버: Cloudflare Workers `morakmorak-api` + D1 `morakmorak` (전부 무료 티어)
API 주소: https://morakmorak-api.minminy1346.workers.dev
웹앱에서는 같은 도메인 `/api/*` 프록시로 호출한다.

배포: `node server/deploy.mjs`
(PEPPER는 `~/.morakmorak-pepper`에 보관, 레포에 넣지 않음)

## 관리자 계정 지정

1. 앱에서 본인 계정으로 회원가입한다.
2. 설정 > 계정에서 내 사용자 ID를 확인한다.
   (또는 `node server/admin.mjs list`로 최근 가입 계정에서 확인)
3. 계정 존재를 확인한 뒤 등록한다.

```bash
node server/admin.mjs set <내 사용자 ID> --deploy
# 직접 해도 된다: ADMIN_USER_IDS=<내 사용자 ID> node server/deploy.mjs
```

여러 명이면 쉼표로 구분한다. 관리자만 `/admin/*` API와 어드민 화면에
접근할 수 있고, 모든 관리자 행동은 감사 로그에 남는다.

## 카카오 로그인 등록 (사용자 계정으로 직접)

1. https://developers.kakao.com 에서 애플리케이션 추가
   (기존 앱 콘솔 표시명은 2026-12-22에 UnM으로 변경 완료, 실제 로그인
   확인 완료. 새 앱을 만들면 기존 사용자 연결이 끊기므로 기존 앱을 쓴다)
2. 앱 설정 > 플랫폼 > Web 플랫폼 등록: `https://morakmorak.pages.dev`
3. 제품 설정 > 카카오 로그인 활성화
4. Redirect URI 등록 (정확히 이 값):
   `https://morakmorak-api.minminy1346.workers.dev/auth/oauth/kakao/callback`
5. 동의항목: 닉네임만 필수/선택으로 설정. 이메일은 받지 않는다.
6. 앱 키 > REST API 키를 복사해 아래로 배포한다.

```bash
KAKAO_REST_API_KEY=<REST API 키> node server/deploy.mjs
```

Client Secret을 켤 때는 순서가 중요하다. 서버 코드는
`KAKAO_CLIENT_SECRET`이 있으면 토큰 교환에 포함하고 없으면 기존 동작이라,
**값을 서버에 먼저 등록한 뒤 콘솔에서 켜야** 로그인이 안 끊긴다.
반대면 KOE010으로 막힌다. 자세한 절차는 `server/OPS.md` 1번.

```bash
KAKAO_CLIENT_SECRET=<값> node server/deploy.mjs   # 1) 서버 먼저
# 2) 그 다음 카카오 콘솔에서 Client Secret 사용 켜기
```

## 구글 로그인 등록 (사용자 계정으로 직접)

1. https://console.cloud.google.com 에서 프로젝트 생성
2. API 및 서비스 > OAuth 동의 화면: 외부, 앱 이름 UnM(유엔엠)
   (2026-12-22 콘솔 표시명 변경·실제 로그인 확인 완료),
   범위(scope)는 openid와 profile만 (이메일 범위 추가하지 않음).
   게시 상태(테스트/프로덕션) 확정 기록은 없으니 공개 전 확인
   (`server/OPS.md` §7)
3. 사용자 인증 정보 > OAuth 클라이언트 ID 만들기 > 웹 애플리케이션
4. 승인된 리디렉션 URI (정확히 이 값):
   `https://morakmorak-api.minminy1346.workers.dev/auth/oauth/google/callback`
5. 클라이언트 ID/시크릿을 복사해 배포한다.

```bash
GOOGLE_CLIENT_ID=<클라이언트 ID> GOOGLE_CLIENT_SECRET=<시크릿> node server/deploy.mjs
```

키가 없는 동안 소셜 로그인 버튼은 "준비 중"으로 표시되고
이메일 로그인은 정상 동작한다. 키를 넣고 재배포하면 바로 활성화된다
(여러 키를 한 번에 넣으려면 환경변수를 모두 함께 지정).

## 보안 조치 요약

- 비밀번호 PBKDF2-SHA256 100,000회(Workers 상한) + salt + 서버 PEPPER
- 세션 토큰 해시 저장, 30일 만료, 로그아웃/정지 시 폐기
- 로그인 15분 내 10회 실패 시 잠금, IP 속도 제한
- 그룹코드 가입 실패 누적 잠금(사용자+IP 10회/IP 30회, 15분), 하루 시도 20회 상한
- 첨부 파일은 확장자+MIME+매직바이트+꼬리 구조까지 검증(폴리글롯 위장 차단)
- 모든 SQL 파라미터 바인딩, Bearer(앱/데스크톱) 또는 httpOnly 쿠키(웹).
  쿠키 인증은 커스텀 헤더/허용 Origin이 있을 때만 인정해 CSRF를 막는다
- 개수 기록 기본 비공개, 친구별 동의 시에만 조회, 끄면 즉시 차단
- 보안 헤더(HSTS, CSP, X-Frame-Options 등), CORS는 앱 도메인만
- 어드민에서도 개수·채팅 원본 조회 불가, 관리자 행동 감사 로그
- 통계는 동의자만, 5명 미만 집단 숨김

## 남은 위험 (정직하게)

- PBKDF2 100,000회는 OWASP 권장(600,000회)보다 낮다. Workers WebCrypto
  상한 때문이며, PEPPER로 보완한다. 유료 전환 시 반복 횟수를 올릴 수 있다.
- 속도 제한은 isolate 단위 완화책이라 분산 공격을 완전히 막지는 못한다.
- 이메일 인증/비밀번호 재설정 메일은 Brevo로 연동·실발송 확인 완료
  (2026-12-20). 복구 코드도 그대로 유효하다. Brevo 보관 기간 설정
  확인 사항은 OPS.md 5-1.
- 웹 토큰은 httpOnly 쿠키(같은 출처 /api 프록시), 데스크톱 토큰은
  safeStorage 암호화 보관이라 XSS/평문 파일로 원문이 새지 않는다.
  다만 XSS 자체는 로그인된 화면을 조작할 수 있어 CSP 제한은 그대로 둔다.
- 기록 백업은 AES-256-GCM 암호문 저장이다. 서버가 뚫리면 복호화되므로
  종단간 암호화는 아니고, DB 덤프 유출 시 평문 노출을 막는 수준이다.
