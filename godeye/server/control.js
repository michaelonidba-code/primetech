// Full control and the morning briefing.
//
// Full control: an opt-in switch (Systems → System) that lets GodEye's agents run commands anywhere on this computer
// without asking each time, and read and write files outside the workspace. Commands that could wreck the machine
// (formatting disks, deleting whole drives, shutting down) still ask on your devices first. Every command is logged.
//
// Morning briefing: at a set time GodEye runs the "Morning brief" skill and reads the result aloud on this computer's
// speakers (in your VoiceStudio or Kokoro voice when that is set up, otherwise the system voice), and on open screens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findCommand } from './providers.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Commands that still need a person's OK in full control: they can destroy data or take the machine down.
const DANGEROUS = [
  /\b(format|diskpart|mkfs(\.\w+)?|fdisk|parted|wipefs|bcdedit|cipher\s+\/w)\b/i,
  /\bdd\b[^\n]*\bof=\/dev\//i,
  /\b(shutdown|reboot|poweroff|halt|Stop-Computer|Restart-Computer)\b/i,
  /\brm\s+(-\w*\s+)*-\w*[rf]\w*\s+(-\w+\s+)*("|')?(\/|~|\$HOME|\/\*|[a-z]:\\?)("|')?(\s|$)/i,
  /\b(rd|rmdir)\s+\/s\b[^\n]*\b[a-z]:\\?(\s|"|$)/i,
  /\bdel\s+[^\n]*\/s\b[^\n]*\b[a-z]:\\(\*|\s|"|$)/i,
  /\bRemove-Item\b[^\n]*-Recurse[^\n]*\s("|')?([a-z]:\\?|~|\$HOME|\$env:USERPROFILE)("|')?(\s|$)/i,
  /\breg(\.exe)?\s+delete\s+HK(LM|EY_LOCAL_MACHINE)\b/i,
  /\bvssadmin\s+delete\b/i,
  /:\(\)\s*\{\s*:\|:&\s*\};:/,
];
export const isDangerous = (command) => DANGEROUS.some((re) => re.test(String(command)));

export class Control {
  constructor(core) {
    this.core = core;
    this.logFile = path.join(core.cfg.dataDir, 'control-log.jsonl');
    core.cfg.control = { full: core.settings.data.fullControl === true };
    this.recent = [];
  }
  get full() { return this.core.cfg.control.full; }
  state() { return { full: this.full, home: os.homedir(), platform: process.platform, recent: this.recent.slice(0, 8) }; }
  set(on) {
    this.core.cfg.control.full = this.core.settings.data.fullControl = !!on;
    this.core.settings.save();
    console.log(`[control] full control ${on ? 'ON' : 'off'}`);
    this.emit();
    return this.state();
  }
  /** Record a command an agent ran. */
  log(entry) {
    const e = { at: Date.now(), ...entry };
    this.recent.unshift(e);
    this.recent.length = Math.min(this.recent.length, 20);
    try { fs.appendFileSync(this.logFile, JSON.stringify(e) + '\n'); } catch {}
    console.log(`[control] ${e.source || 'agent'}: ${e.command} -> exit ${e.exit}`);
    this.emit();
  }
  emit() { this.core.bus?.emit('control', this.state()); }
}

/** Text to say aloud: the "Spoken summary" section if the brief has one, otherwise the brief without Markdown and links. */
export function spokenText(markdown) {
  const s = String(markdown || '');
  const m = s.match(/^#{1,4}\s*\**spoken summary\**\s*\n([\s\S]*?)(?=\n#{1,4}\s|\n\*\*[A-Z][^*\n]*\*\*\s*\n|$)/im);
  let t = (m ? m[1] : s)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s*(.*)$/gm, '$1.')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`>|#]/g, '')
    .replace(/\.\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  if (!m && t.length > 1200) t = t.slice(0, 1200).replace(/[^.!?]*$/, '').trim();
  return t;
}

/** Play an audio file on this computer's speakers. */
function playFile(file) {
  if (process.platform === 'win32') {
    const ps = 'Add-Type -AssemblyName presentationCore; $p = New-Object System.Windows.Media.MediaPlayer; ' +
      `$p.Open([uri]'${file.replace(/'/g, "''")}'); $i = 0; while (-not $p.NaturalDuration.HasTimeSpan -and $i -lt 100) { Start-Sleep -Milliseconds 100; $i++ }; ` +
      '$p.Play(); Start-Sleep -Milliseconds ([int]$p.NaturalDuration.TimeSpan.TotalMilliseconds + 400); $p.Close()';
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
  }
  if (process.platform === 'darwin') return run('afplay', [file]);
  const player = ['ffplay', 'mpv', 'paplay', 'aplay'].find((c) => findCommand(c));
  if (!player) return Promise.reject(new Error('No audio player found (install ffmpeg or mpv)'));
  return run(player, player === 'ffplay' ? ['-nodisp', '-autoexit', '-loglevel', 'quiet', file] : player === 'mpv' ? ['--no-video', '--really-quiet', file] : [file]);
}

/** The operating system's own voice. Text goes in on stdin, never on the command line. */
function systemVoice(text) {
  if (process.platform === 'win32') {
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 0; $s.Speak([Console]::In.ReadToEnd())'], text);
  }
  if (process.platform === 'darwin') return run('say', ['-f', '-'], text);
  const tts = ['spd-say', 'espeak-ng', 'espeak'].find((c) => findCommand(c));
  if (!tts) return Promise.reject(new Error('No text-to-speech program found (install espeak-ng)'));
  return tts === 'spd-say' ? run(tts, ['-w', '-e'], text) : run(tts, ['--stdin'], text);
}

function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: [input == null ? 'ignore' : 'pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().slice(0, 200) || `${cmd} exited with ${code}`))));
    if (input != null) p.stdin.end(input);
    setTimeout(() => p.kill(), 10 * 60e3).unref?.();
  });
}

/** Say text on this computer: the configured GodEye voice if it is a server voice, otherwise the system voice. */
export async function speakOnHost(core, text) {
  const v = core.cfg.voice;
  if (v.mode === 'voicestudio' || (v.mode === 'local' && v.local?.ttsUrl)) {
    try {
      const a = await core.voice.speech(text);
      const file = path.join(core.cfg.dataDir, `briefing.${/wav/.test(a.type) ? 'wav' : 'mp3'}`);
      fs.writeFileSync(file, a.data);
      await playFile(file);
      return v.mode;
    } catch (e) {
      console.error(`[briefing] ${v.mode} voice failed (${e.message}); using the system voice`);
    }
  }
  await systemVoice(text);
  return 'system';
}

export const BRIEFING_DEFAULTS = { on: true, time: '08:45', skill: 'morning-brief', host: true, screens: false };
const BRIEFING_INPUT = 'This brief is read aloud to me. Start it with a section "## Spoken summary": 80 to 140 words in plain ' +
  'sentences written for the ear, no links, no lists, no Markdown, that opens with "Good morning" and covers my schedule, ' +
  'what needs me today and the one thing to do first. Then write the full brief below it as usual.';

export class Briefing {
  constructor(core) {
    this.core = core;
    const s = core.settings.data;
    s.briefing = { ...BRIEFING_DEFAULTS, ...(s.briefing || {}) };
    // First start with the briefing: if 08:45 has already passed today, wait for tomorrow.
    if (!s.briefingLast && hhmm() >= s.briefing.time) s.briefingLast = day();
    core.settings.save();
    this.lastSpoken = { at: 0, text: '', via: '', error: '' };
    this.timer = setInterval(() => this.tick(), 30000);
    this.timer.unref?.();
  }
  get cfg() { return this.core.settings.data.briefing; }
  state() { return { ...this.cfg, last: this.core.settings.data.briefingLast || '', lastSpoken: this.lastSpoken }; }

  update(body = {}) {
    const b = { ...this.cfg };
    if (body.on !== undefined) b.on = !!body.on;
    if (body.host !== undefined) b.host = !!body.host;
    if (body.screens !== undefined) b.screens = !!body.screens;
    if (body.time !== undefined) {
      if (!HHMM.test(String(body.time))) throw Object.assign(new Error('time must be HH:MM (24-hour)'), { status: 400 });
      b.time = String(body.time);
      // A time that has already passed today starts tomorrow.
      this.core.settings.data.briefingLast = hhmm() >= b.time ? day() : '';
    }
    if (body.skill !== undefined) {
      if (!this.core.skills.get(String(body.skill))) throw Object.assign(new Error('No such skill'), { status: 400 });
      b.skill = String(body.skill);
    }
    this.core.settings.data.briefing = b;
    this.core.settings.save();
    this.emit();
    return this.state();
  }

  tick() {
    const b = this.cfg;
    if (!b.on || hhmm() < b.time || this.core.settings.data.briefingLast === day()) return;
    this.core.settings.data.briefingLast = day();
    this.core.settings.save();
    try { this.run(); } catch (e) { console.error('[briefing]', e.message); }
  }

  /** Start the briefing skill now; it is read aloud when it finishes. */
  run() {
    const b = this.cfg;
    if (!this.core.skills.get(b.skill)) throw Object.assign(new Error(`The "${b.skill}" skill is missing. Choose another in Systems → Voice.`), { status: 400 });
    const reports = this.core.skills.todaysReports().filter((r) => r.skill !== b.skill);
    const extra = reports.length ? '\n\nMy agents ran this morning. Read their reports and give each one a line in the spoken summary ' +
      `(what they found and anything that needs my OK): ${reports.map((r) => `vault/${r.file} (${r.name})`).join(', ')}.` : '';
    return this.core.skills.run(b.skill, { input: BRIEFING_INPUT + extra, trigger: 'briefing' });
  }

  /** Called by the skills runner when a run ends. */
  async finished(r) {
    if (r.trigger !== 'briefing') return;
    const text = r.status === 'done'
      ? spokenText(r.output)
      : `Good morning. I could not prepare your briefing today: ${r.error || r.status}.`;
    await this.say(text);
  }

  async say(text) {
    const b = this.cfg;
    this.lastSpoken = { at: Date.now(), text, via: '', error: '' };
    this.core.devices.command({ type: 'notify', title: 'Morning briefing', body: text.slice(0, 180) }, undefined, { urgency: 'high' });
    if (b.screens) this.core.devices.command({ type: 'speak', body: text });
    if (b.host) {
      try { this.lastSpoken.via = await speakOnHost(this.core, text); }
      catch (e) { this.lastSpoken.error = e.message; console.error('[briefing] could not speak:', e.message); }
    }
    this.emit();
  }

  emit() { this.core.bus?.emit('briefing', this.state()); }
  close() { clearInterval(this.timer); }
}
