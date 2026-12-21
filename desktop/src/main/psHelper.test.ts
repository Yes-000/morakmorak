import { describe, expect, it } from 'vitest';
import {
  buildPsHelperScript,
  parsePsForeground,
  powershellPath,
  psRestartDelayMs,
} from './psHelper';

describe('psHelper', () => {
  it('powershell 절대경로를 SystemRoot 기준으로 만든다', () => {
    expect(powershellPath({ SystemRoot: 'D:\\Windows' })).toBe(
      'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    expect(powershellPath({})).toContain('System32\\WindowsPowerShell');
  });

  it('재시작 백오프는 1초에서 60초 상한까지 늘어난다', () => {
    expect(psRestartDelayMs(0)).toBe(0);
    expect(psRestartDelayMs(1)).toBe(1000);
    expect(psRestartDelayMs(3)).toBe(4000);
    expect(psRestartDelayMs(20)).toBe(60_000);
  });

  it('스크립트는 상주 루프와 센티넬을 포함하고 창 제목을 읽지 않는다', () => {
    const script = buildPsHelperScript();
    expect(script).toContain('ReadLine');
    expect(script).toContain('__UNM_END__');
    expect(script).not.toContain('GetWindowText');
  });

  it('6줄 출력을 해석하고 깨진 출력은 null이다', () => {
    expect(parsePsForeground(['Chrome_WidgetWin_1', '0', '0', '1920', '1080', 'chrome']))
      .toEqual({
        className: 'Chrome_WidgetWin_1',
        rect: { x: 0, y: 0, width: 1920, height: 1080 },
        processName: 'chrome',
      });
    expect(parsePsForeground(['', '0', '0', '1', '1', ''])).toBeNull();
    expect(parsePsForeground(['x', 'a', '0', '1', '1', ''])).toBeNull();
  });
});
