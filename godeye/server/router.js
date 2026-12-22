// The router picks the cheapest way to answer each request when the model is "auto":
//   tier 1: answer from saved work (the newest output of a skill, such as this morning's brief), no model call;
//   tier 2: a small, fast model for simple questions;
//   tier 3: the most capable model for reasoning, writing, code and multi-step work.
// A small model classifies each request. If it is unavailable or its reply is unusable, a heuristic decides.

const HARD = /\b(code|build|debug|refactor|implement|design|architect|analy[sz]e|plan|strategy|research|compare|write|draft|essay|report|prove|explain why|step[- ]by[- ]step)\b/i;

export class Router {
  constructor(core) { this.core = core; }

  get cfg() { return this.core.cfg.router || {}; }

  /** Can this "provider:model" be used right now (key present, CLI installed)? */
  available(ref) {
    if (!ref || ref === 'auto' || !ref.includes(':')) return false;
    const pid = ref.slice(0, ref.indexOf(':'));
    const p = this.core.providers.summary().find((x) => x.id === pid);
    return !!p && ['ready', 'local'].includes(p.status);
  }

  /** The model for a tier, falling back to whatever is connected. */
  pick(tier) {
    const wanted = tier >= 3 ? this.cfg.big : this.cfg.small;
    const ready = this.core.providers.summary().filter((p) => p.status === 'ready' && p.type !== 'mock' && p.type !== 'cli' && p.models.length);
    const firstReal = ready.length ? `${ready[0].id}:${ready[0].models[0]}` : '';
    const def = this.core.cfg.defaultModel !== 'auto' ? this.core.cfg.defaultModel : '';
    return [wanted, def, this.cfg.big, firstReal].find((r) => this.available(r)) || 'simulator:godeye-sim';
  }

  /** Decide how to answer `text`. Returns { tier, model, reason, run? }. */
  /** `fast`: decide by the heuristic alone, skipping the classifier call (used for spoken questions). */
  async route(text, { signal, fast } = {}) {
    const cached = this.core.skills ? this.core.skills.recentOutputs(this.cfg.cacheHours || 24) : [];
    let verdict = null;
    if (this.cfg.classify !== false && !fast) {
      const menu = cached.length
        ? cached.map((r) => `- ${r.skill}: "${r.name}" (saved ${new Date(r.finishedAt).toLocaleString()})`).join('\n')
        : '(none)';
      const system = 'You are the ROUTER of GodEye. Classify the request. Reply with ONLY JSON: {"tier":1|2|3,"skill":"id or null","reason":"under 12 words"}.\n' +
        'tier 1: the request is fully answered by one of these saved skill outputs (give its id as skill):\n' + menu + '\n' +
        'tier 2: a quick fact, definition, small rewrite, chit-chat or a simple question.\n' +
        'tier 3: anything that needs reasoning, planning, code, research, long writing or several steps. When unsure, choose 3.';
      try {
        const reply = await this.core.providers.complete(this.pick(2), { system, signal, maxTokens: 200, plain: true, messages: [{ role: 'user', content: String(text).slice(0, 4000) }] });
        const m = reply.match(/\{[\s\S]*?\}/);
        const v = m ? JSON.parse(m[0]) : null;
        if (v && [1, 2, 3].includes(Number(v.tier))) verdict = { tier: Number(v.tier), skill: v.skill || null, reason: String(v.reason || '').slice(0, 120) };
      } catch (e) {
        if (signal?.aborted) throw e;
      }
    }
    verdict ||= this.heuristic(text, cached);
    if (verdict.tier === 1) {
      const run = cached.find((r) => r.skill === verdict.skill);
      if (run) return { tier: 1, model: 'saved', reason: verdict.reason || `answered from ${run.name}`, run };
      verdict = { tier: 2, reason: 'no saved output fits' };
    }
    return { tier: verdict.tier, model: this.pick(verdict.tier), reason: verdict.reason || '' };
  }

  heuristic(text, cached) {
    const low = String(text).toLowerCase();
    const hit = cached.find((r) => low.includes(r.name.toLowerCase()) || low.includes(r.skill.replace(/-/g, ' ')));
    if (hit && low.length < 200) return { tier: 1, skill: hit.skill, reason: `asks about ${hit.name}` };
    if (low.length > 400 || HARD.test(low)) return { tier: 3, reason: 'needs reasoning or long output' };
    return { tier: 2, reason: 'short, simple request' };
  }
}
