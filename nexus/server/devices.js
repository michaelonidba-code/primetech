// Devices, pairing, live event streams (SSE) and human approvals.
// Every browser that signs in (laptop, phone, tablet) becomes a device with its own revocable token.
import { id, now, sha256 } from './util.js';

const PAIR_TTL = 10 * 60 * 1000;

export class Devices {
  constructor(core, store) {
    this.core = core;
    this.store = store;
    this.streams = new Map(); // deviceId -> Set<res>
    this.pairCodes = new Map(); // code -> expiry
  }

  register({ name, ua = '' }) {
    const token = id(24);
    const d = {
      id: id(5), name: String(name || guessName(ua)).slice(0, 40), kind: guessKind(ua),
      tokenHash: sha256(token), createdAt: now(), lastSeen: now(), info: {},
    };
    this.store.data.devices[d.id] = d;
    this.store.save();
    this.changed();
    return { device: d, token };
  }

  byToken(token) {
    if (!token) return null;
    const h = sha256(token);
    return Object.values(this.store.data.devices).find((d) => d.tokenHash === h) || null;
  }

  revoke(did) {
    delete this.store.data.devices[did];
    for (const res of this.streams.get(did) || []) res.end();
    this.streams.delete(did);
    this.store.save();
    this.changed();
  }

  newPairCode() {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    this.pairCodes.set(code, now() + PAIR_TTL);
    return { code, expiresAt: now() + PAIR_TTL };
  }

  usePairCode(code) {
    const exp = this.pairCodes.get(String(code));
    this.pairCodes.delete(String(code));
    return !!exp && exp > now();
  }

  heartbeat(d, info) {
    d.lastSeen = now();
    d.info = { ...d.info, ...pick(info, ['battery', 'charging', 'platform', 'screen', 'online', 'wakeLock', 'visible']) };
    this.store.save();
    this.changed();
  }

  list() {
    return Object.values(this.store.data.devices).map(({ tokenHash, ...d }) => ({ ...d, online: (this.streams.get(d.id)?.size || 0) > 0 }));
  }

  changed() { this.core.bus.emit('devices', this.list()); }

  /** Open a server-sent event stream for a device. */
  attach(d, req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    if (!this.streams.has(d.id)) this.streams.set(d.id, new Set());
    this.streams.get(d.id).add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ping);
      this.streams.get(d.id)?.delete(res);
      d.lastSeen = now();
      this.changed();
    });
    this.changed();
  }

  send(res, event, data) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }

  broadcast(event, data) {
    for (const set of this.streams.values()) for (const res of set) this.send(res, event, data);
  }

  /** Send a command (notify, speak, open, vibrate) to one device by id or name, or to all. Returns count. */
  command(cmd, target) {
    let n = 0;
    for (const d of Object.values(this.store.data.devices)) {
      if (target && d.id !== target && d.name.toLowerCase() !== String(target).toLowerCase()) continue;
      for (const res of this.streams.get(d.id) || []) { this.send(res, 'command', cmd); n++; }
    }
    return n;
  }
}

/** Human-in-the-loop approvals. Any connected device can approve or deny. */
export class Approvals {
  constructor(core) { this.core = core; this.pending = new Map(); }

  request({ tool, detail, source }) {
    const a = { id: id(5), tool, detail, source, at: now() };
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.resolve(a.id, false, 'timeout'), 10 * 60 * 1000);
      this.pending.set(a.id, { ...a, resolve, timer });
      this.core.bus.emit('approval', { ...a, state: 'pending' });
      this.core.devices.command({ type: 'notify', title: `Approval needed: ${tool}`, body: String(detail).slice(0, 140) });
    });
  }

  resolve(aid, approved, by = 'operator') {
    const p = this.pending.get(aid);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(aid);
    p.resolve(!!approved);
    this.core.bus.emit('approval', { id: aid, state: approved ? 'approved' : 'denied', by });
    return true;
  }

  list() { return [...this.pending.values()].map(({ resolve, timer, ...a }) => a); }
}

function pick(o = {}, keys) { return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]])); }

function guessKind(ua) {
  if (/iPhone|Android.+Mobile/i.test(ua)) return 'phone';
  if (/iPad|Android|Tablet/i.test(ua)) return 'tablet';
  if (/curl|node|python|bot/i.test(ua)) return 'cli';
  return 'computer';
}

function guessName(ua) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}
