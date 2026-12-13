// Local model servers: Ollama and LM Studio. GodEye checks whether each is installed and running, starts it with
// one click (or when GodEye starts), and can download Ollama models. Nothing leaves this computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findCommand, forgetCommand } from './providers.js';

const HOME = os.homedir();
const win = process.platform === 'win32';
const LOCALAPPDATA = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');

export const KINDS = {
  ollama: {
    name: 'Ollama', command: 'ollama', download: 'https://ollama.com/download',
    // The Windows installer puts ollama.exe here and only adds it to PATH for new terminals.
    paths: win ? [path.join(LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe')] : ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/usr/bin/ollama'],
    health: (base) => `${base}/api/version`,
  },
  lmstudio: {
    name: 'LM Studio', command: 'lms', download: 'https://lmstudio.ai/download',
    // `lms` is LM Studio's command-line tool, installed with the app.
    paths: [path.join(HOME, '.lmstudio', 'bin', win ? 'lms.exe' : 'lms'), path.join(HOME, '.cache', 'lm-studio', 'bin', 'lms')],
    health: (base) => `${base}/models`,
  },
};

/** Which local server a provider is: "ollama", "lmstudio" or null. */
export function kindOf(id, p) {
  if (p?.type === 'ollama') return 'ollama';
  if (p?.type === 'openai' && p.local && (id === 'lmstudio' || /:1234\b/.test(p.baseUrl || ''))) return 'lmstudio';
  return null;
}

function findExe(kind) {
  const k = KINDS[kind];
  return findCommand(k.command) || k.paths.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
}

export class LocalModels {
  constructor(core) {
    this.core = core;
    this.state = new Map(); // id -> { kind, installed, running, exe }
    core.settings.data.localAutoStart ||= {};
    core.providers.localState = this.state;
    this.timer = setInterval(() => this.refresh().catch(() => {}), 20000);
    this.timer.unref?.();
  }

  ids() { return Object.entries(this.core.cfg.providers).filter(([id, p]) => kindOf(id, p)).map(([id]) => id); }

  async probe(id) {
    const p = this.core.cfg.providers[id], kind = kindOf(id, p);
    let running = false;
    try { running = (await fetch(KINDS[kind].health(p.baseUrl.replace(/\/$/, '')), { signal: AbortSignal.timeout(1500) })).ok; } catch { /* not running */ }
    const exe = findExe(kind);
    const s = { kind, installed: !!exe || running, running, exe, autoStart: !!this.core.settings.data.localAutoStart[id] };
    this.state.set(id, s);
    return s;
  }

  /** Check every local server; tell the app when anything changed. */
  async refresh() {
    const before = JSON.stringify([...this.state]);
    await Promise.all(this.ids().map(async (id) => {
      const s = await this.probe(id);
      if (s.running) await this.core.providers.listModels(id).catch(() => {});
    }));
    if (JSON.stringify([...this.state]) !== before) this.core.bus.emit('providers', this.core.providers.summary());
    return this.state;
  }

  /** Start a local server and wait until it answers. */
  async start(id) {
    const p = this.core.cfg.providers[id], kind = kindOf(id, p);
    if (!kind) throw Object.assign(new Error('Not a local model server'), { status: 404 });
    let s = await this.probe(id);
    if (s.running) return s;
    if (!s.exe) {
      forgetCommand(KINDS[kind].command);
      throw Object.assign(new Error(`${KINDS[kind].name} is not installed on the GodEye computer. Get it from ${KINDS[kind].download}, then tap Start again.`), { status: 400 });
    }
    if (kind === 'ollama') {
      // `ollama serve` runs the model server in the background; it keeps running if GodEye stops.
      // OLLAMA_HOST makes it listen where GodEye's config expects it (default 127.0.0.1:11434).
      const child = spawn(s.exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, OLLAMA_HOST: new URL(p.baseUrl).host } });
      child.on('error', () => {});
      child.unref();
    } else {
      // `lms server start` starts LM Studio's server (and its background service when the app is closed).
      await new Promise((resolve) => {
        const child = spawn(s.exe, ['server', 'start'], { stdio: 'ignore', windowsHide: true, env: process.env });
        child.on('error', resolve); child.on('close', resolve);
        setTimeout(resolve, 60000).unref?.();
      });
    }
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 500));
      s = await this.probe(id);
      if (s.running) break;
    }
    if (!s.running) throw Object.assign(new Error(`${KINDS[kind].name} did not start. Open the ${KINDS[kind].name} app on the GodEye computer${kind === 'lmstudio' ? ' and turn on its server (Developer → Start server)' : ''}, then try again.`), { status: 502 });
    console.log(`[local] ${KINDS[kind].name} started`);
    await this.core.providers.listModels(id).catch(() => {});
    this.core.bus.emit('providers', this.core.providers.summary());
    return s;
  }

  setAutoStart(id, on) {
    if (!kindOf(id, this.core.cfg.providers[id])) throw Object.assign(new Error('Not a local model server'), { status: 404 });
    this.core.settings.data.localAutoStart[id] = !!on;
    this.core.settings.save();
    const s = this.state.get(id);
    if (s) s.autoStart = !!on;
    this.core.bus.emit('providers', this.core.providers.summary());
  }

  /** At GodEye start: start the servers marked "start with GodEye". */
  async boot() {
    await this.refresh().catch(() => {});
    for (const id of this.ids()) {
      if (this.core.settings.data.localAutoStart[id] && !this.state.get(id)?.running) {
        this.start(id).catch((e) => console.error(`[local] ${id}: ${e.message}`));
      }
    }
  }

  /** Download an Ollama model, streaming progress lines to send(). */
  async pull(id, model, send, signal) {
    const p = this.core.cfg.providers[id];
    if (kindOf(id, p) !== 'ollama') throw Object.assign(new Error('Only Ollama can download models from here'), { status: 404 });
    if (!/^[\w.\-/:]{1,100}$/.test(model)) throw Object.assign(new Error('Model name looks wrong (e.g. llama3.2 or qwen3:8b)'), { status: 400 });
    if (!(await this.probe(id)).running) await this.start(id);
    const r = await fetch(`${p.baseUrl.replace(/\/$/, '')}/api/pull`, { method: 'POST', body: JSON.stringify({ model, stream: true }), signal });
    if (!r.ok) throw new Error(`Ollama: ${(await r.text()).slice(0, 300)}`);
    let buf = '', last = '';
    for await (const chunk of r.body) {
      buf += Buffer.from(chunk).toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        const d = JSON.parse(line);
        if (d.error) throw new Error(`Ollama: ${d.error}`);
        const pct = d.total ? ` ${Math.floor((100 * (d.completed || 0)) / d.total)}%` : '';
        const text = `${d.status}${pct}`;
        if (text !== last) { send(text + '\n'); last = text; }
      }
    }
    this.core.providers.modelCache?.delete?.(id);
    await this.core.providers.listModels(id).catch(() => {});
    this.core.bus.emit('providers', this.core.providers.summary());
  }

  close() { clearInterval(this.timer); }
}
