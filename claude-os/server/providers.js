// Model providers: one streaming interface over Anthropic, OpenAI-compatible APIs
// (OpenAI, OpenRouter, Groq, LM Studio, vLLM...), Google Gemini, Ollama and a local simulator.
import Anthropic from '@anthropic-ai/sdk';
import { lines, sseData } from './util.js';

// Claude models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = /^claude-(fable-5|mythos-5|opus-5|sonnet-5-5)/;

export class Providers {
  constructor(cfg) {
    this.cfg = cfg;
    this.clients = new Map();
    this.modelCache = new Map();
  }

  key(p) { return p.apiKey || (p.apiKeyEnv ? process.env[p.apiKeyEnv] : undefined); }

  get(id) {
    const p = this.cfg.providers[id];
    if (!p) throw new Error(`Unknown provider "${id}"`);
    return p;
  }

  /** "provider:model" -> { providerId, model } */
  parse(ref) {
    const ref2 = ref || this.cfg.defaultModel;
    const i = ref2.indexOf(':');
    if (i < 0) throw new Error(`Model reference must be "provider:model", got "${ref2}"`);
    return { providerId: ref2.slice(0, i), model: ref2.slice(i + 1) };
  }

  /** Status of each provider without network calls. */
  summary() {
    return Object.entries(this.cfg.providers).map(([id, p]) => {
      const needsKey = ['anthropic', 'gemini'].includes(p.type) || (p.type === 'openai' && !p.local);
      const hasKey = !!this.key(p);
      return {
        id, type: p.type, baseUrl: p.baseUrl,
        status: p.type === 'mock' ? 'ready' : needsKey && !hasKey ? 'no-key' : p.type === 'ollama' || p.local ? 'local' : 'ready',
        keyEnv: p.apiKeyEnv, models: this.modelCache.get(id) || p.models || [],
      };
    });
  }

  /** Discover models from each provider's API (cached), falling back to configured lists. */
  async listModels(id) {
    const p = this.get(id);
    const key = this.key(p);
    const signal = AbortSignal.timeout(6000);
    let models = [];
    try {
      if (p.type === 'anthropic' && key) {
        for await (const m of this.anthropic(id).models.list()) models.push(m.id);
      } else if (p.type === 'openai' && (key || p.local)) {
        const r = await fetch(`${p.baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal });
        if (r.ok) models = (await r.json()).data.map((m) => m.id);
      } else if (p.type === 'gemini' && key) {
        const r = await fetch(`${p.baseUrl}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal });
        if (r.ok) models = (await r.json()).models
          .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
          .map((m) => m.name.replace(/^models\//, ''));
      } else if (p.type === 'ollama') {
        const r = await fetch(`${p.baseUrl}/api/tags`, { signal });
        if (r.ok) models = (await r.json()).models.map((m) => m.name);
      }
    } catch { /* offline: fall back to config */ }
    const merged = [...new Set([...(p.models || []), ...models])];
    this.modelCache.set(id, merged);
    return merged;
  }

  anthropic(id) {
    if (!this.clients.has(id)) {
      const p = this.get(id);
      const key = this.key(p);
      // With no key, the SDK resolves credentials itself (e.g. an `ant auth login` profile).
      this.clients.set(id, new Anthropic(key ? { apiKey: key, baseURL: p.baseUrl } : { baseURL: p.baseUrl }));
    }
    return this.clients.get(id);
  }

  /**
   * Stream a chat completion. Yields text chunks.
   * messages: [{ role: 'user'|'assistant', content: string }]
   */
  async *stream(ref, opts = {}) {
    const { providerId } = this.parse(ref);
    try {
      yield* this.rawStream(ref, opts);
    } catch (e) {
      if (e.name === 'AbortError' || opts.signal?.aborted) throw e;
      if (e.message === 'fetch failed') {
        const p = this.get(providerId);
        throw new Error(`${providerId}: cannot reach ${p.baseUrl} (${e.cause?.code || 'network error'}). Is it running and reachable?`);
      }
      throw new Error(`${providerId}: ${e.message}`);
    }
  }

  async *rawStream(ref, { system = '', messages, signal, maxTokens } = {}) {
    const { providerId, model } = this.parse(ref);
    const p = this.get(providerId);
    const key = this.key(p);
    switch (p.type) {
      case 'anthropic': {
        const body = {
          model,
          max_tokens: maxTokens || 32000,
          system: system || undefined,
          messages,
          output_config: p.effort ? { effort: p.effort } : undefined,
        };
        let stream;
        if (FALLBACK_MODELS.test(model) && p.fallbacks !== false) {
          stream = this.anthropic(providerId).beta.messages.stream(
            { ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal });
        } else {
          stream = this.anthropic(providerId).messages.stream(body, { signal });
        }
        for await (const ev of stream) {
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield ev.delta.text;
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === 'refusal') {
          yield `\n[${model} declined this request${final.stop_details?.category ? ` (${final.stop_details.category})` : ''}]`;
        } else if (final.stop_reason === 'max_tokens') {
          yield '\n[output reached the max token limit]';
        }
        return;
      }
      case 'openai': {
        const r = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({
            model, stream: true,
            messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
          }),
        });
        if (!r.ok) throw new Error(`${providerId} ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const d of sseData(r)) {
          const t = d.choices?.[0]?.delta?.content;
          if (t) yield t;
        }
        return;
      }
      case 'gemini': {
        const r = await fetch(`${p.baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key || '' },
          body: JSON.stringify({
            ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
            contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          }),
        });
        if (!r.ok) throw new Error(`gemini ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const d of sseData(r)) {
          for (const part of d.candidates?.[0]?.content?.parts || []) if (part.text) yield part.text;
        }
        return;
      }
      case 'ollama': {
        const r = await fetch(`${p.baseUrl}/api/chat`, {
          method: 'POST', signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, stream: true, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages] }),
        });
        if (!r.ok) throw new Error(`ollama ${r.status}: ${(await r.text()).slice(0, 400)}`);
        for await (const line of lines(r)) {
          if (!line.trim()) continue;
          const d = JSON.parse(line);
          if (d.error) throw new Error(`ollama: ${d.error}`);
          if (d.message?.content) yield d.message.content;
        }
        return;
      }
      case 'mock':
        yield* simulate(system, messages, signal);
        return;
      default:
        throw new Error(`Unsupported provider type "${p.type}"`);
    }
  }

  /** Collect a full completion as a string. */
  async complete(ref, opts) {
    let out = '';
    for await (const t of this.stream(ref, opts)) out += t;
    return out;
  }
}

/**
 * Offline simulator so every part of Claude OS (chat, agents, tools, council, missions)
 * can be exercised with no API keys. It is deterministic, not intelligent.
 */
async function* simulate(system, messages, signal) {
  const last = messages[messages.length - 1]?.content || '';
  let text;
  if (system.includes('MISSION REVIEW')) {
    text = JSON.stringify({ done: true, progress: 100, summary: 'Simulator review: the cycle produced an answer, mission marked complete.', next: '' });
  } else if (system.includes('TOOLS:') && !last.startsWith('OBSERVATION')) {
    text = 'Checking the host system first.\n```action\n{"tool": "system_info", "args": {}}\n```';
  } else if (last.startsWith('OBSERVATION')) {
    text = `Tool result received. Summary of what I observed:\n\n${last.slice(0, 400)}\n\n(Simulator: connect a real model to get real reasoning.)`;
  } else if (system.includes('FUSION CORE')) {
    text = 'Fused answer (simulator): the council responses were combined. Connect real models to see true synthesis.';
  } else {
    text = `Claude OS simulator online. You said: "${last.slice(0, 300)}". Add an API key or start Ollama to route this to a real model.`;
  }
  for (const word of text.split(/(\s+)/)) {
    if (signal?.aborted) return;
    await new Promise((r) => setTimeout(r, 8));
    yield word;
  }
}
