// 업데이트 교체 도우미 스크립트 생성(순수 문자열, Electron 비의존).
// 실행은 updater.ts가 UnM.exe를 ELECTRON_RUN_AS_NODE로 띄워 맡긴다.

/**
 * 교체 도우미 스크립트 본문. UnM.exe를 ELECTRON_RUN_AS_NODE로 실행해
 * 돌린다(배치/PowerShell 없이, 서명 없는 스크립트 실행 경고를 피한다).
 * 앱이 끝날 때까지 기다렸다가 백업 후 교체하고, 실패하면 되돌린 뒤
 * 어느 쪽이든 앱을 다시 켠다. pending은 시도 후 지워 무한 재시도를 막는다.
 */
export function buildHelperScript(): string {
  return `'use strict';
// UnM 업데이트 도우미: 앱 종료 대기 -> app.asar 교체(백업/복원) -> 재실행.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const [pidText, stagedAsar, installedAsar, exePath, pendingFile, logFile] =
  process.argv.slice(2);
const pid = Number(pidText);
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
function relaunch() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exePath, [], { detached: true, stdio: 'ignore', env });
  child.unref();
}
async function main() {
  const deadline = Date.now() + 60_000;
  while (alive(pid) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
  }
  if (alive(pid)) {
    log('앱이 끝나지 않아 업데이트를 미룹니다');
    return; // pending을 남겨 다음 시작 때 다시 시도한다
  }
  const backup = installedAsar + '.bak';
  const tmp = installedAsar + '.new';
  try {
    fs.copyFileSync(installedAsar, backup);
    fs.copyFileSync(stagedAsar, tmp);
    fs.renameSync(tmp, installedAsar);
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
    fs.rmSync(stagedAsar, { force: true });
  } catch {}
  relaunch();
}
main().catch((err) => {
  log('도우미 오류: ' + String(err));
  try {
    relaunch();
  } catch {}
});
`;
}

