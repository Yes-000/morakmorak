import { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } from 'electron';
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ActivityConfirmer, activityLabel, classifyProcess } from './activity';
import { ActivitySettings, DEFAULT_SETTINGS, MyActivity } from '../shared/types';

const STAGE_HEIGHT = 252;
const PANEL_HEIGHT = 712;
const WIDTH = 620;

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let settings: ActivitySettings = { ...DEFAULT_SETTINGS };
let panelOpen = false;
const confirmer = new ActivityConfirmer();
let lastConfirmed: ReturnType<ActivityConfirmer['observe']> = null;
let pollTimer: NodeJS.Timeout | null = null;

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json');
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

/**
 * Windows 포그라운드 프로세스 이름만 읽는다. 창 제목은 읽지 않는다(§5.4).
 * 실패하면 null — 렌더러는 수동 상태로 폴백한다.
 */
function foregroundProcessName(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const script = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public class MorakFg {',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '}',
    '"@',
    '$h = [MorakFg]::GetForegroundWindow()',
    '$pid2 = 0',
    '[void][MorakFg]::GetWindowThreadProcessId($h, [ref]$pid2)',
    'if ($pid2 -gt 0) { (Get-Process -Id $pid2 -ErrorAction SilentlyContinue).ProcessName }',
  ].join('\n');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        if (err) return resolve(null);
        const name = stdout.trim().split(/\r?\n/).pop()?.trim();
        resolve(name ? name : null);
      },
    );
  });
}

async function pollOnce(): Promise<void> {
  if (!settings.sharing) return;
  const name = await foregroundProcessName();
  // 분류 직후 원본 프로세스명은 버린다. 남는 것은 카테고리/허용 라벨뿐이다.
  const classification = classifyProcess(name);
  const before = JSON.stringify(lastConfirmed);
  lastConfirmed = confirmer.observe(classification, Date.now());
  if (JSON.stringify(lastConfirmed) !== before) pushActivity();
}

function startPolling(): void {
  stopPolling();
  if (!settings.sharing) return;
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
    stopPolling();
  } else {
    startPolling();
  }
  pushActivity();
  return currentActivity();
}

function positionWindow(): void {
  if (!win) return;
  const { workArea } = screen.getPrimaryDisplay();
  const height = panelOpen ? PANEL_HEIGHT : STAGE_HEIGHT;
  win.setBounds({
    x: workArea.x + workArea.width - WIDTH - 12,
    y: workArea.y + workArea.height - height - 8,
    width: WIDTH,
    height,
  });
}

function createWindow(): void {
  panelOpen = process.env.MORAK_PANEL === '1';
  win = new BrowserWindow({
    width: WIDTH,
    height: panelOpen ? PANEL_HEIGHT : STAGE_HEIGHT,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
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
  win.setAlwaysOnTop(true, 'screen-saver');
  // 화면 공유 캡처에서 제외 시도 (Windows). 완벽히 안 보인다고 약속하지 않는다(§6.5).
  if (process.platform === 'win32') win.setContentProtection(true);
  positionWindow();

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const query = panelOpen ? '?panel=1' : '';
  if (devUrl) {
    void win.loadURL(`${devUrl}${query}`);
  } else {
    void win.loadFile(path.join(__dirname, '..', '..', 'dist-renderer', 'index.html'), {
      search: panelOpen ? 'panel=1' : undefined,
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
      }, 1600);
    });
  }
}

function refreshTrayMenu(): void {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: panelOpen ? '패널 닫기' : '패널 열기',
        click: () => win?.webContents.send('morak:toggle-panel'),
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
  tray.on('click', () => win?.webContents.send('morak:toggle-panel'));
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
  ipcMain.on('morak:quit', () => app.quit());

  createWindow();
  createTray();
  if (settings.sharing) startPolling();
});

app.on('window-all-closed', () => {
  // 트레이 상주 앱: 창이 닫혀도 종료하지 않는다
});
