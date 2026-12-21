# 배포·롤백 기록

배포 스크립트(`deploy-pages.py`, `deploy-direct.py`)가 배포가 끝날 때마다
`deployments.jsonl`에 한 줄씩 기록한다. 한 줄이 배포 1건이다.

## 기록 형식 (JSON Lines)

```json
{"at":"2026-12-21T10:00:00.000Z","project":"morakmorak","deploymentId":"<Pages 배포 ID>","url":"https://<배포별 주소>","versionName":"0.14.28","versionCode":56,"script":"deploy-pages.py"}
```

- `deploymentId`: Cloudflare Pages 배포 ID. 롤백 대상을 특정하는 키다.
- `url`: 그 배포만의 미리보기 주소(있으면). 롤백 전 확인용.
- `versionName`/`versionCode`: 배포 시점 `release.json` 값.
- 비밀값·토큰은 기록하지 않는다.

## 롤백 절차

1. `deployments.jsonl`에서 되돌릴 배포(직전 정상 배포)의 `deploymentId`를 찾는다.
2. Cloudflare 대시보드 > Workers & Pages > morakmorak > Deployments에서
   해당 배포의 `...` 메뉴 > **Rollback to this deployment**를 누른다.
   (Pages는 이전 배포로 프로덕션 별칭을 되돌리는 방식이라 재배포가 필요 없다.)
3. `node scripts/verify-live.mjs`로 라이브 버전이 기대값과 맞는지 확인한다.
   단, 롤백 직후에는 `release.json`이 아직 새 버전이라 불일치가 정상이다.
   롤백을 유지하기로 하면 `release.json`을 되돌린 버전으로 맞추고
   `node scripts/version.mjs sync`를 실행한다.
4. 데스크톱 asar 업데이트는 별도다. 잘못 나간 asar는
   `desktop-version.json`을 이전 버전 값으로 되돌려 재배포하면
   클라이언트가 더 새 버전을 받지 않는다. 이미 적용한 기기는
   크래시 루프 시 `.bak` 자동 복원이 동작하고, 정상 실행 중이면
   다음 정상 업데이트로 덮인다.

## 배포 후 확인

```bash
node scripts/version.mjs check   # 로컬 표기 일치
node scripts/verify-live.mjs     # 라이브 version.json/desktop-version.json/health 일치
```
