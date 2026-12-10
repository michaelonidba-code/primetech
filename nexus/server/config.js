import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULTS = {
  host: '0.0.0.0',
  port: 7777,
  dataDir: './data',
  workspace: './workspace',
  defaultModel: 'anthropic:claude-opus-5-5',
  providers: {
    anthropic: { type: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', effort: 'high',
      models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
    openai: { type: 'openai', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', models: [] },
    gemini: { type: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKeyEnv: 'GEMINI_API_KEY', models: [] },
    openrouter: { type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', models: [] },
    groq: { type: 'openai', baseUrl: 'https://api.groq.com/openai/v1', apiKeyEnv: 'GROQ_API_KEY', models: [] },
    deepseek: { type: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKeyEnv: 'DEEPSEEK_API_KEY', models: [] },
    xai: { type: 'openai', baseUrl: 'https://api.x.ai/v1', apiKeyEnv: 'XAI_API_KEY', models: [] },
    mistral: { type: 'openai', baseUrl: 'https://api.mistral.ai/v1', apiKeyEnv: 'MISTRAL_API_KEY', models: [] },
    ollama: { type: 'ollama', baseUrl: 'http://127.0.0.1:11434', models: [] },
    lmstudio: { type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', local: true, models: [] },
    simulator: { type: 'mock', models: ['nexus-sim'] },
  },
  tools: {
    files: { enabled: true },
    http: { enabled: true },
    shell: { enabled: false, requireApproval: true, timeoutSec: 120 },
  },
  missions: { concurrency: 2, maxCycles: 20, maxStepsPerCycle: 12 },
  keepAwake: { onStart: false },
  // publicUrl: the HTTPS address phones should use, e.g. https://my-pc.tailnet-name.ts.net (Tailscale Serve).
  publicUrl: '',
  // Contact address sent to push services (VAPID "sub"). Set it to an address of yours.
  push: { subject: 'mailto:nexus@example.com' },
};

function merge(a, b) {
  if (Array.isArray(b) || typeof b !== 'object' || b === null) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = k in (a || {}) ? merge(a[k], v) : v;
  return out;
}

export function loadConfig(file = process.env.NEXUS_CONFIG || path.join(ROOT, 'config', 'nexus.json')) {
  let user = {};
  // Strip a UTF-8 BOM: Windows PowerShell 5 adds one when it writes files.
  if (fs.existsSync(file)) user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const cfg = merge(DEFAULTS, user);
  if (process.env.NEXUS_PORT) cfg.port = Number(process.env.NEXUS_PORT);
  if (process.env.NEXUS_HOST) cfg.host = process.env.NEXUS_HOST;
  if (process.env.NEXUS_DATA) cfg.dataDir = process.env.NEXUS_DATA;
  cfg.dataDir = path.resolve(ROOT, cfg.dataDir);
  cfg.workspace = path.resolve(ROOT, cfg.workspace);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  fs.mkdirSync(cfg.workspace, { recursive: true });
  return cfg;
}
