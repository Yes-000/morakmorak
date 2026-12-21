// 데스크톱 자동 업데이트 실행부(Electron 메인 프로세스).
// 정책(매니페스트 검증·서명·판정)은 updatePolicy.ts, 여기는 네트워크·
// 파일·재시작만 맡는다.
//
// 흐름:
// 1. 시작 15초 뒤 + 6시간마다 + 트레이 메뉴에서 desktop-version.json 확인.
// 2. 새 버전이고 Electron 런타임이 같으면 사용자에게 묻고 app.asar만
//    내려받아 SHA-256을 검증해 userData/updates에 staging한다.
// 3. "지금 재시작"이면 도우미 스크립트(UnM.exe를 ELECTRON_RUN_AS_NODE로
//    실행)가 앱 종료를 기다렸다가 resources/app.asar를 교체하고 다시
//    켠다. "나중에"면 다음 시작 때 staging된 업데이트를 먼저 적용한다.
// 4. 런타임이 다르거나 설치 폴더에 쓸 수 없으면(Program Files 등)
//    다운로드 페이지를 안내한다. 전체 ZIP은 그때만 필요하다.
//
// staging된 업데이트는 적용 직전에 서명·해시를 다시 검증한다.
// userData는 같은 사용자 권한으로 쓸 수 있어, 파일이 바뀌었으면
// 적용하지 않고 버린다.
import { app, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DOWNLOAD_PAGE_URL,
  MAX_MANIFEST_BYTES,
  UPDATE_MANIFEST_URL,
  decideUpdate,
  type UpdateManifest,
} from './updatePolicy';
import { buildHelperScript } from './updateHelper';
import { BOOT_HEALTHY_AFTER_MS, decideBoot, parseBootMarker } from './bootGuard';

const FIRST_CHECK_DELAY_MS = 15_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

let checkTimer: NodeJS.Timeout | null = null;
let busy = false;
/** 이번 실행에서 이미 물어본 버전. "나중에"를 눌렀으면 다시 묻지 않는다. */
let promptedVersion: string | null = null;

interface PendingUpdate {
  manifest: UpdateManifest;
  /** staging된 asar 파일명(updates 폴더 안). */
  fileName: string;
}

function updatesDir(): string {
  return path.join(app.getPath('userData'), 'updates');
}

function pendingPath(): string {
  return path.join(updatesDir(), 'pending.json');
}

function bootMarkerPath(): string {
  return path.join(updatesDir(), 'boot-marker.json');
}

function installedAsarPath(): string {
  return path.join(process.resourcesPath, 'app.asar');
}

/**
 * asar 교체가 가능한 설치 형태인지.
 * - 패키징된 Windows/맥 앱이어야 하고, portable 실행 파일(임시 폴더에
 *   풀려 실행됨)은 교체해도 남지 않으므로 제외한다.
 * - app.asar로 실행 중이어야 한다(폴더 실행이면 교체 대상이 없다).
 * - 맥은 서명·공증 없는 배포라 asar 교체가 서명을 깨뜨릴 걱정은
 *   없지만, 응용 프로그램 폴더에 쓸 수 없으면 installDirWritable에서
 *   걸러져 다운로드 페이지 안내로 폴백한다.
 */
export function canSelfUpdate(): boolean {
  if (!app.isPackaged) return false;
  if (process.platform !== 'win32' && process.platform !== 'darwin') return false;
  if (process.env.PORTABLE_EXECUTABLE_DIR) return false;
  return app.getAppPath().toLowerCase().endsWith('app.asar');
}

/** 설치 폴더(resources)에 실제로 쓸 수 있는지 시험 파일로 확인한다. */
function installDirWritable(): boolean {
  const probe = path.join(process.resourcesPath, '.unm-update-probe');
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // 리다이렉트는 따라가지 않는다. Pages는 파일을 직접 준다.
    return await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchManifest(): Promise<unknown> {
  const res = await fetchWithTimeout(
    `${UPDATE_MANIFEST_URL}?t=${Date.now()}`,
    FETCH_TIMEOUT_MS,
  );
  if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_MANIFEST_BYTES) throw new Error('manifest too large');
  return JSON.parse(text) as unknown;
}

/** asar를 내려받아 해시·크기를 검증하고 staging 파일로 저장한다. */
async function downloadAsar(manifest: UpdateManifest): Promise<string> {
  const res = await fetchWithTimeout(manifest.asarUrl, DOWNLOAD_TIMEOUT_MS);
  if (!res.ok || !res.body) throw new Error(`asar HTTP ${res.status}`);
  fs.mkdirSync(updatesDir(), { recursive: true });
  const fileName = `app-${manifest.version}.asar`;
  const dest = path.join(updatesDir(), fileName);
  const tmp = `${dest}.part`;
  const hash = createHash('sha256');
  let received = 0;
  const out = fs.createWriteStream(tmp);
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > manifest.size) throw new Error('asar larger than manifest');
      hash.update(value);
      await new Promise<void>((resolve, reject) => {
        out.write(value, (err) => (err ? reject(err) : resolve()));
      });
    }
  } finally {
    out.end();
  }
  await new Promise<void>((resolve) => out.on('close', resolve));
  if (received !== manifest.size || hash.digest('hex') !== manifest.sha256) {
    fs.rmSync(tmp, { force: true });
    throw new Error('asar hash/size mismatch');
  }
  fs.renameSync(tmp, dest);
  return fileName;
}

function savePending(pending: PendingUpdate): void {
  fs.mkdirSync(updatesDir(), { recursive: true });
  fs.writeFileSync(pendingPath(), JSON.stringify(pending, null, 2));
}

function loadPending(): PendingUpdate | null {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(pendingPath(), 'utf-8'),
    ) as PendingUpdate;
    if (
      !parsed ||
      typeof parsed.fileName !== 'string' ||
      path.basename(parsed.fileName) !== parsed.fileName ||
      !parsed.fileName.endsWith('.asar')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearPending(): void {
  try {
    const pending = loadPending();
    if (pending) {
      fs.rmSync(path.join(updatesDir(), pending.fileName), { force: true });
    }
    fs.rmSync(pendingPath(), { force: true });
  } catch {
    // 정리 실패는 다음 확인 때 다시 시도한다
  }
}

/** staging된 파일이 매니페스트와 여전히 일치하는지(서명은 decideUpdate가 본다). */
function stagedFileMatches(pending: PendingUpdate): boolean {
  try {
    const data = fs.readFileSync(path.join(updatesDir(), pending.fileName));
    return (
      data.byteLength === pending.manifest.size &&
      createHash('sha256').update(data).digest('hex') ===
        pending.manifest.sha256
    );
  } catch {
    return false;
  }
}

/** 도우미를 띄우고 앱을 종료한다. 교체와 재실행은 도우미가 맡는다. */
function applyPendingAndRestart(pending: PendingUpdate): void {
  const helperPath = path.join(updatesDir(), 'apply-update.cjs');
  fs.mkdirSync(updatesDir(), { recursive: true });
  fs.writeFileSync(helperPath, buildHelperScript());
  const child = spawn(
    process.execPath,
    [
      helperPath,
      String(process.pid),
      path.join(updatesDir(), pending.fileName),
      installedAsarPath(),
      process.execPath,
      pendingPath(),
      path.join(updatesDir(), 'update.log'),
      bootMarkerPath(),
      pending.manifest.version,
    ],
    {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    },
  );
  child.unref();
  app.quit();
}

/**
 * 업데이트 직후 크래시 루프 확인. attempts가 상한에 닿았으면 .bak
 * 복원을 도우미에 맡기고 true를 돌려준다(호출 쪽은 창을 만들지 않는다).
 * 도우미 감시가 정상 동작하면 여기 닿기 전에 복원되므로, 이건
 * 도우미가 먼저 죽은 경우의 안전망이다.
 */
export function restoreIfBootLoop(): boolean {
  if (!canSelfUpdate()) return false;
  let raw: string | null = null;
  try {
    raw = fs.readFileSync(bootMarkerPath(), 'utf-8');
  } catch {
    return false;
  }
  const marker = parseBootMarker(raw);
  const decision = decideBoot(marker, app.getVersion());
  if (decision === 'none') {
    // 깨진 마커거나 이미 복원된 상태면 정리만 한다.
    try { fs.rmSync(bootMarkerPath(), { force: true }); } catch { /* 무시 */ }
    return false;
  }
  if (decision === 'watch') return false;
  const backup = installedAsarPath() + '.bak';
  if (!fs.existsSync(backup) || !installDirWritable()) return false;
  const helperPath = path.join(updatesDir(), 'apply-update.cjs');
  fs.mkdirSync(updatesDir(), { recursive: true });
  fs.writeFileSync(helperPath, buildHelperScript());
  const child = spawn(
    process.execPath,
    [
      helperPath,
      String(process.pid),
      backup,
      installedAsarPath(),
      process.execPath,
      bootMarkerPath(),
      path.join(updatesDir(), 'update.log'),
      bootMarkerPath(),
      '',
    ],
    {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    },
  );
  child.unref();
  app.quit();
  return true;
}

/** 정상 실행 확인: 부팅 마커와 .bak을 지운다. */
export function markBootHealthy(): void {
  try { fs.rmSync(bootMarkerPath(), { force: true }); } catch { /* 무시 */ }
  try { fs.rmSync(installedAsarPath() + '.bak', { force: true }); } catch { /* 무시 */ }
}

/**
 * 정상 종료 시 부팅 마커만 지운다(.bak은 다음 정상 실행 확인까지 유지).
 * 도우미 감시가 정상 종료를 크래시로 오인하지 않게 한다.
 */
export function clearBootMarkerOnCleanQuit(): void {
  try { fs.rmSync(bootMarkerPath(), { force: true }); } catch { /* 무시 */ }
}

export { BOOT_HEALTHY_AFTER_MS };

/**
 * 시작 직후 staging된 업데이트가 있으면 적용하고 재시작한다.
 * 적용했으면 true(호출 쪽은 창을 만들지 않는다).
 */
export function applyStagedUpdateOnLaunch(): boolean {
  if (!canSelfUpdate()) return false;
  const pending = loadPending();
  if (!pending) return false;
  const decision = decideUpdate(
    pending.manifest,
    app.getVersion(),
    process.versions.electron,
  );
  if (decision.kind !== 'asar' || !stagedFileMatches(pending)) {
    // 이미 적용됐거나(버전이 같음) 파일이 바뀌었으면 버린다.
    clearPending();
    return false;
  }
  if (!installDirWritable()) return false; // 쓸 수 있게 되면 다음 시작에
  applyPendingAndRestart(pending);
  return true;
}

async function offerFullDownload(manifest: UpdateManifest): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'UnM 업데이트',
    message: `새 버전 ${manifest.version}이 나왔어요.`,
    detail:
      (manifest.notes ? `${manifest.notes}\n\n` : '') +
      `이번 업데이트는 앱 본체를 새로 받아야 해요. 다운로드 페이지에서 ${process.platform === 'darwin' ? '맥용' : 'Windows용'}을 받아 주세요.`,
    buttons: ['다운로드 페이지 열기', '나중에'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) void shell.openExternal(DOWNLOAD_PAGE_URL);
}

async function offerAsarUpdate(manifest: UpdateManifest): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: 'UnM 업데이트',
    message: `새 버전 ${manifest.version}이 나왔어요.`,
    detail:
      (manifest.notes ? `${manifest.notes}\n\n` : '') +
      '앱 안에서 바로 업데이트할 수 있어요. 받는 파일은 1MB 안팎이고, 적용할 때 앱이 한 번 재시작돼요.',
    buttons: ['지금 업데이트', '나중에'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  let fileName: string;
  try {
    fileName = await downloadAsar(manifest);
  } catch {
    await dialog.showMessageBox({
      type: 'warning',
      title: 'UnM 업데이트',
      message: '업데이트를 받지 못했어요.',
      detail: '네트워크를 확인하고 트레이 메뉴에서 다시 시도해 주세요.',
      buttons: ['확인'],
    });
    return;
  }
  const pending: PendingUpdate = { manifest, fileName };
  savePending(pending);
  const restart = await dialog.showMessageBox({
    type: 'info',
    title: 'UnM 업데이트',
    message: `새 버전 ${manifest.version}을 받을 준비가 됐어요.`,
    detail: '지금 재시작하면 바로 적용돼요. 나중에 해도 다음에 켤 때 적용돼요.',
    buttons: ['지금 재시작', '나중에'],
    defaultId: 0,
    cancelId: 1,
  });
  if (restart.response === 0) applyPendingAndRestart(pending);
}

/**
 * 업데이트 확인 1회. manual이면 결과(없음/실패)도 알려준다.
 * 자동 확인은 새 버전이 있을 때만 묻고, 같은 버전은 한 번만 묻는다.
 */
export async function checkForUpdates(manual: boolean): Promise<void> {
  if (busy) return;
  if (
    !app.isPackaged ||
    (process.platform !== 'win32' && process.platform !== 'darwin')
  ) {
    if (manual) {
      await dialog.showMessageBox({
        type: 'info',
        title: 'UnM 업데이트',
        message: '자동 업데이트는 Windows·맥 앱에서만 동작해요.',
        buttons: ['확인'],
      });
    }
    return;
  }
  busy = true;
  try {
    const raw = await fetchManifest();
    const decision = decideUpdate(
      raw,
      app.getVersion(),
      process.versions.electron,
    );
    if (decision.kind === 'none') {
      if (manual) {
        await dialog.showMessageBox({
          type: 'info',
          title: 'UnM 업데이트',
          message: `최신 버전(${app.getVersion()})을 쓰고 있어요.`,
          buttons: ['확인'],
        });
      }
      return;
    }
    if (!manual && promptedVersion === decision.manifest.version) return;
    promptedVersion = decision.manifest.version;
    if (decision.kind === 'asar' && canSelfUpdate() && installDirWritable()) {
      await offerAsarUpdate(decision.manifest);
    } else {
      await offerFullDownload(decision.manifest);
    }
  } catch {
    if (manual) {
      await dialog.showMessageBox({
        type: 'warning',
        title: 'UnM 업데이트',
        message: '업데이트를 확인하지 못했어요.',
        detail: '네트워크를 확인하고 다시 시도해 주세요.',
        buttons: ['확인'],
      });
    }
    // 자동 확인 실패는 조용히 넘긴다(다음 주기에 다시 본다).
  } finally {
    busy = false;
  }
}

/** 시작 후 자동 확인 일정을 건다. staging 적용은 호출 쪽이 먼저 한다. */
export function scheduleUpdateChecks(): void {
  if (
    !app.isPackaged ||
    (process.platform !== 'win32' && process.platform !== 'darwin')
  )
    return;
  const first = setTimeout(() => void checkForUpdates(false), FIRST_CHECK_DELAY_MS);
  first.unref?.();
  checkTimer = setInterval(() => void checkForUpdates(false), CHECK_INTERVAL_MS);
  checkTimer.unref?.();
}

export function stopUpdateChecks(): void {
  if (checkTimer) clearInterval(checkTimer);
  checkTimer = null;
}
