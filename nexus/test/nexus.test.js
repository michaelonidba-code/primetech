// End-to-end tests against a real server, using the offline simulator provider.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createNexus } from '../server/index.js';
import { TOOLS } from '../server/tools.js';

let core, base, cookie;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));

before(async () => {
  const cfgFile = path.join(tmp, 'nexus.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    dataDir: path.join(tmp, 'data'), workspace: path.join(tmp, 'ws'), defaultModel: 'simulator:nexus-sim',
    missions: { concurrency: 2, maxCycles: 3, maxStepsPerCycle: 4 },
  }));
  core = createNexus(loadConfig(cfgFile));
  await new Promise((r) => core.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${core.server.address().port}`;
});
after(async () => { await core.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const call = (p, { method = 'GET', body, headers = {} } = {}) => fetch(base + p, {
  method, headers: { 'x-nexus': '1', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined,
});
async function events(p, body) {
  const r = await call(p, { method: 'POST', body });
  return (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
}

test('rejects unauthenticated requests and bad keys', async () => {
  assert.equal((await fetch(base + '/api/state')).status, 401);
  const r = await call('/api/login', { method: 'POST', body: { token: 'wrong' } });
  assert.equal(r.status, 401);
});

test('logs in with the access key and gets a device cookie', async () => {
  const r = await call('/api/login', { method: 'POST', body: { token: core.ownerToken(), name: 'Test laptop' } });
  assert.equal(r.status, 200);
  cookie = r.headers.get('set-cookie').split(';')[0];
  const st = await (await call('/api/state')).json();
  assert.equal(st.me.name, 'Test laptop');
  assert.ok(st.providers.find((p) => p.id === 'simulator' && p.status === 'ready'));
  assert.ok(st.agents.find((a) => a.id === 'nexus'));
});

test('cookie writes without the X-Nexus header are refused (CSRF guard)', async () => {
  const r = await fetch(base + '/api/keepawake', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('direct chat streams tokens', async () => {
  const ev = await events('/api/chat', { mode: 'direct', model: 'simulator:nexus-sim', messages: [{ role: 'user', content: 'status report' }] });
  assert.ok(ev.filter((e) => e.type === 'token').length > 3);
  const done = ev.at(-1);
  assert.equal(done.type, 'done');
  assert.match(done.answer, /status report/);
});

test('agent mode runs the tool loop', async () => {
  const ev = await events('/api/chat', { mode: 'agent', agent: 'nexus', messages: [{ role: 'user', content: 'check the host' }] });
  const tool = ev.find((e) => e.type === 'tool');
  assert.equal(tool.tool, 'system_info');
  assert.ok(ev.find((e) => e.type === 'observation').text.includes('platform'));
  assert.equal(ev.at(-1).type, 'done');
  assert.equal(ev.at(-1).steps, 2);
});

test('council mode streams lanes and fuses', async () => {
  const ev = await events('/api/chat', { mode: 'council', model: 'simulator:nexus-sim',
    models: ['simulator:nexus-sim', 'simulator:nexus-sim-2'], messages: [{ role: 'user', content: 'compare' }] });
  assert.ok(ev.some((e) => e.type === 'lane'));
  assert.equal(ev.filter((e) => e.type === 'lane-done').length, 2);
  assert.match(ev.at(-1).answer, /Fused/);
});

test('missions run to completion and persist', async () => {
  const m = await (await call('/api/missions', { method: 'POST', body: { goal: 'Inspect the host and report', agent: 'nexus' } })).json();
  let cur;
  for (let i = 0; i < 50; i++) {
    cur = await (await call(`/api/missions/${m.id}`)).json();
    if (cur.status === 'done' || cur.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(cur.status, 'done');
  assert.equal(cur.progress, 100);
  assert.ok(cur.log.some((l) => l.type === 'tool'));
  core.missions.store.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'missions.json'), 'utf8'));
  assert.equal(saved.missions[m.id].status, 'done');
});

test('pairing codes work once', async () => {
  const { code } = await (await call('/api/pairing-code', { method: 'POST' })).json();
  const ok = await fetch(base + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone' }) });
  assert.equal(ok.status, 200);
  const again = await fetch(base + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone 2' }) });
  assert.equal(again.status, 401);
  const st = await (await call('/api/state')).json();
  assert.ok(st.devices.find((d) => d.name === 'Phone'));
});

test('file tools cannot escape the workspace', async () => {
  const ctx = { cfg: core.cfg };
  await assert.rejects(TOOLS.read_file.run({ path: '../../etc/passwd' }, ctx), /outside the workspace/);
  await TOOLS.write_file.run({ path: 'sub/a.txt', content: 'hi' }, ctx);
  assert.equal(await TOOLS.read_file.run({ path: 'sub/a.txt' }, ctx), 'hi');
});

test('shell waits for human approval and honours a denial', async () => {
  const ctx = { cfg: { ...core.cfg, tools: { ...core.cfg.tools, shell: { enabled: true, requireApproval: true } } }, approvals: core.approvals, source: 'test' };
  const pending = TOOLS.shell.run({ command: 'echo should-not-run' }, ctx);
  await new Promise((r) => setTimeout(r, 20));
  const [a] = core.approvals.list();
  assert.equal(a.detail, 'echo should-not-run');
  core.approvals.resolve(a.id, false);
  assert.match(await pending, /DENIED/);
});
