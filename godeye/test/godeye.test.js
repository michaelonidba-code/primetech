// End-to-end tests against a real server, using the offline simulator provider.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createGodEye } from '../server/index.js';
import { TOOLS } from '../server/tools.js';

let core, base, cookie;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'godeye-test-'));

before(async () => {
  const cfgFile = path.join(tmp, 'godeye.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    dataDir: path.join(tmp, 'data'), skills: { claudeRoots: [] }, workspace: path.join(tmp, 'ws'), vault: path.join(tmp, 'vault'), defaultModel: 'simulator:godeye-sim',
    missions: { concurrency: 2, maxCycles: 3, maxStepsPerCycle: 4 },
  }));
  core = createGodEye(loadConfig(cfgFile));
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
  const ev = await events('/api/chat', { mode: 'direct', model: 'simulator:godeye-sim', messages: [{ role: 'user', content: 'status report' }] });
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
  const ev = await events('/api/chat', { mode: 'council', model: 'simulator:godeye-sim',
    models: ['simulator:godeye-sim', 'simulator:godeye-sim-2'], messages: [{ role: 'user', content: 'compare' }] });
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

// ---------- push notifications ----------
import crypto from 'node:crypto';
import http from 'node:http';
import { encrypt, vapidAuth, sendPush } from '../server/push.js';

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
/** What a browser does on receipt: RFC 8291 decryption with its own keys. */
function uaDecrypt(body, ua, auth) {
  const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen);
  const shared = ua.computeSecret(asPublic);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const ct = body.subarray(21 + idlen);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain.at(-1), 2, 'last-record delimiter');
  return plain.subarray(0, -1).toString();
}
function fakeBrowser() {
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ua, auth, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}

test('push payloads decrypt in the browser (RFC 8291)', () => {
  const b = fakeBrowser();
  const body = encrypt('{"title":"hello"}', b.keys);
  assert.equal(uaDecrypt(body, b.ua, b.auth), '{"title":"hello"}');
});

test('VAPID tokens are valid ES256 JWTs for the push origin', () => {
  const h = vapidAuth('https://push.example.net/send/abc', core.vapid, 'mailto:me@example.org');
  const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
  const [hd, cl, sig] = jwt.split('.');
  const claims = JSON.parse(Buffer.from(cl, 'base64url'));
  assert.equal(claims.aud, 'https://push.example.net');
  assert.equal(claims.sub, 'mailto:me@example.org');
  const raw = Buffer.from(k, 'base64url');
  const pub = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${hd}.${cl}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
});

test('offline devices get notifications by Web Push; expired subscriptions are dropped', async () => {
  const b = fakeBrowser();
  const got = [];
  let status = 201;
  const svc = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', () => { got.push({ headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(status); res.end(); });
  });
  await new Promise((r) => svc.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${svc.address().port}/push/1`;
  const { device } = core.devices.register({ name: 'Pocket phone', ua: 'iPhone' });
  device.push = { endpoint, keys: b.keys }; // test endpoint is http; real ones must be https

  assert.equal(core.devices.command({ type: 'notify', title: 'Mission complete', body: 'done' }, 'Pocket phone'), 1);
  for (let i = 0; i < 50 && !got.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(got[0].headers['content-encoding'], 'aes128gcm');
  assert.match(got[0].headers.authorization, /^vapid t=/);
  assert.deepEqual(JSON.parse(uaDecrypt(got[0].body, b.ua, b.auth)), { type: 'notify', title: 'Mission complete', body: 'done' });

  status = 410;
  const r = await sendPush(device.push, { title: 'x' }, { vapid: core.vapid, subject: 'mailto:a@b.c' });
  assert.equal(r.gone, true);
  svc.close();
  core.devices.revoke(device.id);
});

test('subscriptions must use https endpoints', async () => {
  const r = await call('/api/push/subscribe', { method: 'POST', body: { subscription: { endpoint: 'http://evil.test/x', keys: { p256dh: 'a', auth: 'b' } } } });
  assert.equal(r.status, 400);
});

// ---------- conversations shared across devices ----------
test('a conversation started on one device continues on another', async () => {
  const ev = await events('/api/chat', { mode: 'direct', model: 'simulator:godeye-sim', text: 'first question from the laptop' });
  const tid = ev.find((e) => e.type === 'thread').id;
  assert.equal(ev.at(-1).type, 'done');

  const { code } = await (await call('/api/pairing-code', { method: 'POST' })).json();
  const pr = await fetch(base + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone B' }) });
  const phone = pr.headers.get('set-cookie').split(';')[0];
  const list = await (await fetch(base + '/api/threads', { headers: { cookie: phone } })).json();
  assert.ok(list.find((t) => t.id === tid && t.count === 2));

  const r = await fetch(base + '/api/chat', { method: 'POST', headers: { cookie: phone, 'x-nexus': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'direct', model: 'simulator:godeye-sim', threadId: tid, text: 'follow-up from the phone' }) });
  await r.text();
  const t = await (await call(`/api/threads/${tid}`)).json();
  assert.deepEqual(t.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.equal(t.messages[0].from, 'Test laptop');
  assert.equal(t.messages[2].from, 'Phone B');
});

test('a failed request leaves no dangling message', async () => {
  const ev = await events('/api/chat', { mode: 'direct', model: 'nope:missing', text: 'will fail' });
  assert.equal(ev.at(-1).type, 'error');
  const tid = ev.find((e) => e.type === 'thread').id;
  assert.equal((await call(`/api/threads/${tid}`)).status, 404);
});

// ---------- today: TODAY.md in the vault feeds the HUD and dashboard ----------
test('TODAY.md tasks can be added and ticked, and the week activity is counted', async () => {
  const st = await (await call('/api/state')).json();
  assert.ok(st.today.schedule.length >= 3 && st.today.tasks.length >= 3, 'template seeded');
  assert.equal(st.activity.days.length, 7);
  assert.ok(st.activity.days[6] >= 1, 'answers given today are counted');

  const added = await (await call('/api/today/task', { method: 'POST', body: { text: 'Call the bank' } })).json();
  const task = added.tasks.find((t) => t.text === 'Call the bank');
  assert.ok(task && !task.done);
  const file = fs.readFileSync(path.join(tmp, 'vault', 'TODAY.md'), 'utf8');
  assert.match(file, /## Tasks[\s\S]*- \[ \] Call the bank/);
  assert.ok(file.indexOf('Call the bank') > file.indexOf('- [ ] Daily review'), 'added at the end of the Tasks section');

  const ticked = await (await call('/api/today/toggle', { method: 'POST', body: { line: task.line, text: task.text } })).json();
  assert.equal(ticked.tasks.find((t) => t.line === task.line).done, true);
  assert.match(fs.readFileSync(path.join(tmp, 'vault', 'TODAY.md'), 'utf8'), /- \[x\] Call the bank/);
  // A stale line number (the note was edited elsewhere) is refused instead of ticking the wrong task.
  assert.equal((await call('/api/today/toggle', { method: 'POST', body: { line: task.line, text: 'Something else' } })).status, 409);
  assert.equal((await call('/api/today/task', { method: 'POST', body: { text: '   ' } })).status, 400);
});
