// Claude skills: bring the skills you use in Claude (Claude Code, the Claude app and your plugins) into GodEye.
// GodEye looks in the Claude folders on this computer, copies each skill folder (SKILL.md plus its references and
// scripts) into the vault at skills/<id>/, and keeps the copies up to date. A skill you exported from claude.ai
// as a .zip or .skill file can be added the same way. Skills you wrote in GodEye are never overwritten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseSkill } from './skills.js';

const MARK = '.from-claude.json';
const SKIP = new Set(['.trash', 'node_modules', '.git', '.in_use', '__pycache__', 'Cache', 'Code Cache', 'GPUCache', 'DawnCache',
  'IndexedDB', 'Local Storage', 'Session Storage', 'blob_storage', 'Crashpad', 'logs', 'vm_bundles', 'claude-code-vm', 'Service Worker']);
const MAX_FILES = 200, MAX_BYTES = 20 * 2 ** 20;

const idOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

/** The folders Claude keeps skills in, plus any listed in config skills.claudeDirs (skills.claudeRoots replaces them all). */
export function claudeRoots(cfg = {}, home = os.homedir()) {
  if (Array.isArray(cfg.skills?.claudeRoots)) return cfg.skills.claudeRoots;
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  // The Claude desktop app keeps its own copy of your skills and plugins.
  const app = process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Claude') : path.join(home, '.config', 'Claude');
  // Skills kept in this repository (.claude/skills next to the godeye folder) come along with every GodEye update.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repo = path.resolve(here, '..', '..', '.claude', 'skills');
  // A private skills repository cloned next to GodEye (GodEye/claude-skills) is found too.
  const own = path.resolve(here, '..', '..', '..', 'claude-skills', '.claude', 'skills');
  return [path.join(base, 'skills'), path.join(base, 'plugins'), app, repo, own, ...(cfg.skills?.claudeDirs || [])];
}

/** Every folder under `roots` that holds a SKILL.md, depth-limited, skipping trash and caches. */
export function findSkillDirs(roots, maxDepth = 8) {
  const found = [];
  let visited = 0;
  const walk = (dir, depth) => {
    if (++visited > 20000) return; // a safety limit for very large folders
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.isFile() && e.name === 'SKILL.md')) { found.push(dir); return; }
    if (depth >= maxDepth) return;
    for (const e of entries) if (e.isDirectory() && !SKIP.has(e.name)) walk(path.join(dir, e.name), depth + 1);
  };
  for (const r of roots) walk(r, 0);
  return found;
}

/** Files of a skill folder as [{ rel, data }], limited in count and size. */
function readFolder(dir) {
  const out = []; let total = 0;
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name) || e.name === MARK || e.isSymbolicLink()) continue;
      const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile() && out.length < MAX_FILES) {
        const data = fs.readFileSync(p);
        if ((total += data.length) > MAX_BYTES) return;
        out.push({ rel: r, data });
      }
    }
  };
  walk(dir, '');
  return out;
}

/** Read a .zip / .skill archive into [{ rel, data }]. Plain Node: stored and deflated entries. */
export function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Object.assign(new Error('Not a zip file'), { status: 400 });
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = []; let total = 0;
  for (let n = 0; n < count && out.length < MAX_FILES * 5; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8').replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/') || name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..') || name.startsWith('__MACOSX/')) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.slice(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) continue;
    if ((total += data.length) > MAX_BYTES * 5) throw Object.assign(new Error('Archive too large'), { status: 413 });
    out.push({ rel: name.replace(/^\.\//, ''), data });
  }
  return out;
}

export class ClaudeSkills {
  constructor(core) {
    this.core = core;
    this.dir = core.skills.dir;
    this.last = { at: 0, imported: [], updated: [], skipped: [], found: 0 };
    core.settings.data.claudeSkillsSync ??= true;
    this.timer = setInterval(() => { if (this.on) this.sync().catch((e) => console.error('[claude skills]', e.message)); }, 10 * 60e3);
    this.timer.unref?.();
  }

  get on() { return this.core.settings.data.claudeSkillsSync !== false; }
  status() { return { sync: this.on, roots: claudeRoots(this.core.cfg), last: this.last }; }

  setSync(on) {
    this.core.settings.data.claudeSkillsSync = !!on;
    this.core.settings.save();
    if (on) this.sync().catch(() => {});
    return this.status();
  }

  /**
   * Install one skill from its files. Same id from Claude again: updated, unless you edited it in GodEye.
   * A skill of your own with that id is left alone.
   */
  idFor(files, source) {
    const md = files.find((f) => f.rel === 'SKILL.md');
    return md ? idOf(parseSkill(md.data.toString('utf8')).meta.name) || idOf(path.basename(source)) : '';
  }

  install(files, source) {
    const md = files.find((f) => f.rel === 'SKILL.md');
    const sid = this.idFor(files, source);
    if (!md || !sid) return { result: 'skipped', reason: 'no SKILL.md or name' };
    const dest = path.join(this.dir, sid), mark = path.join(dest, MARK);
    const digest = hash(Buffer.concat(files.map((f) => Buffer.concat([Buffer.from(f.rel), f.data]))));
    let prev = null;
    if (fs.existsSync(dest)) {
      try { prev = JSON.parse(fs.readFileSync(mark, 'utf8')); } catch { return { id: sid, result: 'skipped', reason: 'a skill of yours has this name' }; }
      if (prev.digest === digest) return { id: sid, result: 'same' };
      const local = fs.existsSync(path.join(dest, 'SKILL.md')) ? hash(fs.readFileSync(path.join(dest, 'SKILL.md'))) : '';
      if (prev.skill && local !== prev.skill) return { id: sid, result: 'skipped', reason: 'edited in GodEye' };
      fs.rmSync(dest, { recursive: true, force: true });
    }
    for (const f of files) {
      const p = path.join(dest, ...f.rel.split('/'));
      if (!p.startsWith(dest + path.sep)) continue;
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, f.data);
    }
    fs.writeFileSync(mark, JSON.stringify({ source, digest, skill: hash(md.data), at: Date.now() }, null, 2));
    return { id: sid, result: prev ? 'updated' : 'imported' };
  }

  /** Copy every skill found in the Claude folders on this computer. */
  async sync() {
    const dirs = findSkillDirs(claudeRoots(this.core.cfg));
    const r = this.apply(dirs.map((d) => [readFolder(d), d]));
    this.last = { ...r, at: Date.now(), found: dirs.length };
    return this.last;
  }

  /** Add skills from an exported .zip / .skill (base64). Each folder with a SKILL.md becomes a skill. */
  importArchive(b64, name = 'upload.zip') {
    const files = unzip(Buffer.from(String(b64 || ''), 'base64'));
    const roots = [...new Set(files.filter((f) => /(^|\/)SKILL\.md$/.test(f.rel)).map((f) => f.rel.replace(/\/?SKILL\.md$/, '')))];
    if (!roots.length) throw Object.assign(new Error('No SKILL.md in that file'), { status: 400 });
    const groups = roots.map((root) => {
      const pre = root ? `${root}/` : '';
      const inner = files.filter((f) => f.rel.startsWith(pre) && !roots.some((o) => o !== root && o.startsWith(pre) && f.rel.startsWith(`${o}/`)));
      return [inner.map((f) => ({ rel: f.rel.slice(pre.length), data: f.data })), `${name}:${root || '/'}`];
    });
    return this.apply(groups);
  }

  apply(groups) {
    const out = { imported: [], updated: [], skipped: [] }, seen = new Set();
    for (const [files, source] of groups) {
      const sid = this.idFor(files, source);
      if (sid && seen.has(sid)) continue; // the same skill synced twice (plugin copies)
      if (sid) seen.add(sid);
      let r;
      try { r = this.install(files, source); } catch (e) { r = { id: sid, result: 'skipped', reason: e.message }; }
      if (r.result === 'imported') out.imported.push(r.id);
      else if (r.result === 'updated') out.updated.push(r.id);
      else if (r.result === 'skipped') out.skipped.push(`${r.id || path.basename(source)}: ${r.reason}`);
    }
    if (out.imported.length || out.updated.length) this.core.skills.emit();
    return out;
  }

  stop() { clearInterval(this.timer); }
}

/** Skill ids that came from Claude, for the app's badge. */
export function fromClaude(dir, sid) { return fs.existsSync(path.join(dir, sid, MARK)); }
