// VoiceStudio (OmniVoice): a local voice-cloning app with an MCP server at http://127.0.0.1:3900/mcp/.
// Claude OS uses two of its tools: generate_speech (text -> WAV in a cloned voice) and transcribe (audio -> text).
// This is a small Streamable HTTP MCP client: initialize once, keep the session id, call tools, and start over
// if VoiceStudio restarts and forgets the session.

const PROTOCOL = '2025-06-18';
const err = (msg, status = 502) => Object.assign(new Error(msg), { status });

export class VoiceStudio {
  constructor(getCfg) { this.getCfg = getCfg; this.session = null; this.nextId = 1; }

  get cfg() { return this.getCfg(); }

  async post(msg, { timeoutMs = 30000 } = {}) {
    const { url, clientId } = this.cfg;
    const r = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOCOL, 'x-omnivoice-client-id': clientId || 'claude-os',
        ...(this.session ? { 'mcp-session-id': this.session } : {}),
      },
      body: JSON.stringify(msg),
    }).catch((e) => {
      if (e.name === 'TimeoutError') throw err('VoiceStudio took too long to answer.', 504);
      throw err(`Cannot reach VoiceStudio at ${url} (${e.cause?.code || e.message}). Is the VoiceStudio app open?`);
    });
    if (r.status === 404 && this.session) { this.session = null; throw Object.assign(err('session expired'), { expired: true }); }
    if (!r.ok && r.status !== 202) throw err(`VoiceStudio answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const sid = r.headers.get('mcp-session-id');
    if (sid) this.session = sid;
    if (msg.id === undefined) { await r.arrayBuffer().catch(() => {}); return null; } // a notification
    const text = await r.text();
    // The reply is plain JSON or a short event stream; find the message that answers this request.
    const msgs = (r.headers.get('content-type') || '').includes('text/event-stream')
      ? text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return null; } })
      : [JSON.parse(text || 'null')];
    const reply = msgs.find((m) => m && m.id === msg.id);
    if (!reply) throw err('VoiceStudio sent no answer.');
    if (reply.error) throw err(`VoiceStudio: ${reply.error.message || 'error'}`);
    return reply.result;
  }

  async connect() {
    this.session = null;
    await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'initialize',
      params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'claude-os', version: '1' } } });
    await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  }

  /** Call a VoiceStudio tool and return its text result parsed as JSON. */
  async call(name, args, { timeoutMs } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (!this.session) await this.connect();
        const result = await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/call', params: { name, arguments: args } }, { timeoutMs });
        const text = (result?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
        if (result?.isError) throw err(`VoiceStudio ${name} failed: ${text.slice(0, 300) || 'no details'}`);
        let data;
        try { data = JSON.parse(text); } catch { data = { text }; }
        if (data && typeof data === 'object' && !Array.isArray(data) && data.error) throw err(`VoiceStudio ${name}: ${data.error}`);
        return data;
      } catch (e) {
        if (e.expired && attempt === 0) continue; // VoiceStudio restarted: open a new session once
        throw e;
      }
    }
  }

  async voices() {
    const list = await this.call('list_voices', {});
    return (Array.isArray(list) ? list : []).map((p) => ({ id: p.id, name: p.name || p.id, kind: p.kind, language: p.language }));
  }

  async speech(text) {
    const c = this.cfg;
    const args = { text, speed: c.speed || 1, steps: c.steps || 16 };
    if (c.profileId) args.profile_id = c.profileId;
    if (c.language) args.language = c.language;
    const out = await this.call('generate_speech', args, { timeoutMs: (c.timeoutSec || 180) * 1000 });
    if (out.wav_base64) return { type: 'audio/wav', data: Buffer.from(out.wav_base64, 'base64') };
    if (out.audio_url) { // VoiceStudio set to "files" output: fetch the render it saved
      const r = await fetch(out.audio_url, { signal: AbortSignal.timeout(60000) }).catch((e) => { throw err(`Cannot fetch the VoiceStudio audio (${e.message})`); });
      if (!r.ok) throw err(`Cannot fetch the VoiceStudio audio (${r.status})`);
      return { type: r.headers.get('content-type') || 'audio/wav', data: Buffer.from(await r.arrayBuffer()) };
    }
    throw err('VoiceStudio returned no audio.');
  }

  async transcribe(audio) {
    const c = this.cfg;
    const out = await this.call('transcribe', { audio_base64: audio.toString('base64'), ...(c.language ? { language: c.language } : {}) }, { timeoutMs: 120000 });
    return String(out.text ?? out.transcript ?? '').trim();
  }
}
