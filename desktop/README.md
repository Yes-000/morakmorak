# 모락모락 데스크톱

결정은 미루고, 옆자리는 지킨다. 화면 하단 가장자리에 방석 캐릭터들이 머무는
감연 동행 데스크톱 오버레이 앱입니다. Sidey처럼 친구 캐릭터가 화면 곁에 상주하는
방식을 참고하되, 캐릭터와 규칙은 모락모락 기획(MASTER_PLAN §3~6)을 따릅니다.

![무대](screenshots/stage.png)
![패널 - 오늘](screenshots/panel.png)
![온보딩](screenshots/onboarding.png)
![패널 - 친구·봉인](screenshots/panel-friends.png)
![패널 - 기록·데이터](screenshots/panel-records.png)

## 지금 되는 것

- 투명·프레임 없음·항상 위 창이 화면 오른쪽 아래에 머뭅니다. 작업 표시줄/Alt+Tab에 나타나지 않습니다.
- 클릭은 뒤 앱으로 통과하고, 캐릭터와 패널 위에서만 상호작용합니다.
- **첫 실행 온보딩**: 패널에서 첫 한 칸 제안 → 샘플 캐릭터 호버 리허설 →
  활동 공유 기본 OFF 안내. 전부 건너뛸 수 있고 완료 상태가 저장돼 다시 뜨지 않습니다.
  설정 탭에서 다시 볼 수 있습니다.
- 나 + 친구 캐릭터. 방석 몸통 + 머리 위 김 한 줄. 김은 전원 동일하고 개수·상태와
  무관합니다. 담배 그림은 없습니다. 등록한 친구가 없으면 데모 친구 3명(서연/지호/민준,
  이름표에 "데모" 표시)이 앉고, 초대 코드로 친구를 등록하면 그 친구가 무대에 앉습니다.
- 온라인이면 천천히 걷고(좌우 이동 + 호흡), 쉬는 중이면 끄덕이며 졸고,
  자리 비움이면 멈춰서 Zzz와 함께 잠잡니다. 친구 상태는 1분마다 돌아가는 데모 연출입니다.
- 활동 표시는 캐릭터에 마우스를 올리고 180ms 뒤에만 말풍선으로 뜹니다. 평소에는
  활동 문자열이 DOM에 없습니다. 데모 친구 활동(Chrome 하는 중/문서 작업 중/음악 듣는 중)은
  스크립트 시드이며 실제 감지가 아닙니다. 등록한 실제 친구의 활동은 서버가 없어 표시하지 않습니다.
- 캐릭터 클릭 → 패널(탭 4개):
  - **오늘**: 오늘의 한 칸 선택, 지금 흔들려 3분 타이머(하루 첫 시작에 한 땀 지급,
    결과와 무관하게 회수 없음), +1 기록/미뤘어요/이건 세지 않을래, 짧은 메시지(로컬 전용).
  - **친구·봉인**: 초대 링크 만들기/받은 초대 코드로 친구 등록, 친구별 개수 모드
    3종(비공개 기본/봉인/공개), 봉인 카드 만들기, 받은 카드 열기(다음 날 전 잠금,
    열람 사실은 보낸 사람에게 알려지지 않음을 명시).
  - **기록·데이터**: 최근 7일 요약(미룬 횟수 먼저, 개수는 뒤, 실패 문구 없음,
    기록 없는 날은 0이 아니라 "기록 없음"), 데이터 내보내기/가져오기 코드.
  - **설정**: 내 이름, 내 활동 표시 설정, 가림 단축키 안내, 온보딩 다시 보기.
- **시즌 무늬**: 누적 한 땀 1·3·5·8·11·14땀 지점마다 내 방석 테두리·실 색이 바뀌고
  실 자국이 결정적으로 수놓아집니다. 마감·빈칸·남은 수 표시는 없습니다.
- **가림 단축키**: 전역 단축키 `Ctrl+Alt+M`으로 캐릭터 숨기기/보이기(OS 공식 API만 사용,
  키보드 후킹 없음). 등록이 충돌하면 트레이 메뉴로 숨길 수 있습니다.
- **전체 화면 자동 숨김**: Windows에서 포그라운드 창이 모니터 전체를 덮으면 자동으로
  숨고, 끝나면 돌아옵니다. 단축키로 숨긴 경우는 자동으로 풀리지 않습니다.
  감지에 실패하면 아무 일도 하지 않습니다.
- **다중 모니터 위치 복원**: 패널 헤더를 드래그해 옮긴 위치(오른쪽 아래 앵커)를 저장하고,
  재실행·모니터 구성 변경 시 보이는 작업 영역 안으로 보정합니다.
- 트레이 아이콘: 패널 열기/닫기, 캐릭터 숨기기/보이기, 활동 공유 토글, 앱 이름 표시 토글, 종료.

## 모바일 앱과 공통 규격 (2026-12-17 통일)

서버가 없으므로 문자열 자체가 전달 수단입니다. 아래 표준은 모바일 앱(`../app`)과
파일을 공유하지 않고 형식만 맞춘 것이며, 양쪽 모두 구형식도 읽습니다.

| 구분 | 표준 (양쪽이 만드는 형식) | 함께 읽는 구형식 |
|---|---|---|
| 데이터 내보내기 코드 | `MORAK1.` + base64url(JSON) | `morakmorak:v1:` + base64url(JSON) |
| 초대 링크 | `#invite=` + base64url(JSON) | 필드가 적은 구 페이로드(아래) |
| 봉인 카드 링크 | `#seal=` + base64url(JSON) | 구 모바일 `#card=` + base64url(JSON) |

표준 접두사를 `MORAK1.`로 고른 이유: 짧아서 복사·붙여넣기에서 눈으로 확인하기 쉽고,
버전 숫자(1)가 접두사에 드러나며, 모바일이 주 수신처라 기존 모바일 코드와 이어집니다.
봉인 해시를 `#seal=`로 고른 이유: 개수 모드 이름(봉인)과 같아 전달 규격명으로 명확합니다.

표준 JSON은 양쪽 필드를 함께 싣는 상위집합이라, 어느 쪽이 만들어도 상대가 읽을 수 있고
상대 전용 필드(모바일의 맡긴 말·받은 카드·저녁 접기 등)도 보존되어 되돌아갑니다.

| 뜻 | 데스크톱 필드 | 모바일 필드 |
|---|---|---|
| 한 칸 | `settings.cell` 문자열(`"trigger, action"`) | `cell{trigger, action}` |
| 이름 | `settings.myName` | `profile.name` |
| 방석 색 | `settings.cushionColor` | `profile.cushionColor` |
| 개수 모드 | `settings.countModes`(친구별) | `settings.shareMode`(전역) |
| 한 땀 누적 | `stitches` | `totalStitches` |
| 날짜 기록 | `stitch`, `updatedAt`(ISO) | `stitchGranted`, `updatedAt`(ms) |
| 친구 메시지 | `msg` | `message` |
| 초대 만료 | `exp`(ISO) | `expiresAt`(ms) |
| 봉인 열람 | `openAt`(ISO 시각) | `openAfter`(날짜) |
| 봉인 보낸 사람 | `from` | `fromName` |

### 데이터 내보내기/가져오기 코드

```
MORAK1. + base64url(JSON)
JSON = {
  v: 1, version: 1, exportedAt: ISO 문자열,
  days: { [날짜 YYYY-MM-DD]: { count: number|null, postponed, uncounted,
          stitch, stitchGranted, folded, slot?, date, updatedAt: ISO } },
  stitches, totalStitches,
  cell: {trigger, action}, tomorrowCell, entrustedLine, pendingLine,
  profile: {name, cushionColor}, friends: [...], receivedCards: [...],
  settings: { cell(문자열), myName, cushionColor, shareMode,
              countModes: {[친구id]: 'never'|'sealed'|'open'}, friends: [...] }
}
```

- `count: null`은 "기록 없음"이며 0과 다릅니다. `uncounted`는 세지 않기로 한 횟수로
  개수 집계와 봉인 카드에서 제외됩니다.
- 개수 모드 변환: 모바일 전역 모드(`shareMode`)는 친구별 모드(`countModes`)로 펼쳐지고,
  친구별 모드가 섞여 있으면 전역 모드는 가장 제한적인 쪽(비공개 > 봉인 > 공개)으로
  접습니다. 의도보다 더 공개되지 않게 하기 위해서입니다.
- 충돌 규칙: 날짜별 더 최근 `updatedAt` 우선(동률이면 기존 유지), `stitches`는 큰 값,
  설정(이름·한 칸·개수 모드)은 가져온 값 우선. 친구·친구별 모드·받은 카드는 id 기준
  합집합(가져온 쪽 우선, 카드 열람은 어느 한쪽이라도 열었으면 열림).
  가져온 쪽에 친구별 모드가 없으면 전역 모드를 모든 친구에게 적용합니다.
  온보딩 완료 상태는 가져오기로 바뀌지 않습니다(모바일은 어느 한쪽 완료면 완료로 다릅니다).
- 구 코드 `morakmorak:v1:…`(데스크톱 구형식)와 모바일 구형식
  (`MORAK1.` + 모바일 상태 그대로, `version`·`exportedAt` 없음)도 읽습니다.

### 초대 / 봉인 카드 해시 페이로드

```
초대: #invite=base64url(JSON{v:1, kind:'invite', id, name, cushionColor,
                             message, expiresAt(ms), msg, exp(ISO)})
      exp/expiresAt = 만료 시각(발급 후 72시간)
봉인: #seal=base64url(JSON{v:1, kind:'card', id, fromName, from, cushionColor,
                           date, count, openAfter(날짜), openAt(ISO)})
      date = 기록 날짜 YYYY-MM-DD, count = 기록한 개수(number|null),
      openAt/openAfter = 열 수 있는 시각/날짜
```

- 구형식도 수용합니다: 데스크톱 초대 `{name, msg, exp}`와 봉인 `{from, date, count, openAt}`
  (id·색이 없으면 결정적 id와 기본 방석 색을 채움), 모바일 구 초대/카드
  (`{v, kind, id, name, cushionColor, message, expiresAt}` /
  `{v, kind, id, fromName, cushionColor, date, count, openAfter}`, 해시는 `#card=` 포함).
  모바일 초대의 id는 그대로 써서 양쪽 친구 id가 일치합니다.
- 데스크톱은 도메인이 없어 해시 문자열(`#invite=…`, `#seal=…`)만 만듭니다. 모바일/웹에서는
  자기 주소 뒤에 붙이면 됩니다. 받는 쪽은 전체 URL·해시·페이로드만 붙여넣어도 해석합니다.
- 개수 모드: 비공개는 카드를 만들 수 없고, 봉인은 `openAt`이 다음 날 00:00(로컬),
  공개는 즉시입니다. 잠긴 카드는 개수와 보낸 사람을 화면에 올리지 않습니다.
- 열람 사실은 어디에도 기록·통지하지 않습니다(열람 시각 저장 없음).
- 교차 호환은 `src/shared/cross-compat.test.ts`(모바일 구형식 샘플 문자열 고정)와
  모바일 `src/domain/cross-compat.test.ts`(데스크톱 구형식 샘플 고정)가 지킵니다.

## 내 활동 감지와 개인정보 원칙

- **기본 OFF.** 켜기 전에는 프로세스 이름을 읽지 않습니다. (전체 화면 판정을 위해
  Windows 포그라운드 창의 사각형·클래스 이름만 2초마다 읽으며, 저장하지 않습니다.)
- 켜면 Windows 포그라운드 **프로세스 이름만** 2초마다 읽습니다(PowerShell +
  `GetForegroundWindow`). **창 제목, 문서명, URL, 파일명은 읽지 않습니다.**
- 분류 직후 원본 프로세스명은 버립니다. 남는 것은 카테고리 라벨뿐이고,
  앱 이름 라벨은 사용자가 허용하고 허용 목록(화이트리스트)에 있는 앱만 표시됩니다.
  기본 표시는 카테고리("브라우징 중")이고, 앱 이름("Chrome 하는 중")은 opt-in입니다.
- 금융·비밀번호 관리자·개인 메신저 등 민감 앱은 표시 없음으로 강제 강등되고 즉시 사라집니다.
- 새 활동은 60초 이상 지속돼야 확정되고, 확정된 표시는 최소 5분 유지됩니다.
  잠깐 스친 앱은 보이지 않습니다.
- **활동 기록은 어디에도 저장하지 않습니다.** 서버도 없습니다. 설정(토글·수동 상태)과
  창 위치만 사용자 데이터 폴더에, 기록·친구·한 땀은 앱 localStorage에 저장됩니다.
- 감지가 안 되면(비 Windows 포함) 수동 상태 프리셋으로 폴백합니다.
- Windows에서는 화면 캡처 제외(`setContentProtection`)를 켭니다. 다만 모든 캡처 도구에서
  완벽히 안 보인다고 약속하지 않습니다.

## 실행 방법 (Windows)

Node.js 20 이상이 필요합니다.

```powershell
cd desktop
npm install
npm run dev     # Vite 개발 서버 + Electron 실행
```

빌드해서 실행만 하려면:

```powershell
npm start       # 타입 검사 포함 빌드 후 Electron 실행
```

## 패키징 (Windows 설치 파일)

설정은 `package.json`의 `build` 필드(electron-builder)에 있습니다. 아직 실제
패키징·배포는 하지 않았고, 아래는 준비 상태와 실행 방법입니다.

| 항목 | 값 |
|---|---|
| 앱 ID / 제품명 | `app.morakmorak.desktop` / 모락모락 |
| 진입점 | `dist-main/main/main.js` (`main` 필드) |
| 포함 파일 | `dist-main/**`, `dist-renderer/**`, `assets/icon.png`, `package.json` |
| Windows 타깃 | NSIS 설치 파일 + portable 실행 파일 |
| NSIS 옵션 | 원클릭 아님, 설치 폴더 변경 가능 |
| 아이콘 | `assets/icon.png` (현재 64×64 임시 도형) |
| 출력 폴더 | `release/` (gitignore됨) |

```powershell
cd desktop
npm install
npm run typecheck
npm test
npm run dist:win   # npm run build 후 electron-builder --win nsis portable
```

- `release/` 폴더에 NSIS 설치 파일과 portable 실행 파일이 생깁니다.
  파일 이름의 버전은 `package.json`의 `version`을 따르므로, 배포 전에 버전을 올립니다.
- Windows에서 실행하는 것을 전제합니다. Linux/macOS에서 `dist:win`을 돌리면
  NSIS 빌드에 Wine 등이 필요할 수 있어 이 환경에서는 검증하지 않았습니다.
- 코드 서명이 없어 Windows SmartScreen 경고가 뜰 수 있습니다. 정식 배포 전에는
  코드 서명 인증서 적용이 필요합니다.
- 아이콘이 64×64 임시 도형이라, 배포 전에 256×256 이상 정식 아이콘으로 교체해야 합니다
  (작은 아이콘은 설치 파일·작업 표시줄에서 흐리게 보이거나 빌드 경고가 날 수 있습니다).
- 자동 업데이트는 없습니다. 새 버전은 설치 파일을 다시 배포하는 방식입니다.
- 패키징 후 Windows에서 확인할 것: 설치/제거, portable 실행, 트레이 아이콘,
  가림 단축키 `Ctrl+Alt+M`, 전체 화면 자동 숨김, 다중 모니터 위치 복원,
  활동 감지 말풍선, 모바일과 표준 코드(`MORAK1.…`)·초대/봉인 링크 주고받기.

## 검증

```powershell
npm run typecheck
npm test        # 단위 테스트 48개 (활동 분류·확정 10 + 데이터 규격/병합/주간 7
                #  + 초대/봉인 8 + 시즌/온보딩 6 + 창 위치/전체 화면/가림 11
                #  + 모바일 교차 호환 6)
npm run build
```

Linux(Xvfb)에서 Electron을 실행해 `screenshots/`의 무대·패널·온보딩 화면을 확인했습니다.
스크린샷 재현용 환경 변수: `MORAK_QUERY`(예: `panel=1&seed=1&tab=friends`,
`seed=1`은 저장되지 않는 샘플 데이터), `MORAK_SCREENSHOT=<경로>`,
`MORAK_USER_DATA=<폴더>`(사용자 데이터 분리).

## 한계와 남은 것

- 이 코드는 Linux 환경에서 만들었고, Electron 실행과 스크린샷은 Linux(Xvfb)에서
  확인했습니다. **다음은 실제 Windows에서 아직 검증하지 않았습니다.**
  - 포그라운드 프로세스 감지(PowerShell `GetForegroundWindow`)와 활동 말풍선
  - 전체 화면 자동 숨김(창 사각형 판정, DPI 배율이 다른 다중 모니터 포함)
  - 가림 전역 단축키 `Ctrl+Alt+M` 등록과 다른 앱과의 충돌
  - 다중 모니터 위치 복원·모니터 분리 시 보정, 패널 헤더 드래그
  - 트레이 아이콘, 클릭 통과, 화면 캡처 제외
  Windows PC에서 `npm run dev`로 첫 확인이 필요합니다.
- 친구 연결은 초대/봉인 링크 문자열 교환까지입니다. 계정·동기화·presence 서버가 없어
  실제 친구의 활동·상태는 보이지 않고, 메시지도 이 기기 화면에서만 보입니다.
  봉인 카드의 잠금은 받는 앱이 `openAt`을 지키는 방식이라, 링크를 직접 디코딩하면
  내용을 볼 수 있습니다(암호화가 아닙니다).
- 모바일 앱(`../app`)과는 표준 코드(`MORAK1.…`)·초대/봉인 링크 문자열을 주고받는
  방식으로만 연동됩니다. 자동 동기화는 없습니다. 친구별 개수 모드가 섞인 상태로
  모바일에 가져가면 전역 모드는 가장 제한적인 쪽으로 접히므로, 모바일 화면만으로는
  친구별 차이를 볼 수 없습니다(친구별 값 자체는 보존되어 되돌아옵니다).
- 봉인 `openAfter`(날짜)와 `openAt`(시각) 변환은 받는 기기의 시간대 기준이라,
  시간대가 다른 기기에서는 열리는 날짜가 하루 어긋날 수 있습니다.
- 자동 업데이트는 없습니다. 아이콘은 64×64 임시 도형이라 배포 전 256×256 이상
  정식 아이콘으로 교체가 필요하고, 코드 서명도 아직 없습니다.
