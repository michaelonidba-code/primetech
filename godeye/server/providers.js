// Model providers: one streaming interface over Anthropic, OpenAI-compatible APIs
// (OpenAI, OpenRouter, Groq, LM Studio, vLLM...), Google Gemini, Ollama and a local simulator.
import Anthropic from '@anthropic-ai/sdk';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { lines, sseData } from './util.js';

// Where a command lives: PATH first, then the folders installers put it in, since GodEye often starts
// (at login, or as a service) with an older PATH than a terminal opened after the install. Cached briefly.
// Windows also tries PATHEXT, since npm installs `claude.cmd` and the native installer `claude.exe`.
const pathCache = new Map();
export function extraDirs() {
  const HOME = process.env.USERPROFILE || process.env.HOME || '';
  const win = process.platform === 'win32';
  return [
    path.join(HOME, '.local', 'bin'), // Claude Code native installer (all systems)
    path.join(HOME, '.claude', 'local'), // older Claude Code local installs
    ...(win ? [process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'claude')]
      : [path.join(HOME, '.npm-global', 'bin'), '/usr/local/bin', '/opt/homebrew/bin']),
  ].filter(Boolean);
}
export function findCommand(cmd) {
  const hit = pathCache.get(cmd);
  if (hit && Date.now() - hit.t < 30000) return hit.file;
  const exts = process.platform === 'win32' ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';')] : [''];
  let file = null;
  if (path.isAbsolute(cmd)) file = fs.existsSync(cmd) ? cmd : null;
  else {
    const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extraDirs()];
    outer: for (const dir of dirs) {
      if (!dir) continue;
      for (const e of exts) {
        const f = path.join(dir, cmd + e);
        try { if (fs.statSync(f).isFile()) { file = f; break outer; } } catch { /* not here */ }
      }
    }
  }
  pathCache.set(cmd, { file, t: Date.now() });
  return file;
}
export const onPath = (cmd) => !!findCommand(cmd);
export const forgetCommand = (cmd) => pathCache.delete(cmd);

// Claude models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = /^claude-(fable-5|mythos-5|opus-5|sonnet-5-[56])/;
// Models that take the newest web tools (with dynamic filtering) and code execution: Claude 4.6 and later.
const NEW_TOOLS_MODELS = /^claude-(fable|mythos|opus-5|opus-4-[6-9]|sonnet-5|sonnet-4-6|haiku-5)/;
// Models that offer fast mode (speed: "fast") without a research-preview beta.
const FAST_MODELS = /^claude-(opus-5-5|fable-5-2|mythos-5-2)/;
const MAX_RESUMES = 5;

/** Claude's server tools for this provider and model: they run on Anthropic's side during the answer. */
export function claudeServerTools(p, model) {
  const fresh = NEW_TOOLS_MODELS.test(model);
  const tools = [];
  if (p.webSearch !== false) tools.push({ type: fresh ? 'web_search_20260318' : 'web_search_20250305', name: 'web_search', max_uses: p.webSearchMaxUses || 8 });
  if (p.webFetch !== false) tools.push({ type: fresh ? 'web_fetch_20260318' : 'web_fetch_20250910', name: 'web_fetch', max_uses: p.webFetchMaxUses || 8 });
  if (p.codeExecution !== false && fresh) tools.push({ type: 'code_execution_20260521', name: 'code_execution' });
  return tools;
}

/** The request body for a Claude answer, with GodEye's settings for that provider applied. */
export function claudeRequest(p, model, { system, messages, maxTokens, plain }) {
  const body = {
    model,
    max_tokens: maxTokens || 32000,
    system: system || undefined,
    messages: [...messages],
    output_config: p.effort ? { effort: p.effort } : undefined,
  };
  const betas = [];
  // Automatic prompt caching: the shared start of a conversation (system prompt, earlier turns) is read from cache.
  if (p.cache !== false) body.cache_control = { type: 'ephemeral' };
  // plain: a quick internal call (routing, a final summary) gets no tools.
  const tools = plain ? [] : claudeServerTools(p, model);
  const mcp = (plain ? [] : p.mcpServers || []).filter((s) => s && s.name && /^https:\/\//.test(s.url || '')).map((s) => {
    const token = s.tokenEnv ? process.env[s.tokenEnv] : undefined;
    return { type: 'url', name: String(s.name), url: s.url, ...(token ? { authorization_token: token } : {}) };
  });
  if (mcp.length) {
    body.mcp_servers = mcp;
    tools.push(...mcp.map((s) => ({ type: 'mcp_toolset', mcp_server_name: s.name })));
    betas.push('mcp-client-2025-11-20');
  }
  if (tools.length) body.tools = tools;
  if (p.fast && FAST_MODELS.test(model)) body.speed = 'fast';
  if (FALLBACK_MODELS.test(model) && p.fallbacks !== false) {
    betas.push('server-side-fallback-2026-07-01');
    body.fallbacks = 'default';
  }
  return { body, betas };
}

export class Providers {
  constructor(cfg) {
    this.cfg = cfg;
    this.clients = new Map();
    this.modelCache = new Map();
  }

  key(p) { return p.apiKey || (p.apiKeyEnv ? process.env[p.apiKeyEnv] : undefined); }

  get(id) {
    const p = this.cfg.providers[id];
    if (!p) throw new Error(`Unknown provider "${id}"`);
    return p;
  }

  /** "provider:model" -> { providerId, model } */
  parse(ref) {
    let ref2 = ref || this.cfg.defaultModel;
    if (ref2 === 'auto') ref2 = this.resolveAuto ? this.resolveAuto() : 'simulator:godeye-sim'; // the router's big model
    const i = ref2.indexOf(':');
    if (i < 0) throw new Error(`Model reference must be "provider:model", got "${ref2}"`);
    return { providerId: ref2.slice(0, i), model: ref2.slice(i + 1) };
  }

  /** Status of each provider without network calls. */
  summary() {
    return Object.entries(this.cfg.providers).map(([id, p]) => {
      const needsKey = ['anthropic', 'gemini'].includes(p.type) || (p.type === 'openai' && !p.local);
      const hasKey = !!this.key(p);
      // Local servers (Ollama, LM Studio): "local" while running, "stopped" or "not-installed" otherwise.
      const ls = this.localState?.get(id);
      return {
        id, type: p.type, baseUrl: p.baseUrl,
        status: p.type === 'mock' ? 'ready' : p.type === 'cli' ? (onPath(p.command) ? 'ready' : 'not-installed')
          : needsKey && !hasKey ? 'no-key'
          : ls ? (ls.running ? 'local' : ls.installed ? 'stopped' : 'not-installed')
          : p.type === 'ollama' || p.local ? 'local' : 'ready',
        ...(ls ? { local: { kind: ls.kind, autoStart: ls.autoStart } } : {}),
        ...(p.type === 'cli' ? { command: p.command } : {}),
        keyEnv: p.apiKeyEnv, models: this.modelCache.get(id) || p.models || [],
      };
    });
  }

  /** Discover models from each provider's API (cached), falling back to configured lists. */
  async listModels(id) {
    const p = this.get(id);
    const key = this.key(p);
    const signal = AbortSignal.timeout(6000);
    let models = [];
    try {
      if (p.type === 'anthropic' && key) {
        for await (const m of this.anthropic(id).models.list()) models.push(m.id);
      } else if (p.type === 'openai' && (key || p.local)) {
        const r = await fetch(`${p.baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal });
        if (r.ok) models = (await r.json()).data.map((m) => m.id);
      } else if (p.type === 'gemini' && key) {
        const r = await fetch(`${p.baseUrl}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal });
        if (r.ok) models = (await r.json()).models
          .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
          .map((m) => m.name.replace(/^models\//, ''));
      } else if (p.type === 'ollama') {
        const r = await fetch(`${p.baseUrl}/api/tags`, { signal });
        if (r.ok) models = (await r.json()).models.map((m) => m.name);
      }
    } catch { /* offline: fall back to config */ }
    const merged = [...new Set([...(p.models || []), ...models])];
    this.modelCache.set(id, merged);
    return merged;
  }

  anthropic(id) {
    if (!this.clients.has(id)) {
      const p = this.get(id);
      const key = this.key(p);
      // With no key, the SDK resolves credentials itself (e.g. an `ant auth login` profile).
      this.clients.set(id, new Anthropic(key ? { apiKey: key, baseURL: p.baseUrl } : { baseURL: p.baseUrl }));
    }
    return this.clients.get(id);
  }

  /**
   * Stream a chat completion. Yields text chunks.
   * messages: [{ role: 'user'|'assistant', content: string }]
   */
  async *stream(ref, opts = {}) {
    const { providerId } = this.parse(ref);
    try {
      yield* this.rawStream(ref, opts);
    } catch (e) {
      if (e.name === 'AbortError' || opts.signal?.aborted) throw e;
      if (e.message === 'fetch failed') {
        const p = this.get(providerId);
        throw new Error(`${providerId}: cannot reach ${p.baseUrl} (${e.cause?.code || 'network error'}). Is it running and reachable?`);
      }
      throw new Error(`${providerId}: ${e.message}`);
    }
  }

  async *rawStream(ref, { system = '', messages, signal, maxTokens, plain } = {}) {
    const { providerId, model } = this.parse(ref);
    const p = this.get(providerId);
    const key = this.key(p);
    switch (p.type) {
      case 'anthropic': {
        const { body, betas } = claudeRequest(p, model, { system, messages, maxTokens, plain });
        const client = this.anthropic(providerId);
        let container;
        for (let resume = 0; ; resume++) {
          const req = container ? { ...body, container } : body;
          const stream = betas.length ? client.beta.messages.stream({ ...req, betas }, { signal }) : client.messages.stream(req, { signal });
          for await (const ev of stream) {
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield ev.delta.text;
          }
          const final = await stream.finalMessage();
          if (final.container?.id) container = final.container.id;
          // A long run of web searches or code pauses the turn: send it back unchanged and Claude carries on.
          if (final.stop_reason === 'pause_turn' && resume < MAX_RESUMES) {
            body.messages.push({ role: 'assistant', content: final.content });
            continue;
          }
          if (final.stop_reason === 'refusal') {
            yield `\n[${model} declined this request${final.stop_details?.category ? ` (${final.stop_details.category})` : ''}]`;
          } else if (final.stop_reason === 'max_tokens') {
            yield '\n[output reached the max token limit]';
          } else if (final.stop_reason === 'pause_turn') {
            yield '\n[stopped after several rounds of web searches and code; ask again to continue]';
          }
          return;
        }
      }
      case 'openai': {
        const r = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({
            model, stream: true,
            messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
          }),
        });
        if (!r.ok) throw new Error(`${providerId} ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const d of sseData(r)) {
          const t = d.choices?.[0]?.delta?.content;
          if (t) yield t;
        }
        return;
      }
      case 'gemini': {
        const r = await fetch(`${p.baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key || '' },
          body: JSON.stringify({
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          }),
        });
        if (!r.ok) throw new Error(`gemini ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const d of sseData(r)) {
          for (const part of d.candidates?.[0]?.content?.parts || []) if (part.text) yield part.text;
        }
        return;
      }
      case 'ollama': {
        const r = await fetch(`${p.baseUrl}/api/chat`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, stream: true, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages] }),
        });
        if (!r.ok) throw new Error(`ollama ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const line of lines(r)) {
          if (!line.trim()) continue;
          const d = JSON.parse(line);
          if (d.error) throw new Error(`ollama: ${d.error}`);
          if (d.message?.content) yield d.message.content;
        }
        return;
      }
      case 'cli': {
        // A coding agent's command line (Claude Code, Codex) used as a model: the prompt goes in on stdin,
        // the answer comes back on stdout. It runs in the vault, so it can read your second brain itself.
        const exe = findCommand(p.command);
        if (!exe) throw new Error(`"${p.command}" is not installed. Install it in Systems → Neural links (or run the GodEye setup again).`);
        const args = [...(p.args || [])];
        if (model && model !== 'default' && p.modelFlag) args.splice(p.modelAt ?? args.length, 0, p.modelFlag, model);
        const prompt = (system ? `${system}\n\n` : '') + (messages.length === 1 ? messages[0].content
          : 'Conversation so far:\n\n' + messages.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n') +
            '\n\nReply to the last user message.');
        // .cmd/.bat shims (npm installs) need a shell on Windows; a real .exe runs directly.
        const shell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe);
        const child = spawn(shell ? `"${exe}"` : exe, args, {
          cwd: this.cfg.vault?.path || this.cfg.workspace, windowsHide: true, shell,
          env: { ...process.env, PATH: [path.dirname(exe), process.env.PATH].join(path.delimiter) },
        });
        const onAbort = () => child.kill();
        signal?.addEventListener('abort', onAbort, { once: true });
        let err = '';
        child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
        const exited = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
        child.stdin.on('error', () => {});
        child.stdin.end(prompt);
        try {
          for await (const chunk of child.stdout) yield chunk.toString();
          const code = await exited;
          if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
          if (code !== 0) throw new Error(`${p.command} exited with code ${code}: ${err.trim().split('\n').slice(-4).join(' ').slice(0, 400)}`);
        } finally {
          signal?.removeEventListener('abort', onAbort);
          if (child.exitCode === null) child.kill();
        }
        return;
      }
      case 'mock':
        yield* simulate(system, messages, signal);
        return;
      default:
        throw new Error(`Unsupported provider type "${p.type}"`);
    }
  }

  /** Collect a full completion as a string. */
  async complete(ref, opts) {
    let out = '';
    for await (const t of this.stream(ref, opts)) out += t;
    return out;
  }
}

/**
 * Offline simulator so every part of GodEye (chat, agents, tools, council, missions)
 * can be exercised with no API keys. It is deterministic, not intelligent.
 */
async function* simulate(system, messages, signal) {
  const last = messages[messages.length - 1]?.content || '';
  let text;
  if (system.includes('ROUTER')) {
    const skill = [...system.matchAll(/^- ([\w-]+): "([^"]+)"/gm)].find((m) => last.toLowerCase().includes(m[2].toLowerCase()))?.[1];
    const tier = skill ? 1 : last.length > 120 || /code|plan|write|research|build/i.test(last) ? 3 : 2;
    text = JSON.stringify({ tier, skill: tier === 1 ? skill : null, reason: 'simulator routing' });
  } else if (system.includes('SKILL FORGE')) {
    text = JSON.stringify([
      { id: 'inbox-triage', name: 'Inbox triage', description: 'Sort today\'s notes into actions, waiting and reference.', schedule: '',
        input: 'Paste your notes', instructions: '1. Read the input.\n2. Sort each line into Actions, Waiting or Reference.\n3. Reply with the three lists.' },
      { id: 'daily-plan', name: 'Daily plan', description: 'Plan the day from open missions and recent notes.', schedule: '07:30',
        input: '', instructions: '1. Search the vault for recent work.\n2. Write a plan with the three most important tasks.' },
    ]);
  } else if (system.includes('MISSION REVIEW')) {
    text = JSON.stringify({ done: true, progress: 100, summary: 'Simulator review: the cycle produced an answer, mission marked complete.', next: '' });
  } else if (system.includes('TOOLS:') && !last.startsWith('OBSERVATION')) {
    text = 'Checking the host system first.\n```action\n{"tool": "system_info", "args": {}}\n```';
  } else if (last.startsWith('OBSERVATION')) {
    text = `Tool result received. Summary of what I observed:\n\n${last.slice(0, 400)}\n\n(Simulator: connect a real model to get real reasoning.)`;
  } else if (system.includes('FUSION CORE')) {
    text = 'Fused answer (simulator): the council responses were combined. Connect real models to see true synthesis.';
  } else {
    text = `GodEye simulator online. You said: "${last.slice(0, 300)}". Add an API key or start Ollama to route this to a real model.`;
  }
  for (const word of text.split(/(\s+)/)) {
    if (signal?.aborted) return;
    await new Promise((r) => setTimeout(r, 8));
    yield word;
  }
}
