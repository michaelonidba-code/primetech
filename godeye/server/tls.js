// HTTPS on the home network, with no extra software: GodEye makes its own certificate for this computer's
// addresses and answers both http:// and https:// on the same port. Browsers only allow the microphone (live voice)
// on https:// pages, so a phone opening https://<computer's IP>:7777 can talk to GodEye. The certificate is
// self-made, so the browser warns once ("Advanced → Proceed"). For push notifications and installing as an app,
// use a trusted address (Tailscale Serve, see README).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

// ---------- a little DER (ASN.1) writer, enough for one X.509 certificate ----------
function len(n) {
  if (n < 0x80) return Buffer.from([n]);
  const b = [];
  for (; n > 0; n >>= 8) b.unshift(n & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(body.length), body]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
function oid(s) {
  const [a, b, ...rest] = s.split('.').map(Number);
  const out = [40 * a + b];
  for (const n of rest) {
    const bytes = [n & 0x7f];
    for (let v = n >>> 7; v > 0; v >>>= 7) bytes.unshift(0x80 | (v & 0x7f));
    out.push(...bytes);
  }
  return tlv(0x06, Buffer.from(out));
}
function int(buf) { return tlv(0x02, buf[0] & 0x80 ? Buffer.concat([Buffer.from([0]), buf]) : buf); }
function utcTime(d) {
  const p = (n) => String(n).padStart(2, '0');
  return tlv(0x17, Buffer.from(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`));
}
const cn = (name) => seq(set(seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(name)))));

/** A self-signed ECDSA P-256 certificate for these host names and IPv4 addresses. Returns PEM strings. */
export function makeCertificate({ names = ['localhost'], ips = ['127.0.0.1'], days = 825 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algo = seq(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const now = new Date(Date.now() - 60e3);
  const san = seq(
    ...names.map((n) => tlv(0x82, Buffer.from(n))),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))),
  );
  const extensions = tlv(0xa3, seq(
    seq(oid('2.5.29.17'), tlv(0x04, san)), // subjectAltName
    seq(oid('2.5.29.19'), tlv(0x04, seq())), // basicConstraints: not a CA
    seq(oid('2.5.29.37'), tlv(0x04, seq(oid('1.3.6.1.5.5.7.3.1')))), // extKeyUsage: serverAuth
  ));
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))), // v3
    int(crypto.randomBytes(16)),
    algo,
    cn('GodEye'),
    seq(utcTime(now), utcTime(new Date(now.getTime() + days * 86400e3))),
    cn('GodEye'),
    publicKey.export({ type: 'spki', format: 'der' }),
    extensions,
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const der = seq(tbs, algo, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])));
  const pem = (label, buf) => `-----BEGIN ${label}-----\n${buf.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
  return { cert: pem('CERTIFICATE', der), key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** This computer's IPv4 addresses on its networks. */
export function lanIps() {
  let ifaces = {};
  try { ifaces = os.networkInterfaces(); } catch { /* Android/Termux may refuse this */ }
  return Object.values(ifaces).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

/** The certificate in data/tls, made again when this computer's addresses change. */
export function loadCertificate(dataDir) {
  const dir = path.join(dataDir, 'tls');
  const names = [...new Set(['localhost', os.hostname().toLowerCase(), `${os.hostname().toLowerCase()}.local`])].filter((n) => /^[a-z0-9.-]+$/.test(n));
  const ips = ['127.0.0.1', ...lanIps()];
  const want = JSON.stringify({ names, ips: [...ips].sort() });
  const files = { cert: path.join(dir, 'cert.pem'), key: path.join(dir, 'key.pem'), for: path.join(dir, 'for.json') };
  try {
    if (fs.readFileSync(files.for, 'utf8') === want) {
      const cert = fs.readFileSync(files.cert, 'utf8');
      if (new Date(new crypto.X509Certificate(cert).validTo) - Date.now() > 30 * 86400e3) return { cert, key: fs.readFileSync(files.key, 'utf8') };
    }
  } catch { /* none yet */ }
  const c = makeCertificate({ names, ips });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(files.key, c.key, { mode: 0o600 });
  fs.writeFileSync(files.cert, c.cert);
  fs.writeFileSync(files.for, want);
  return c;
}

/**
 * One listening socket for both: a TLS handshake (first byte 0x16) goes to the HTTPS server, anything else to HTTP.
 * Returns a net.Server; listen on it instead of the HTTP server.
 */
export function dualServer(httpServer, httpsServer) {
  const mux = net.createServer((sock) => {
    sock.once('data', (buf) => {
      sock.pause();
      sock.unshift(buf);
      (buf[0] === 0x16 && httpsServer ? httpsServer : httpServer).emit('connection', sock);
      process.nextTick(() => sock.resume());
    });
    sock.on('error', () => {});
  });
  mux.closeAllConnections = () => { httpServer.closeAllConnections?.(); httpsServer?.closeAllConnections?.(); };
  return mux;
}
