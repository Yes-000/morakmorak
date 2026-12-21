import { contextBridge, ipcRenderer } from 'electron';
import type { ActivitySettings, MorakBridge, MyActivity } from '../shared/types';

const bridge: MorakBridge = {
  getActivity: () => ipcRenderer.invoke('morak:get-activity'),
  onActivity: (cb) => {
    const listener = (_e: unknown, a: MyActivity) => cb(a);
    ipcRenderer.on('morak:activity', listener);
    return () => ipcRenderer.removeListener('morak:activity', listener);
  },
  setSettings: (patch: Partial<ActivitySettings>) =>
    ipcRenderer.invoke('morak:set-settings', patch),
  getSystemIdleSeconds: () => ipcRenderer.invoke('morak:get-system-idle'),
  onSystemIdleSeconds: (cb) => {
    const listener = (_e: unknown, idleSeconds: number) => cb(idleSeconds);
    ipcRenderer.on('morak:system-idle', listener);
    return () => ipcRenderer.removeListener('morak:system-idle', listener);
  },
  setInteractive: (interactive) => ipcRenderer.send('morak:set-interactive', interactive),
  setPanelOpen: (open) => ipcRenderer.send('morak:set-panel-open', open),
  setStageEdge: (edge) => ipcRenderer.send('morak:set-stage-edge', edge),
  setAlwaysOnTop: (on) => ipcRenderer.send('morak:set-always-on-top', on),
  setLaunchAtLogin: (on) => ipcRenderer.send('morak:set-launch-at-login', on),
  hideWindow: () => ipcRenderer.send('morak:hide-window'),
  quit: () => ipcRenderer.send('morak:quit'),
  openExternal: (url) => ipcRenderer.send('morak:open-external', url),
  getDisplays: () => ipcRenderer.invoke('morak:get-displays'),
  selectDisplay: (id) => ipcRenderer.invoke('morak:select-display', id),
  getAuthToken: () => ipcRenderer.invoke('morak:get-auth-token'),
  setAuthToken: (token) => ipcRenderer.invoke('morak:set-auth-token', token),
  clearAuthToken: () => ipcRenderer.invoke('morak:clear-auth-token'),
  openSocialLogin: (provider, consent) =>
    ipcRenderer.invoke('morak:social-login', provider, consent),
};

contextBridge.exposeInMainWorld('morak', bridge);

// 트레이·전역 단축키 요청을 렌더러가 듣는 DOM 이벤트로 바꾼다
for (const channel of [
  'morak:toggle-panel',
  'morak:focus-chat',
  'morak:toggle-history',
] as const) {
  ipcRenderer.on(channel, () => {
    window.dispatchEvent(new CustomEvent(channel));
  });
}
ipcRenderer.on('morak:switch-group', (_e, index: number) => {
  window.dispatchEvent(new CustomEvent('morak:switch-group', { detail: index }));
});
