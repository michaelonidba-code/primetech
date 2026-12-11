// Keep the host machine awake while Claude OS works, using each OS's own mechanism.
import { spawn } from 'node:child_process';
import os from 'node:os';

export class KeepAwake {
  constructor(onChange = () => {}) { this.proc = null; this.termux = false; this.error = ''; this.onChange = onChange; }

  get state() { return { active: !!this.proc || this.termux, platform: os.platform(), error: this.error }; }

  enable() {
    if (this.proc || this.termux) return this.state;
    this.error = '';
    const plat = os.platform();
    if (plat === 'android') return this.termuxLock(true); // Termux: one-shot commands from the Termux:API package
    let cmd, args;
    if (plat === 'darwin') {
      cmd = 'caffeinate'; args = ['-dimsu', '-w', String(process.pid)]; // ends automatically if Claude OS exits
    } else if (plat === 'linux') {
      cmd = 'systemd-inhibit'; args = ['--what=idle:sleep:handle-lid-switch', '--who=Claude OS', '--why=AI missions running', '--mode=block', 'sleep', 'infinity'];
    } else if (plat === 'win32') {
      cmd = 'powershell.exe';
      args = ['-NoProfile', '-Command',
        '$s=Add-Type -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\' -Name P -Namespace W -PassThru;' +
        ' while($true){ $s::SetThreadExecutionState(0x80000003) | Out-Null; Start-Sleep -Seconds 30 }'];
    } else {
      this.error = `Keep-awake is not supported on ${plat}`;
      this.onChange(this.state);
      return this.state;
    }
    try {
      const p = spawn(cmd, args, { stdio: 'ignore' });
      p.on('error', (e) => { this.error = `${cmd}: ${e.message}`; this.proc = null; this.onChange(this.state); });
      p.on('exit', () => { if (this.proc === p) { this.proc = null; this.onChange(this.state); } });
      this.proc = p;
    } catch (e) {
      this.error = e.message;
    }
    this.onChange(this.state);
    return this.state;
  }

  // Android (Termux): termux-wake-lock holds a partial wake lock until termux-wake-unlock.
  termuxLock(on) {
    const cmd = on ? 'termux-wake-lock' : 'termux-wake-unlock';
    const p = spawn(cmd, [], { stdio: 'ignore' });
    p.on('error', (e) => {
      this.termux = false;
      this.error = `${cmd}: ${e.message} (run Claude OS inside the Termux app)`;
      this.onChange(this.state);
    });
    this.termux = on;
    this.onChange(this.state);
    return this.state;
  }

  disable() {
    if (this.termux) return this.termuxLock(false);
    const p = this.proc;
    this.proc = null;
    p?.kill();
    this.onChange(this.state);
    return this.state;
  }
}
