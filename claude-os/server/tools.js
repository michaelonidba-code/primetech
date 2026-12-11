// Tools that agents can call. Every tool is sandboxed to the workspace or gated by
// configuration, and the shell tool asks a human (on any connected device) before running.
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exec } from 'node:child_process';
import { truncate } from './util.js';

function inWorkspace(ws, p = '.') {
  const full = path.resolve(ws, p);
  if (full !== ws && !full.startsWith(ws + path.sep)) throw new Error('Path is outside the workspace');
  return full;
}

export const TOOLS = {
  system_info: {
    desc: 'Host machine telemetry: OS, CPU, memory, load, uptime.',
    args: '{}',
    run: async () => {
      const cpus = os.cpus() || [];
      return JSON.stringify({
        host: os.hostname(), platform: `${os.platform()} ${os.release()}`, arch: os.arch(),
        cpu: cpus.length ? `${cpus.length} x ${cpus[0].model}` : 'unknown', load: os.loadavg().map((n) => n.toFixed(2)),
        memory: `${((os.totalmem() - os.freemem()) / 2 ** 30).toFixed(1)} / ${(os.totalmem() / 2 ** 30).toFixed(1)} GB`,
        uptimeHours: (os.uptime() / 3600).toFixed(1), time: new Date().toISOString(),
      }, null, 2);
    },
  },
  list_files: {
    desc: 'List files in a workspace directory.', args: '{"path": "."}', gate: 'files',
    run: async ({ path: p = '.' }, ctx) => {
      const dir = inWorkspace(ctx.cfg.workspace, p);
      const items = await fs.readdir(dir, { withFileTypes: true });
      return items.map((d) => (d.isDirectory() ? d.name + '/' : d.name)).join('\n') || '(empty)';
    },
  },
  read_file: {
    desc: 'Read a text file from the workspace.', args: '{"path": "notes.md"}', gate: 'files',
    run: async ({ path: p }, ctx) => truncate(await fs.readFile(inWorkspace(ctx.cfg.workspace, p), 'utf8'), 40000),
  },
  write_file: {
    desc: 'Create or overwrite a text file in the workspace.', args: '{"path": "report.md", "content": "..."}', gate: 'files',
    run: async ({ path: p, content = '' }, ctx) => {
      const full = inWorkspace(ctx.cfg.workspace, p);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, String(content));
      return `Wrote ${Buffer.byteLength(String(content))} bytes to ${p}`;
    },
  },
  http_get: {
    desc: 'Fetch a URL over HTTP(S) and return its text (HTML tags stripped).', args: '{"url": "https://..."}', gate: 'http',
    run: async ({ url }) => {
      if (!/^https?:\/\//i.test(url || '')) throw new Error('url must start with http:// or https://');
      const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'ClaudeOS/1.0' } });
      let text = await r.text();
      if ((r.headers.get('content-type') || '').includes('html')) {
        text = text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      }
      return `HTTP ${r.status}\n${truncate(text, 20000)}`;
    },
  },
  shell: {
    desc: 'Run a shell command in the workspace. A human must approve each command.', args: '{"command": "ls -la"}', gate: 'shell',
    run: async ({ command }, ctx) => {
      const sc = ctx.cfg.tools.shell;
      if (sc.requireApproval !== false) {
        const ok = await ctx.approvals.request({ tool: 'shell', detail: command, source: ctx.source });
        if (!ok) return 'DENIED: the operator did not approve this command.';
      }
      return new Promise((resolve) => {
        exec(command, { cwd: ctx.cfg.workspace, timeout: (sc.timeoutSec || 120) * 1000, maxBuffer: 4 * 2 ** 20 },
          (err, stdout, stderr) => resolve(truncate(`exit ${err?.code ?? 0}\n${stdout}${stderr ? '\nSTDERR:\n' + stderr : ''}`, 20000)));
      });
    },
  },
  ask_model: {
    desc: 'Ask another connected model a question and get its answer (use for second opinions).',
    args: '{"model": "provider:model", "prompt": "..."}',
    run: async ({ model, prompt }, ctx) => truncate(await ctx.providers.complete(model, {
      messages: [{ role: 'user', content: String(prompt) }], signal: ctx.signal,
    }), 20000),
  },
  call_agent: {
    desc: 'Delegate a sub-task to another Claude OS agent by id and get its final answer.',
    args: '{"agent": "researcher", "task": "..."}',
    run: async ({ agent, task }, ctx) => {
      if ((ctx.depth || 0) >= 2) throw new Error('Delegation depth limit reached');
      const res = await ctx.runAgent({ agentId: agent, task, depth: (ctx.depth || 0) + 1, signal: ctx.signal, source: ctx.source,
        onEvent: (e) => ctx.onEvent?.({ ...e, via: agent }) });
      return truncate(res.answer, 20000);
    },
  },
  remember: {
    desc: 'Save a fact to long-term memory (persists across restarts and devices).', args: '{"key": "topic", "value": "fact"}',
    run: async ({ key, value }, ctx) => {
      ctx.memory.data.facts[String(key)] = { value: String(value), at: Date.now() };
      ctx.memory.save();
      return `Remembered "${key}".`;
    },
  },
  recall: {
    desc: 'Search long-term memory. Empty query lists all keys.', args: '{"query": "topic"}',
    run: async ({ query = '' }, ctx) => {
      const q = String(query).toLowerCase();
      const hits = Object.entries(ctx.memory.data.facts)
        .filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.value.toLowerCase().includes(q))
        .slice(0, 30).map(([k, v]) => `${k}: ${v.value}`);
      return hits.join('\n') || 'No matching memories.';
    },
  },
  notify_device: {
    desc: 'Send a notification to the operator\'s devices (all, or one by name).', args: '{"message": "...", "device": "optional name"}',
    run: async ({ message, device }, ctx) => {
      const n = ctx.devices.command({ type: 'notify', title: 'Claude OS', body: String(message) }, device);
      return `Notification sent to ${n} device(s).`;
    },
  },
};

/** Tools an agent may use given its allow-list and the global config. */
export function availableTools(cfg, allow = ['*']) {
  return Object.entries(TOOLS)
    .filter(([name, t]) => (allow.includes('*') || allow.includes(name)) && (!t.gate || cfg.tools[t.gate]?.enabled))
    .map(([name, t]) => ({ name, ...t }));
}
