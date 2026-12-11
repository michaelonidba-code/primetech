// Claude OS: personal AI command center. Zero-build Node server: API + live event stream + web app.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import { loadConfig, ROOT } from './config.js';
import { Store, json, readBody, id, safeEqual } from './util.js';
import { Providers } from './providers.js';
import { DEFAULT_AGENTS, makeAgentRunner } from './agents.js';
import { Missions } from './missions.js';
import { Devices, Approvals } from './devices.js';
import { KeepAwake } from './keepawake.js';
import { availableTools } from './tools.js';
import { vapidKeys } from './push.js';
import { Threads } from './threads.js';

export function createClaudeOS(cfg = loadConfig()) {
  const bus = new EventEmitter();
  bus.setMaxListeners(100);
  const core = { cfg, bus };

  const secrets = new Store(path.join(cfg.dataDir, 'secrets.json'), { ownerToken: '' });
  const envToken = process.env.CLAUDE_OS_OWNER_TOKEN || process.env.NEXUS_OWNER_TOKEN;
  if (!secrets.data.ownerToken) { secrets.data.ownerToken = envToken || id(16); secrets.flush(); }
  if (envToken) secrets.data.ownerToken = envToken;

  core.vapid = vapidKeys(secrets);
  core.providers = new Providers(cfg);
  core.threads = new Threads(core, new Store(path.join(cfg.dataDir, 'threads.json'), { threads: {} }));
  core.agents = new Store(path.join(cfg.dataDir, 'agents.json'), { agents: DEFAULT_AGENTS });
  // Installs from before the Claude OS name: rename the built-in agents that still carry the old one.
  for (const [aid, a] of Object.entries(core.agents.data.agents)) {
    if (DEFAULT_AGENTS[aid] && /NEXUS/.test(`${a.name} ${a.system}`)) {
      a.name = a.name.replace('NEXUS Prime', 'Claude Prime');
      a.system = a.system.replace(/NEXUS Prime/g, 'Claude Prime').replace(/NEXUS/g, 'Claude OS');
      core.agents.save();
    }
  }
  core.memory = new Store(path.join(cfg.dataDir, 'memory.json'), { facts: {} });
  core.devices = new Devices(core, new Store(path.join(cfg.dataDir, 'devices.json'), { devices: {} }));
  core.approvals = new Approvals(core);
  core.agentsRuntime = makeAgentRunner(core);
  core.missions = new Missions(core, new Store(path.join(cfg.dataDir, 'missions.json'), { missions: {} }));
  core.keepAwake = new KeepAwake((s) => bus.emit('keepawake', s));
  if (cfg.keepAwake.onStart) core.keepAwake.enable();

  // Fan bus events out to every connected device.
  for (const ev of ['mission', 'missions', 'devices', 'approval', 'keepawake', 'agents', 'thread', 'threads']) {
    bus.on(ev, (data) => core.devices.broadcast(ev, data));
  }
  const telemetry = setInterval(() => core.devices.broadcast('telemetry', telemetryNow(core)), 4000);
  telemetry.unref();

  // ---------- auth ----------
  const attempts = new Map();
  function limited(req) {
    const ip = req.socket.remoteAddress;
    const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 60000) { a.n = 0; a.t = Date.now(); }
    a.n++;
    attempts.set(ip, a);
    return a.n > 10;
  }
  function tokenOf(req) {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) return h.slice(7);
    const c = (req.headers.cookie || '').match(/(?:^|;\s*)nexus=([^;]+)/);
    return c ? decodeURIComponent(c[1]) : '';
  }
  function authed(req) {
    const t = tokenOf(req);
    if (!t) return null;
    if (safeEqual(t, secrets.data.ownerToken)) return { id: 'owner', name: 'Owner token', kind: 'cli', info: {} };
    return core.devices.byToken(t);
  }
  function cookie(token, req) {
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
    return `nexus=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${60 * 60 * 24 * 400}${secure}`;
  }

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, ...opts });
  };

  route('POST', '/api/login', async (req, res, body) => {
    if (limited(req)) return json(res, 429, { error: 'Too many attempts' });
    if (!safeEqual(body.token || '', secrets.data.ownerToken)) return json(res, 401, { error: 'Invalid access key' });
    const { device, token } = core.devices.register({ name: body.name, ua: req.headers['user-agent'] });
    json(res, 200, { device: { id: device.id, name: device.name } }, { 'set-cookie': cookie(token, req) });
  }, { public: true });

  route('POST', '/api/pair', async (req, res, body) => {
    if (limited(req)) return json(res, 429, { error: 'Too many attempts' });
    if (!core.devices.usePairCode(body.code)) return json(res, 401, { error: 'Invalid or expired pairing code' });
    const { device, token } = core.devices.register({ name: body.name, ua: req.headers['user-agent'] });
    json(res, 200, { device: { id: device.id, name: device.name } }, { 'set-cookie': cookie(token, req) });
  }, { public: true });

  route('POST', '/api/logout', async (req, res) => {
    if (req.device.id !== 'owner') core.devices.revoke(req.device.id);
    json(res, 200, { ok: true }, { 'set-cookie': 'nexus=; Max-Age=0; Path=/' });
  });

  route('GET', '/api/state', async (req, res) => json(res, 200, {
    me: { id: req.device.id, name: req.device.name },
    defaultModel: cfg.defaultModel,
    providers: core.providers.summary(),
    agents: Object.values(core.agents.data.agents),
    tools: availableTools(cfg).map((t) => ({ name: t.name, desc: t.desc })),
    toolConfig: { shell: cfg.tools.shell.enabled, files: cfg.tools.files.enabled, http: cfg.tools.http.enabled },
    missions: core.missions.list(),
    devices: core.devices.list(),
    approvals: core.approvals.list(),
    keepAwake: core.keepAwake.state,
    memory: Object.keys(core.memory.data.facts).length,
    telemetry: telemetryNow(core),
    lanUrls: lanUrls(cfg.port),
    publicUrl: cfg.publicUrl,
    threads: core.threads.list(),
    pushKey: core.vapid.publicKey,
    pushEnabled: !!core.devices.store.data.devices[req.device.id]?.push,
  }));

  route('GET', '/api/events', async (req, res) => {
    if (req.device.id === 'owner') return json(res, 400, { error: 'Sign in from the web app to open a device stream' });
    core.devices.attach(req.device, req, res);
  });

  route('GET', '/api/models', async (req, res) => {
    const out = {};
    await Promise.all(Object.keys(cfg.providers).map(async (pid) => { out[pid] = await core.providers.listModels(pid); }));
    json(res, 200, out);
  });

  // Streaming chat: direct model, agent (tools), or council (multi-model fusion). Responds with NDJSON events.
  route('POST', '/api/chat', async (req, res, body) => {
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const send = (e) => res.write(JSON.stringify(e) + '\n');
    // Thread mode: the server keeps the conversation, so every device sees and can continue it.
    let thread = null;
    if (typeof body.text === 'string') {
      thread = core.threads.begin(body.threadId, body.text, req.device.name);
      send({ type: 'thread', id: thread.id });
    }
    const messages = (thread ? thread.messages : body.messages || [])
      .filter((m) => m && typeof m.content === 'string' && ['user', 'assistant'].includes(m.role))
      .map(({ role, content }) => ({ role, content }));
    const agentName = core.agents.data.agents[body.agent || 'nexus']?.name || body.agent || 'Claude Prime';
    const meta = body.mode === 'agent' ? `${agentName} · ${body.model || 'default'}`
      : body.mode === 'council' ? `council · ${(body.models || []).length} models → ${body.model}` : body.model;
    let answer = '';
    const track = (e) => { if (e.type === 'token') answer += e.text; if (e.type === 'step' && e.step > 1) answer += '\n\n'; send(e); };
    if (!messages.length || messages.at(-1).role !== 'user') { send({ type: 'error', error: 'messages must end with a user message' }); return res.end(); }
    const started = Date.now();
    try {
      if (body.mode === 'agent') {
        const r = await core.agentsRuntime.runAgent({
          agentId: body.agent || 'nexus', model: body.model || undefined, task: messages.at(-1).content, history: messages.slice(0, -1),
          signal: ac.signal, onEvent: track, source: `console (${req.device.name})`,
        });
        answer = r.answer;
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer: r.answer, steps: r.steps, ms: Date.now() - started });
      } else if (body.mode === 'council') {
        const models = (body.models || []).slice(0, 6);
        if (models.length < 2) throw new Error('Council mode needs at least two models');
        const r = await core.agentsRuntime.runCouncil({ models, messages, fusionModel: body.model, signal: ac.signal, onEvent: track });
        answer = r.answer;
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer: r.answer, ms: Date.now() - started });
      } else {
        for await (const t of core.providers.stream(body.model, { system: body.system || '', messages, signal: ac.signal })) {
          track({ type: 'token', text: t });
        }
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer, ms: Date.now() - started });
      }
    } catch (e) {
      if (ac.signal.aborted) {
        if (thread) answer.trim() ? core.threads.finish(thread, answer.replace(/```action[\s\S]*?```/g, '').trim() + '\n\n*[stopped]*', meta) : core.threads.fail(thread);
      } else {
        thread && core.threads.fail(thread);
        send({ type: 'error', error: e.message });
      }
    }
    res.end();
  });

  route('GET', '/api/threads', async (req, res) => json(res, 200, core.threads.list()));
  route('GET', '/api/threads/:id', async (req, res) => {
    const t = core.threads.get(req.params.id);
    t ? json(res, 200, t) : json(res, 404, { error: 'No such conversation' });
  });
  route('DELETE', '/api/threads/:id', async (req, res) => { core.threads.remove(req.params.id); json(res, 200, { ok: true }); });

  route('POST', '/api/push/subscribe', async (req, res, body) => {
    if (req.device.id === 'owner') return json(res, 400, { error: 'Push needs a signed-in device' });
    core.devices.setPush(req.device, body.subscription || null);
    json(res, 200, { ok: true });
  });
  route('POST', '/api/push/test', async (req, res) => {
    const d = core.devices.store.data.devices[req.device.id];
    if (!d?.push) return json(res, 400, { error: 'Push is not enabled on this device' });
    const { sendPush } = await import('./push.js');
    try {
      const r = await sendPush(d.push, { type: 'notify', title: 'Claude OS', body: 'Push notifications are working.' },
        { vapid: core.vapid, subject: cfg.push.subject });
      if (r.gone) core.devices.setPush(d, null);
      json(res, r.ok ? 200 : 502, r.ok ? { ok: true } : { error: `Push service answered ${r.status}` });
    } catch (e) {
      json(res, 502, { error: `Could not reach the push service: ${e.message}` });
    }
  });

  route('POST', '/api/agents', async (req, res, body) => {
    const aid = String(body.id || body.name || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    if (!aid || !body.system) return json(res, 400, { error: 'id/name and system prompt are required' });
    core.agents.data.agents[aid] = {
      id: aid, name: String(body.name || aid).slice(0, 40), icon: String(body.icon || '◇').slice(0, 2),
      model: String(body.model || ''), system: String(body.system),
      tools: Array.isArray(body.tools) && body.tools.length ? body.tools.map(String) : ['*'],
    };
    core.agents.save();
    bus.emit('agents', Object.values(core.agents.data.agents));
    json(res, 200, core.agents.data.agents[aid]);
  });
  route('DELETE', '/api/agents/:id', async (req, res) => {
    if (req.params.id === 'nexus') return json(res, 400, { error: 'Claude Prime cannot be deleted' });
    delete core.agents.data.agents[req.params.id];
    core.agents.save();
    bus.emit('agents', Object.values(core.agents.data.agents));
    json(res, 200, { ok: true });
  });

  route('POST', '/api/missions', async (req, res, body) => json(res, 200, core.missions.create(body)));
  route('POST', '/api/missions/:id/:action', async (req, res) => {
    core.missions.action(req.params.id, req.params.action);
    json(res, 200, { ok: true });
  });
  route('GET', '/api/missions/:id', async (req, res) => {
    const m = core.missions.store.data.missions[req.params.id];
    m ? json(res, 200, m) : json(res, 404, { error: 'No such mission' });
  });

  route('POST', '/api/pairing-code', async (req, res) => json(res, 200, {
    ...core.devices.newPairCode(), urls: [...(cfg.publicUrl ? [cfg.publicUrl.replace(/\/$/, '')] : []), ...lanUrls(cfg.port)],
  }));
  route('POST', '/api/heartbeat', async (req, res, body) => {
    if (req.device.id !== 'owner') core.devices.heartbeat(req.device, body);
    json(res, 200, { ok: true });
  });
  route('POST', '/api/devices/:id/command', async (req, res, body) => {
    const n = core.devices.command({ type: body.type, title: body.title || 'Claude OS', body: body.body || '', url: body.url }, req.params.id);
    json(res, 200, { delivered: n });
  });
  route('DELETE', '/api/devices/:id', async (req, res) => { core.devices.revoke(req.params.id); json(res, 200, { ok: true }); });

  route('POST', '/api/approvals/:id', async (req, res, body) => {
    const ok = core.approvals.resolve(req.params.id, body.approve === true, req.device.name);
    json(res, ok ? 200 : 404, { ok });
  });
  route('POST', '/api/keepawake', async (req, res, body) => json(res, 200, body.on ? core.keepAwake.enable() : core.keepAwake.disable()));

  route('POST', '/api/memory', async (req, res, body) => {
    if (body.key) { core.memory.data.facts[body.key] = { value: String(body.value ?? ''), at: Date.now() }; core.memory.save(); }
    json(res, 200, { ok: true });
  });
  route('GET', '/api/memory', async (req, res) => json(res, 200, core.memory.data.facts));

  // ---------- static ----------
  const PUBLIC = path.join(ROOT, 'public');
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json' };
  function serveStatic(req, res, pathname) {
    const file = path.join(PUBLIC, path.normalize(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return serveStatic(req, res, '/index.html');
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': pathname === '/sw.js' ? 'no-cache' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
    const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
    if (!r) return json(res, 404, { error: 'Not found' });
    try {
      if (!r.public) {
        req.device = authed(req);
        if (!req.device) return json(res, 401, { error: 'Unauthorized' });
        // Cookie-authenticated writes must come from our own JS (CSRF guard).
        if (req.method !== 'GET' && !req.headers.authorization && req.headers['x-nexus'] !== '1') return json(res, 403, { error: 'Missing X-Nexus header' });
      }
      const m = url.pathname.match(r.re);
      req.params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
      await r.handler(req, res, body);
    } catch (e) {
      if (!res.headersSent) json(res, e.status || 500, { error: e.message });
      else res.end();
    }
  });

  core.server = server;
  core.ownerToken = () => secrets.data.ownerToken;
  core.close = () => {
    clearInterval(telemetry);
    core.missions.stop();
    core.keepAwake.disable();
    for (const s of [core.agents, core.memory, core.devices.store, core.missions.store, core.threads.store]) s.flush();
    server.closeAllConnections?.();
    return new Promise((r) => server.close(r));
  };
  return core;
}

function telemetryNow(core) {
  const cpus = os.cpus() || [];
  return {
    host: os.hostname(), platform: os.platform(), cpus: cpus.length || 1, // Android can report no CPUs
    load: os.loadavg()[0], memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem(),
    uptime: os.uptime(), activeMissions: core.missions.running.size,
    pendingApprovals: core.approvals.pending.size, time: Date.now(),
  };
}

function lanUrls(port) {
  let ifaces = {};
  try { ifaces = os.networkInterfaces(); } catch { /* Android/Termux may refuse this; fall back to none */ }
  return Object.values(ifaces).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}`);
}

// ---------- CLI entry ----------
// pathToFileURL handles Windows paths (C:\...), which a plain `file://` prefix does not.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const core = createClaudeOS();
  const { cfg } = core;
  core.server.listen(cfg.port, cfg.host, () => {
    const urls = [`http://localhost:${cfg.port}`, ...lanUrls(cfg.port)];
    console.log(`
   ██████╗██╗      █████╗ ██╗   ██╗██████╗ ███████╗   ██████╗ ███████╗
  ██╔════╝██║     ██╔══██╗██║   ██║██╔══██╗██╔════╝  ██╔═══██╗██╔════╝
  ██║     ██║     ███████║██║   ██║██║  ██║█████╗    ██║   ██║███████╗
  ██║     ██║     ██╔══██║██║   ██║██║  ██║██╔══╝    ██║   ██║╚════██║
  ╚██████╗███████╗██║  ██║╚██████╔╝██████╔╝███████╗  ╚██████╔╝███████║
   ╚═════╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝   ╚═════╝ ╚══════╝  online

  Open:        ${[...(cfg.publicUrl ? [cfg.publicUrl + '  (HTTPS, for phones)'] : []), ...urls].join('\n               ')}
  Access key:  ${core.ownerToken()}
  Data:        ${cfg.dataDir}
  Workspace:   ${cfg.workspace}
  Providers:   ${core.providers.summary().map((p) => `${p.id}(${p.status})`).join(' ')}
`);
  });
  const shutdown = async () => { console.log('\nClaude OS shutting down; missions will resume on next start.'); await core.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
