import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  nativeImage,
  globalShortcut,
} from 'electron';
import { execFile } from 'node:child_process';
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
  isFullscreenCover,
  pickWorkArea,
  stageWindowBounds,
} from './windowLogic';
import { ActivitySettings, DEFAULT_SETTINGS, MyActivity } from '../shared/types';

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
let saveAnchorTimer: NodeJS.Timeout | null = null;
const hideController = new HideController();

// 스크린샷/개발 확인용: 사용자 데이터 폴더를 분리할 수 있다
if (process.env.MORAK_USER_DATA) {
  app.setPath('userData', process.env.MORAK_USER_DATA);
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
    settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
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
    if (parsed.edge === 'top' || parsed.edge === 'bottom') stageEdge = parsed.edge;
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
    previewCategory:
      lastConfirmed && lastConfirmed.kind === 'known' ? lastConfirmed.category : null,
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
function foregroundInfo(includeProcessName: boolean): Promise<ForegroundInfo> {
  if (process.platform !== 'win32') {
    return Promise.resolve({ window: null, processName: null });
  }
  const lines = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'using System.Text;',
    'public class MorakFg {',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);',
    '  [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, StringBuilder name, int max);',
    '  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
    '}',
    '"@',
    '$h = [MorakFg]::GetForegroundWindow()',
    '$rect = New-Object MorakFg+RECT',
    '[void][MorakFg]::GetWindowRect($h, [ref]$rect)',
    '$sb = New-Object System.Text.StringBuilder 256',
    '[void][MorakFg]::GetClassName($h, $sb, 256)',
    'Write-Output $sb.ToString()',
    'Write-Output $rect.Left',
    'Write-Output $rect.Top',
    'Write-Output $rect.Right',
    'Write-Output $rect.Bottom',
  ];
  if (includeProcessName) {
    lines.push(
      '$pid2 = 0',
      '[void][MorakFg]::GetWindowThreadProcessId($h, [ref]$pid2)',
      'if ($pid2 -gt 0) { (Get-Process -Id $pid2 -ErrorAction SilentlyContinue).ProcessName }',
    );
  }
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', lines.join('\n')],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve({ window: null, processName: null });
        const out = stdout.trim().split(/\r?\n/).map((s) => s.trim());
        const [className, left, top, right, bottom, processName] = out;
        const nums = [left, top, right, bottom].map(Number);
        if (!className || nums.some((n) => Number.isNaN(n))) {
          return resolve({ window: null, processName: null });
        }
        // GetWindowRect는 물리 픽셀, Electron 화면 좌표는 DIP — 변환을 시도하고 실패하면 원본 사용
        let rect = {
          x: nums[0],
          y: nums[1],
          width: nums[2] - nums[0],
          height: nums[3] - nums[1],
        };
        try {
          rect = screen.screenToDipRect(win, rect);
        } catch {
          /* 원본 좌표로 판정 */
        }
        resolve({
          window: { rect, className },
          processName: processName ? processName : null,
        });
      },
    );
  });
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
  const info = await foregroundInfo(settings.sharing);

  // 전체 화면 앱이 앞에 오면 자동으로 숨긴다. 감지 실패 시 아무 일도 하지 않는다.
  const fullscreen = isFullscreenCover(
    info.window,
    screen.getAllDisplays().map((d) => d.bounds),
  );
  const wasHidden = hideController.hidden;
  hideController.observeFullscreen(fullscreen);
  if (hideController.hidden !== wasHidden) applyVisibility();

  if (!settings.sharing) return;
  // 분류 직후 원본 프로세스명은 버린다. 남는 것은 카테고리/허용 라벨뿐이다.
  const classification = classifyProcess(info.processName);
  const before = JSON.stringify(lastConfirmed);
  lastConfirmed = confirmer.observe(classification, Date.now());
  if (JSON.stringify(lastConfirmed) !== before) pushActivity();
}

function startPolling(): void {
  stopPolling();
  // 전체 화면 감지는 활동 공유와 무관하게 Windows에서만 돈다(프로세스 이름은 공유 켜짐일 때만 읽음)
  if (process.platform !== 'win32') return;
  void pollOnce();
  pollTimer = setInterval(() => void pollOnce(), 2000);
}

function stopPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function applySettings(patch: Partial<ActivitySettings>): MyActivity {
  settings = { ...settings, ...patch };
  saveSettings();
  if (!settings.sharing) {
    confirmer.reset();
    lastConfirmed = null;
  }
  pushActivity();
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
    },
  });
  // 기본은 클릭 통과. 캐릭터/패널 위에서만 렌더러가 상호작용을 켠다.
  win.setIgnoreMouseEvents(true, { forward: true });
  if (alwaysOnTopPref) win.setAlwaysOnTop(true, 'screen-saver');
  // 화면 공유 캡처에서 제외 시도 (Windows). 완벽히 안 보인다고 약속하지 않는다(§6.5).
  if (process.platform === 'win32') win.setContentProtection(true);
  positionWindow();

  // 무대는 전체 너비 띠라 드래그로 옮기지 않는다. 모니터 선택은 트레이 메뉴에서 한다.

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const query = process.env.MORAK_QUERY ?? (panelOpen ? 'panel=1' : '');
  if (devUrl) {
    void win.loadURL(query ? `${devUrl}?${query}` : devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'), {
      search: query || undefined,
    });
  }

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
        label: '내 활동 공유',
        type: 'checkbox',
        checked: settings.sharing,
        click: (item) => applySettings({ sharing: item.checked }),
      },
      {
        label: '앱 이름까지 표시 (허용 목록만)',
        type: 'checkbox',
        checked: settings.allowAppName,
        enabled: settings.sharing,
        click: (item) => applySettings({ allowAppName: item.checked }),
      },
      ...(screen.getAllDisplays().length > 1
        ? [
            { type: 'separator' as const },
            {
              label: '무대 모니터',
              submenu: screen.getAllDisplays().map((display, i) => {
                const primary = display.id === screen.getPrimaryDisplay().id;
                const chosen =
                  anchor === null
                    ? null
                    : pickWorkArea(anchor, workAreas(), screen.getPrimaryDisplay().workArea);
                const current =
                  chosen !== null &&
                  chosen.x === display.workArea.x &&
                  chosen.y === display.workArea.y &&
                  chosen.width === display.workArea.width &&
                  chosen.height === display.workArea.height;
                return {
                  label: `모니터 ${i + 1}${primary ? ' (주)' : ''} · ${display.workArea.width}×${display.workArea.height}`,
                  type: 'radio' as const,
                  checked: current,
                  click: () => {
                    anchor = {
                      right: display.workArea.x + display.workArea.width,
                      bottom: display.workArea.y + display.workArea.height,
                    };
                    positionWindow();
                    refreshTrayMenu();
                  },
                };
              }),
            },
          ]
        : []),
      { type: 'separator' },
      { label: '모락모락 종료', click: () => app.quit() },
    ]),
  );
}

function createTray(): void {
  const iconPath = path.join(app.getAppPath(), 'assets', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('모락모락 — 결정은 미루고, 옆자리는 지킨다');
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
  loadSettings();
  ipcMain.handle('morak:get-activity', () => currentActivity());
  ipcMain.handle('morak:set-settings', (_e, patch: Partial<ActivitySettings>) =>
    applySettings(patch),
  );
  ipcMain.on('morak:set-interactive', (_e, interactive: boolean) => {
    win?.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on('morak:set-panel-open', (_e, open: boolean) => {
    panelOpen = open;
    positionWindow();
    refreshTrayMenu();
  });
  ipcMain.on('morak:set-stage-edge', (_e, edge: StageEdge) => {
    if (edge !== 'bottom' && edge !== 'top') return;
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

  createWindow();
  createTray();
  startPolling();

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
  stopPolling();
});

app.on('window-all-closed', () => {
  // 트레이 상주 앱: 창이 닫혀도 종료하지 않는다
});
