// The GodEye layers: skills, the vault (second brain), the router, engines, settings and the terminal.
// Runs against a real server with the offline simulator; no API keys needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import zlibMod from 'node:zlib';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createGodEye } from '../server/index.js';
import { TOOLS } from '../server/tools.js';
import { parseSkill } from '../server/skills.js';
import { findCommand, forgetCommand } from '../server/providers.js';
import { isDangerous, spokenText } from '../server/control.js';
import { availableTools } from '../server/tools.js';

let core, base, cookie;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'godeye-layers-'));
const vault = path.join(tmp, 'vault');
const SIM = 'simulator:godeye-sim';

// A stand-in for a coding-agent CLI: reads the prompt on stdin, prints it back in upper case.
const fakeCli = path.join(tmp, 'fake-agent');
fs.writeFileSync(fakeCli, '#!/usr/bin/env node\nlet s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write("ENGINE["+process.argv.slice(2).join(" ")+"] "+s.trim().split("\\n").pop().toUpperCase())});\n');
fs.chmodSync(fakeCli, 0o755);

before(async () => {
  const cfgFile = path.join(tmp, 'godeye.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    dataDir: path.join(tmp, 'data'), skills: { claudeRoots: [] }, workspace: path.join(tmp, 'ws'), vault, defaultModel: SIM,
    router: { small: SIM, big: SIM },
    providers: {
      fakecli: { type: 'cli', command: fakeCli, args: ['--print'], modelFlag: '--model', modelAt: 1, models: ['default', 'big'] },
      missingcli: { type: 'cli', command: 'definitely-not-installed-xyz', models: ['default'] },
    },
    missions: { concurrency: 2, maxCycles: 2, maxStepsPerCycle: 4 },
  }));
  core = createGodEye(loadConfig(cfgFile));
  await new Promise((r) => core.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${core.server.address().port}`;
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: core.ownerToken(), name: 'Layers' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await core.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const call = (p, { method = 'GET', body } = {}) => fetch(base + p, {
  method, headers: { 'x-nexus': '1', cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const getJson = async (p, opts) => (await call(p, opts)).json();
const events = async (p, body) => (await (await call(p, { method: 'POST', body })).text()).trim().split('\n').map((l) => JSON.parse(l));
async function waitRun(rid) {
  for (let i = 0; i < 200; i++) {
    const r = await getJson(`/api/skill-runs/${rid}`);
    if (!['queued', 'running'].includes(r.status)) return r;
    await new Promise((res) => setTimeout(res, 50));
  }
  throw new Error('skill run did not finish');
}

// ---------- vault ----------
test('the vault is laid out like a Karpathy-style Obsidian vault', () => {
  for (const f of ['AGENTS.md', 'index.md', 'raw/index.md', 'raw/conversations', 'wiki/index.md', 'outputs/index.md', 'skills']) {
    assert.ok(fs.existsSync(path.join(vault, f)), f);
  }
});

test('an existing vault file is never overwritten', async () => {
  fs.writeFileSync(path.join(vault, 'AGENTS.md'), '# mine');
  core.vault.init();
  assert.equal(fs.readFileSync(path.join(vault, 'AGENTS.md'), 'utf8'), '# mine');
});

test('every conversation is saved to raw/conversations', async () => {
  const ev = await events('/api/chat', { mode: 'direct', model: SIM, text: 'remember the blue project' });
  const tid = ev.find((e) => e.type === 'thread').id;
  const files = fs.readdirSync(path.join(vault, 'raw/conversations')).filter((f) => f.includes(tid));
  assert.equal(files.length, 1);
  const text = fs.readFileSync(path.join(vault, 'raw/conversations', files[0]), 'utf8');
  assert.match(text, /remember the blue project/);
  assert.match(text, /conversation: /);
  const hits = await getJson('/api/vault/search?q=blue%20project');
  assert.ok(hits.some((h) => h.path.includes(tid)));
});

test('file tools reach the vault with a vault/ prefix and stay inside it', async () => {
  const ctx = { cfg: core.cfg };
  await TOOLS.write_file.run({ path: 'vault/wiki/blue.md', content: 'Blue project notes' }, ctx);
  assert.ok(fs.existsSync(path.join(vault, 'wiki/blue.md')));
  assert.match(await TOOLS.read_file.run({ path: 'vault/wiki/blue.md' }, ctx), /Blue project/);
  await assert.rejects(TOOLS.read_file.run({ path: 'vault/../godeye.json' }, ctx), /outside the vault/);
  assert.match(await TOOLS.vault_search.run({ query: 'blue' }, { ...ctx, vault: core.vault }), /wiki\/blue\.md/);
});

test('the vault API lists and opens files but refuses paths outside it', async () => {
  const st = await getJson('/api/state');
  assert.ok(st.vault.wiki >= 1);
  const list = await getJson('/api/vault/list?path=wiki');
  assert.ok(list.find((f) => f.name === 'blue.md'));
  assert.equal((await getJson('/api/vault/file?path=wiki/blue.md')).content, 'Blue project notes');
  assert.equal((await call('/api/vault/file?path=../godeye.json')).status, 400);
});

// ---------- skills ----------
test('starter skills are installed as SKILL.md files', async () => {
  const { skills } = await getJson('/api/skills');
  for (const id of ['morning-brief', 'compile-wiki', 'research-digest', 'weekly-review']) assert.ok(skills.find((s) => s.id === id), id);
  const { meta, body } = parseSkill(fs.readFileSync(path.join(vault, 'skills/morning-brief/SKILL.md'), 'utf8'));
  assert.equal(meta.name, 'Morning brief');
  assert.ok(body.length > 50);
});

test('a skill runs in the background and its output is saved to the vault', async () => {
  const run = await getJson('/api/skills/morning-brief/run', { method: 'POST', body: {} });
  assert.equal(run.status, 'queued');
  const done = await waitRun(run.id);
  assert.equal(done.status, 'done', done.error);
  assert.ok(done.output.length > 10);
  assert.match(done.file, /^outputs\/skills\/morning-brief\/.+\.md$/);
  assert.ok(fs.readFileSync(path.join(vault, done.file), 'utf8').includes(done.output.slice(0, 30)));
  const { skills } = await getJson('/api/skills');
  assert.equal(skills.find((s) => s.id === 'morning-brief').lastRun.status, 'done');
});

test('skills take input', async () => {
  const run = await getJson('/api/skills/research-digest/run', { method: 'POST', body: { input: 'solid-state batteries' } });
  const done = await waitRun(run.id);
  assert.equal(done.status, 'done');
  assert.equal(done.input, 'solid-state batteries');
});

test('scheduled skills run once a day at their time', async () => {
  assert.equal((await call('/api/skills/weekly-review/schedule', { method: 'POST', body: { time: '25:99' } })).status, 400);
  assert.equal((await call('/api/skills/weekly-review/schedule', { method: 'POST', body: { time: '00:00' } })).status, 200);
  core.skills.store.data.lastScheduled['weekly-review'] = ''; // pretend it has not run today
  const before = core.skills.store.data.runs.length;
  core.skills.tickSchedule();
  core.skills.tickSchedule(); // a second tick the same day does nothing
  const runs = core.skills.store.data.runs.filter((r) => r.skill === 'weekly-review' && r.trigger === 'schedule');
  assert.equal(core.skills.store.data.runs.length, before + 1);
  assert.equal(runs.length, 1);
  await waitRun(runs[0].id);
  assert.equal((await getJson('/api/skills')).skills.find((s) => s.id === 'weekly-review').schedule, '00:00');
});

test('"turn my day into skills" writes new SKILL.md files', async () => {
  const { created } = await getJson('/api/skills/generate', { method: 'POST', body: { text: 'I read my notes every morning, sort them, then plan the day.' } });
  assert.deepEqual(created.map((s) => s.id).sort(), ['daily-plan', 'inbox-triage']);
  assert.ok(fs.existsSync(path.join(vault, 'skills/inbox-triage/SKILL.md')));
  assert.equal(created.find((s) => s.id === 'daily-plan').schedule, '07:30');
  // Running it again never overwrites: new ids get a suffix.
  const again = await getJson('/api/skills/generate', { method: 'POST', body: { text: 'same day' } });
  assert.ok(again.created.every((s) => /-2$/.test(s.id)));
});

test('skills can be written and deleted from the app', async () => {
  const s = await getJson('/api/skills', { method: 'POST', body: { name: 'Say hi', description: 'test', body: 'Say hi.' } });
  assert.equal(s.id, 'say-hi');
  assert.equal((await call('/api/skills/say-hi', { method: 'DELETE' })).status, 200);
  assert.ok(!fs.existsSync(path.join(vault, 'skills/say-hi')));
});

// ---------- router ----------
test('auto routes to saved work (tier 1) without calling a model', async () => {
  const ev = await events('/api/chat', { mode: 'direct', model: 'auto', text: "what's in my morning brief today?" });
  const route = ev.find((e) => e.type === 'route');
  assert.equal(route.tier, 1);
  const done = ev.at(-1);
  assert.equal(done.type, 'done');
  assert.match(done.answer, /saved \*\*Morning brief\*\*/);
});

test('auto sends simple requests to the small model and hard ones to the big model', async () => {
  core.cfg.router.small = SIM; core.cfg.router.big = 'fakecli:big';
  const easy = await events('/api/chat', { mode: 'direct', model: 'auto', text: 'hi' });
  assert.equal(easy.find((e) => e.type === 'route').tier, 2);
  assert.equal(easy.find((e) => e.type === 'route').model, SIM);
  const hard = await events('/api/chat', { mode: 'direct', model: 'auto', text: 'write a plan to build a home lab with backups and monitoring for my family photos' });
  const r = hard.find((e) => e.type === 'route');
  assert.equal(r.tier, 3);
  assert.equal(r.model, 'fakecli:big');
  assert.match(hard.at(-1).answer, /^ENGINE\[--print --model big\]/);
  core.cfg.router.big = SIM;
});

test('the router falls back when its models are not connected', () => {
  core.cfg.router.big = 'missingcli:default';
  assert.equal(core.router.pick(3), SIM); // falls back to the default model
  core.cfg.router.big = SIM;
});

// ---------- engines ----------
test('coding-agent CLIs work as engines and report when not installed', async () => {
  const st = await getJson('/api/state');
  assert.equal(st.providers.find((p) => p.id === 'fakecli').status, 'ready');
  assert.equal(st.providers.find((p) => p.id === 'missingcli').status, 'not-installed');
  const ev = await events('/api/chat', { mode: 'direct', model: 'fakecli:default', text: 'hello engine' });
  assert.equal(ev.at(-1).answer, 'ENGINE[--print] HELLO ENGINE');
  const bad = await events('/api/chat', { mode: 'direct', model: 'missingcli:default', text: 'x' });
  assert.match(bad.at(-1).error, /not installed/);
});

test('the engine switch changes and persists the default model', async () => {
  assert.equal((await call('/api/settings', { method: 'POST', body: { defaultModel: 'nope' } })).status, 400);
  assert.equal((await getJson('/api/settings', { method: 'POST', body: { defaultModel: 'fakecli:default' } })).defaultModel, 'fakecli:default');
  assert.equal((await getJson('/api/state')).defaultModel, 'fakecli:default');
  core.settings.flush();
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'data/settings.json'), 'utf8')).defaultModel, 'fakecli:default');
  await getJson('/api/settings', { method: 'POST', body: { defaultModel: 'auto' } });
  // Missions and agents with no model use the router's big model when the default is auto.
  assert.equal(core.providers.parse().providerId, 'simulator');
  await getJson('/api/settings', { method: 'POST', body: { defaultModel: SIM } });
});

// ---------- terminal ----------
test('the terminal is off by default and streams output when enabled', async () => {
  assert.equal((await call('/api/terminal', { method: 'POST', body: { command: 'echo hi' } })).status, 403);
  core.cfg.tools.terminal.enabled = true;
  const ev = await events('/api/terminal', { command: 'echo terminal-ok && ls' });
  const out = ev.filter((e) => e.type === 'out').map((e) => e.text).join('');
  assert.match(out, /terminal-ok/);
  assert.match(out, /AGENTS\.md/); // runs in the vault
  assert.deepEqual(ev.at(-1), { type: 'exit', code: 0 });
  core.cfg.tools.terminal.enabled = false;
});

test('engines are found in the installers\' folders even when PATH is older than the install', async () => {
  const home = path.join(tmp, 'home'), bin = path.join(home, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const exe = path.join(bin, 'fake-claude-xyz' + (process.platform === 'win32' ? '.exe' : ''));
  fs.writeFileSync(exe, ''); fs.chmodSync(exe, 0o755);
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
  try {
    forgetCommand('fake-claude-xyz');
    assert.equal(findCommand('fake-claude-xyz'), exe);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    forgetCommand('fake-claude-xyz');
  }
  // Only Claude Code and Codex can be installed from the app, with fixed commands.
  assert.equal((await call('/api/providers/fakecli/setup', { method: 'POST' })).status, 404);
  assert.equal((await call('/api/providers/simulator/setup', { method: 'POST' })).status, 404);
});

// ---------- full control ----------
test('destructive commands are recognised', () => {
  for (const c of ['format C: /q', 'diskpart', 'rm -rf /', 'rm -rf ~', 'sudo rm -fr / --no-preserve-root', 'rd /s /q C:\\', 'shutdown /s /t 0',
    'Remove-Item -Recurse -Force C:\\', 'reg delete HKLM\\Software\\X /f', 'dd if=/dev/zero of=/dev/sda', 'mkfs.ext4 /dev/sdb1', 'Stop-Computer']) {
    assert.ok(isDangerous(c), c);
  }
  for (const c of ['dir', 'ls -la', 'rm -rf ./build', 'rm notes.txt', 'start "" notepad', 'git status', 'Get-Process', 'npm install', 'del old.log']) {
    assert.ok(!isDangerous(c), c);
  }
});

test('full control runs commands anywhere without asking, except destructive ones, and logs them', async () => {
  const names = () => availableTools(core.cfg).map((t) => t.name);
  assert.ok(!names().includes('shell') && !names().includes('open'));
  assert.equal((await call('/api/control', { method: 'POST', body: { full: 'yes' } })).status, 400);
  const outside = path.join(tmp, 'outside.txt');
  fs.writeFileSync(outside, 'outside-ok');
  await assert.rejects(TOOLS.read_file.run({ path: outside }, { cfg: core.cfg }), /outside the workspace/);

  const st = await getJson('/api/control', { method: 'POST', body: { full: true } });
  assert.equal(st.full, true);
  try {
    assert.ok(names().includes('shell') && names().includes('open'));
    assert.equal((await getJson('/api/state')).control.full, true);
    assert.equal(await TOOLS.read_file.run({ path: outside }, { cfg: core.cfg }), 'outside-ok');
    let asked = 0;
    const ctx = { cfg: core.cfg, control: core.control, source: 'test', approvals: { request: async () => { asked++; return false; } } };
    const out = await TOOLS.shell.run({ command: 'echo full-control-ok' }, ctx);
    assert.match(out, /^exit 0\nfull-control-ok/);
    assert.equal(asked, 0);
    assert.equal(core.control.state().recent[0].command, 'echo full-control-ok');
    assert.equal(core.control.state().recent[0].cwd, os.homedir());
    assert.match(fs.readFileSync(path.join(core.cfg.dataDir, 'control-log.jsonl'), 'utf8'), /full-control-ok/);
    assert.match(await TOOLS.shell.run({ command: 'rm -rf /' }, ctx), /DENIED/);
    assert.equal(asked, 1);
  } finally {
    await call('/api/control', { method: 'POST', body: { full: false } });
  }
  assert.ok(!names().includes('shell'));
  assert.equal(core.settings.data.fullControl, false);
});

// ---------- morning briefing ----------
test('the spoken part of a brief is plain sentences', () => {
  const md = '## Spoken summary\nGood morning. You have **two** meetings; see [the plan](https://x.y).\n\n## Today\n- 09:00 standup\n';
  assert.equal(spokenText(md), 'Good morning. You have two meetings; see the plan.');
  assert.equal(spokenText('# Brief\n- **One** https://a.b thing\n- two'), 'Brief. One thing two');
});

test('the morning briefing is on by default, can be changed, and reads the brief when it is ready', async () => {
  const st = (await getJson('/api/state')).briefing;
  assert.equal(st.on, true);
  assert.equal(st.time, '08:45');
  assert.equal(st.skill, 'morning-brief');
  assert.equal((await call('/api/briefing', { method: 'POST', body: { time: '9am' } })).status, 400);
  assert.equal((await call('/api/briefing', { method: 'POST', body: { skill: 'nope' } })).status, 400);
  const b = await getJson('/api/briefing', { method: 'POST', body: { time: '08:30', host: false, screens: true } });
  assert.equal(b.time, '08:30');
  assert.equal(core.settings.data.briefing.screens, true);
  const run = await getJson('/api/briefing/run', { method: 'POST' });
  assert.equal(run.trigger, 'briefing');
  assert.match(run.input, /Spoken summary/);
  assert.equal((await waitRun(run.id)).status, 'done');
  for (let i = 0; i < 50 && !core.briefing.lastSpoken.text; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(core.briefing.lastSpoken.text.length > 5);
  assert.doesNotMatch(core.briefing.lastSpoken.text, /[#*`]|https?:/);
});

// ---------- HTTPS on the home network ----------
test('GodEye makes its own certificate and answers https:// and http:// on the same port', async () => {
  const { makeCertificate } = await import('../server/tls.js');
  const crypto = await import('node:crypto');
  const c = makeCertificate({ names: ['localhost', 'my-pc'], ips: ['127.0.0.1', '192.168.1.20'] });
  const x = new crypto.X509Certificate(c.cert);
  assert.ok(x.verify(x.publicKey));
  assert.match(x.subjectAltName, /DNS:my-pc/);
  assert.match(x.subjectAltName, /IP Address:192\.168\.1\.20/);
  assert.ok(x.checkIP('127.0.0.1'));

  const st = await getJson('/api/state');
  assert.ok(Array.isArray(st.httpsLan));
  assert.ok(fs.existsSync(path.join(core.cfg.dataDir, 'tls', 'cert.pem')));
  const port = core.server.address().port;
  const https = await import('node:https');
  const body = await new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port, path: '/', ca: fs.readFileSync(path.join(core.cfg.dataDir, 'tls', 'cert.pem')) }, (res) => {
      let d = ''; res.on('data', (x) => { d += x; }).on('end', () => resolve({ status: res.statusCode, d }));
    }).on('error', reject);
  });
  assert.equal(body.status, 200);
  assert.match(body.d, /GodEye/i);
  // Plain http still works on the same port.
  assert.equal((await call('/api/state')).status, 200);
});

// ---------- local model servers (Ollama, LM Studio) ----------
test('local model servers: shown as not installed, started with one click, and Ollama models downloaded', async () => {
  const net = await import('node:net');
  const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  const port = await freePort();
  const ollama = core.cfg.providers.ollama;
  const saved = { base: ollama.baseUrl, PATH: process.env.PATH };
  ollama.baseUrl = `http://127.0.0.1:${port}`;
  // A stand-in for the ollama command: "ollama serve" answers the three API calls GodEye uses.
  const bin = path.join(tmp, 'local-bin'), pidFile = path.join(tmp, 'fake-ollama.pid');
  fs.mkdirSync(bin, { recursive: true });
  const fake = path.join(bin, 'ollama');
  fs.writeFileSync(fake, `#!/usr/bin/env node
if (process.argv[2] !== 'serve') process.exit(1);
require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const [h, p] = process.env.OLLAMA_HOST.split(':');
const models = [];
require('http').createServer((q, r) => {
  if (q.url === '/api/version') return r.end('{"version":"0.0-test"}');
  if (q.url === '/api/tags') return r.end(JSON.stringify({ models }));
  if (q.url === '/api/pull') { let b = ''; q.on('data', (d) => b += d).on('end', () => { const m = JSON.parse(b).model; models.push({ name: m });
    r.write('{"status":"pulling manifest"}\\n'); r.write('{"status":"downloading","total":100,"completed":50}\\n'); r.end('{"status":"success"}\\n'); }); return; }
  r.statusCode = 404; r.end();
}).listen(+p, h);
setTimeout(() => process.exit(0), 30000);
`);
  fs.chmodSync(fake, 0o755);
  try {
    // Not installed and not running.
    process.env.PATH = '/nonexistent';
    forgetCommand('ollama');
    await core.local.refresh();
    let st = (await getJson('/api/state')).providers.find((p) => p.id === 'ollama');
    if (!core.local.state.get('ollama').exe) {
      assert.equal(st.status, 'not-installed');
      const r = await call('/api/providers/ollama/start', { method: 'POST' });
      assert.equal(r.status, 400);
      assert.match((await r.json()).error, /not installed/);
    }
    // Installed but stopped, then started with one click.
    process.env.PATH = `${bin}${path.delimiter}${saved.PATH}`;
    forgetCommand('ollama');
    await core.local.refresh();
    st = (await getJson('/api/state')).providers.find((p) => p.id === 'ollama');
    assert.equal(st.status, 'stopped');
    assert.equal(st.local.kind, 'ollama');
    const started = await getJson('/api/providers/ollama/start', { method: 'POST' });
    assert.equal(started.providers.find((p) => p.id === 'ollama').status, 'local');
    // Download a model; it then appears in the model list.
    assert.equal((await call('/api/providers/ollama/pull', { method: 'POST', body: { model: 'bad name!' } })).status, 200);
    const ev = await events('/api/providers/ollama/pull', { model: 'llama3.2' });
    assert.ok(ev.some((e) => e.type === 'out' && /downloading 50%/.test(e.text)));
    assert.deepEqual(ev.at(-1), { type: 'exit', code: 0 });
    assert.ok((await getJson('/api/state')).providers.find((p) => p.id === 'ollama').models.includes('llama3.2'));
    // Start with GodEye.
    await getJson('/api/providers/ollama/autostart', { method: 'POST', body: { on: true } });
    assert.equal(core.settings.data.localAutoStart.ollama, true);
    assert.equal((await call('/api/providers/simulator/start', { method: 'POST' })).status, 404);
    assert.equal((await call('/api/providers/simulator/autostart', { method: 'POST', body: { on: true } })).status, 404);
  } finally {
    process.env.PATH = saved.PATH;
    forgetCommand('ollama');
    ollama.baseUrl = saved.base;
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8'))); } catch {}
  }
});

// A tiny zip writer (deflated entries) for the import test.
function zipOf(files) {
  const zlib = zlibMod;
  const locals = [], centrals = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text), comp = zlib.deflateRawSync(data), n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, comp); centrals.push(ch, n); off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('skills from Claude are imported with their files, kept in sync, and never overwrite your own', async () => {
  const claude = path.join(tmp, 'claude-home');
  const put = (rel, text) => { const p = path.join(claude, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const md = (name, body) => `---\nname: "${name}"\ndescription: ${name} does things\n---\n\n${body}\n`;
  put('plugins/synced/org/watchman/skills/watchman/SKILL.md', md('watchman', 'Read references/guide.md first.'));
  put('plugins/synced/org/watchman/skills/watchman/references/guide.md', 'GUIDE-TEXT');
  put('plugins/synced/org/watchman~g2/skills/watchman/SKILL.md', md('watchman', 'Read references/guide.md first.'));
  put('skills/.trash/old/deleted-one/SKILL.md', md('deleted-one', 'gone'));
  put('skills/my-own-claude-skill/SKILL.md', md('weekly-review', 'Should not replace the GodEye starter skill.'));
  core.cfg.skills.claudeRoots = [path.join(claude, 'skills'), path.join(claude, 'plugins')];

  let r = await getJson('/api/skills/claude/sync', { method: 'POST' });
  assert.deepEqual(r.imported, ['watchman']);
  assert.ok(r.skipped.some((s) => s.startsWith('weekly-review')), 'a GodEye skill with the same name is left alone');
  const sk = r.skills.find((s) => s.id === 'watchman');
  assert.ok(sk.claude && sk.files);
  assert.equal(fs.readFileSync(path.join(vault, 'skills/watchman/references/guide.md'), 'utf8'), 'GUIDE-TEXT');
  assert.ok(!fs.existsSync(path.join(vault, 'skills/deleted-one')), 'skills in the trash are not imported');
  assert.match(fs.readFileSync(path.join(vault, 'skills/weekly-review/SKILL.md'), 'utf8'), /Write my weekly review/);

  // A change in Claude is picked up on the next sync.
  put('plugins/synced/org/watchman/skills/watchman/references/guide.md', 'GUIDE-V2');
  put('plugins/synced/org/watchman~g2/skills/watchman/references/guide.md', 'GUIDE-V2');
  r = await getJson('/api/skills/claude/sync', { method: 'POST' });
  assert.deepEqual(r.updated, ['watchman']);
  assert.equal(fs.readFileSync(path.join(vault, 'skills/watchman/references/guide.md'), 'utf8'), 'GUIDE-V2');

  // Once you edit it in GodEye, Claude's copy no longer replaces it.
  fs.appendFileSync(path.join(vault, 'skills/watchman/SKILL.md'), '\nMy own extra step.\n');
  put('plugins/synced/org/watchman/skills/watchman/SKILL.md', md('watchman', 'Changed in Claude.'));
  r = await getJson('/api/skills/claude/sync', { method: 'POST' });
  assert.ok(r.skipped.some((s) => s === 'watchman: edited in GodEye'));
  assert.match(fs.readFileSync(path.join(vault, 'skills/watchman/SKILL.md'), 'utf8'), /My own extra step/);

  // The run tells the agent where the skill's files are.
  const run = await waitRun((await getJson('/api/skills/watchman/run', { method: 'POST', body: {} })).id);
  assert.equal(run.status, 'done');

  // An exported .zip / .skill file works too; paths that climb out are ignored.
  const zip = zipOf({ 'scout/SKILL.md': md('scout', 'Scout things.'), 'scout/scripts/a.py': 'print(1)', '../evil.txt': 'x' });
  r = await getJson('/api/skills/import', { method: 'POST', body: { name: 'scout.skill', data: zip.toString('base64') } });
  assert.deepEqual(r.imported, ['scout']);
  assert.equal(fs.readFileSync(path.join(vault, 'skills/scout/scripts/a.py'), 'utf8'), 'print(1)');
  assert.ok(!fs.existsSync(path.join(vault, 'evil.txt')) && !fs.existsSync(path.join(tmp, 'evil.txt')));
  assert.equal((await call('/api/skills/import', { method: 'POST', body: { data: Buffer.from('nope').toString('base64') } })).status, 400);

  // Sync can be switched off, and is on by default.
  assert.equal((await getJson('/api/skills/claude')).sync, true);
  assert.equal((await getJson('/api/skills/claude/auto', { method: 'POST', body: { on: false } })).sync, false);
  await getJson('/api/skills/claude/auto', { method: 'POST', body: { on: true } });
  core.cfg.skills.claudeRoots = [];
});

test('agents can run every morning, one after another, and the briefing sums up their reports', async () => {
  const claude = path.join(tmp, 'claude-morning');
  const put = (rel, text) => { const p = path.join(claude, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  put('plugins/synced/o/scouter/skills/scouter/SKILL.md', '---\nname: scouter\ndescription: My property scout agent.\n---\n\nFind places.\n');
  put('plugins/synced/o/bundle/skills/helper/SKILL.md', '---\nname: helper\ndescription: The ads agent of a big plugin.\n---\n\nHelp.\n');
  put('repo/.claude/skills/social-crew/SKILL.md', '---\nname: social-crew\ndescription: My social media team of agents.\n---\n\nPlan posts.\n');
  core.cfg.skills.claudeRoots = [path.join(claude, 'plugins'), path.join(claude, 'repo/.claude/skills')];
  await getJson('/api/skills/claude/sync', { method: 'POST' });
  core.cfg.skills.claudeRoots = [];
  let skills = (await getJson('/api/skills')).skills;
  assert.equal(skills.find((s) => s.id === 'scouter').persona, true, 'an agent of your own is suggested');
  assert.equal(skills.find((s) => s.id === 'helper').persona, false, 'one skill of a larger plugin is not');
  assert.equal(skills.find((s) => s.id === 'social-crew').persona, true, 'a team in a .claude/skills folder of your own is suggested');

  const r = await getJson('/api/skills/morning', { method: 'POST', body: { ids: ['scouter', 'weekly-review', 'nope'], start: '06:30', gap: 15 } });
  assert.deepEqual(r.morning.ids, ['scouter', 'weekly-review']);
  const sched = Object.fromEntries(r.skills.map((s) => [s.id, s.schedule]));
  assert.equal(sched.scouter, '06:30');
  assert.equal(sched['weekly-review'], '06:45');
  assert.equal((await call('/api/skills/morning', { method: 'POST', body: { ids: [], start: '7am' } })).status, 400);

  // A scheduled run is told it is unattended and must not act without an OK.
  core.skills.store.data.lastScheduled.scouter = '';
  core.skills.store.data.schedules.scouter = '00:00';
  core.skills.tickSchedule();
  const run = core.skills.store.data.runs.find((x) => x.skill === 'scouter' && x.trigger === 'schedule');
  assert.ok(run);
  const done = await waitRun(run.id);
  assert.equal(done.status, 'done');
  assert.ok(core.skills.todaysReports().some((x) => x.skill === 'scouter'));

  // The briefing's input lists this morning's reports.
  const b = core.briefing.run();
  assert.match(core.skills.getRun(b.id).input, /My agents ran this morning[\s\S]*scouter/);
  await waitRun(b.id);

  // Dropping a skill from the list clears its morning time.
  const off = await getJson('/api/skills/morning', { method: 'POST', body: { ids: [] } });
  assert.equal(off.skills.find((s) => s.id === 'weekly-review').schedule, '');
});
