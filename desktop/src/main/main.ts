import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  nativeImage,
  globalShortcut,
  powerMonitor,
  safeStorage,
  session,
  shell,
} from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ActivityConfirmer, activityLabel, classifyProcess } from './activity';
import {
  ForegroundWindow,
  HideController,
  Rect,
  StageEdge,
  WindowAnchor,
  anchorFromBounds,
  defaultAnchor,
  SOCIAL_AUTH_CALLBACK_URL,
  isAllowedExternalUrl,
  isAllowedNavigation,
  isAllowedSocialLoginNavigation,
  isFullscreenCover,
  parseSocialAuthCallback,
  pickWorkArea,
  stageWindowBounds,
} from './windowLogic';
import {
  ActivitySettings,
  DEFAULT_SETTINGS,
  DisplayInfo,
  MyActivity,
  PRIVACY_VERSION,
  RequiredConsent,
  SocialLoginResult,
  TERMS_VERSION,
} from '../shared/types';
import { POLL_INTERVAL_MS, PollGate } from './pollGuard';
import {
  PS_SENTINEL,
  buildPsHelperScript,
  parsePsForeground,
  powershellPath,
  psRestartDelayMs,
} from './psHelper';
import {
  BOOT_HEALTHY_AFTER_MS,
  applyStagedUpdateOnLaunch,
  checkForUpdates,
  clearBootMarkerOnCleanQuit,
  markBootHealthy,
  restoreIfBootLoop,
  scheduleUpdateChecks,
  stopUpdateChecks,
} from './updater';

// 무대는 화면 전체 너비 하단 띠다. 높이는 windowLogic의 STAGE_STRIP_HEIGHT/PANEL_WINDOW_HEIGHT.
/** 가림 전역 단축키 (OS 공식 API만 사용, 키보드 후킹 없음 §6.5) */
const HIDE_SHORTCUT = 'CommandOrControl+Alt+M';

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let settings: ActivitySettings = { ...DEFAULT_SETTINGS };
let panelOpen = false;
let anchor: WindowAnchor | null = null;
let stageEdge: StageEdge = 'bottom';
let alwaysOnTopPref = true;
const confirmer = new ActivityConfirmer();
let lastConfirmed: ReturnType<ActivityConfirmer['observe']> = null;
let pollTimer: NodeJS.Timeout | null = null;
const pollGate = new PollGate();
let idleTimer: NodeJS.Timeout | null = null;
let saveAnchorTimer: NodeJS.Timeout | null = null;
const hideController = new HideController();

// 스크린샷/개발 확인용: 사용자 데이터 폴더를 분리할 수 있다
if (process.env.MORAK_USER_DATA) {
  app.setPath('userData', process.env.MORAK_USER_DATA);
} else {
  // 표시명을 모락모락→UnM으로 바꿔도(productName) 기존 설정·로그인·기록이
  // 든 사용자 데이터 폴더는 그대로 쓴다. 폴더명은 내부 식별자로 유지한다.
  const appData = app.getPath('appData');
  const legacy = path.join(appData, '모락모락');
  const candidates = [
    legacy,
    path.join(appData, 'morakmorak-desktop'),
    app.getPath('userData'),
  ];
  const existing = candidates.find((dir) => {
    try {
      return fs.existsSync(path.join(dir, 'settings.json')) ||
        fs.existsSync(path.join(dir, 'Local Storage'));
    } catch {
      return false;
    }
  });
  app.setPath('userData', existing ?? legacy);
}

// 세션 토큰: safeStorage로 암호화해 userData에 둔다. 렌더러
// localStorage(평문)에는 남기지 않는다. 암호화 불가 환경(일부 Linux
// 키링 없음)에서는 저장하지 않고 false를 돌려 렌더러가 메모리 보관으로
// 폴백하게 한다(재시작 시 재로그인).
function authTokenPath(): string {
  return path.join(app.getPath('userData'), 'auth-token.bin');
}
function readAuthToken(): string | null {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const raw = fs.readFileSync(authTokenPath());
    const token = safeStorage.decryptString(raw);
    return token.length >= 20 && token.length <= 200 ? token : null;
  } catch {
    return null;
  }
}
function writeAuthToken(token: unknown): boolean {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return false;
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    fs.mkdirSync(path.dirname(authTokenPath()), { recursive: true });
    fs.writeFileSync(authTokenPath(), safeStorage.encryptString(token), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}
function clearAuthTokenFile(): void {
  try { fs.rmSync(authTokenPath(), { force: true }); } catch { /* 무시 */ }
}

// ---------- 앱 안 소셜 로그인 창 ----------
// 외부 브라우저/웹으로 보내지 않는다. 설정 패널에서 누르면 앱 안 창이
// 열리고, 서버가 복귀 주소(auth-callback)로 돌려보내는 1회용 코드만
// 가로채 렌더러에 넘긴다. 복귀 페이지는 실제로 열지 않는다.
const SOCIAL_API_BASE = 'https://morakmorak-api.minminy1346.workers.dev';
let socialLoginWin: BrowserWindow | null = null;

function openSocialLoginWindow(
  provider: 'kakao' | 'google',
  consent?: RequiredConsent,
): Promise<SocialLoginResult> {
  if (socialLoginWin && !socialLoginWin.isDestroyed()) {
    socialLoginWin.focus();
    return Promise.resolve({ cancelled: true });
  }
  return new Promise<SocialLoginResult>((resolve) => {
    let settled = false;
    const finish = (result: SocialLoginResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const target = socialLoginWin;
      socialLoginWin = null;
      if (target && !target.isDestroyed()) target.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ error: 'timeout' }), 5 * 60_000);

    const authWin = new BrowserWindow({
      width: 480,
      height: 680,
      minWidth: 360,
      minHeight: 520,
      title: provider === 'kakao' ? '카카오 로그인' : 'Google 계정으로 로그인',
      autoHideMenuBar: true,
      parent: win ?? undefined,
      modal: Boolean(win),
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        // 무대 창 세션(CSP 헤더 주입 대상)과 분리한다. 메모리 파티션이라
        // 앱을 끄면 제공자 쿠키도 함께 사라진다.
        session: session.fromPartition('unm-social-login'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    socialLoginWin = authWin;
    // Electron 토큰이 든 기본 UA는 일부 제공자가 임베디드 웹뷰로 보고
    // 막으므로, 같은 Chromium 버전의 일반 브라우저 UA로 맞춘다.
    const platformUa = process.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : process.platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10_15_7'
        : 'X11; Linux x86_64';
    authWin.webContents.setUserAgent(
      `Mozilla/5.0 (${platformUa}) AppleWebKit/537.36 (KHTML, like Gecko) ` +
      `Chrome/${process.versions.chrome} Safari/537.36`,
    );

    const handleUrl = (event: Electron.Event, url: string): boolean => {
      const callback = parseSocialAuthCallback(url);
      if (callback) {
        event.preventDefault();
        finish(callback);
        return true;
      }
      if (!isAllowedSocialLoginNavigation(url)) {
        event.preventDefault();
        return true;
      }
      return false;
    };
    authWin.webContents.on('will-navigate', handleUrl);
    authWin.webContents.on('will-redirect', handleUrl);
    // 리다이렉트를 못 막은 경우에도 복귀 주소에 닿으면 코드만 받고 닫는다.
    authWin.webContents.on('did-navigate', (_e, url) => {
      const callback = parseSocialAuthCallback(url);
      if (callback) finish(callback);
    });
    authWin.webContents.on('did-redirect-navigation', (_e, url) => {
      const callback = parseSocialAuthCallback(url);
      if (callback) finish(callback);
    });
    // 새 창은 열지 않고 https 주소만 같은 창에서 이어간다.
    authWin.webContents.setWindowOpenHandler(({ url }) => {
      const callback = parseSocialAuthCallback(url);
      if (callback) finish(callback);
      else if (isAllowedSocialLoginNavigation(url)) void authWin.loadURL(url);
      return { action: 'deny' };
    });
    authWin.webContents.on('will-attach-webview', (event) => event.preventDefault());
    authWin.on('closed', () => {
      if (socialLoginWin === authWin) socialLoginWin = null;
      finish({ cancelled: true });
    });
    authWin.once('ready-to-show', () => {
      authWin.show();
      authWin.focus();
    });

    // 필수 동의를 체크한 경우에만 현재 버전을 실어 보낸다. 서버는 신규
    // 가입 때만 검사·기록하고 기존 계정 로그인에는 소급 강제하지 않는다.
    const consentQuery = consent?.termsAgreed === true &&
        consent?.privacyAgreed === true &&
        consent?.termsVersion === TERMS_VERSION &&
        consent?.privacyVersion === PRIVACY_VERSION
      ? `&consent_terms_version=${TERMS_VERSION}` +
        `&consent_privacy_version=${PRIVACY_VERSION}&platform=desktop`
      : '';
    const startUrl = `${SOCIAL_API_BASE}/auth/oauth/${provider}/start` +
      `?redirect=${encodeURIComponent(SOCIAL_AUTH_CALLBACK_URL)}${consentQuery}`;
    authWin.loadURL(startUrl).catch(() => finish({ error: 'load_failed' }));
  });
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

function windowStatePath(): string {
  return path.join(app.getPath('userData'), 'window.json');
}

function loadSettings(): void {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ActivitySettings>;
    // 옛 설정의 allowAppName 같은 제거된 키는 버린다. 공유는 명시적으로 켠 경우에만 true.
    settings = {
      sharing:
        parsed.sharingDefaultV2 === true ? parsed.sharing === true : true,
      sharingDefaultV2: true,
      // 세부 기본값 숨김→켜짐: 표시 없는 기존 설정은 한 번 켜짐으로
      // 옮기고, 이후 직접 끈 선택은 표시가 있어 존중한다.
      detailSharing:
        parsed.detailDefaultV2 === true ? parsed.detailSharing === true : true,
      detailDefaultV2: true,
      manualStatus: typeof parsed.manualStatus === 'string' ? parsed.manualStatus : null,
    };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(): void {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
  } catch {
    // 저장 실패해도 앱은 계속 동작한다
  }
}

function loadAnchor(): WindowAnchor {
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), 'utf-8')) as WindowAnchor & {
      edge?: StageEdge;
      alwaysOnTop?: boolean;
    };
    if (parsed.edge === 'top' || parsed.edge === 'bottom' || parsed.edge === 'left' || parsed.edge === 'right') stageEdge = parsed.edge;
    if (typeof parsed.alwaysOnTop === 'boolean') alwaysOnTopPref = parsed.alwaysOnTop;
    if (typeof parsed.right === 'number' && typeof parsed.bottom === 'number') return parsed;
  } catch {
    /* 저장된 위치 없음 */
  }
  return defaultAnchor(screen.getPrimaryDisplay().workArea);
}

function workAreas(): Rect[] {
  return screen.getAllDisplays().map((d) => d.workArea);
}

/** 설정 화면 배치·트레이가 함께 쓰는 모니터 목록. current는 앵커가 가리키는 모니터다. */
function displayInfos(): DisplayInfo[] {
  if (!anchor) anchor = loadAnchor();
  const chosen = pickWorkArea(anchor, workAreas(), screen.getPrimaryDisplay().workArea);
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((display, i) => ({
    id: display.id,
    label: `모니터 ${i + 1}${display.id === primaryId ? ' (주)' : ''}`,
    width: display.workArea.width,
    height: display.workArea.height,
    primary: display.id === primaryId,
    current:
      chosen.x === display.workArea.x &&
      chosen.y === display.workArea.y &&
      chosen.width === display.workArea.width &&
      chosen.height === display.workArea.height,
  }));
}

/** 무대를 고른 모니터로 옮긴다(트레이 메뉴와 설정 화면 배치가 같은 경로를 쓴다). */
function selectDisplay(id: number): DisplayInfo[] {
  const display = screen.getAllDisplays().find((d) => d.id === id);
  if (display) {
    anchor = {
      right: display.workArea.x + display.workArea.width,
      bottom: display.workArea.y + display.workArea.height,
    };
    positionWindow();
    refreshTrayMenu();
  }
  return displayInfos();
}

/** 저장된 앵커가 가리키는 모니터의 전체 너비 하단 띠 경계. */
function currentStageBounds(): Rect {
  if (!anchor) anchor = loadAnchor();
  return stageWindowBounds(
    anchor,
    workAreas(),
    screen.getPrimaryDisplay().workArea,
    panelOpen,
    stageEdge,
  ).bounds;
}

function saveAnchorSoon(): void {
  if (saveAnchorTimer) clearTimeout(saveAnchorTimer);
  saveAnchorTimer = setTimeout(() => {
    if (!anchor) return;
    try {
      fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
      fs.writeFileSync(
        windowStatePath(),
        JSON.stringify({ ...anchor, edge: stageEdge, alwaysOnTop: alwaysOnTopPref }),
      );
    } catch {
      // 저장 실패해도 앱은 계속 동작한다
    }
  }, 300);
}

function currentActivity(): MyActivity {
  return {
    label: activityLabel(lastConfirmed, settings),
    previewLabel:
      lastConfirmed && lastConfirmed.kind === 'app' ? lastConfirmed.label : null,
    settings,
  };
}

function pushActivity(): void {
  win?.webContents.send('morak:activity', currentActivity());
  refreshTrayMenu();
}

interface ForegroundInfo {
  window: ForegroundWindow | null;
  /** 활동 공유가 켜져 있을 때만 읽는 프로세스 이름. 분류 직후 버린다 */
  processName: string | null;
}

/**
 * Windows 포그라운드 창의 사각형·클래스 이름을 읽는다(전체 화면 판정용).
 * 프로세스 이름은 활동 공유가 켜져 있을 때만 함께 읽는다. 창 제목은 읽지 않는다(§5.4).
 * 실패하면 null — 전체 화면 자동 숨김도, 활동 표시도 하지 않는 쪽으로 무해하게 폴백한다.
 */
// PowerShell 상주 헬퍼 1개를 재사용한다. 죽으면 백오프를 두고 다시 띄우고,
// 질의가 4초 안에 끝나지 않으면 프로세스를 버리고 다음 폴링에서 재시작한다.
let psHelper: ChildProcessWithoutNullStreams | null = null;
let psBuffer = '';
let psWaiter: ((lines: string[] | null) => void) | null = null;
let psFailures = 0;
let psRestartAt = 0;

function stopPsHelper(): void {
  const helper = psHelper;
  psHelper = null;
  psBuffer = '';
  if (psWaiter) {
    const waiter = psWaiter;
    psWaiter = null;
    waiter(null);
  }
  try {
    helper?.stdin.end();
    helper?.kill();
  } catch {
    /* 이미 죽었으면 무시 */
  }
}

function ensurePsHelper(): ChildProcessWithoutNullStreams | null {
  if (psHelper && !psHelper.killed && psHelper.exitCode === null) return psHelper;
  if (Date.now() < psRestartAt) return null;
  try {
    // 스크립트는 EncodedCommand로 넘겨 stdin을 질의 전용으로 비워 둔다.
    const encoded = Buffer.from(buildPsHelperScript(), 'utf16le').toString('base64');
    const helper = spawn(
      powershellPath(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true },
    );
    psHelper = helper;
    psBuffer = '';
    helper.stdout.setEncoding('utf-8');
    helper.stdout.on('data', (chunk: string) => {
      psBuffer += chunk;
      const lines = psBuffer.split(/\r?\n/);
      const sentinelAt = lines.findIndex((line) => line.trim() === PS_SENTINEL);
      if (sentinelAt < 0) {
        // 센티넬 없이 버퍼만 자라면 비정상 출력으로 보고 버린다.
        if (psBuffer.length > 8192) stopPsHelper();
        return;
      }
      const answer = lines.slice(0, sentinelAt);
      psBuffer = lines.slice(sentinelAt + 1).join('\n');
      psFailures = 0;
      if (psWaiter) {
        const waiter = psWaiter;
        psWaiter = null;
        waiter(answer);
      }
    });
    helper.on('error', () => {
      if (psHelper === helper) {
        psHelper = null;
        psFailures += 1;
        psRestartAt = Date.now() + psRestartDelayMs(psFailures);
      }
      if (psWaiter) {
        const waiter = psWaiter;
        psWaiter = null;
        waiter(null);
      }
    });
    helper.on('exit', () => {
      if (psHelper === helper) {
        psHelper = null;
        psFailures += 1;
        psRestartAt = Date.now() + psRestartDelayMs(psFailures);
      }
    });
    return helper;
  } catch {
    psFailures += 1;
    psRestartAt = Date.now() + psRestartDelayMs(psFailures);
    return null;
  }
}

function queryPsHelper(includeProcessName: boolean): Promise<string[] | null> {
  const helper = ensurePsHelper();
  if (!helper || psWaiter) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      // 응답이 없으면 헬퍼가 멈춘 것으로 보고 버린다(다음 폴링에서 재시작).
      psWaiter = null;
      psFailures += 1;
      psRestartAt = Date.now() + psRestartDelayMs(psFailures);
      stopPsHelper();
      resolve(null);
    }, 4000);
    psWaiter = (lines) => {
      clearTimeout(timer);
      resolve(lines);
    };
    try {
      helper.stdin.write(includeProcessName ? 'Q1\n' : 'Q0\n');
    } catch {
      clearTimeout(timer);
      psWaiter = null;
      resolve(null);
    }
  });
}

async function foregroundInfo(includeProcessName: boolean): Promise<ForegroundInfo> {
  if (process.platform !== 'win32') {
    return { window: null, processName: null };
  }
  const lines = await queryPsHelper(includeProcessName);
  const parsed = lines ? parsePsForeground(lines) : null;
  if (!parsed) return { window: null, processName: null };
  // GetWindowRect는 물리 픽셀, Electron 화면 좌표는 DIP — 변환을 시도하고 실패하면 원본 사용
  let rect = parsed.rect;
  try {
    rect = screen.screenToDipRect(win, rect);
  } catch {
    /* 원본 좌표로 판정 */
  }
  return {
    window: { rect, className: parsed.className },
    processName: includeProcessName ? parsed.processName : null,
  };
}

function applyVisibility(): void {
  if (!win) return;
  if (hideController.hidden) {
    win.hide();
  } else if (!win.isVisible()) {
    win.showInactive();
  }
  refreshTrayMenu();
}

async function pollOnce(): Promise<void> {
  // in-flight 가드: 이전 PowerShell 폴링이 끝나지 않았으면 이번 차례는
  // 건너뛴다(프로세스 중첩 방지). 멈춤/재시작 뒤 도착한 오래된
  // 결과는 버려 상태가 과거로 되돌아가지 않게 한다.
  const sequence = pollGate.tryBegin();
  if (sequence === null) return;
  const sharingAtStart = settings.sharing;
  try {
    const info = await foregroundInfo(sharingAtStart);
    if (!pollGate.isCurrent(sequence)) return;

    // 전체 화면 앱이 앞에 오면 자동으로 숨긴다. 감지 실패 시 아무 일도 하지 않는다.
    const fullscreen = isFullscreenCover(
      info.window,
      screen.getAllDisplays().map((d) => d.bounds),
    );
    const wasHidden = hideController.hidden;
    hideController.observeFullscreen(fullscreen);
    if (hideController.hidden !== wasHidden) applyVisibility();

    // 폴링 도중 공유가 꺼졌으면 이 결과로 활동을 되살리지 않는다.
    if (!sharingAtStart || !settings.sharing) return;
    // 분류 직후 원본 프로세스명은 버린다. 남는 것은 '○○ 하는 중' 문구뿐이다.
    const classification = classifyProcess(info.processName);
    const before = JSON.stringify(lastConfirmed);
    lastConfirmed = confirmer.observe(classification, Date.now());
    if (JSON.stringify(lastConfirmed) !== before) pushActivity();
  } finally {
    pollGate.finish(sequence);
  }
}

function startPolling(): void {
  stopPolling();
  // 전체 화면 감지는 활동 공유와 무관하게 Windows에서만 돈다(프로세스 이름은 공유 켜짐일 때만 읽음)
  if (process.platform !== 'win32') return;
  void pollOnce();
  pollTimer = setInterval(() => void pollOnce(), POLL_INTERVAL_MS);
}

function stopPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  pollGate.invalidate();
}

/**
 * 시스템 전체 무입력 시간(초). 상태 자동 판정(활동중/자리비움/오프라인)에 쓴다.
 * 활동 공유와 무관하게 항상 읽지만, 오가는 값은 초 단위 숫자뿐이라
 * 어떤 앱을 쓰는지는 알 수 없다. 실패하면 null — 렌더러는 이 창 안
 * 상호작용만으로 판정하는 쪽으로 폴백한다.
 */
function systemIdleSeconds(): number | null {
  try {
    const seconds = powerMonitor.getSystemIdleTime();
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  } catch {
    return null;
  }
}

function pushSystemIdle(): void {
  const seconds = systemIdleSeconds();
  if (seconds !== null) win?.webContents.send('morak:system-idle', seconds);
}

function startIdlePush(): void {
  stopIdlePush();
  pushSystemIdle();
  idleTimer = setInterval(pushSystemIdle, 10_000);
}

function stopIdlePush(): void {
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = null;
}

function applySettings(patch: Partial<ActivitySettings>): MyActivity {
  const wasSharing = settings.sharing;
  settings = { ...settings, ...patch };
  saveSettings();
  if (!settings.sharing) {
    confirmer.reset();
    lastConfirmed = null;
  }
  pushActivity();
  // 공유를 켠 순간에는 다음 폴링(최대 5초)을 기다리지 않고 바로 감지한다.
  if (!wasSharing && settings.sharing) void pollOnce();
  return currentActivity();
}

/**
 * 무대를 앵커가 가리키는 모니터의 전체 너비 하단 띠로 배치한다.
 * 모니터가 사라졌으면 주 모니터로 돌아오고, 확정된 모니터를 앵커로 저장해
 * 재실행·모니터 구성 변경 뒤에도 같은 화면에 뜬다.
 */
function positionWindow(): void {
  if (!win) return;
  const bounds = currentStageBounds();
  anchor = anchorFromBounds(bounds);
  saveAnchorSoon();
  win.setBounds(bounds);
}

function createWindow(): void {
  panelOpen = process.env.MORAK_PANEL === '1' || Boolean(process.env.MORAK_QUERY);
  anchor = loadAnchor();
  const initialBounds = currentStageBounds();
  win = new BrowserWindow({
    ...initialBounds,
    transparent: true,
    frame: false,
    alwaysOnTop: alwaysOnTopPref,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // preload는 contextBridge/ipcRenderer만 쓰므로 샌드박스에서 동작한다.
      sandbox: true,
    },
  });
  // 기본은 클릭 통과. 캐릭터/패널 위에서만 렌더러가 상호작용을 켠다.
  win.setIgnoreMouseEvents(true, { forward: true });
  if (alwaysOnTopPref) win.setAlwaysOnTop(true, 'screen-saver');
  // 스크린샷·화면 캡처에도 캐릭터가 찍혀야 한다. 캡처 제외(content
  // protection)를 켜면 캡처 도구에서 캐릭터만 사라져 보이므로 끈다.
  win.setContentProtection(false);
  positionWindow();

  // 무대는 전체 너비 띠라 드래그로 옮기지 않는다. 모니터 선택은 설정 화면 배치와 트레이 메뉴에서 한다.

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  // 탐색 가드: 무대 창은 자기 화면 밖으로 나가지 않고 새 창도 열지 않는다.
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, devUrl)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (!devUrl) {
    // CSP: 패키징된 렌더러는 자기 파일, data/blob 이미지, UnM
    // API(로그인·그룹·첨부)만 쓴다.
    // (개발 서버는 HMR 인라인 스크립트 때문에 제외한다.)
    const csp = [
      "default-src 'self' file: data: blob:",
      "script-src 'self' file:",
      "style-src 'self' file: 'unsafe-inline'",
      "img-src 'self' file: data: blob:",
      "font-src 'self' file: data:",
      "connect-src 'self' file: https://morakmorak-api.minminy1346.workers.dev",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
    win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [csp],
        },
      });
    });
  }
  const query = process.env.MORAK_QUERY ?? (panelOpen ? 'panel=1' : '');
  if (devUrl) {
    void win.loadURL(query ? `${devUrl}?${query}` : devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'), {
      search: query || undefined,
    });
  }

  // 업데이트 직후 크래시 루프 감시 해제: 렌더러가 뜨고 일정 시간
  // 살아 있으면 정상 실행으로 보고 부팅 마커와 .bak을 지운다.
  win.webContents.once('did-finish-load', () => {
    const timer = setTimeout(markBootHealthy, BOOT_HEALTHY_AFTER_MS);
    timer.unref?.();
  });

  const shot = process.env.MORAK_SCREENSHOT;
  if (shot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await win!.webContents.capturePage();
          fs.writeFileSync(shot, image.toPNG());
        } finally {
          app.quit();
        }
      }, 2000);
    });
  }
}

function refreshTrayMenu(): void {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: panelOpen ? '패널 닫기' : '패널 열기',
        click: () => {
          if (hideController.hidden) {
            hideController.toggleManual();
            applyVisibility();
          }
          win?.webContents.send('morak:toggle-panel');
        },
      },
      {
        label: hideController.hidden
          ? '캐릭터 다시 보이기 (Ctrl+Alt+M)'
          : '캐릭터 숨기기 (Ctrl+Alt+M)',
        click: () => {
          hideController.toggleManual();
          applyVisibility();
        },
      },
      {
        label: '채팅 입력 (Ctrl+Alt+I)',
        click: () => {
          if (hideController.hidden) {
            hideController.toggleManual();
            applyVisibility();
          }
          win?.focus();
          win?.webContents.send('morak:focus-chat');
        },
      },
      {
        label: '최근 기록 (Ctrl+Alt+H)',
        click: () => {
          if (hideController.hidden) {
            hideController.toggleManual();
            applyVisibility();
          }
          win?.focus();
          win?.webContents.send('morak:toggle-history');
        },
      },
      { type: 'separator' },
      {
        label: '내 활동 공유 (앱 이름, 호버할 때만)',
        type: 'checkbox',
        checked: settings.sharing,
        click: (item) => applySettings({ sharing: item.checked }),
      },
      {
        label: '세부 활동 보이기 (곡명 등, 눈 토글)',
        type: 'checkbox',
        checked: settings.detailSharing,
        click: (item) => applySettings({ detailSharing: item.checked }),
      },
      ...(screen.getAllDisplays().length > 1
        ? [
            { type: 'separator' as const },
            {
              label: '무대 모니터',
              submenu: displayInfos().map((display) => ({
                label: `${display.label} · ${display.width}×${display.height}`,
                type: 'radio' as const,
                checked: display.current,
                click: () => selectDisplay(display.id),
              })),
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: '업데이트 확인',
        click: () => void checkForUpdates(true),
      },
      { label: 'UnM 종료', click: () => app.quit() },
    ]),
  );
}

function createTray(): void {
  const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('UnM — 혼자가 아니라, 옆자리에서 함께');
  tray.on('click', () => {
    if (hideController.hidden) {
      hideController.toggleManual();
      applyVisibility();
    }
    win?.webContents.send('morak:toggle-panel');
  });
  refreshTrayMenu();
}

app.whenReady().then(() => {
  // 업데이트 직후 크래시 루프면 이전 버전(.bak)으로 복원하고 재시작한다.
  if (restoreIfBootLoop()) return;
  // 지난번에 받아 둔 업데이트가 있으면 창을 만들기 전에 적용하고
  // 재시작한다(도우미가 교체 후 다시 켠다).
  if (applyStagedUpdateOnLaunch()) return;
  loadSettings();
  ipcMain.handle('morak:get-activity', () => currentActivity());
  ipcMain.handle('morak:set-settings', (_e, patch: Partial<ActivitySettings>) =>
    applySettings(patch),
  );
  ipcMain.handle('morak:get-system-idle', () => systemIdleSeconds());
  ipcMain.on('morak:set-interactive', (_e, interactive: boolean) => {
    win?.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on('morak:set-panel-open', (_e, open: boolean) => {
    panelOpen = open;
    positionWindow();
    refreshTrayMenu();
  });
  ipcMain.on('morak:set-stage-edge', (_e, edge: StageEdge) => {
    if (edge !== 'bottom' && edge !== 'top' && edge !== 'left' && edge !== 'right') return;
    stageEdge = edge;
    positionWindow();
  });
  ipcMain.on('morak:set-always-on-top', (_e, on: boolean) => {
    alwaysOnTopPref = Boolean(on);
    if (alwaysOnTopPref) win?.setAlwaysOnTop(true, 'screen-saver');
    else win?.setAlwaysOnTop(false);
    saveAnchorSoon();
  });
  ipcMain.on('morak:set-launch-at-login', (_e, on: boolean) => {
    // Windows 로그인 항목. 다른 OS에서는 Electron이 지원하는 범위에서만 동작한다.
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(on) });
    } catch {
      /* 지원하지 않는 환경이면 무시 */
    }
  });
  ipcMain.on('morak:hide-window', () => {
    if (!hideController.hidden) {
      hideController.toggleManual();
      applyVisibility();
    }
  });
  ipcMain.on('morak:quit', () => app.quit());
  // 토큰 IPC는 자기 창에서 온 것만 받는다.
  const fromOwnWindow = (e: Electron.IpcMainInvokeEvent) =>
    win !== null && e.sender === win.webContents;
  ipcMain.handle('morak:get-auth-token', (e) => (fromOwnWindow(e) ? readAuthToken() : null));
  ipcMain.handle('morak:set-auth-token', (e, token: unknown) =>
    fromOwnWindow(e) ? writeAuthToken(token) : false);
  ipcMain.handle('morak:clear-auth-token', (e) => {
    if (fromOwnWindow(e)) clearAuthTokenFile();
  });
  ipcMain.handle('morak:social-login', (e, provider: unknown, consent: unknown) => {
    if (!fromOwnWindow(e)) return { error: 'forbidden' } satisfies SocialLoginResult;
    if (provider !== 'kakao' && provider !== 'google') {
      return { error: 'bad_provider' } satisfies SocialLoginResult;
    }
    const c = consent as Partial<RequiredConsent> | null;
    const checked = c?.termsAgreed === true && c?.privacyAgreed === true &&
        c?.termsVersion === TERMS_VERSION && c?.privacyVersion === PRIVACY_VERSION
      ? {
          termsAgreed: true, privacyAgreed: true,
          termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION,
        }
      : undefined;
    return openSocialLoginWindow(provider, checked);
  });
  ipcMain.handle('morak:get-displays', () => displayInfos());
  ipcMain.handle('morak:select-display', (_e, id: unknown) =>
    typeof id === 'number' ? selectDisplay(id) : displayInfos(),
  );
  ipcMain.on('morak:open-external', (_e, url: unknown) => {
    // 사용자가 직접 누른 세부 링크·약관 등만 기본 브라우저로 연다. 소셜 로그인은 앱 안 창에서 한다.
    if (typeof url === 'string' && isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
  });

  createWindow();
  createTray();
  scheduleUpdateChecks();
  startPolling();
  startIdlePush();
  // 잠금 해제·절전 복귀 직후에는 다음 주기를 기다리지 않고 바로 활동중으로 돌아오게 한다
  powerMonitor.on('unlock-screen', pushSystemIdle);
  powerMonitor.on('resume', pushSystemIdle);

  // 전역 단축키. 등록 실패(다른 앱과 충돌)해도 앱은 계속 동작한다.
  const showWindow = () => {
    if (hideController.hidden) {
      hideController.toggleManual();
      applyVisibility();
    }
  };
  const shortcuts: [string, () => void][] = [
    [
      HIDE_SHORTCUT,
      () => {
        hideController.toggleManual();
        applyVisibility();
      },
    ],
    [
      'CommandOrControl+Alt+I',
      () => {
        showWindow();
        win?.focus();
        win?.webContents.send('morak:focus-chat');
      },
    ],
    [
      'CommandOrControl+Alt+H',
      () => {
        showWindow();
        win?.focus();
        win?.webContents.send('morak:toggle-history');
      },
    ],
    ...([1, 2, 3] as const).map(
      (n): [string, () => void] => [
        `CommandOrControl+Alt+${n}`,
        () => {
          showWindow();
          win?.webContents.send('morak:switch-group', n - 1);
        },
      ],
    ),
  ];
  for (const [accelerator, handler] of shortcuts) {
    if (!globalShortcut.register(accelerator, handler)) {
      console.warn(`단축키(${accelerator}) 등록 실패 — 다른 앱과 충돌했을 수 있어요.`);
    }
  }

  // 모니터 구성 변경 시 같은 모니터(없으면 주 모니터)의 띠로 재배치
  const reposition = () => {
    positionWindow();
    refreshTrayMenu();
  };
  screen.on('display-added', reposition);
  screen.on('display-removed', reposition);
  screen.on('display-metrics-changed', reposition);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopUpdateChecks();
  stopPolling();
  stopPsHelper();
  clearBootMarkerOnCleanQuit();
  stopIdlePush();
});

app.on('window-all-closed', () => {
  // 트레이 상주 앱: 창이 닫혀도 종료하지 않는다
});
