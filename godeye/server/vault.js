// The vault: GodEye's second brain. A plain folder of Markdown files, laid out so it also opens
// as an Obsidian vault. raw/ holds what comes in (every conversation is saved here), wiki/ holds what
// agents distil from it, outputs/ holds what skills produce, and skills/ holds the skills themselves.
// Each folder has an index.md, and AGENTS.md at the root tells any agent how the vault works.
import fs from 'node:fs';
import path from 'node:path';
import { truncate } from './util.js';
import { TODAY_FILE, TODAY_TEMPLATE } from './today.js';

const DIRS = ['raw', 'raw/conversations', 'wiki', 'outputs', 'outputs/skills', 'skills'];

const AGENTS_MD = `# AGENTS.md: how this vault works

This folder is the second brain of GodEye. Read this file first, then the index.md of any folder you work in.

## Layout
- \`raw/\`: source material, kept as it arrived. \`raw/conversations/\` has every GodEye conversation, one file each.
  Drop notes, transcripts, articles and exports here too.
- \`wiki/\`: distilled knowledge. One topic per file, written by agents from \`raw/\`, linked with [[wikilinks]].
- \`outputs/\`: deliverables. \`outputs/skills/<skill>/\` keeps every run of each skill, newest file last.
- \`skills/\`: one folder per skill, each with a SKILL.md (frontmatter \`name\`, \`description\`, optional \`schedule\` HH:MM).

## Rules for agents
- Never delete or rewrite files in \`raw/\`; add new ones instead.
- When you add or change a file, add a one-line entry for it to that folder's index.md.
- Prefer updating an existing wiki page over creating a near-duplicate.
- Cite the raw file a fact came from, e.g. (source: raw/conversations/2026-01-05-plan-ab12.md).

## About me
(Write a few lines here about yourself, your work and your goals. Every agent reads it.)
`;

const INDEX = {
  '': '# Vault index\n\n- [[AGENTS]]: how this vault works\n- raw/: source material and conversations\n- wiki/: distilled knowledge\n- outputs/: deliverables and skill runs\n- skills/: the skill library\n',
  raw: '# raw/\n\nSource material, unedited. Conversations are saved in conversations/ automatically.\n',
  wiki: '# wiki/\n\nDistilled knowledge, one topic per page. Run the "Compile wiki" skill to grow it from raw/.\n',
  outputs: '# outputs/\n\nDeliverables. Skill runs are saved in outputs/skills/<skill>/.\n',
};

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'untitled';
const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export class Vault {
  constructor(cfg) {
    this.cfg = cfg;
    this.dir = cfg.vault.path;
    this.init();
  }

  /** Create the layout without touching anything that already exists (an Obsidian vault keeps its files). */
  init() {
    for (const d of DIRS) fs.mkdirSync(path.join(this.dir, d), { recursive: true });
    const put = (rel, text) => { const f = path.join(this.dir, rel); if (!fs.existsSync(f)) fs.writeFileSync(f, text); };
    put('AGENTS.md', AGENTS_MD);
    put(TODAY_FILE, TODAY_TEMPLATE);
    for (const [d, text] of Object.entries(INDEX)) put(path.join(d, 'index.md'), text);
  }

  /** Resolve a vault-relative path, refusing anything outside the vault. */
  resolve(rel = '.') {
    const full = path.resolve(this.dir, String(rel).replace(/^\/+/, ''));
    if (full !== this.dir && !full.startsWith(this.dir + path.sep)) throw Object.assign(new Error('Path is outside the vault'), { status: 400 });
    return full;
  }

  /** Save a conversation as Markdown in raw/conversations (one file per conversation, rewritten as it grows). */
  exportThread(t) {
    if (!this.cfg.vault.saveConversations || !t?.messages?.length) return;
    t.vaultFile ||= `raw/conversations/${day(t.createdAt)}-${slug(t.title)}-${t.id}.md`;
    const body = t.messages.map((m) => `### ${m.role === 'user' ? `You${m.from ? ` (${m.from})` : ''}` : `GodEye${m.meta ? ` (${m.meta})` : ''}`}` +
      ` · ${new Date(m.at || Date.now()).toLocaleString()}\n\n${m.content}\n`).join('\n');
    const text = `---\ntitle: ${JSON.stringify(t.title)}\nconversation: ${t.id}\ncreated: ${new Date(t.createdAt).toISOString()}\n` +
      `updated: ${new Date(t.updatedAt || Date.now()).toISOString()}\ntags: [conversation]\n---\n\n# ${t.title}\n\n${body}`;
    try { fs.writeFileSync(this.resolve(t.vaultFile), text); } catch (e) { console.error('vault: could not save conversation:', e.message); }
  }

  /** Save a deliverable under outputs/. Returns the vault-relative path. */
  saveOutput(sub, title, content) {
    const d = new Date();
    const stamp = `${day(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    const rel = `outputs/${sub}/${stamp}.md`;
    const full = this.resolve(rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, `---\ntitle: ${JSON.stringify(title)}\ncreated: ${d.toISOString()}\n---\n\n${content}\n`);
    return rel;
  }

  /** What every agent is told about the vault: AGENTS.md and the root index, kept short. */
  context() {
    const read = (rel, max) => { try { return truncate(fs.readFileSync(this.resolve(rel), 'utf8'), max); } catch { return ''; } };
    return `\n\n## Second brain (vault)\nYour long-term memory is a Markdown vault. File tools reach it with paths that start with "vault/" ` +
      `(for example vault/wiki/index.md). Read the relevant index.md before searching; save lasting knowledge to vault/wiki/. ` +
      `vault/TODAY.md is the user's day: schedule lines "- HH:MM what" and tasks "- [ ] task" (the HUD shows them); ` +
      `update it when asked to plan the day or add a task.\n\n` +
      `### vault/AGENTS.md\n${read('AGENTS.md', 4000)}\n\n### vault/index.md\n${read('index.md', 3000)}`;
  }

  /** Counts and the newest outputs, for the dashboard. */
  stats() {
    const count = (rel) => { let n = 0; for (const f of this.walk(rel)) if (f.endsWith('.md') && !f.endsWith('index.md')) n++; return n; };
    const recent = [...this.walk('outputs')].filter((f) => f.endsWith('.md') && !f.endsWith('index.md'))
      .map((f) => ({ path: f, mtime: fs.statSync(this.resolve(f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime).slice(0, 8);
    return { path: this.dir, raw: count('raw'), conversations: count('raw/conversations'), wiki: count('wiki'), outputs: count('outputs'), recent };
  }

  *walk(rel, depth = 0) {
    if (depth > 6) return;
    let entries = [];
    try { entries = fs.readdirSync(this.resolve(rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue; // .obsidian, .git
      const child = rel === '.' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) yield* this.walk(child, depth + 1); else yield child;
    }
  }

  /** Plain word search over the vault's Markdown. All words must appear in a file; returns up to 3 lines per file. */
  search(query, limit = 20) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    for (const rel of this.walk('.')) {
      if (!/\.(md|txt)$/i.test(rel)) continue;
      let text;
      try { text = fs.readFileSync(this.resolve(rel), 'utf8'); } catch { continue; }
      const low = text.toLowerCase();
      if (!words.every((w) => low.includes(w))) continue;
      const lines = text.split('\n').filter((l) => words.some((w) => l.toLowerCase().includes(w))).slice(0, 3).map((l) => truncate(l.trim(), 200));
      hits.push({ path: rel, lines, mtime: fs.statSync(this.resolve(rel)).mtimeMs });
    }
    return hits.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
  }

  list(rel = '.') {
    const full = this.resolve(rel);
    return fs.readdirSync(full, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'))
      .map((e) => ({ name: e.name, path: rel === '.' ? e.name : `${rel}/${e.name}`, dir: e.isDirectory() }))
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  }

  read(rel) {
    const full = this.resolve(rel);
    if (!/\.(md|txt|json|csv|ya?ml)$/i.test(full)) throw Object.assign(new Error('Only text files can be opened here'), { status: 400 });
    return truncate(fs.readFileSync(full, 'utf8'), 200000);
  }
}

export { slug, day };
