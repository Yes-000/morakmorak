// Vite 개발 서버를 띄우고 준비되면 Electron을 실행한다.
import { spawn } from 'node:child_process';

const vite = spawn('npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' });
let electron = null;

async function waitForServer(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* 아직 안 떴음 */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

const url = 'http://localhost:5174';
if (await waitForServer(url)) {
  // 메인 프로세스 컴파일 후 Electron 실행
  const tsc = spawn('npx', ['tsc', '-p', 'tsconfig.main.json'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  tsc.on('exit', (code) => {
    if (code !== 0) { vite.kill(); process.exit(code ?? 1); }
    electron = spawn('npx', ['electron', '.'], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, VITE_DEV_SERVER_URL: url },
    });
    electron.on('exit', () => { vite.kill(); process.exit(0); });
  });
} else {
  console.error('Vite 개발 서버가 뜨지 않았습니다.');
  vite.kill();
  process.exit(1);
}

process.on('SIGINT', () => { electron?.kill(); vite.kill(); process.exit(0); });
