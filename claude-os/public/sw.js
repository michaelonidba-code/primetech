// Caches the app shell so Claude OS opens instantly and installs as an app. API calls always go to the network.
const CACHE = 'claude-os-v5';
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/icon.svg', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-192.png', '/icons/maskable-512.png', '/icons/badge-96.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.origin !== location.origin) return;
  // Network first, so updates show up immediately; cache is the offline fallback.
  e.respondWith(fetch(e.request).then((r) => {
    const copy = r.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))));
});
// Web Push from the Claude OS server (mission results, approvals, pings), shown even when the app is closed.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  // Android: `badge` is the small status-bar icon and must be a monochrome PNG; `icon` is the large one.
  const opts = { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: d.approvalId || d.title || 'nexus',
    data: d, renotify: true, vibrate: d.approvalId ? [200, 100, 200, 100, 200] : [120, 60, 120], timestamp: Date.now() };
  if (d.approvalId) {
    opts.requireInteraction = true;
    opts.actions = [{ action: 'approve', title: 'Approve' }, { action: 'deny', title: 'Deny' }];
  }
  e.waitUntil(self.registration.showNotification(d.title || 'Claude OS', opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  if (d.approvalId && (e.action === 'approve' || e.action === 'deny')) {
    // Decide straight from the notification (Android, desktop). iOS shows no buttons, so a tap opens the app.
    e.waitUntil(fetch(`/api/approvals/${encodeURIComponent(d.approvalId)}`, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-nexus': '1' },
      body: JSON.stringify({ approve: e.action === 'approve' }),
    }).catch(() => self.clients.openWindow('/')));
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow(d.url || '/'))));
});
