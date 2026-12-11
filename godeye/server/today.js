// TODAY.md: the day at a glance, kept as a plain note in the vault so it can be edited anywhere
// (the app, Obsidian, an agent or a skill). Lines like "- 09:30 Standup" are the schedule and
// "- [ ] Inbox triage" are tasks. The HUD shows the first open tasks as directives.
import fs from 'node:fs';

export const TODAY_FILE = 'TODAY.md';
export const TODAY_TEMPLATE = `# Today

Edit this note any time: in GodEye, in Obsidian, or ask an agent to plan your day into it.

## Schedule
- 09:00 Plan the day
- 13:00 Deep work block
- 17:30 Daily review

## Tasks
- [ ] Inbox triage
- [ ] Ship one thing
- [ ] Daily review
`;

const TASK = /^\s*[-*] \[( |x|X)\] (.+)$/;
const SLOT = /^\s*[-*] (\d{1,2}[:.]\d{2})\s*(?:[-–—]\s*)?(.+)$/;
const err = (msg, status) => Object.assign(new Error(msg), { status });

export class Today {
  constructor(core) { this.core = core; }

  file() { return this.core.vault.resolve(TODAY_FILE); }
  read() { try { return fs.readFileSync(this.file(), 'utf8'); } catch { return ''; } }

  get() {
    const lines = this.read().split('\n');
    const tasks = [], schedule = [];
    lines.forEach((l, line) => {
      let m;
      if ((m = l.match(TASK))) tasks.push({ line, text: m[2].trim(), done: m[1] !== ' ' });
      else if ((m = l.match(SLOT))) schedule.push({ time: m[1].replace('.', ':').padStart(5, '0'), text: m[2].trim() });
    });
    schedule.sort((a, b) => a.time.localeCompare(b.time));
    return { file: TODAY_FILE, tasks, schedule, headlines: this.headlines() };
  }

  /** Bullet points from the newest morning brief (or another "brief" skill), for the dashboard. */
  headlines() {
    const runs = this.core.skills?.store.data.runs || [];
    const r = runs.find((x) => x.status === 'done' && x.skill === 'morning-brief') || runs.find((x) => x.status === 'done' && /brief/.test(x.skill));
    if (!r) return null;
    const items = String(r.output || '').split('\n').map((l) => l.match(/^\s*(?:[-*]|\d+\.)\s+(.+)/)?.[1]).filter(Boolean)
      .map((t) => t.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim()).filter((t) => t.length > 3).slice(0, 6);
    return { run: r.id, name: r.name, at: r.finishedAt, items };
  }

  write(lines) { fs.writeFileSync(this.file(), lines.join('\n')); this.core.bus.emit('today', this.get()); }

  toggle(line, text) {
    const lines = this.read().split('\n');
    const m = lines[line]?.match(TASK);
    if (!m || m[2].trim() !== text) throw err('That task changed. Refresh and try again.', 409);
    lines[line] = lines[line].replace(/\[( |x|X)\]/, m[1] === ' ' ? '[x]' : '[ ]');
    this.write(lines);
    return this.get();
  }

  add(text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) throw err('Write the task first.', 400);
    const lines = this.read() ? this.read().replace(/\n+$/, '').split('\n') : TODAY_TEMPLATE.trimEnd().split('\n');
    let at = lines.findIndex((l) => /^##\s+tasks/i.test(l));
    if (at < 0) { lines.push('', '## Tasks'); at = lines.length - 1; }
    let end = at + 1;
    while (end < lines.length && !/^#/.test(lines[end])) end++;
    while (end > at + 1 && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, `- [ ] ${text}`);
    this.write([...lines, '']);
    return this.get();
  }
}

/** Answers given and skill runs per day for the last 7 days (oldest first), for the HUD and dashboard. */
export function activity(core) {
  const days = Array(7).fill(0);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const t0 = start.getTime() - 6 * 86400000;
  const add = (t) => { if (t >= t0) days[Math.min(6, Math.floor((t - t0) / 86400000))]++; };
  for (const t of Object.values(core.threads.store.data.threads)) for (const m of t.messages) if (m.role === 'assistant') add(m.at || t.updatedAt);
  for (const r of core.skills.store.data.runs) if (r.status === 'done') add(r.finishedAt);
  return { days, total: days.reduce((a, b) => a + b, 0) };
}
