// Windows 포그라운드 감지용 PowerShell 상주 헬퍼(순수 로직).
//
// 이전에는 5초 폴링마다 powershell.exe를 새로 띄워 Add-Type 컴파일까지
// 반복했다. 이제 프로세스 1개를 상주시켜 stdin으로 질의(Q0/Q1)를 보내고
// stdout으로 답을 받는다. Q1일 때만 프로세스 이름을 함께 읽는다
// (활동 공유가 켜진 경우). 창 제목은 읽지 않는다.
// 실행 파일은 PATH가 아니라 SystemRoot 기준 절대경로로 띄운다.

export const PS_SENTINEL = '__UNM_END__';

/** SystemRoot 기준 powershell.exe 절대경로. */
export function powershellPath(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.WINDIR || 'C:\\Windows';
  return `${root.replace(/[\\/]+$/, '')}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
}

/** 헬퍼 재시작 백오프: 1초에서 시작해 최대 60초까지 늘린다. */
export function psRestartDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return 0;
  return Math.min(60_000, 1000 * 2 ** (consecutiveFailures - 1));
}

/** 상주 헬퍼 스크립트. stdin 한 줄(Q0/Q1)마다 6줄 + 센티넬을 출력한다. */
export function buildPsHelperScript(): string {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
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
    'while (($line = [Console]::In.ReadLine()) -ne $null) {',
    '  $h = [MorakFg]::GetForegroundWindow()',
    '  $rect = New-Object MorakFg+RECT',
    '  [void][MorakFg]::GetWindowRect($h, [ref]$rect)',
    '  $sb = New-Object System.Text.StringBuilder 256',
    '  [void][MorakFg]::GetClassName($h, $sb, 256)',
    '  [Console]::Out.WriteLine($sb.ToString())',
    '  [Console]::Out.WriteLine($rect.Left)',
    '  [Console]::Out.WriteLine($rect.Top)',
    '  [Console]::Out.WriteLine($rect.Right)',
    '  [Console]::Out.WriteLine($rect.Bottom)',
    "  if ($line -eq 'Q1') {",
    '    $pid2 = 0',
    '    [void][MorakFg]::GetWindowThreadProcessId($h, [ref]$pid2)',
    '    $name = $null',
    '    if ($pid2 -gt 0) { $name = (Get-Process -Id $pid2 -ErrorAction SilentlyContinue).ProcessName }',
    '    [Console]::Out.WriteLine($name)',
    '  } else {',
    "    [Console]::Out.WriteLine('')",
    '  }',
    `  [Console]::Out.WriteLine('${PS_SENTINEL}')`,
    '  [Console]::Out.Flush()',
    '}',
  ].join('\n');
}

export interface PsForeground {
  className: string;
  rect: { x: number; y: number; width: number; height: number };
  processName: string | null;
}

/**
 * 센티넬 앞 6줄(클래스, L, T, R, B, 프로세스명)을 해석한다.
 * 형식이 어긋나면 null(감지 실패로 무해하게 폴백).
 */
export function parsePsForeground(lines: string[]): PsForeground | null {
  if (lines.length < 6) return null;
  const [className, left, top, right, bottom, processName] = lines.map((s) => s.trim());
  const nums = [left, top, right, bottom].map(Number);
  if (!className || nums.some((n) => Number.isNaN(n))) return null;
  return {
    className,
    rect: { x: nums[0], y: nums[1], width: nums[2] - nums[0], height: nums[3] - nums[1] },
    processName: processName ? processName : null,
  };
}
