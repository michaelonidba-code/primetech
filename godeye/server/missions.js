// Missions: long-running goals that agents work on in cycles until a reviewer judges them done.
// State is persisted after every step, so missions resume after a crash or reboot.
import { id, now, truncate } from './util.js';

const MAX_ERRORS = 5;

export class Missions {
  constructor(core, store) {
    this.core = core;
    this.store = store;
    this.running = new Map(); // id -> AbortController
    for (const m of Object.values(store.data.missions)) {
      if (m.status === 'running') m.status = 'queued'; // resume after restart
    }
    store.save();
    this.timer = setInterval(() => this.tick(), 2000);
    this.timer.unref?.();
  }

  list() {
    return Object.values(this.store.data.missions).sort((a, b) => b.createdAt - a.createdAt)
      .map(({ notes, ...m }) => ({ ...m, log: m.log.slice(-60) }));
  }

  create({ title, goal, agent = 'nexus', model = '', maxCycles, repeatMinutes = 0 }) {
    if (!goal?.trim()) throw Object.assign(new Error('goal is required'), { status: 400 });
    const m = {
      id: id(6), title: (title || goal).slice(0, 80), goal, agent, model,
      maxCycles: Math.min(Number(maxCycles) || this.core.cfg.missions.maxCycles, 200),
      repeatMinutes: Number(repeatMinutes) || 0, nextRunAt: 0,
      status: 'queued', cycle: 0, progress: 0, errors: 0, result: '', notes: [], log: [], createdAt: now(), updatedAt: now(),
    };
    this.store.data.missions[m.id] = m;
    this.log(m, 'info', 'Mission created');
    this.tick();
    return m;
  }

  action(mid, action) {
    const m = this.store.data.missions[mid];
    if (!m) throw Object.assign(new Error('No such mission'), { status: 404 });
    if (action === 'pause' && ['queued', 'running', 'scheduled'].includes(m.status)) {
      this.running.get(mid)?.abort();
      m.status = 'paused';
    } else if (action === 'resume' && ['paused', 'failed', 'done', 'scheduled'].includes(m.status)) {
      if (m.status !== 'paused') { m.cycle = 0; m.errors = 0; m.progress = 0; }
      m.status = 'queued'; m.nextRunAt = 0;
    } else if (action === 'delete') {
      this.running.get(mid)?.abort();
      delete this.store.data.missions[mid];
      this.store.save();
      this.core.bus.emit('missions', this.list());
      return;
    } else {
      throw Object.assign(new Error(`Cannot ${action} a ${m.status} mission`), { status: 409 });
    }
    this.log(m, 'info', `Mission ${action}d`);
    this.tick();
  }

  log(m, type, text) {
    m.log.push({ t: now(), type, text: truncate(text, 4000) });
    if (m.log.length > 300) m.log.splice(0, m.log.length - 300);
    m.updatedAt = now();
    this.store.save();
    this.core.bus.emit('mission', { id: m.id, entry: m.log[m.log.length - 1], status: m.status, cycle: m.cycle, progress: m.progress, result: m.result });
  }

  tick() {
    const all = Object.values(this.store.data.missions);
    for (const m of all) {
      if (m.status === 'scheduled' && m.nextRunAt <= now()) {
        m.status = 'queued'; m.cycle = 0; m.progress = 0; m.errors = 0; m.notes = [];
      }
    }
    const limit = this.core.cfg.missions.concurrency;
    for (const m of all.filter((x) => x.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)) {
      if (this.running.size >= limit) break;
      this.run(m);
    }
  }

  async run(m) {
    const ac = new AbortController();
    this.running.set(m.id, ac);
    m.status = 'running';
    this.log(m, 'info', `Engaged by agent "${m.agent}"`);
    const { runAgent } = this.core.agentsRuntime;
    try {
      while (m.cycle < m.maxCycles && !ac.signal.aborted) {
        m.cycle++;
        const task = `MISSION GOAL:\n${m.goal}\n\n` +
          (m.notes.length ? `PROGRESS SO FAR (latest last):\n${m.notes.slice(-8).map((n, i) => `${i + 1}. ${n}`).join('\n')}\n\n` : '') +
          `This is work cycle ${m.cycle} of at most ${m.maxCycles}. Make concrete progress now. ` +
          'Save substantial outputs to workspace files. End with a clear summary of what you did and what remains.';
        this.log(m, 'cycle', `Cycle ${m.cycle} started`);
        let res;
        try {
          res = await runAgent({
            agentId: m.agent, task, signal: ac.signal, source: `mission:${m.title}`, model: m.model || undefined,
            onEvent: (e) => {
              if (e.type === 'tool') this.log(m, 'tool', `${e.via ? e.via + ' → ' : ''}${e.tool} ${JSON.stringify(e.args).slice(0, 300)}`);
              if (e.type === 'observation') this.log(m, 'obs', e.text.slice(0, 600));
            },
          });
          m.errors = 0;
        } catch (e) {
          if (ac.signal.aborted) { m.cycle--; break; }
          m.errors++;
          this.log(m, 'error', `Cycle failed: ${e.message}`);
          if (m.errors >= MAX_ERRORS) throw new Error(`Stopped after ${MAX_ERRORS} consecutive errors`);
          m.cycle--;
          await sleep(Math.min(60000, 2000 * 2 ** m.errors), ac.signal);
          continue;
        }
        this.log(m, 'answer', res.answer);
        const review = await this.review(m, res.answer, ac.signal);
        m.progress = Math.max(0, Math.min(100, Number(review.progress) || m.progress));
        m.notes.push(truncate(`Cycle ${m.cycle}: ${review.summary || res.answer}`, 1500));
        this.log(m, 'review', `${review.done ? 'COMPLETE' : 'Continuing'} (${m.progress}%) ${review.summary || ''}${review.next ? ' Next: ' + review.next : ''}`);
        if (review.done) {
          m.result = res.answer;
          break;
        }
      }
      if (ac.signal.aborted) return;
      if (!m.result) m.result = m.notes.at(-1) || '';
      if (m.repeatMinutes > 0) {
        m.status = 'scheduled';
        m.nextRunAt = now() + m.repeatMinutes * 60000;
        this.log(m, 'info', `Cycle complete. Next run ${new Date(m.nextRunAt).toLocaleString()}`);
      } else {
        m.status = 'done';
        this.log(m, 'done', 'Mission complete');
      }
      this.core.devices.command({ type: 'notify', title: `Mission ${m.status === 'done' ? 'complete' : 'cycle done'}`, body: m.title });
    } catch (e) {
      m.status = 'failed';
      this.log(m, 'error', e.message);
      this.core.devices.command({ type: 'notify', title: 'Mission failed', body: `${m.title}: ${e.message}` });
    } finally {
      this.running.delete(m.id);
      this.store.save();
      this.core.bus.emit('missions', this.list());
      setImmediate(() => this.tick());
    }
  }

  async review(m, answer, signal) {
    const agent = this.core.agents.data.agents[m.agent];
    const model = m.model || agent?.model || this.core.cfg.defaultModel;
    const system = 'MISSION REVIEW. You are a strict reviewer. Decide whether the mission goal has been fully achieved. ' +
      'Reply with ONLY a JSON object: {"done": boolean, "progress": 0-100, "summary": "one or two sentences", "next": "most important next step"}';
    try {
      const raw = await this.core.providers.complete(model, {
        system, signal, maxTokens: 2000,
        messages: [{ role: 'user', content: `GOAL:\n${m.goal}\n\nPREVIOUS NOTES:\n${m.notes.slice(-5).join('\n')}\n\nLATEST CYCLE OUTPUT:\n${truncate(answer, 12000)}` }],
      });
      const j = raw.match(/\{[\s\S]*\}/);
      return j ? JSON.parse(j[0]) : { done: false, progress: m.progress, summary: raw.slice(0, 300) };
    } catch (e) {
      if (signal.aborted) throw e;
      return { done: false, progress: m.progress, summary: `Review unavailable: ${e.message}` };
    }
  }

  stop() { clearInterval(this.timer); for (const ac of this.running.values()) ac.abort(); }
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
