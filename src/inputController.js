const { spawn } = require('child_process');

/**
 * Ultra-low-latency Windows mouse & keyboard controller using a persistent PowerShell
 * process backed by Win32 user32.dll.
 * Uses a fast pipe-delimited protocol (no JSON parsing overhead) and caches screen metrics.
 */
class InputController {
  constructor() {
    this.ps = null;
    this.ready = false;
  }

  start() {
    if (this.ps || process.platform !== 'win32') return;

    const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class WinInput {
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    public const uint MOUSEEVENTF_LEFTDOWN   = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP     = 0x0004;
    public const uint MOUSEEVENTF_RIGHTDOWN  = 0x0008;
    public const uint MOUSEEVENTF_RIGHTUP    = 0x0010;
    public const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    public const uint MOUSEEVENTF_MIDDLEUP   = 0x0040;
    public const uint MOUSEEVENTF_WHEEL      = 0x0800;
    public const uint KEYEVENTF_KEYUP        = 0x0002;
    public const uint KEYEVENTF_EXTENDEDKEY  = 0x0001;
}
"@

$inv = [System.Globalization.CultureInfo]::InvariantCulture
$w = [WinInput]::GetSystemMetrics(0)
$h = [WinInput]::GetSystemMetrics(1)

[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ($line.Length -eq 0) { continue }
    $p = $line.Split('|')
    $t = $p[0]
    if ($t -eq 'm') {
        $x = [int]([double]::Parse($p[1], $inv) * $w)
        $y = [int]([double]::Parse($p[2], $inv) * $h)
        [WinInput]::SetCursorPos($x, $y) | Out-Null
    }
    elseif ($t -eq 'd') {
        $x = [int]([double]::Parse($p[1], $inv) * $w)
        $y = [int]([double]::Parse($p[2], $inv) * $h)
        [WinInput]::SetCursorPos($x, $y) | Out-Null
        $b = [int]$p[3]
        $flag = if ($b -eq 2) { [WinInput]::MOUSEEVENTF_RIGHTDOWN } elseif ($b -eq 1) { [WinInput]::MOUSEEVENTF_MIDDLEDOWN } else { [WinInput]::MOUSEEVENTF_LEFTDOWN }
        [WinInput]::mouse_event($flag, 0, 0, 0, [UIntPtr]::Zero)
    }
    elseif ($t -eq 'u') {
        $b = [int]$p[1]
        $flag = if ($b -eq 2) { [WinInput]::MOUSEEVENTF_RIGHTUP } elseif ($b -eq 1) { [WinInput]::MOUSEEVENTF_MIDDLEUP } else { [WinInput]::MOUSEEVENTF_LEFTUP }
        [WinInput]::mouse_event($flag, 0, 0, 0, [UIntPtr]::Zero)
    }
    elseif ($t -eq 'w') {
        [WinInput]::mouse_event([WinInput]::MOUSEEVENTF_WHEEL, 0, 0, [int]$p[1], [UIntPtr]::Zero)
    }
    elseif ($t -eq 'kd') {
        $flags = if ($p[2] -eq '1') { [WinInput]::KEYEVENTF_EXTENDEDKEY } else { [uint32]0 }
        [WinInput]::keybd_event([byte]$p[1], 0, $flags, [UIntPtr]::Zero)
    }
    elseif ($t -eq 'ku') {
        $flags = [WinInput]::KEYEVENTF_KEYUP
        if ($p[2] -eq '1') { $flags = $flags -bor [WinInput]::KEYEVENTF_EXTENDEDKEY }
        [WinInput]::keybd_event([byte]$p[1], 0, $flags, [UIntPtr]::Zero)
    }
}
`;

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    this.ps = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
    );

    this.ps.stdout.on('data', (data) => {
      if (data.toString().includes('READY')) {
        this.ready = true;
      }
    });

    this.ps.on('exit', () => {
      this.ps = null;
      this.ready = false;
    });
  }

  send(event) {
    if (!this.ps || !this.ready || !this.ps.stdin.writable || !event) return;
    let line = '';
    switch (event.t) {
      case 'move':
        line = `m|${event.x.toFixed(4)}|${event.y.toFixed(4)}`;
        break;
      case 'mdown':
        line = `d|${event.x.toFixed(4)}|${event.y.toFixed(4)}|${event.b || 0}`;
        break;
      case 'mup':
        line = `u|${event.b || 0}`;
        break;
      case 'wheel':
        line = `w|${event.d || 0}`;
        break;
      case 'kdown':
        line = `kd|${event.k}|${event.ext ? 1 : 0}`;
        break;
      case 'kup':
        line = `ku|${event.k}|${event.ext ? 1 : 0}`;
        break;
      default:
        return;
    }
    try {
      this.ps.stdin.write(line + '\n');
    } catch (_) {}
  }

  stop() {
    if (this.ps) {
      try {
        this.ps.kill();
      } catch (_) {}
      this.ps = null;
      this.ready = false;
    }
  }
}

module.exports = InputController;
