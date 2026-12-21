// 업데이트 교체 도우미 스크립트 생성(순수 문자열, Electron 비의존).
// 실행은 updater.ts가 UnM.exe를 ELECTRON_RUN_AS_NODE로 띄워 맡긴다.

/**
 * 교체 도우미 스크립트 본문. UnM.exe를 ELECTRON_RUN_AS_NODE로 실행해
 * 돌린다(배치/PowerShell 없이, 서명 없는 스크립트 실행 경고를 피한다).
 *
 * 인자: pid, stagedAsar, installedAsar, exePath, pendingFile, logFile,
 *       markerFile, version
 * - 앱이 끝날 때까지 기다렸다가 백업(.bak) 후 교체하고 다시 켠다.
 * - version이 있으면 부팅 마커를 남기고 최대 90초간 감시한다.
 *   정상 실행/정상 종료 시 앱이 마커를 지우므로, 마커가 남은 채
 *   프로세스가 죽으면 크래시로 보고 attempts를 올려 다시 켠다.
 *   attempts가 3에 닿으면 .bak으로 자동 복원하고 마커를 지운다.
 * - version이 비어 있으면 복원 모드다(마커를 만들지 않는다).
 * pending은 시도 후 지워 무한 재시도를 막는다.
 */
export function buildHelperScript(): string {
  return `'use strict';
// UnM 업데이트 도우미: 앱 종료 대기 -> app.asar 교체(백업/복원) -> 재실행/감시.
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const [pidText, stagedAsar, installedAsar, exePath, pendingFile, logFile, markerFile, version] =
  process.argv.slice(2);
const pid = Number(pidText);
const MAX_BOOT_ATTEMPTS = 3;
function log(msg) {
  try {
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + msg + '\\n');
  } catch {}
}
function alive(p) {
  try {
    process.kill(p, 0);
    return true;
  } catch {
    return false;
  }
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function relaunch() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exePath, [], { detached: true, stdio: 'ignore', env });
  child.unref();
  return child.pid;
}
function readMarker() {
  try {
    return JSON.parse(fs.readFileSync(markerFile, 'utf-8'));
  } catch {
    return null;
  }
}
function writeMarker(attempts) {
  try {
    fs.writeFileSync(markerFile, JSON.stringify({ version, appliedAt: Date.now(), attempts }));
  } catch {}
}
async function watchBoot(childPid) {
  // 정상 실행/정상 종료하면 앱이 마커를 지운다. 마커가 남은 채 죽으면
  // 크래시 루프로 보고 재실행하고, 상한에 닿으면 .bak으로 복원한다.
  const deadline = Date.now() + 90_000;
  let currentPid = childPid;
  while (Date.now() < deadline) {
    await sleep(1000);
    if (!fs.existsSync(markerFile)) {
      log('정상 실행 확인, 감시 종료');
      return;
    }
    if (currentPid && !alive(currentPid)) {
      const marker = readMarker();
      const attempts = (marker && typeof marker.attempts === 'number' ? marker.attempts : 0) + 1;
      log('업데이트 후 비정상 종료 감지 attempts=' + attempts);
      if (attempts >= MAX_BOOT_ATTEMPTS) {
        try {
          fs.copyFileSync(installedAsar + '.bak', installedAsar);
          log('크래시 루프: 이전 버전(.bak)으로 자동 복원');
        } catch (err) {
          log('자동 복원 실패: ' + String(err));
        }
        try { fs.rmSync(markerFile, { force: true }); } catch {}
        relaunch();
        return;
      }
      writeMarker(attempts);
      currentPid = relaunch();
    }
  }
  log('감시 시간 종료(앱은 실행 중으로 봄)');
}
async function main() {
  const deadline = Date.now() + 60_000;
  while (alive(pid) && Date.now() < deadline) {
    await sleep(250);
  }
  if (alive(pid)) {
    log('앱이 끝나지 않아 업데이트를 미룹니다');
    return; // pending을 남겨 다음 시작 때 다시 시도한다
  }
  const backup = installedAsar + '.bak';
  const tmp = installedAsar + '.new';
  let swapped = false;
  try {
    // 복원 모드(staged가 .bak 자체)에서는 백업을 덮어쓰지 않는다.
    if (stagedAsar !== backup) fs.copyFileSync(installedAsar, backup);
    fs.copyFileSync(stagedAsar, tmp);
    fs.renameSync(tmp, installedAsar);
    swapped = true;
    log('app.asar 교체 완료');
  } catch (err) {
    log('교체 실패, 이전 버전으로 복원: ' + String(err));
    try {
      fs.copyFileSync(backup, installedAsar);
    } catch {}
    try {
      fs.rmSync(tmp, { force: true });
    } catch {}
  }
  try {
    fs.rmSync(pendingFile, { force: true });
    if (stagedAsar !== backup) fs.rmSync(stagedAsar, { force: true });
  } catch {}
  if (swapped && version && markerFile) writeMarker(0);
  const childPid = relaunch();
  if (swapped && version && markerFile) await watchBoot(childPid);
}
main().catch((err) => {
  log('도우미 오류: ' + String(err));
  try {
    relaunch();
  } catch {}
});
`;
}
