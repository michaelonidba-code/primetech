// Voice: realtime session minting, the tools the voice can call, and turn-based speech through
// OpenAI-compatible speech-to-text and text-to-speech servers. A local stand-in plays OpenAI / Whisper / Kokoro.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { loadConfig } from '../server/config.js';
import { createClaudeOS } from '../server/index.js';

let core, base, cookie, fake, fakeUrl;
const seen = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-os-voice-'));
const SIM = 'simulator:claude-os-sim';

before(async () => {
  fake = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      const body = Buffer.concat(chunks);
      seen.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body });
      if (req.url === '/v1/realtime/client_secrets') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ value: 'ek_test123', expires_at: 1900000000 }));
      }
      if (req.url === '/v1/audio/transcriptions') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ text: ' hello from whisper ' }));
      }
      if (req.url === '/v1/audio/speech') {
        res.writeHead(200, { 'content-type': 'audio/mpeg' });
        return res.end(Buffer.from('ID3fake-mp3-bytes'));
      }
      res.writeHead(404).end();
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}/v1`;
  process.env.TEST_RT_KEY = 'sk-test-realtime';
  const cfgFile = path.join(tmp, 'claude-os.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    dataDir: path.join(tmp, 'data'), workspace: path.join(tmp, 'ws'), vault: path.join(tmp, 'vault'), defaultModel: SIM,
    router: { small: SIM, big: SIM },
    voice: { realtime: { baseUrl: fakeUrl, apiKeyEnv: 'TEST_RT_KEY' }, local: { sttUrl: fakeUrl, ttsUrl: fakeUrl } },
  }));
  core = createClaudeOS(loadConfig(cfgFile));
  await new Promise((r) => core.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${core.server.address().port}`;
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: core.ownerToken(), name: 'Voice test' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await core.close(); fake.close(); delete process.env.TEST_RT_KEY; fs.rmSync(tmp, { recursive: true, force: true }); });

const call = (p, { method = 'GET', body } = {}) => fetch(base + p, {
  method, headers: { 'x-nexus': '1', cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const getJson = async (p, opts) => (await call(p, opts)).json();

test('voice status is part of the app state and starts in browser mode', async () => {
  const st = await getJson('/api/state');
  assert.equal(st.voice.mode, 'browser');
  assert.equal(st.voice.realtimeReady, true);
  assert.equal(st.voice.localReady, true);
  assert.ok(st.voice.voices.includes('marin'));
});

test('voice mode and realtime voice are switched from the app and remembered', async () => {
  assert.equal((await call('/api/settings', { method: 'POST', body: { voiceMode: 'shout' } })).status, 400);
  assert.equal((await call('/api/settings', { method: 'POST', body: { voiceName: 'nobody' } })).status, 400);
  const r = await getJson('/api/settings', { method: 'POST', body: { voiceMode: 'realtime', voiceName: 'cedar' } });
  assert.equal(r.voice.mode, 'realtime');
  assert.equal(r.voice.voice, 'cedar');
  core.settings.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'data/settings.json'), 'utf8'));
  assert.equal(saved.voiceMode, 'realtime');
  assert.equal(saved.voiceName, 'cedar');
});

test('a realtime session gets a short-lived key; the API key never reaches the browser', async () => {
  const s = await getJson('/api/voice/realtime/session', { method: 'POST', body: {} });
  assert.equal(s.value, 'ek_test123');
  assert.equal(s.callsUrl, `${fakeUrl}/realtime/calls`);
  assert.ok(!JSON.stringify(s).includes('sk-test-realtime'));
  const req = seen.find((x) => x.url === '/v1/realtime/client_secrets');
  assert.equal(req.auth, 'Bearer sk-test-realtime');
  const sent = JSON.parse(req.body);
  assert.equal(sent.session.type, 'realtime');
  assert.equal(sent.session.audio.output.voice, 'cedar');
  assert.deepEqual(sent.session.tools.map((t) => t.name).sort(), ['ask_claude_os', 'read_skill_output', 'run_skill', 'search_notes']);
  assert.match(sent.session.instructions, /morning-brief/); // it knows the user's skills
});

test('without a key, live voice explains what is missing', async () => {
  const saved = process.env.TEST_RT_KEY;
  delete process.env.TEST_RT_KEY;
  const r = await call('/api/voice/realtime/session', { method: 'POST', body: {} });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /TEST_RT_KEY/);
  process.env.TEST_RT_KEY = saved;
});

test('the voice can run skills, read their output and search notes', async () => {
  const tool = (name, args) => getJson('/api/voice/tool', { method: 'POST', body: { name, args } }).then((r) => r.output);
  assert.match(await tool('read_skill_output', { skill: 'morning-brief' }), /no finished output/);
  assert.match(await tool('run_skill', { skill: 'morning-brief' }), /Started Morning brief/);
  assert.match(await tool('run_skill', { skill: 'nope' }), /No skill "nope"/);
  for (let i = 0; i < 100 && !core.skills.store.data.runs.some((r) => r.status === 'done'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(await tool('read_skill_output', { skill: 'morning-brief' }), /^Morning brief, saved/);
  assert.match(await tool('search_notes', { query: 'AGENTS' }), /AGENTS\.md|index\.md/);
  assert.match(await tool('mystery', {}), /Unknown tool/);
});

test('the voice can hand a request to Claude OS, and it is saved as a conversation', async () => {
  const out = (await getJson('/api/voice/tool', { method: 'POST', body: { name: 'ask_claude_os', args: { request: 'check the system' } } })).output;
  assert.ok(out.length > 10);
  const t = core.threads.list().find((x) => x.title.includes('check the system'));
  assert.ok(t);
});

test('spoken exchanges are saved to the conversation and the vault', async () => {
  const r = await getJson('/api/voice/exchange', { method: 'POST', body: { user: 'good morning', assistant: 'Morning! Your brief is ready.' } });
  const t = await getJson(`/api/threads/${r.threadId}`);
  assert.deepEqual(t.messages.map((m) => m.content), ['🎙 good morning', 'Morning! Your brief is ready.']);
  const files = fs.readdirSync(path.join(tmp, 'vault/raw/conversations')).filter((f) => f.includes(r.threadId));
  assert.equal(files.length, 1);
  assert.equal((await call('/api/voice/exchange', { method: 'POST', body: { user: 'x' } })).status, 400);
});

test('turn-based voice: speech goes to the Whisper server and text to the TTS server', async () => {
  const audio = Buffer.alloc(4000, 7).toString('base64');
  const { text } = await getJson('/api/voice/transcribe', { method: 'POST', body: { audio, mime: 'audio/mp4' } });
  assert.equal(text, 'hello from whisper');
  const stt = seen.findLast((x) => x.url === '/v1/audio/transcriptions');
  assert.match(stt.type, /multipart\/form-data/);
  assert.match(stt.body.toString('latin1'), /filename="speech\.m4a"/);
  assert.match(stt.body.toString('latin1'), /Systran\/faster-whisper-small/);

  const r = await call('/api/voice/speak', { method: 'POST', body: { text: '**Hello** there' } });
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'ID3fake-mp3-bytes');
  const tts = JSON.parse(seen.findLast((x) => x.url === '/v1/audio/speech').body);
  assert.deepEqual([tts.model, tts.voice, tts.input], ['kokoro', 'af_heart', 'Hello there']);
  assert.equal((await call('/api/voice/transcribe', { method: 'POST', body: { audio: '' } })).status, 400);
});

test('an unreachable speech server gives a clear error', async () => {
  const saved = core.cfg.voice.local.sttUrl;
  core.cfg.voice.local.sttUrl = 'http://127.0.0.1:9/v1';
  const r = await call('/api/voice/transcribe', { method: 'POST', body: { audio: Buffer.alloc(4000).toString('base64') } });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /Cannot reach the speech-to-text server/);
  core.cfg.voice.local.sttUrl = saved;
});
