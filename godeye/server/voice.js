// Voice: two ways to talk to GodEye out loud, besides the browser's own speech engine.
//  - "realtime": a speech-to-speech model (OpenAI Realtime) over WebRTC. The server mints a short-lived key,
//    so the API key never reaches the browser. The voice model is the mouth and ears; for real work it calls
//    GodEye through function tools (run a skill, search the vault, ask an agent), handled by tool() below.
//  - "local": turn-based. Speech-to-text and text-to-speech through OpenAI-compatible endpoints, for example
//    a local Whisper server and Kokoro (or OpenAI's hosted ones). Audio goes browser -> this server -> those servers.
//  - "voicestudio": turn-based like "local", but speaking in a voice cloned in the VoiceStudio app (and, by default,
//    listening through VoiceStudio's own speech recognition), through its MCP server.
import fs from 'node:fs';
import { truncate } from './util.js';
import { VoiceStudio } from './voicestudio.js';

export const REALTIME_VOICES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'];

const TOOLS = [
  { name: 'ask_godeye', description: 'Hand a request to GodEye, the user\'s AI system with tools, web access and their second brain. ' +
      'Use it for anything that needs research, the user\'s notes or files, careful reasoning, writing or code. Takes a few seconds to a minute; say you are on it first.',
    parameters: { type: 'object', properties: { request: { type: 'string', description: 'The full request, with any detail the user gave' } }, required: ['request'] } },
  { name: 'run_skill', description: 'Start one of the user\'s skills in the background. The user is notified when it finishes.',
    parameters: { type: 'object', properties: { skill: { type: 'string', description: 'Skill id' }, input: { type: 'string', description: 'Input, if the skill takes one' } }, required: ['skill'] } },
  { name: 'read_skill_output', description: 'Read the newest saved output of a skill, such as today\'s morning brief.',
    parameters: { type: 'object', properties: { skill: { type: 'string', description: 'Skill id' } }, required: ['skill'] } },
  { name: 'search_notes', description: 'Search the user\'s second brain (notes, past conversations, skill outputs) for words.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
];

const err = (msg, status) => Object.assign(new Error(msg), { status });

export class Voice {
  constructor(core) { this.core = core; this.studio = new VoiceStudio(() => this.cfg.voicestudio); }

  get cfg() { return this.core.cfg.voice; }
  key(c) { return c.apiKey || (c.apiKeyEnv ? process.env[c.apiKeyEnv] : undefined); }

  status() {
    const rt = this.cfg.realtime, lo = this.cfg.local;
    return {
      mode: this.cfg.mode, voice: rt.voice, voices: REALTIME_VOICES, model: rt.model,
      realtimeReady: !!this.key(rt), realtimeKeyEnv: rt.apiKeyEnv,
      localReady: !!(lo.sttUrl && lo.ttsUrl), stt: lo.sttUrl, tts: lo.ttsUrl,
      pauseMs: this.cfg.pauseMs, fastRoute: this.cfg.fastRoute, interrupt: this.cfg.interrupt,
      studio: { url: this.cfg.voicestudio.url, profileId: this.cfg.voicestudio.profileId, steps: this.cfg.voicestudio.steps, listens: this.cfg.voicestudio.transcribe !== false },
    };
  }

  /** What the realtime voice is told: who it is, about the user, and which skills exist. */
  instructions() {
    let about = '';
    try { about = (fs.readFileSync(this.core.vault.resolve('AGENTS.md'), 'utf8').match(/## About me\s*([\s\S]*?)(\n## |$)/) || [])[1] || ''; } catch { /* no vault file */ }
    const skills = this.core.skills.list().map((s) => `- ${s.id}: ${s.name}. ${s.description}${s.input ? ` (input: ${s.input})` : ''}`).join('\n');
    return 'You are GodEye, the user\'s personal AI system, speaking with them by voice. Be warm, quick and brief: one to three ' +
      'sentences unless they ask for more. Never read out URLs, code or long lists; summarise instead. ' +
      'You can act through tools: ask_godeye for anything needing research, their notes, reasoning, writing or code; run_skill to start a skill; ' +
      'read_skill_output to read a skill\'s latest result (for example "what\'s in my morning brief" means read_skill_output morning-brief); ' +
      'search_notes for their second brain. Before a slow tool, say a few words such as "On it." ' +
      `Current time: ${new Date().toString()}.\n\nAbout the user:\n${about.trim().replace(/^\(Write a few lines.*\)$/m, '(not written yet)') || '(not written yet)'}\n\nTheir skills:\n${skills || '(none)'}`;
  }

  /** Mint a short-lived client key for a WebRTC realtime session. */
  async realtimeSession({ voice } = {}) {
    const rt = this.cfg.realtime;
    const key = this.key(rt);
    if (!key) throw err(`Live voice needs ${rt.apiKeyEnv} on the GodEye computer (an OpenAI API key).`, 400);
    const v = REALTIME_VOICES.includes(voice) ? voice : rt.voice;
    const r = await fetch(`${rt.baseUrl}/realtime/client_secrets`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        expires_after: { anchor: 'created_at', seconds: 600 },
        session: {
          type: 'realtime', model: rt.model, instructions: this.instructions(),
          audio: {
            input: { transcription: { model: rt.transcribeModel }, turn_detection: { type: 'semantic_vad' } },
            output: { voice: v },
          },
          tools: TOOLS.map((t) => ({ type: 'function', ...t })), tool_choice: 'auto',
        },
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw err(`OpenAI Realtime refused the session (${r.status}): ${body.error?.message || 'no details'}`, 502);
    return { value: body.value || body.client_secret?.value, expiresAt: body.expires_at, model: rt.model, voice: v, callsUrl: `${rt.baseUrl}/realtime/calls` };
  }

  /** Run a tool the realtime voice called. Always resolves to text for the model. */
  async tool(name, args = {}, { device = 'voice', threadId } = {}) {
    const { skills, vault } = this.core;
    try {
      if (name === 'run_skill') {
        const s = skills.get(String(args.skill || ''));
        if (!s) return `No skill "${args.skill}". Skills: ${skills.list().map((x) => x.id).join(', ')}`;
        skills.run(s.id, { input: String(args.input || ''), trigger: 'voice' });
        return `Started ${s.name}. The user will get a notification when it is ready.`;
      }
      if (name === 'read_skill_output') {
        const r = skills.store.data.runs.find((x) => x.skill === args.skill && x.status === 'done');
        if (!r) return `There is no finished output of "${args.skill}" yet. You can start it with run_skill.`;
        return `${r.name}, saved ${new Date(r.finishedAt).toLocaleString()}:\n${truncate(r.output, 6000)}`;
      }
      if (name === 'search_notes') {
        const hits = vault.search(String(args.query || ''), 8);
        return hits.length ? hits.map((h) => `${h.path}: ${h.lines.join(' … ')}`).join('\n') : 'Nothing in the notes matches.';
      }
      if (name === 'ask_godeye') {
        const request = String(args.request || '').trim();
        if (!request) return 'The request was empty.';
        const thread = this.core.threads.begin(threadId, `🎙 ${request}`, device);
        const model = this.cfg.agentModel || (this.core.cfg.defaultModel === 'auto' ? this.core.router.pick(3) : undefined);
        const r = await this.core.agentsRuntime.runAgent({ agentId: 'nexus', model, task: request,
          history: thread.messages.slice(0, -1).map(({ role, content }) => ({ role, content })), source: `voice (${device})` });
        const answer = r.answer.replace(/```action[\s\S]*?```/g, '').trim();
        this.core.threads.finish(thread, answer, `Claude Prime · via voice`);
        return truncate(answer, 6000);
      }
      return `Unknown tool ${name}.`;
    } catch (e) {
      return `The tool failed: ${e.message}`;
    }
  }

  // ---------- turn-based (local Whisper + Kokoro, or any OpenAI-compatible audio API) ----------
  async transcribe(audio, mime = 'audio/webm') {
    if (this.cfg.mode === 'voicestudio' && this.cfg.voicestudio.transcribe !== false) return this.studio.transcribe(audio);
    const lo = this.cfg.local;
    if (!lo.sttUrl) throw err('Set voice.local.sttUrl in config/godeye.json (a Whisper server).', 400);
    const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : 'webm';
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mime }), `speech.${ext}`);
    form.append('model', lo.sttModel);
    if (lo.language) form.append('language', lo.language);
    const key = lo.sttApiKeyEnv && process.env[lo.sttApiKeyEnv];
    const r = await fetch(`${lo.sttUrl}/audio/transcriptions`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000),
      headers: key ? { authorization: `Bearer ${key}` } : {} }).catch((e) => { throw err(`Cannot reach the speech-to-text server at ${lo.sttUrl} (${e.cause?.code || e.message})`, 502); });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw err(`Speech-to-text failed (${r.status}): ${body.error?.message || body.detail || 'no details'}`, 502);
    return String(body.text || '').trim();
  }

  async speech(text) {
    const lo = this.cfg.local;
    const input = String(text || '').replace(/```[\s\S]*?```/g, ' (code omitted) ').replace(/[#*_`>|]/g, '').slice(0, 4000);
    if (!input.trim()) throw err('Nothing to say.', 400);
    if (this.cfg.mode === 'voicestudio') return this.studio.speech(input);
    if (!lo.ttsUrl) throw err('Set voice.local.ttsUrl in config/godeye.json (for example Kokoro).', 400);
    const key = lo.ttsApiKeyEnv && process.env[lo.ttsApiKeyEnv];
    const r = await fetch(`${lo.ttsUrl}/audio/speech`, {
      method: 'POST', signal: AbortSignal.timeout(90000),
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: lo.ttsModel, voice: lo.ttsVoice, input, response_format: 'mp3' }),
    }).catch((e) => { throw err(`Cannot reach the text-to-speech server at ${lo.ttsUrl} (${e.cause?.code || e.message})`, 502); });
    if (!r.ok) throw err(`Text-to-speech failed (${r.status}): ${(await r.text()).slice(0, 300)}`, 502);
    return { type: r.headers.get('content-type') || 'audio/mpeg', data: Buffer.from(await r.arrayBuffer()) };
  }
}
