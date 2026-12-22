import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULTS = {
  host: '0.0.0.0',
  port: 7777,
  // https: GodEye also answers https:// on the same port with a certificate it makes itself, so phones on your
  // Wi-Fi can use the microphone (the browser warns once about the self-made certificate).
  https: { enabled: true },
  dataDir: './data',
  workspace: './workspace',
  // The second brain: a Markdown folder (raw/, wiki/, outputs/, skills/). Point it at an Obsidian vault to share one.
  vault: { path: './vault', saveConversations: true },
  // "auto" model routing: saved skill output, then the small model, then the big one.
  router: { small: 'anthropic:claude-haiku-5-5', big: 'anthropic:claude-opus-5-6', classify: true, cacheHours: 24 },
  skills: { concurrency: 2, model: '' },
  // Voice: "browser" (built-in speech), "realtime" (OpenAI Realtime, live and interruptible) or
  // "local" (turn-based through OpenAI-compatible speech-to-text and text-to-speech, e.g. Whisper + Kokoro) or
  // "voicestudio" (turn-based, speaking in a voice cloned in the VoiceStudio app, through its MCP server).
  voice: {
    mode: 'browser',
    realtime: { baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', model: 'gpt-realtime', voice: 'marin', transcribeModel: 'gpt-4o-mini-transcribe' },
    local: { sttUrl: 'http://127.0.0.1:8000/v1', sttModel: 'Systran/faster-whisper-small', sttApiKeyEnv: '', language: '',
      ttsUrl: 'http://127.0.0.1:8880/v1', ttsModel: 'kokoro', ttsVoice: 'af_heart', ttsApiKeyEnv: '' },
    // profileId: a VoiceStudio voice profile (empty = the voice bound to client "godeye" in VoiceStudio, else its default).
    // steps: 8 fast, 16 balanced, 32 best quality (also set in Systems > Voice). transcribe: false listens through voice.local's speech-to-text instead of VoiceStudio's.
    voicestudio: { url: 'http://127.0.0.1:3900/mcp/', clientId: 'godeye', profileId: '', language: '', speed: 1, steps: 8,
      timeoutSec: 180, transcribe: true },
    agentModel: '',
    // Turn-based live voice (VoiceStudio, Whisper + Kokoro): the silence that ends your turn, whether a spoken question
    // skips the router's classifier call (answers sooner), and whether talking over an answer stops it.
    pauseMs: 700, fastRoute: true, interrupt: false,
  },
  defaultModel: 'anthropic:claude-opus-5-6',
  providers: {
    // Claude's built-in powers: web search, reading web pages and running code happen on Anthropic's side
    // during an answer (each billed by Anthropic). cache: reuse the shared start of a conversation (cheaper, faster).
    // fast: up to 2.5x faster output on models that offer it, at a higher price. mcpServers: remote MCP servers
    // Claude may use, as [{ "name": "...", "url": "https://...", "tokenEnv": "ENV_VAR_WITH_TOKEN" }].
    anthropic: { type: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', effort: 'high',
      webSearch: true, webFetch: true, codeExecution: true, cache: true, fast: false, mcpServers: [],
      models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5'] },
    openai: { type: 'openai', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', models: [] },
    gemini: { type: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKeyEnv: 'GEMINI_API_KEY', models: [] },
    openrouter: { type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', models: [] },
    groq: { type: 'openai', baseUrl: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY', models: [] },
    deepseek: { type: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKeyEnv: 'DEEPSEEK_API_KEY', models: [] },
    xai: { type: 'openai', baseUrl: 'https://api.x.ai/v1', apiKeyEnv: 'XAI_API_KEY', models: [] },
    mistral: { type: 'openai', baseUrl: 'https://api.mistral.ai/v1', apiKeyEnv: 'MISTRAL_API_KEY', models: [] },
    ollama: { type: 'ollama', baseUrl: 'http://127.0.0.1:11434', models: [] },
    lmstudio: { type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', local: true, models: [] },
    // Coding agents on this computer, used as engines. They sign in with their own accounts (no API key here).
    'claude-code': { type: 'cli', command: 'claude', args: ['-p'], modelFlag: '--model', modelAt: 1, models: ['default', 'opus', 'sonnet', 'haiku'] },
    codex: { type: 'cli', command: 'codex', args: ['exec', '--skip-git-repo-check', '-'], modelFlag: '-m', modelAt: 1, models: ['default'] },
    simulator: { type: 'mock', models: ['godeye-sim'] },
  },
  tools: {
    files: { enabled: true },
    http: { enabled: true },
    shell: { enabled: false, requireApproval: true, timeoutSec: 120 },
    // The built-in terminal panel: runs commands you type, in the vault, from any signed-in device. Off by default.
    terminal: { enabled: false, timeoutSec: 600 },
  },
  missions: { concurrency: 2, maxCycles: 20, maxStepsPerCycle: 12 },
  keepAwake: { onStart: false },
  // publicUrl: the HTTPS address phones should use, e.g. https://my-pc.tailnet-name.ts.net (Tailscale Serve).
  publicUrl: '',
  // Contact address sent to push services (VAPID "sub"). Set it to an address of yours.
  push: { subject: 'mailto:godeye@example.com' },
};

function merge(a, b) {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = k in (a || {}) ? merge(a[k], v) : v;
  return out;
}

// Settings file: config/godeye.json. The earlier names (config/claude-os.json, config/nexus.json) are still read
// when they are the only one.
function defaultConfigFile() {
  const env = process.env.GODEYE_CONFIG || process.env.CLAUDE_OS_CONFIG || process.env.NEXUS_CONFIG;
  if (env) return env;
  const file = path.join(ROOT, 'config', 'godeye.json');
  if (fs.existsSync(file)) return file;
  return ['claude-os.json', 'nexus.json'].map((f) => path.join(ROOT, 'config', f)).find((f) => fs.existsSync(f)) || file;
}

/** Simulator model names from the app's earlier names. */
export const legacyModel = (ref) => /^simulator:(nexus|claude-os)-sim$/.test(ref || '') ? 'simulator:godeye-sim' : ref;

// GodEye's earlier default models move to their successors. To keep an older model, pick it for an agent.
const SUCCESSORS = { 'anthropic:claude-opus-5-5': 'anthropic:claude-opus-5-6' };
export const upgradeModel = (ref) => SUCCESSORS[ref] || ref;

export function loadConfig(file = defaultConfigFile()) {
  let user = {};
  // Strip a UTF-8 BOM: Windows PowerShell 5 adds one when it writes files.
  if (fs.existsSync(file)) user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const cfg = merge(DEFAULTS, user);
  // GODEYE_* variables; the earlier CLAUDE_OS_* and NEXUS_* names still work.
  const env = (k) => process.env[`GODEYE_${k}`] || process.env[`CLAUDE_OS_${k}`] || process.env[`NEXUS_${k}`];
  if (env('PORT')) cfg.port = Number(env('PORT'));
  if (env('HOST')) cfg.host = env('HOST');
  if (env('DATA')) cfg.dataDir = env('DATA');
  cfg.defaultModel = upgradeModel(legacyModel(cfg.defaultModel));
  for (const k of ['small', 'big']) cfg.router[k] = upgradeModel(cfg.router[k]);
  cfg.dataDir = path.resolve(ROOT, cfg.dataDir);
  cfg.workspace = path.resolve(ROOT, cfg.workspace);
  if (typeof cfg.vault === 'string') cfg.vault = { ...DEFAULTS.vault, path: cfg.vault };
  if (env('VAULT')) cfg.vault.path = env('VAULT');
  cfg.vault.path = path.resolve(ROOT, cfg.vault.path);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  fs.mkdirSync(cfg.workspace, { recursive: true });
  return cfg;
}
