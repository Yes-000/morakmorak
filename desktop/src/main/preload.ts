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
  setInteractive: (interactive) => ipcRenderer.send('morak:set-interactive', interactive),
  setPanelOpen: (open) => ipcRenderer.send('morak:set-panel-open', open),
  quit: () => ipcRenderer.send('morak:quit'),
};

contextBridge.exposeInMainWorld('morak', bridge);

// 트레이에서 패널 토글 요청이 오면 렌더러가 듣는 DOM 이벤트로 바꾼다
ipcRenderer.on('morak:toggle-panel', () => {
  window.dispatchEvent(new CustomEvent('morak:toggle-panel'));
});
