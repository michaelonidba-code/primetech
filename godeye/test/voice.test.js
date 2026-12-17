// Voice: realtime session minting, the tools the voice can call, and turn-based speech through
// OpenAI-compatible speech-to-text and text-to-speech servers. A local stand-in plays OpenAI / Whisper / Kokoro.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { loadConfig } from '../server/config.js';
import { createGodEye } from '../server/index.js';

let core, base, cookie, fake, fakeUrl;
// A stand-in for VoiceStudio's MCP server (Streamable HTTP): sessions, tools/call, JSON and event-stream replies.
const studio = { sessions: new Set(), calls: [] };
function fakeStudio(req, res, body) {
  const msg = JSON.parse(body);
  if (msg.method === 'initialize') {
    const sid = `s${studio.sessions.size + 1}`;
    studio.sessions.add(sid);
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': sid });
    return res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'omnivoice' } } }));
  }
  if (!studio.sessions.has(req.headers['mcp-session-id'])) return res.writeHead(404).end();
  if (msg.id === undefined) return res.writeHead(202).end();
  const { name, arguments: args } = msg.params;
  studio.calls.push({ name, args, client: req.headers['x-omnivoice-client-id'] });
  const reply = (text, sse) => {
    const out = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text }] } });
    res.writeHead(200, { 'content-type': sse ? 'text/event-stream' : 'application/json' });
    res.end(sse ? `event: message\ndata: ${out}\n\n` : out);
  };
  if (name === 'list_voices') return reply(JSON.stringify([{ id: 'me-123', name: 'My voice', kind: 'clone', language: 'en' }]));
  if (name === 'generate_speech') return reply(JSON.stringify({ audio_id: 'a1', format: 'wav', output_mode: 'resources', wav_base64: Buffer.from('RIFFfake-wav').toString('base64') }), true);
  if (name === 'transcribe') return reply(JSON.stringify({ text: ' hello from voicestudio ', language: 'en' }));
  reply(JSON.stringify({ error: 'unknown tool' }));
}
const seen = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'godeye-voice-'));
const SIM = 'simulator:godeye-sim';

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
      if (req.url === '/mcp/') return fakeStudio(req, res, body);
      res.writeHead(404).end();
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}/v1`;
  process.env.TEST_RT_KEY = 'sk-test-realtime';
  const cfgFile = path.join(tmp, 'godeye.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    dataDir: path.join(tmp, 'data'), skills: { claudeRoots: [] }, workspace: path.join(tmp, 'ws'), vault: path.join(tmp, 'vault'), defaultModel: SIM,
    router: { small: SIM, big: SIM },
    voice: { realtime: { baseUrl: fakeUrl, apiKeyEnv: 'TEST_RT_KEY' }, local: { sttUrl: fakeUrl, ttsUrl: fakeUrl },
      voicestudio: { url: fakeUrl.replace('/v1', '/mcp/') } },
  }));
  core = createGodEye(loadConfig(cfgFile));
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
  assert.deepEqual(sent.session.tools.map((t) => t.name).sort(), ['ask_godeye', 'read_skill_output', 'run_skill', 'search_notes']);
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

test('the voice can hand a request to GodEye, and it is saved as a conversation', async () => {
  const out = (await getJson('/api/voice/tool', { method: 'POST', body: { name: 'ask_godeye', args: { request: 'check the system' } } })).output;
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

test('VoiceStudio mode speaks in a cloned voice and listens through VoiceStudio, over MCP', async () => {
  const r0 = await getJson('/api/settings', { method: 'POST', body: { voiceMode: 'voicestudio' } });
  assert.equal(r0.voice.mode, 'voicestudio');
  assert.equal(r0.voice.studio.listens, true);
  assert.deepEqual(await getJson('/api/voice/studio/voices'), [{ id: 'me-123', name: 'My voice', kind: 'clone', language: 'en' }]);
  assert.equal((await call('/api/settings', { method: 'POST', body: { voiceProfile: '../x y' } })).status, 400);
  await getJson('/api/settings', { method: 'POST', body: { voiceProfile: 'me-123' } });

  const r = await call('/api/voice/speak', { method: 'POST', body: { text: '**Hello** there' } });
  assert.equal(r.headers.get('content-type'), 'audio/wav');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'RIFFfake-wav');
  const gen = studio.calls.findLast((c) => c.name === 'generate_speech');
  assert.equal(gen.args.text, 'Hello there');
  assert.equal(gen.args.profile_id, 'me-123');
  assert.equal(gen.client, 'godeye');
  assert.equal(gen.args.steps, 8); // fast by default
  assert.equal((await call('/api/settings', { method: 'POST', body: { voiceSteps: 7 } })).status, 400);
  assert.equal((await getJson('/api/settings', { method: 'POST', body: { voiceSteps: 32 } })).voice.studio.steps, 32);
  await call('/api/voice/speak', { method: 'POST', body: { text: 'best quality' } });
  assert.equal(studio.calls.findLast((c) => c.name === 'generate_speech').args.steps, 32);
  await getJson('/api/settings', { method: 'POST', body: { voiceSteps: 8 } });

  const audio = Buffer.alloc(4000, 3);
  const { text } = await getJson('/api/voice/transcribe', { method: 'POST', body: { audio: audio.toString('base64'), mime: 'audio/webm' } });
  assert.equal(text, 'hello from voicestudio');
  assert.equal(studio.calls.findLast((c) => c.name === 'transcribe').args.audio_base64, audio.toString('base64'));
  assert.equal(studio.sessions.size, 1); // one MCP session reused

  studio.sessions.clear(); // VoiceStudio restarted and forgot the session: GodEye opens a new one
  assert.equal((await call('/api/voice/speak', { method: 'POST', body: { text: 'again' } })).status, 200);
  assert.equal(studio.sessions.size, 1);
});

test('VoiceStudio closed gives a clear error', async () => {
  const saved = core.cfg.voice.voicestudio.url;
  core.cfg.voice.voicestudio.url = 'http://127.0.0.1:9/mcp/';
  core.voice.studio.session = null;
  const r = await call('/api/voice/speak', { method: 'POST', body: { text: 'hi' } });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /Is the VoiceStudio app open/);
  core.cfg.voice.voicestudio.url = saved;
  await getJson('/api/settings', { method: 'POST', body: { voiceMode: 'browser' } });
});

test('a live voice turn asks the model for a short, speakable answer', async () => {
  const seenSystems = [];
  const orig = core.providers.stream.bind(core.providers);
  core.providers.stream = (model, opts) => { seenSystems.push(opts.system); return orig(model, opts); };
  try {
    for (const spoken of [true, undefined]) {
      const r = await call('/api/chat', { method: 'POST', body: { mode: 'chat', model: SIM, text: 'hi', spoken } });
      await r.text();
    }
  } finally { core.providers.stream = orig; }
  assert.match(seenSystems[0], /read aloud/);
  assert.doesNotMatch(seenSystems[1], /read aloud/);
});

test('turn settings: pause, interrupt and fast routing are validated and remembered', async () => {
  assert.equal((await call('/api/settings', { method: 'POST', body: { voicePause: 100 } })).status, 400);
  assert.equal((await call('/api/settings', { method: 'POST', body: { voiceInterrupt: 'yes' } })).status, 400);
  const r = await getJson('/api/settings', { method: 'POST', body: { voicePause: 1000, voiceInterrupt: true, voiceFastRoute: false } });
  assert.deepEqual([r.voice.pauseMs, r.voice.interrupt, r.voice.fastRoute], [1000, true, false]);
  core.settings.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'data/settings.json'), 'utf8'));
  assert.deepEqual([saved.voice_pauseMs, saved.voice_interrupt, saved.voice_fastRoute], [1000, true, false]);
  await getJson('/api/settings', { method: 'POST', body: { voicePause: 700, voiceInterrupt: false, voiceFastRoute: true } });
});

test('a spoken question on auto skips the router classifier call', async () => {
  const calls = [];
  const orig = core.providers.complete.bind(core.providers);
  core.providers.complete = (model, opts) => { calls.push(opts.system); return orig(model, opts); };
  try {
    for (const spoken of [true, undefined]) {
      const r = await call('/api/chat', { method: 'POST', body: { mode: 'chat', model: 'auto', text: 'what time is it', spoken } });
      await r.text();
    }
  } finally { core.providers.complete = orig; }
  assert.equal(calls.filter((s) => /ROUTER/.test(s || '')).length, 1, 'only the typed question was classified');
});
