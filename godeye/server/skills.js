// Skills: reusable tasks you start with one click, or on a schedule, and that run in the background.
// Each skill is a folder in the vault, skills/<id>/SKILL.md, with YAML-style frontmatter
// (name, description, and optional schedule "HH:MM", agent, model, input) and instructions as the body.
// That is the same layout Claude Code uses, so skills written for Claude Code work here and the other way round.
// Every run is saved to the vault in outputs/skills/<id>/, and the newest output of each skill feeds the router.
import fs from 'node:fs';
import path from 'node:path';
import { id, now, truncate } from './util.js';
import { slug, day } from './vault.js';

const MAX_RUNS = 200;

export const STARTER_SKILLS = {
  'morning-brief': {
    name: 'Morning brief',
    description: 'What matters today: my open missions, recent notes and conversations, and the top tech headlines.',
    body: `Write my morning brief for today.

1. Read vault/index.md and vault/wiki/index.md, then search the vault for anything dated in the last two days.
2. Fetch https://hacker-news.firebaseio.com/v0/topstories.json, then the first 8 stories at
   https://hacker-news.firebaseio.com/v0/item/<id>.json, and keep the 5 most relevant to my work (see "About me" in AGENTS.md).
3. Write the brief in Markdown with these sections: **Today** (3 bullets max), **Open threads** (unfinished work from my vault),
   **Headlines** (5 links, one line each on why they matter to me), **One suggestion** (the single most useful thing to do first).

Keep it under 350 words.`,
  },
  'compile-wiki': {
    name: 'Compile wiki',
    description: 'Turn new conversations and notes in raw/ into clean, linked wiki pages (Karpathy-style knowledge base).',
    body: `Compile my knowledge base.

1. Read vault/wiki/index.md to see which pages exist.
2. List vault/raw and vault/raw/conversations and read the files that are newer than the wiki pages, up to 10.
3. For each durable fact, decision, preference, person or project you find, update the matching page in vault/wiki/
   (one topic per file, kebab-case names, [[wikilinks]] between pages, a "Sources" list of raw/ files at the end),
   or create the page if none fits.
4. Rewrite vault/wiki/index.md so it lists every page with a one-line summary.

Finish with a short list of the pages you created or changed.`,
  },
  'research-digest': {
    name: 'Research digest',
    description: 'Research a topic on the web and save a sourced digest to the wiki.',
    input: 'Topic to research',
    body: `Research the topic given as input.

Fetch at least three good sources with http_get (search with https://html.duckduckgo.com/html/?q=<query> when you need to find them).
Write a digest: a 3-sentence summary, key facts as bullets with the source URL after each, open questions,
and what this means for me (see "About me" in vault/AGENTS.md). Save it as vault/wiki/<topic-in-kebab-case>.md
and add a line for it to vault/wiki/index.md. Reply with the digest.`,
  },
  'weekly-review': {
    name: 'Weekly review',
    description: 'Review the week from my conversations and outputs: wins, open loops, and next week\'s focus.',
    body: `Write my weekly review.

Search the vault for conversations and outputs from the last 7 days (list vault/raw/conversations and vault/outputs/skills,
whose file names start with the date). Read the most relevant ones. Then write: **Wins**, **Open loops** (with the file each
came from), **Patterns** I may not have noticed, and **Focus for next week** (3 items). Save nothing else; just reply.`,
  },
};

/** Minimal frontmatter reader: key: value lines between --- fences. */
export function parseSkill(text) {
  const m = text.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return { meta, body: (m ? m[2] : text).trim() };
}

const quote = (v) => (/^[\w .,()'/-]*$/.test(v) ? v : JSON.stringify(v));
export function skillFile({ name, description, schedule, input, body }) {
  return `---\nname: ${quote(name)}\ndescription: ${quote(description || '')}\n${schedule ? `schedule: "${schedule}"\n` : ''}` +
    `${input ? `input: ${quote(input)}\n` : ''}---\n\n${body.trim()}\n`;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class Skills {
  constructor(core, store) {
    this.core = core;
    this.store = store; // { runs: [], schedules: { id: 'HH:MM' | '' }, lastScheduled: { id: 'YYYY-MM-DD' } }
    this.store.data.runs ||= [];
    this.store.data.schedules ||= {};
    this.store.data.lastScheduled ||= {};
    this.queue = [];
    this.active = new Map(); // runId -> AbortController
    for (const r of this.store.data.runs) if (['queued', 'running'].includes(r.status)) { r.status = 'failed'; r.error = 'Interrupted by a restart'; }
    this.dir = path.join(core.vault.dir, 'skills');
    if (!this.load().length && !this.store.data.seeded) this.seed();
    this.timer = setInterval(() => this.tickSchedule(), 30000);
    this.timer.unref?.();
  }

  seed() {
    for (const [sid, s] of Object.entries(STARTER_SKILLS)) this.write(sid, s);
    this.store.data.seeded = true;
    this.store.save();
  }

  write(sid, s) {
    const dir = path.join(this.dir, sid);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), skillFile(s));
  }

  /** Skills on disk, merged with their schedule and last run. Read fresh each time so edits in Obsidian show at once. */
  load() {
    let dirs = [];
    try { dirs = fs.readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch { return []; }
    const out = [];
    for (const d of dirs) {
      const file = path.join(this.dir, d.name, 'SKILL.md');
      if (!fs.existsSync(file)) continue;
      const { meta, body } = parseSkill(fs.readFileSync(file, 'utf8'));
      const sched = this.store.data.schedules[d.name];
      const from = claudeSource(path.join(this.dir, d.name));
      out.push({
        id: d.name, name: meta.name || d.name, description: meta.description || '', body,
        claude: from !== null,
        // An agent of your own from Claude (its own plugin or an export), as opposed to one skill of a larger plugin.
        persona: from !== null && isOwnPlugin(from) && /\b(agent|agents|scout|team)\b/i.test(meta.description || ''),
        files: fs.readdirSync(path.join(this.dir, d.name)).some((f) => f !== 'SKILL.md' && !f.startsWith('.')),
        agent: meta.agent || '', model: meta.model || '', input: meta.input || '',
        schedule: sched !== undefined ? sched : HHMM.test(meta.schedule || '') ? meta.schedule : '',
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  get(sid) { return this.load().find((s) => s.id === sid); }

  /**
   * "Every morning": run the chosen skills one after another each morning, `gap` minutes apart from `start`,
   * so they are done before the spoken briefing. Skills dropped from the list lose their morning time.
   */
  setMorning(ids, start = '07:00', gap = 10) {
    if (!HHMM.test(start)) throw Object.assign(new Error('Start must be HH:MM (24-hour)'), { status: 400 });
    gap = Math.min(120, Math.max(1, Number(gap) || 10));
    const known = new Set(this.load().map((s) => s.id));
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((x) => known.has(x)).slice(0, 48);
    const prev = this.store.data.morning?.ids || [];
    for (const sid of prev) if (!list.includes(sid)) this.store.data.schedules[sid] = '';
    const [h, m] = start.split(':').map(Number);
    list.forEach((sid, i) => {
      const t = Math.min(h * 60 + m + i * gap, 23 * 60 + 59);
      const time = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
      this.store.data.schedules[sid] = time;
      this.store.data.lastScheduled[sid] = hhmm() >= time ? day() : '';
    });
    this.store.data.morning = { ids: list, start, gap };
    this.store.save();
    this.emit();
    return this.morning();
  }

  morning() { return this.store.data.morning || { ids: [], start: '07:00', gap: 10 }; }

  /** Today's finished scheduled runs, for the spoken briefing. */
  todaysReports() {
    const today = day();
    const seen = new Set();
    return this.store.data.runs.filter((r) => r.trigger === 'schedule' && r.status === 'done' && r.file &&
      day(new Date(r.finishedAt)) === today && !seen.has(r.skill) && seen.add(r.skill));
  }

  list() {
    return this.load().map(({ body, ...s }) => {
      const last = this.store.data.runs.find((r) => r.skill === s.id);
      return { ...s, lastRun: last ? { id: last.id, status: last.status, at: last.finishedAt || last.startedAt } : null };
    });
  }

  runs(limit = 30) { return this.store.data.runs.slice(0, limit).map(({ output, ...r }) => ({ ...r, preview: truncate(output || '', 160) })); }
  getRun(rid) { return this.store.data.runs.find((r) => r.id === rid) || null; }

  /** Newest finished output of each skill from the last `hours`, for the router's cached tier. */
  recentOutputs(hours = 24) {
    const seen = new Set(), out = [];
    for (const r of this.store.data.runs) {
      if (r.status !== 'done' || seen.has(r.skill) || now() - r.finishedAt > hours * 3600e3) continue;
      seen.add(r.skill);
      out.push(r);
    }
    return out;
  }

  setSchedule(sid, time) {
    if (!this.get(sid)) throw Object.assign(new Error('No such skill'), { status: 404 });
    if (time && !HHMM.test(time)) throw Object.assign(new Error('Schedule must be HH:MM (24-hour), or empty to turn it off'), { status: 400 });
    this.store.data.schedules[sid] = time || '';
    // Scheduling a time that has already passed today waits for tomorrow.
    if (time && hhmm() >= time) this.store.data.lastScheduled[sid] = day();
    this.store.save();
    this.emit();
  }

  /** Start a skill in the background. Returns the run record at once. */
  run(sid, { input = '', trigger = 'manual' } = {}) {
    const skill = this.get(sid);
    if (!skill) throw Object.assign(new Error('No such skill'), { status: 404 });
    const r = { id: id(6), skill: sid, name: skill.name, input: String(input).slice(0, 4000), trigger, status: 'queued',
      startedAt: now(), finishedAt: 0, output: '', file: '', error: '', steps: 0 };
    this.store.data.runs.unshift(r);
    this.store.data.runs.length = Math.min(this.store.data.runs.length, MAX_RUNS);
    this.store.save();
    this.queue.push(r.id);
    const snapshot = { ...r };
    this.emit();
    this.pump();
    return snapshot;
  }

  cancel(rid) {
    const r = this.getRun(rid);
    if (!r) throw Object.assign(new Error('No such run'), { status: 404 });
    this.queue = this.queue.filter((x) => x !== rid);
    this.active.get(rid)?.abort();
    if (r.status === 'queued') { r.status = 'cancelled'; r.finishedAt = now(); this.store.save(); this.emit(); }
  }

  pump() {
    const limit = this.core.cfg.skills?.concurrency || 2;
    while (this.active.size < limit && this.queue.length) {
      const r = this.getRun(this.queue.shift());
      if (r && r.status === 'queued') this.execute(r);
    }
  }

  async execute(r) {
    const ac = new AbortController();
    this.active.set(r.id, ac);
    r.status = 'running';
    this.store.save();
    this.emit();
    const skill = this.get(r.skill);
    try {
      if (!skill) throw new Error('The skill was removed');
      const task = `SKILL RUN: "${skill.name}"\n\n${skill.body}` +
        (skill.files ? `\n\nThis skill's folder is vault/skills/${skill.id}/: read its references and scripts from there with read_file and list_files when the steps name them.` : '') +
        (r.trigger === 'schedule' ? `\n\n## This is your scheduled morning run\nDo the daily part of this job: find what is new since your last report ` +
          `(earlier reports are in vault/outputs/skills/${skill.id}/), move the work forward and prepare what you can. Nobody is watching, so ` +
          'do not send, post, publish, apply, submit, buy, sign or delete anything. List each step like that under "## Needs your OK", ' +
          'ready for me to approve. Start the deliverable with a 2-line summary.' : '') +
        (r.input ? `\n\n## Input\n${r.input}` : '') +
        `\n\nToday is ${new Date().toDateString()}. Work on your own; nobody is watching this run, so do not ask questions. ` +
        'End with the finished deliverable in Markdown: it is saved to the vault as the output of this run.';
      const res = await this.core.agentsRuntime.runAgent({
        agentId: skill.agent && this.core.agents.data.agents[skill.agent] ? skill.agent : 'nexus',
        model: skill.model || this.core.cfg.skills?.model || undefined,
        task, signal: ac.signal, source: `skill ${skill.id}`,
      });
      r.output = res.answer.replace(/```action[\s\S]*?```/g, '').trim();
      r.steps = res.steps;
      r.file = this.core.vault.saveOutput(`skills/${skill.id}`, `${skill.name} · ${new Date().toLocaleString()}`, r.output);
      r.status = 'done';
      this.core.devices.command({ type: 'notify', title: `${skill.name} ready`, body: truncate(r.output.replace(/[#*_`>]/g, ''), 140), skillRun: r.id });
    } catch (e) {
      r.status = ac.signal.aborted ? 'cancelled' : 'failed';
      r.error = e.message;
      if (r.status === 'failed') this.core.devices.command({ type: 'notify', title: `${skill?.name || r.skill} failed`, body: e.message });
    } finally {
      r.finishedAt = now();
      this.active.delete(r.id);
      this.store.save();
      this.emit();
      this.pump();
      this.core.briefing?.finished(r).catch((e) => console.error('[briefing]', e.message));
    }
  }

  /** Run each scheduled skill once a day at its time (server's local clock). */
  tickSchedule() {
    const today = day(), t = hhmm();
    for (const s of this.load()) {
      if (!s.schedule || t < s.schedule || this.store.data.lastScheduled[s.id] === today) continue;
      this.store.data.lastScheduled[s.id] = today;
      this.store.save();
      try { this.run(s.id, { trigger: 'schedule' }); } catch (e) { console.error(`skill ${s.id}:`, e.message); }
    }
  }

  /**
   * "Turn my day into skills": a model reads a brain dump of what you do and proposes skills.
   * Returns the created skills. Existing skills are never overwritten.
   */
  async generate(braindump, model) {
    if (!String(braindump || '').trim()) throw Object.assign(new Error('Describe your day first'), { status: 400 });
    const existing = this.load().map((s) => `- ${s.id}: ${s.description}`).join('\n') || '(none)';
    const system = 'You are the SKILL FORGE of GodEye. Turn the user\'s description of their work into reusable skills that an AI agent ' +
      'can run on its own. The agent has tools: http_get (web), read_file/write_file/list_files (paths starting with vault/ reach the ' +
      'user\'s Markdown second brain), vault_search, remember/recall, notify_device, and can call other models and agents. ' +
      'Make each skill a concrete, repeatable task with a clear deliverable, and do not duplicate existing skills. ' +
      'Reply with ONLY a JSON array, no prose: [{"id":"kebab-case","name":"Short name","description":"one line",' +
      '"schedule":"HH:MM or empty","input":"what the user types when starting it, or empty","instructions":"numbered steps in Markdown"}]. ' +
      'Propose 3 to 6 skills. Only set schedule for things that should happen every day at a fixed time.';
    const ref = model && model !== 'auto' ? model : this.core.router.pick(3);
    const reply = await this.core.providers.complete(ref, {
      system, messages: [{ role: 'user', content: `Existing skills:\n${existing}\n\nMy day:\n${braindump}` }],
    });
    const json = reply.match(/\[[\s\S]*\]/);
    let list;
    try { list = JSON.parse(json ? json[0] : reply); } catch { throw Object.assign(new Error('The model did not return a list of skills. Try again or pick another model.'), { status: 502 }); }
    const created = [];
    for (const s of Array.isArray(list) ? list.slice(0, 8) : []) {
      if (!s?.name || !s?.instructions) continue;
      let sid = slug(s.id || s.name), n = 2;
      while (fs.existsSync(path.join(this.dir, sid))) sid = `${slug(s.id || s.name)}-${n++}`;
      const schedule = HHMM.test(s.schedule || '') ? s.schedule : '';
      this.write(sid, { name: String(s.name).slice(0, 60), description: String(s.description || '').slice(0, 200), schedule, input: String(s.input || '').slice(0, 100), body: String(s.instructions) });
      if (schedule) this.store.data.lastScheduled[sid] = hhmm() >= schedule ? day() : '';
      created.push(sid);
    }
    this.store.save();
    this.emit();
    if (!created.length) throw Object.assign(new Error('No usable skills came back. Add more detail about what you do and try again.'), { status: 502 });
    return this.list().filter((s) => created.includes(s.id));
  }

  remove(sid) {
    if (!this.get(sid)) throw Object.assign(new Error('No such skill'), { status: 404 });
    fs.rmSync(path.join(this.dir, sid), { recursive: true, force: true });
    delete this.store.data.schedules[sid];
    this.store.save();
    this.emit();
  }

  emit() { this.core.bus.emit('skills', { skills: this.list(), runs: this.runs() }); }

  stop() { clearInterval(this.timer); for (const ac of this.active.values()) ac.abort(); }
}

/** Where an imported skill came from, or null for a skill of your own. */
function claudeSource(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, '.from-claude.json'), 'utf8')).source || ''; } catch { return null; }
}
/** .../<plugin>/skills/<skill> with the same name (a plugin of one skill), .claude/skills/<skill>, or a .zip you exported. */
function isOwnPlugin(src) {
  if (/\.(zip|skill):/i.test(src)) return true;
  const parts = src.split(/[\\/]/);
  if (parts.length >= 3 && parts.at(-2) === 'skills' && parts.at(-3) === '.claude') return true; // a .claude/skills folder of your own
  return parts.length >= 3 && parts.at(-2) === 'skills' && parts.at(-3).replace(/~g\d+$/, '') === parts.at(-1);
}

function hhmm(d = new Date()) { return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
