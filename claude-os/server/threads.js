// Conversations kept on the server, so any device can see and continue them.
import { id, now, truncate } from './util.js';

const MAX_THREADS = 300;
const MAX_MESSAGES = 400;

export class Threads {
  constructor(core, store) { this.core = core; this.store = store; }

  list() {
    return Object.values(this.store.data.threads)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ messages, ...t }) => ({ ...t, count: messages.length }));
  }

  get(tid) { return this.store.data.threads[tid] || null; }

  /** Add the user's message to a thread (creating it if needed) and return the thread. */
  begin(tid, text, deviceName) {
    let t = tid && this.store.data.threads[tid];
    if (!t) {
      t = { id: id(6), title: truncate(text.replace(/\s+/g, ' ').trim(), 60).split('\n')[0] || 'Conversation', createdAt: now(), updatedAt: now(), messages: [] };
      this.store.data.threads[t.id] = t;
      this.prune();
      this.core.bus.emit('threads', this.list());
    }
    t.messages.push({ role: 'user', content: text, from: deviceName, at: now() });
    this.touch(t);
    return t;
  }

  finish(t, answer, meta) {
    t.messages.push({ role: 'assistant', content: answer, meta, at: now() });
    if (t.messages.length > MAX_MESSAGES) t.messages.splice(0, t.messages.length - MAX_MESSAGES);
    this.touch(t);
    this.core.vault?.exportThread(t); // the second brain keeps every conversation
  }

  /** Record a spoken exchange (live voice) as a user + assistant pair. */
  addExchange(tid, user, assistant, deviceName, meta) {
    const t = this.begin(tid, user, deviceName);
    this.finish(t, assistant, meta);
    return t;
  }

  /** Drop the trailing user message after a failed request, so the user can retry. */
  fail(t) {
    if (t.messages.at(-1)?.role === 'user') t.messages.pop();
    if (!t.messages.length) { delete this.store.data.threads[t.id]; this.store.save(); this.core.bus.emit('threads', this.list()); return; }
    this.touch(t);
  }

  remove(tid) {
    delete this.store.data.threads[tid];
    this.store.save();
    this.core.bus.emit('threads', this.list());
  }

  touch(t) {
    t.updatedAt = now();
    this.store.save();
    this.core.bus.emit('thread', { id: t.id, title: t.title, updatedAt: t.updatedAt, count: t.messages.length });
  }

  prune() {
    const all = Object.values(this.store.data.threads).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const t of all.slice(MAX_THREADS)) delete this.store.data.threads[t.id];
  }
}
