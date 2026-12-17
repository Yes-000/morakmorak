# 모락모락 (레이어 1)

결정은 미루고, 옆자리는 지킨다.

실제 제품 첫 버전. 모바일 우선 PWA, 계정 없음, 기록은 기기 안(localStorage)에만 저장된다.
기획 기준은 상위 폴더의 `MASTER_PLAN.md`와 `DESIGN_SPEC.md`다.

## 화면 (4개)

1. **오늘** — 오늘의 한 칸, 캐릭터(머리 위 김 한 줄), [지금 흔들려], 보조 행 [+1 기록] [미뤘어요] [이건 세지 않을래]
2. **흔들려** — 3분 자리 지키기. 어제의 나와 같이 앉고, 대체 행동 칩과 종료 3경로(버텼어요/미뤘어요/피웠어)
3. **저녁 접기** — 받는 자리 → 오늘의 사실(미룬 횟수 먼저, 개수는 접어둠) → 내일 한 칸과 내일의 나에게 한 줄 맡기기
4. **기록** — 날짜별 기록(미룬 횟수 먼저), 한 땀 누적, 설정(김 한 줄 토글, 가림 모드, 기록 삭제)

핵심 규칙:

- 한 땀은 안 피운 것이 아니라 **돌아온 것**에 붙는다. 하루 최대 1개, 자리 지키기 시작 또는 저녁 접기 중 먼저 일어난 쪽에서 지급, 피워도 회수 없음.
- 개수는 배경 정보. 기록 없음(null)과 0개비를 구분한다.
- 소용돌이(김 한 줄)는 전원 동일하고 개수와 무관하다. 담배 그림 없음.
- 상태 표시는 상시 노출하지 않는다. 캐릭터 탭/호버/포커스 시에만 말풍선으로 뜨고 2.4초 뒤 사라진다.
- 초대·봉인 카드·데스크톱 도크·자동 활동 감지는 만들지 않았다. 수요 증거(친구에게 보여주고 싶다는 신호 등) 확인 후 레이어 2에서 다룬다.

## 실행

```bash
npm install
npm run dev      # 개발 서버
npm test         # 도메인 테스트 (vitest)
npm run build    # 타입 검사 + 프로덕션 빌드 (dist/)
npm run preview  # 빌드 결과 미리보기
```

의존성은 react, react-dom뿐이다(개발 의존성: vite, typescript, vitest, @vitejs/plugin-react).
외부 백엔드·서버·API 키가 전혀 필요 없다.

## 구조

```
src/
  domain/model.ts        # 순수 도메인 로직 (한 칸, 한 땀, 기록, 저녁/아침) — 프레임워크 무관
  domain/model.test.ts   # 도메인 규칙 테스트
  application/store.ts   # 상태 전이(reduce) + localStorage 저장/복원
  ui/App.tsx             # 4화면
  ui/Character.tsx       # 방석 캐릭터 + 김 한 줄 SVG
  ui/styles.css          # 디자인 토큰 (DESIGN_SPEC §3)
  main.tsx               # 진입점 + 서비스워커 등록
public/
  manifest.webmanifest   # PWA 매니페스트
  sw.js                  # 오프라인 캐시 서비스워커
  icon.svg
```

## AladdinX로 옮길 때

이 코드는 대회 제작 환경(AladdinX)으로 파일 단위로 옮기는 것을 전제로 만들었다.
백엔드가 없고 의존성이 react/react-dom뿐이라, 프론트엔드만으로 그대로 동작한다.

옮기는 순서:

1. **`src/domain/model.ts`** — 핵심 로직 전체. 다른 파일에 의존하지 않으므로 가장 먼저, 그대로 복사한다.
2. **`src/domain/model.test.ts`** — 규칙 검증용. AladdinX에 테스트 러너가 없으면 건너뛰어도 된다(동작에는 영향 없음).
3. **`src/application/store.ts`** — 상태 전이와 localStorage 저장. `model.ts`만 import한다.
4. **`src/ui/Character.tsx`** — 캐릭터 SVG 컴포넌트. 단독 파일이다.
5. **`src/ui/App.tsx`** — 4화면. 위 파일들을 import한다.
6. **`src/ui/styles.css`** — 디자인 토큰과 레이아웃. 클래스명은 App.tsx와 짝을 이룬다.
7. **`src/main.tsx` + `index.html`** — 진입점. AladdinX 기본 진입점이 있으면 그쪽에 맞춰 App만 연결하면 된다.
8. **`public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`** — PWA용. AladdinX가 정적 파일을 지원하지 않으면 생략해도 앱 동작에는 영향이 없다(오프라인/설치 기능만 빠진다).

주의:

- localStorage 키는 `morakmorak:v1`이다. AladdinX에서 저장 지속 여부는 제작 첫날 실측 항목(MASTER_PLAN stage-0)이라, 옮긴 뒤 새로고침해도 기록이 남는지 먼저 확인한다.
- 대회본은 이 솔로 루프에 샘플 친구 무대와 봉인 카드 장면을 얹는 방향이다(MASTER_PLAN 장면 S1~S7). 이 레이어 1 코드는 그 바탕이다.
- 폰트는 시스템 폰트(Pretendard 우선, 없으면 Apple SD Gothic Neo/Malgun Gothic)만 쓴다. 웹폰트 로딩이 없어 오프라인에서도 깨지지 않는다.
