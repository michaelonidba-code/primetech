// GodEye: personal AI command center. Zero-build Node server: API + live event stream + web app.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import { spawn, execFile } from 'node:child_process';
import { loadConfig, ROOT, legacyModel, upgradeModel } from './config.js';
import { Store, json, readBody, id, safeEqual } from './util.js';
import { Providers, findCommand, forgetCommand } from './providers.js';
import { DEFAULT_AGENTS, makeAgentRunner } from './agents.js';
import { Missions } from './missions.js';
import { Devices, Approvals } from './devices.js';
import { KeepAwake } from './keepawake.js';
import { availableTools } from './tools.js';
import { vapidKeys } from './push.js';
import { Threads } from './threads.js';
import { Vault } from './vault.js';
import { Skills } from './skills.js';
import { ClaudeSkills } from './claudeskills.js';
import { Router } from './router.js';
import { Voice, REALTIME_VOICES } from './voice.js';
import { Today, activity } from './today.js';
import { Control, Briefing } from './control.js';
import { loadCertificate, dualServer, lanIps } from './tls.js';
import { LocalModels } from './local.js';

export function createGodEye(cfg = loadConfig()) {
  const bus = new EventEmitter();
  bus.setMaxListeners(100);
  const core = { cfg, bus };

  const secrets = new Store(path.join(cfg.dataDir, 'secrets.json'), { ownerToken: '' });
  const envToken = process.env.GODEYE_OWNER_TOKEN || process.env.CLAUDE_OS_OWNER_TOKEN || process.env.NEXUS_OWNER_TOKEN;
  if (!secrets.data.ownerToken) { secrets.data.ownerToken = envToken || id(16); secrets.flush(); }
  if (envToken) secrets.data.ownerToken = envToken;

  core.vapid = vapidKeys(secrets);
  // Settings changed from the app (e.g. the one-click engine switch) override the config file.
  core.settings = new Store(path.join(cfg.dataDir, 'settings.json'), {});
  if (core.settings.data.defaultModel) cfg.defaultModel = upgradeModel(legacyModel(core.settings.data.defaultModel));
  if (core.settings.data.voiceMode) cfg.voice.mode = core.settings.data.voiceMode;
  if (core.settings.data.voiceName) cfg.voice.realtime.voice = core.settings.data.voiceName;
  if (core.settings.data.voiceProfile !== undefined) cfg.voice.voicestudio.profileId = core.settings.data.voiceProfile;
  if (core.settings.data.voiceSteps) cfg.voice.voicestudio.steps = core.settings.data.voiceSteps;
  for (const k of ['pauseMs', 'fastRoute', 'interrupt']) if (core.settings.data[`voice_${k}`] !== undefined) cfg.voice[k] = core.settings.data[`voice_${k}`];
  if (cfg.providers.anthropic) Object.assign(cfg.providers.anthropic, core.settings.data.claudePowers || {});
  core.providers = new Providers(cfg);
  core.vault = new Vault(cfg);
  core.router = new Router(core);
  core.providers.resolveAuto = () => core.router.pick(3);
  core.threads = new Threads(core, new Store(path.join(cfg.dataDir, 'threads.json'), { threads: {} }));
  core.agents = new Store(path.join(cfg.dataDir, 'agents.json'), { agents: DEFAULT_AGENTS });
  // Installs from before the GodEye name (NEXUS, then Claude OS): rename the built-in agents that still carry the old one.
  for (const [aid, a] of Object.entries(core.agents.data.agents)) {
    if (DEFAULT_AGENTS[aid] && /NEXUS|Claude OS/.test(`${a.name} ${a.system}`)) {
      a.name = a.name.replace('NEXUS Prime', 'Claude Prime');
      a.system = a.system.replace(/NEXUS Prime/g, 'Claude Prime').replace(/NEXUS|Claude OS/g, 'GodEye');
      core.agents.save();
    }
  }
  core.memory = new Store(path.join(cfg.dataDir, 'memory.json'), { facts: {} });
  core.devices = new Devices(core, new Store(path.join(cfg.dataDir, 'devices.json'), { devices: {} }));
  core.approvals = new Approvals(core);
  core.agentsRuntime = makeAgentRunner(core);
  core.missions = new Missions(core, new Store(path.join(cfg.dataDir, 'missions.json'), { missions: {} }));
  core.voice = new Voice(core);
  core.skills = new Skills(core, new Store(path.join(cfg.dataDir, 'skills.json'), { runs: [], schedules: {}, lastScheduled: {} }));
  core.claudeSkills = new ClaudeSkills(core);
  if (core.claudeSkills.on) core.claudeSkills.sync().catch((e) => console.error('[claude skills]', e.message));
  core.today = new Today(core);
  core.control = new Control(core);
  core.briefing = new Briefing(core);
  core.local = new LocalModels(core);
  core.local.boot();
  core.keepAwake = new KeepAwake((s) => bus.emit('keepawake', s));
  if (core.settings.data.keepAwake ?? cfg.keepAwake.onStart) core.keepAwake.enable();

  // Fan bus events out to every connected device.
  for (const ev of ['mission', 'missions', 'devices', 'approval', 'keepawake', 'agents', 'thread', 'threads', 'skills', 'settings', 'today', 'providers', 'control', 'briefing']) {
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
    claudePowers: claudePowers(),
    providers: core.providers.summary(),
    agents: Object.values(core.agents.data.agents),
    tools: availableTools(cfg).map((t) => ({ name: t.name, desc: t.desc })),
    toolConfig: { shell: cfg.tools.shell.enabled || cfg.control.full, files: cfg.tools.files.enabled, http: cfg.tools.http.enabled },
    control: core.control.state(),
    briefing: core.briefing.state(),
    missions: core.missions.list(),
    devices: core.devices.list(),
    approvals: core.approvals.list(),
    keepAwake: core.keepAwake.state,
    memory: Object.keys(core.memory.data.facts).length,
    telemetry: telemetryNow(core),
    lanUrls: lanUrls(cfg.port),
    httpsLan: core.https ? lanUrls(cfg.port, 'https') : [],
    publicUrl: cfg.publicUrl,
    threads: core.threads.list(),
    pushKey: core.vapid.publicKey,
    pushEnabled: !!core.devices.store.data.devices[req.device.id]?.push,
    skills: core.skills.list(),
    claudeSkills: core.claudeSkills.status(),
    morning: core.skills.morning(),
    skillRuns: core.skills.runs(),
    vault: core.vault.stats(),
    router: { small: cfg.router.small, big: cfg.router.big, smallNow: core.router.pick(2), bigNow: core.router.pick(3) },
    terminal: cfg.tools.terminal.enabled,
    voice: core.voice.status(),
    today: core.today.get(),
    activity: activity(core),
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
    const metaFor = (model) => body.mode === 'agent' ? `${agentName} · ${model || 'default'}`
      : body.mode === 'council' ? `council · ${(body.models || []).length} models → ${model}` : model;
    let meta = metaFor(body.model);
    let answer = '';
    const track = (e) => { if (e.type === 'token') answer += e.text; if (e.type === 'step' && e.step > 1) answer += '\n\n'; send(e); };
    if (!messages.length || messages.at(-1).role !== 'user') { send({ type: 'error', error: 'messages must end with a user message' }); return res.end(); }
    const started = Date.now();
    // A live voice turn: the answer is read aloud, so ask for something short and speakable (faster to write and to say).
    const SPOKEN = 'This answer will be read aloud in a live voice conversation: reply in one to three short, natural sentences ' +
      'unless asked for more detail, with no markdown, lists, tables, code or URLs.';
    try {
      // "auto": the router answers from saved work, or picks the small or the big model.
      if ((body.model || cfg.defaultModel) === 'auto' && body.mode !== 'council') {
        const r = await core.router.route(messages.at(-1).content, { signal: ac.signal, fast: !!body.spoken && cfg.voice.fastRoute });
        send({ type: 'route', tier: r.tier, model: r.model, reason: r.reason });
        if (r.tier === 1) {
          answer = `${r.run.output}\n\n*From your saved **${r.run.name}** run (${new Date(r.run.finishedAt).toLocaleString()}); no model was called. ` +
            'Pick a model instead of auto for a fresh answer.*';
          meta = `auto · tier 1 · saved ${r.run.name}`;
          send({ type: 'token', text: answer });
          thread && core.threads.finish(thread, answer, meta);
          send({ type: 'done', answer, ms: Date.now() - started, meta });
          return res.end();
        }
        body.model = r.model;
        meta = metaFor(`auto · tier ${r.tier} · ${r.model}`);
      }
      if (body.mode === 'agent') {
        const r = await core.agentsRuntime.runAgent({
          agentId: body.agent || 'nexus', model: body.model || undefined, history: messages.slice(0, -1),
          task: messages.at(-1).content + (body.spoken ? `\n\n(${SPOKEN})` : ''),
          signal: ac.signal, onEvent: track, source: `console (${req.device.name})`,
        });
        answer = r.answer;
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer: r.answer, steps: r.steps, ms: Date.now() - started, meta });
      } else if (body.mode === 'council') {
        const models = (body.models || []).slice(0, 6);
        if (models.length < 2) throw new Error('Council mode needs at least two models');
        const r = await core.agentsRuntime.runCouncil({ models, messages, fusionModel: body.model, signal: ac.signal, onEvent: track });
        answer = r.answer;
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer: r.answer, ms: Date.now() - started });
      } else {
        for await (const t of core.providers.stream(body.model, { system: [body.system, body.spoken && SPOKEN].filter(Boolean).join('\n\n'), messages, signal: ac.signal })) {
          track({ type: 'token', text: t });
        }
        thread && core.threads.finish(thread, answer, meta);
        send({ type: 'done', answer, ms: Date.now() - started, meta });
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
      const r = await sendPush(d.push, { type: 'notify', title: 'GodEye', body: 'Push notifications are working.' },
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
    ...core.devices.newPairCode(), urls: [...(cfg.publicUrl ? [cfg.publicUrl.replace(/\/$/, '')] : []), ...(core.https ? lanUrls(cfg.port, 'https') : []), ...lanUrls(cfg.port)],
  }));
  route('POST', '/api/heartbeat', async (req, res, body) => {
    if (req.device.id !== 'owner') core.devices.heartbeat(req.device, body);
    json(res, 200, { ok: true });
  });
  route('POST', '/api/devices/:id/command', async (req, res, body) => {
    const n = core.devices.command({ type: body.type, title: body.title || 'GodEye', body: body.body || '', url: body.url }, req.params.id);
    json(res, 200, { delivered: n });
  });
  route('DELETE', '/api/devices/:id', async (req, res) => { core.devices.revoke(req.params.id); json(res, 200, { ok: true }); });

  route('POST', '/api/approvals/:id', async (req, res, body) => {
    const ok = core.approvals.resolve(req.params.id, body.approve === true, req.device.name);
    json(res, ok ? 200 : 404, { ok });
  });
  // The choice is remembered, so GodEye keeps the computer awake again after a restart.
  route('POST', '/api/keepawake', async (req, res, body) => {
    core.settings.data.keepAwake = !!body.on;
    core.settings.save();
    json(res, 200, body.on ? core.keepAwake.enable() : core.keepAwake.disable());
  });

  // ---------- skills ----------
  route('GET', '/api/skills', async (req, res) => json(res, 200, { skills: core.skills.list(), runs: core.skills.runs() }));
  route('GET', '/api/skills/claude', async (req, res) => json(res, 200, core.claudeSkills.status()));
  route('POST', '/api/skills/claude/sync', async (req, res) => json(res, 200, { ...(await core.claudeSkills.sync()), skills: core.skills.list() }));
  route('POST', '/api/skills/claude/auto', async (req, res, body) => json(res, 200, core.claudeSkills.setSync(body.on)));
  route('GET', '/api/skills/morning', async (req, res) => json(res, 200, core.skills.morning()));
  route('POST', '/api/skills/morning', async (req, res, body) => json(res, 200, { morning: core.skills.setMorning(body.ids, String(body.start || '07:00'), body.gap), skills: core.skills.list() }));
  route('POST', '/api/skills/import', async (req, res, body) => json(res, 200, { ...core.claudeSkills.importArchive(body.data, String(body.name || 'upload.zip').slice(0, 80)), skills: core.skills.list() }));
  route('POST', '/api/skills/generate', async (req, res, body) => json(res, 200, { created: await core.skills.generate(body.text, body.model) }));
  route('POST', '/api/skills', async (req, res, body) => {
    const sid = String(body.id || body.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    if (!sid || !String(body.body || '').trim()) return json(res, 400, { error: 'A name and instructions are required' });
    core.skills.write(sid, { name: String(body.name || sid).slice(0, 60), description: String(body.description || '').slice(0, 200),
      input: String(body.input || '').slice(0, 100), body: String(body.body) });
    if (body.schedule !== undefined) core.skills.setSchedule(sid, String(body.schedule || ''));
    core.skills.emit();
    json(res, 200, core.skills.get(sid));
  });
  route('GET', '/api/skills/:id', async (req, res) => {
    const s = core.skills.get(req.params.id);
    s ? json(res, 200, s) : json(res, 404, { error: 'No such skill' });
  });
  route('POST', '/api/skills/:id/run', async (req, res, body) => json(res, 200, core.skills.run(req.params.id, { input: body.input || '' })));
  route('POST', '/api/skills/:id/schedule', async (req, res, body) => { core.skills.setSchedule(req.params.id, String(body.time || '')); json(res, 200, { ok: true }); });
  route('DELETE', '/api/skills/:id', async (req, res) => { core.skills.remove(req.params.id); json(res, 200, { ok: true }); });
  route('GET', '/api/skill-runs/:id', async (req, res) => {
    const r = core.skills.getRun(req.params.id);
    r ? json(res, 200, r) : json(res, 404, { error: 'No such run' });
  });
  route('POST', '/api/skill-runs/:id/cancel', async (req, res) => { core.skills.cancel(req.params.id); json(res, 200, { ok: true }); });

  // ---------- vault (second brain) ----------
  const q = (req, k) => new URL(req.url, 'http://x').searchParams.get(k) || '';
  route('GET', '/api/vault', async (req, res) => json(res, 200, core.vault.stats()));
  route('GET', '/api/vault/list', async (req, res) => json(res, 200, core.vault.list(q(req, 'path') || '.')));
  route('GET', '/api/vault/file', async (req, res) => json(res, 200, { path: q(req, 'path'), content: core.vault.read(q(req, 'path')) }));
  route('GET', '/api/vault/search', async (req, res) => json(res, 200, core.vault.search(q(req, 'q'))));

  // ---------- settings: one-click engine switch, Claude powers ----------
  const POWERS = ['webSearch', 'webFetch', 'codeExecution', 'fast'];
  // Missing settings mean the provider's defaults: on for the server tools, off for fast mode.
  const claudePowers = () => Object.fromEntries(POWERS.map((k) => [k, k === 'fast' ? !!cfg.providers.anthropic?.fast : cfg.providers.anthropic?.[k] !== false]));
  route('POST', '/api/settings', async (req, res, body) => {
    if (body.defaultModel !== undefined) {
      const ref = String(body.defaultModel);
      if (ref !== 'auto') {
        const pid = ref.split(':')[0];
        if (!ref.includes(':') || !cfg.providers[pid]) return json(res, 400, { error: 'defaultModel must be "auto" or "provider:model"' });
      }
      cfg.defaultModel = core.settings.data.defaultModel = ref;
    }
    if (body.voiceMode !== undefined) {
      if (!['browser', 'realtime', 'local', 'voicestudio'].includes(body.voiceMode)) return json(res, 400, { error: 'voiceMode must be browser, realtime, local or voicestudio' });
      cfg.voice.mode = core.settings.data.voiceMode = body.voiceMode;
    }
    if (body.voiceName !== undefined) {
      if (!REALTIME_VOICES.includes(body.voiceName)) return json(res, 400, { error: `voiceName must be one of ${REALTIME_VOICES.join(', ')}` });
      cfg.voice.realtime.voice = core.settings.data.voiceName = body.voiceName;
    }
    if (body.voiceProfile !== undefined) { // a VoiceStudio voice profile id; empty = VoiceStudio's own choice
      const id = String(body.voiceProfile);
      if (id.length > 200 || /[\s/\\]/.test(id)) return json(res, 400, { error: 'voiceProfile is not a valid profile id' });
      cfg.voice.voicestudio.profileId = core.settings.data.voiceProfile = id;
    }
    if (body.voiceSteps !== undefined) { // VoiceStudio quality: 8 fast, 16 balanced, 32 best
      const n = Number(body.voiceSteps);
      if (![8, 16, 32].includes(n)) return json(res, 400, { error: 'voiceSteps must be 8, 16 or 32' });
      cfg.voice.voicestudio.steps = core.settings.data.voiceSteps = n;
    }
    if (body.voicePause !== undefined) {
      const n = Number(body.voicePause);
      if (!Number.isInteger(n) || n < 300 || n > 3000) return json(res, 400, { error: 'voicePause must be 300 to 3000 milliseconds' });
      cfg.voice.pauseMs = core.settings.data.voice_pauseMs = n;
    }
    for (const [k, key] of [['voiceFastRoute', 'fastRoute'], ['voiceInterrupt', 'interrupt']]) {
      if (body[k] === undefined) continue;
      if (typeof body[k] !== 'boolean') return json(res, 400, { error: `${k} must be true or false` });
      cfg.voice[key] = core.settings.data[`voice_${key}`] = body[k];
    }
    if (body.claudePowers !== undefined) {
      const c = body.claudePowers;
      if (!c || typeof c !== 'object' || Object.entries(c).some(([k, v]) => !POWERS.includes(k) || typeof v !== 'boolean')) {
        return json(res, 400, { error: `claudePowers takes true or false for ${POWERS.join(', ')}` });
      }
      if (!cfg.providers.anthropic) return json(res, 400, { error: 'The anthropic provider is not configured' });
      Object.assign(cfg.providers.anthropic, c);
      core.settings.data.claudePowers = { ...core.settings.data.claudePowers, ...c };
    }
    core.settings.save();
    bus.emit('settings', { defaultModel: cfg.defaultModel, voice: core.voice.status(), claudePowers: claudePowers() });
    json(res, 200, { defaultModel: cfg.defaultModel, voice: core.voice.status(), claudePowers: claudePowers() });
  });

  // ---------- full control and the morning briefing ----------
  route('POST', '/api/control', async (req, res, body) => {
    if (typeof body.full !== 'boolean') return json(res, 400, { error: 'full must be true or false' });
    console.log(`[control] ${req.device.name} turned full control ${body.full ? 'on' : 'off'}`);
    json(res, 200, core.control.set(body.full));
  });
  route('POST', '/api/briefing', async (req, res, body) => json(res, 200, core.briefing.update(body)));
  route('POST', '/api/briefing/run', async (req, res) => json(res, 200, core.briefing.run()));
  route('POST', '/api/briefing/say', async (req, res, body) => {
    const text = String(body.text || '').trim() || 'Good morning. This is how your GodEye briefing will sound.';
    core.briefing.say(text.slice(0, 2000));
    json(res, 200, { ok: true });
  });

  // ---------- voice ----------
  route('POST', '/api/voice/realtime/session', async (req, res, body) => json(res, 200, await core.voice.realtimeSession({ voice: body.voice })));
  route('POST', '/api/voice/tool', async (req, res, body) => json(res, 200, {
    output: await core.voice.tool(String(body.name || ''), body.args || {}, { device: req.device.name, threadId: body.threadId }),
  }));
  // A finished spoken exchange from a live session, saved like any conversation (and so to the vault).
  route('POST', '/api/voice/exchange', async (req, res, body) => {
    const user = String(body.user || '').trim(), assistant = String(body.assistant || '').trim();
    if (!user || !assistant) return json(res, 400, { error: 'user and assistant text are required' });
    const t = core.threads.addExchange(body.threadId, `🎙 ${user}`, assistant, req.device.name, `live voice · ${cfg.voice.realtime.model}`);
    json(res, 200, { threadId: t.id });
  });
  route('POST', '/api/voice/transcribe', async (req, res, body) => {
    const audio = Buffer.from(String(body.audio || ''), 'base64');
    if (audio.length < 200) return json(res, 400, { error: 'No audio received' });
    json(res, 200, { text: await core.voice.transcribe(audio, String(body.mime || 'audio/webm')) });
  });
  // ---------- today: schedule, tasks and headlines from TODAY.md in the vault ----------
  route('GET', '/api/today', async (req, res) => json(res, 200, { ...core.today.get(), activity: activity(core) }));
  route('POST', '/api/today/task', async (req, res, body) => json(res, 200, core.today.add(body.text)));
  route('POST', '/api/today/toggle', async (req, res, body) => json(res, 200, core.today.toggle(Number(body.line), String(body.text || ''))));

  // The voices saved in VoiceStudio, to choose which one GodEye speaks in.
  route('GET', '/api/voice/studio/voices', async (req, res) => json(res, 200, await core.voice.studio.voices()));
  route('POST', '/api/voice/speak', async (req, res, body) => {
    const a = await core.voice.speech(body.text);
    res.writeHead(200, { 'content-type': a.type, 'content-length': a.data.length, 'cache-control': 'no-store' });
    res.end(a.data);
  });

  // ---------- terminal ----------
  // Runs what you type, in the vault folder, streaming output as NDJSON. Off unless tools.terminal.enabled is true.
  route('POST', '/api/terminal', async (req, res, body) => {
    if (!cfg.tools.terminal.enabled) return json(res, 403, { error: 'The terminal is off. Set "tools": { "terminal": { "enabled": true } } in config/godeye.json and restart.' });
    const command = String(body.command || '').trim();
    if (!command) return json(res, 400, { error: 'Type a command' });
    console.log(`[terminal] ${req.device.name}: ${command}`);
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const send = (e) => { if (!res.writableEnded) res.write(JSON.stringify(e) + '\n'); };
    const win = process.platform === 'win32';
    const child = spawn(command, { shell: true, cwd: cfg.vault.path, windowsHide: true, detached: !win, env: process.env });
    const kill = () => {
      if (child.exitCode !== null || !child.pid) return;
      if (win) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
      else try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
    };
    const timer = setTimeout(() => { send({ type: 'out', stream: 'stderr', text: `\n[stopped after ${cfg.tools.terminal.timeoutSec}s]\n` }); kill(); },
      (cfg.tools.terminal.timeoutSec || 600) * 1000);
    res.on('close', () => { if (!res.writableEnded) kill(); });
    child.stdout.on('data', (d) => send({ type: 'out', stream: 'stdout', text: d.toString() }));
    child.stderr.on('data', (d) => send({ type: 'out', stream: 'stderr', text: d.toString() }));
    child.on('error', (e) => send({ type: 'out', stream: 'stderr', text: e.message + '\n' }));
    child.on('close', (code) => { clearTimeout(timer); send({ type: 'exit', code }); res.end(); });
  });

  // ---------- install or update a coding-agent engine (Claude Code, Codex) on this computer ----------
  // Fixed commands only: the official installers, or the tool's own update. Output streams back like the terminal.
  // Local model servers (Ollama, LM Studio): start, start with GodEye, download Ollama models.
  route('POST', '/api/providers/:id/start', async (req, res) => {
    await core.local.start(req.params.id);
    json(res, 200, { providers: core.providers.summary() });
  });
  route('POST', '/api/providers/:id/autostart', async (req, res, body) => {
    core.local.setAutoStart(req.params.id, body.on === true);
    json(res, 200, { providers: core.providers.summary() });
  });
  route('POST', '/api/providers/:id/pull', async (req, res, body) => {
    const model = String(body.model || '').trim();
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const send = (e) => { if (!res.writableEnded) res.write(JSON.stringify(e) + '\n'); };
    try {
      await core.local.pull(req.params.id, model, (text) => send({ type: 'out', text }), ac.signal);
      send({ type: 'exit', code: 0 });
    } catch (e) {
      send({ type: 'out', text: e.message + '\n', stream: 'stderr' });
      send({ type: 'exit', code: 1 });
    }
    res.end();
  });
  route('POST', '/api/providers/:id/setup', async (req, res) => {
    const p = cfg.providers[req.params.id];
    if (p?.type !== 'cli' || !['claude', 'codex'].includes(p.command)) return json(res, 404, { error: 'Only Claude Code and Codex can be installed from here.' });
    const win = process.platform === 'win32';
    const exe = findCommand(p.command);
    const npm = win ? 'npm.cmd' : 'npm';
    const [file, args, label] = p.command === 'claude'
      ? exe ? [exe, ['update'], 'Updating Claude Code']
        : win ? ['powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'], 'Installing Claude Code']
          : ['bash', ['-c', 'curl -fsSL https://claude.ai/install.sh | bash'], 'Installing Claude Code']
      : [npm, ['install', '-g', '@openai/codex@latest'], exe ? 'Updating Codex' : 'Installing Codex'];
    console.log(`[setup] ${req.device.name}: ${label}`);
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const send = (e) => { if (!res.writableEnded) res.write(JSON.stringify(e) + '\n'); };
    send({ type: 'out', stream: 'stdout', text: `${label}…\n` });
    const shell = win && /\.(cmd|bat)$/i.test(file);
    const child = spawn(shell ? `"${file}"` : file, args, { cwd: os.homedir(), windowsHide: true, shell, env: process.env });
    const timer = setTimeout(() => { send({ type: 'out', stream: 'stderr', text: '\n[stopped after 10 minutes]\n' }); child.kill(); }, 600000);
    child.stdout.on('data', (d) => send({ type: 'out', stream: 'stdout', text: d.toString() }));
    child.stderr.on('data', (d) => send({ type: 'out', stream: 'stderr', text: d.toString() }));
    child.on('error', (e) => send({ type: 'out', stream: 'stderr', text: e.message + '\n' }));
    child.on('close', (code) => {
      clearTimeout(timer);
      forgetCommand(p.command);
      const found = findCommand(p.command);
      send({ type: 'exit', code, installed: !!found, path: found });
      res.end();
      bus.emit('providers', core.providers.summary());
    });
  });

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

  const handler = async (req, res) => {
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
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req, url.pathname === '/api/voice/transcribe' ? 12 * 2 ** 20 : url.pathname === '/api/skills/import' ? 30 * 2 ** 20 : undefined);
      await r.handler(req, res, body);
    } catch (e) {
      if (!res.headersSent) json(res, e.status || 500, { error: e.message });
      else res.end();
    }
  };
  const plain = http.createServer(handler);
  let secure = null;
  if (cfg.https?.enabled !== false) {
    try { secure = https.createServer(loadCertificate(cfg.dataDir), handler); }
    catch (e) { console.error(`HTTPS is off: ${e.message}`); }
  }
  core.https = !!secure;
  const server = secure ? dualServer(plain, secure) : plain;

  core.server = server;
  core.ownerToken = () => secrets.data.ownerToken;
  core.close = () => {
    clearInterval(telemetry);
    core.missions.stop();
    core.skills.stop();
    core.claudeSkills.stop();
    core.briefing.close();
    core.local.close();
    core.keepAwake.disable();
    for (const s of [core.agents, core.memory, core.devices.store, core.missions.store, core.threads.store, core.skills.store, core.settings]) s.flush();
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

function lanUrls(port, scheme = 'http') {
  return lanIps().map((ip) => `${scheme}://${ip}:${port}`);
}

// ---------- CLI entry ----------
// pathToFileURL handles Windows paths (C:\...), which a plain `file://` prefix does not.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const core = createGodEye();
  const { cfg } = core;
  core.server.listen(cfg.port, cfg.host, () => {
    const urls = [`http://localhost:${cfg.port}`, ...lanUrls(cfg.port), ...(core.https ? lanUrls(cfg.port, 'https').map((u) => `${u}  (HTTPS for phones on your Wi-Fi: microphone works; accept the browser warning once)`) : [])];
    console.log(`
   ██████╗  ██████╗ ██████╗ ███████╗██╗   ██╗███████╗
  ██╔════╝ ██╔═══██╗██╔══██╗██╔════╝╚██╗ ██╔╝██╔════╝
  ██║  ███╗██║   ██║██║  ██║█████╗   ╚████╔╝ █████╗
  ██║   ██║██║   ██║██║  ██║██╔══╝    ╚██╔╝  ██╔══╝
  ╚██████╔╝╚██████╔╝██████╔╝███████╗   ██║   ███████╗
   ╚═════╝  ╚═════╝ ╚═════╝ ╚══════╝   ╚═╝   ╚══════╝  online

  Open:        ${[...(cfg.publicUrl ? [cfg.publicUrl + '  (HTTPS, for phones)'] : []), ...urls].join('\n               ')}
  Access key:  ${core.ownerToken()}
  Data:        ${cfg.dataDir}
  Workspace:   ${cfg.workspace}
  Vault:       ${cfg.vault.path}
  Skills:      ${core.skills.list().map((s) => s.id + (s.schedule ? '@' + s.schedule : '')).join(' ') || 'none'}
  Providers:   ${core.providers.summary().map((p) => `${p.id}(${p.status})`).join(' ')}
`);
  });
  const shutdown = async () => { console.log('\nGodEye shutting down; missions will resume on next start.'); await core.close(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
