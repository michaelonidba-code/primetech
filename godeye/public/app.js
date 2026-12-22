// GodEye web client: one file, no build step. Runs on laptop, phone and tablet.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  state: null, models: {}, mode: localStorage.mode || 'direct', history: [], threadId: localStorage.thread || '',
  council: JSON.parse(localStorage.council || '[]'), busy: null, energy: 0.15, expanded: new Set(),
  speak: localStorage.speak === '1', wake: localStorage.wake === '1', wakeLock: null,
  vitals: { cpu: [], mem: [] }, errorAt: 0, mood: 'idle',
};

async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: { 'x-nexus': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || r.statusText), { status: r.status });
  return data;
}

function toast(title, body = '') {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<b>${esc(title)}</b>${esc(body)}`;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

// ================= boot & login =================
async function boot() {
  try {
    S.state = await api('/api/state');
  } catch (e) {
    if (e.status === 401) return showLogin();
    $('#login-error').textContent = e.message;
    return showLogin();
  }
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  await loadThread(S.threadId);
  renderAll();
  connectEvents();
  discoverModels();
  heartbeat();
  setInterval(heartbeat, 30000);
  if (S.wake) startWakeWord();
  if (localStorage.screen === '1') setScreenLock(true);
  runLaunchAction();
}

function showLogin() {
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get('pair')) setLoginMode('pair', params.get('pair'));
  if (!loginSphere) loginSphere = new Sphere($('#login-core'), true);
}

let loginMode = 'key', loginSphere = null;
function setLoginMode(mode, value = '') {
  loginMode = mode;
  $$('[data-login]').forEach((b) => b.classList.toggle('active', b.dataset.login === mode));
  $('#login-label').textContent = mode === 'key' ? 'Access key (printed when the server starts)' : '6-digit pairing code (from Devices → Pair new)';
  $('#login-secret').value = value;
  $('#login-secret').inputMode = mode === 'pair' ? 'numeric' : 'text';
}
$$('[data-login]').forEach((b) => b.onclick = () => setLoginMode(b.dataset.login));
$('#login-form').onsubmit = async (e) => {
  e.preventDefault();
  $('#login-error').textContent = '';
  const secret = $('#login-secret').value.trim();
  const name = $('#login-name').value.trim();
  try {
    await api(loginMode === 'key' ? '/api/login' : '/api/pair', { method: 'POST', body: loginMode === 'key' ? { token: secret, name } : { code: secret, name } });
    history.replaceState(null, '', '/');
    boot();
  } catch (err) { $('#login-error').textContent = err.message; }
};

// ================= live events =================
let es = null, hiddenAt = 0;
function connectEvents() {
  es?.close();
  es = new EventSource('/api/events');
  const pill = $('#pill-conn');
  es.onopen = () => { pill.textContent = 'LINKED'; pill.className = 'pill ok'; };
  es.onerror = () => { pill.textContent = 'RECONNECTING'; pill.className = 'pill warn'; };
  const on = (ev, fn) => es.addEventListener(ev, (m) => fn(JSON.parse(m.data)));
  on('telemetry', (t) => { S.state.telemetry = t; pushVitals(t); renderSystem(); renderPills(); });
  on('today', (t) => { Object.assign(S.state.today, t); renderToday(); });
  on('providers', (list) => { S.state.providers = list; renderProviders(); renderEngine(); renderPills(); });
  on('devices', (d) => { S.state.devices = d; renderDevices(); renderPills(); });
  on('missions', (m) => { S.state.missions = m; renderMissions(); renderPills(); });
  on('mission', (u) => {
    const m = S.state.missions.find((x) => x.id === u.id);
    if (!m) return refresh();
    Object.assign(m, { status: u.status, cycle: u.cycle, progress: u.progress, result: u.result });
    m.log.push(u.entry);
    renderMissions(); renderPills();
    pulse(0.5);
  });
  on('agents', (a) => { S.state.agents = a; renderAgents(); renderSelects(); });
  on('keepawake', (k) => { S.state.keepAwake = k; renderSystem(); renderPills(); });
  on('approval', handleApproval);
  on('control', (c) => { S.state.control = c; renderControl(); renderPills(); });
  on('briefing', (b) => { S.state.briefing = b; renderBriefing(); });
  on('threads', (list) => {
    S.state.threads = list;
    if (S.threadId && !list.some((t) => t.id === S.threadId) && !S.busy) { setThread(''); renderHistory(); }
    renderThreads();
  });
  on('thread', (t) => {
    const i = S.state.threads.findIndex((x) => x.id === t.id);
    i >= 0 ? Object.assign(S.state.threads[i], t) : S.state.threads.unshift(t);
    S.state.threads.sort((a, b) => b.updatedAt - a.updatedAt);
    renderThreads(); refreshToday();
    // Another device added to the conversation on screen: show it live.
    if (t.id === S.threadId && !S.busy && t.count !== S.history.length) loadThread(t.id).then(renderHistory);
  });
  on('command', runCommand);
  on('skills', ({ skills, runs }) => {
    const before = new Map(S.state.skillRuns.map((r) => [r.id, r.status]));
    S.state.skills = skills; S.state.skillRuns = runs;
    renderSkills(); refreshToday();
    if (runs.some((r) => r.status === 'done' && before.get(r.id) && before.get(r.id) !== 'done')) refreshVault();
  });
  on('settings', (st) => { S.state.defaultModel = st.defaultModel; if (st.voice) S.state.voice = st.voice; if (st.claudePowers) S.state.claudePowers = st.claudePowers; renderEngine(); renderSelects(); renderVoice(); });
}

async function refresh() { S.state = await api('/api/state'); renderAll(); }

// ================= rendering =================
function renderAll() {
  renderPills(); renderProviders(); renderAgents(); renderSelects(); renderMissions(); renderDevices(); renderSystem();
  renderMode(); renderHistory(); renderThreads(); renderSkills(); renderVault(); renderEngine(); renderTerminal(); renderVoice();
  renderToday(); renderVitals();
  S.state.approvals.forEach((a) => handleApproval({ ...a, state: 'pending' }));
  $('#mem-count').textContent = S.state.memory;
}

function renderPills() {
  const st = S.state;
  const live = st.providers.filter((p) => !OFF.includes(p.status) && p.type !== 'mock').length;
  const set = (id, text, cls) => { const el = $(id); el.textContent = text; el.className = 'pill ' + (cls || ''); };
  set('#pill-links', `LINKS ${live}/${st.providers.length - 1}`, live ? 'ok' : 'warn');
  const online = st.devices.filter((d) => d.online).length;
  set('#pill-devices', `DEVICES ${online}/${st.devices.length}`, online > 1 ? 'ok' : '');
  const running = st.missions.filter((m) => m.status === 'running').length;
  set('#pill-missions', `MISSIONS ${running} ACTIVE`, running ? 'hot' : '');
  set('#pill-awake', `AWAKE ${st.keepAwake.active ? 'ON' : 'OFF'}`, st.keepAwake.active ? 'ok' : '');
  set('#pill-control', st.control?.full ? 'CONTROL · FULL' : 'CONTROL · ASK', st.control?.full ? 'warn' : '');
  set('#pill-vault', st.vault ? 'VAULT · CONNECTED' : 'VAULT —', st.vault ? 'ok' : '');
  set('#pill-term', `TERMINAL · ${st.terminal ? 'ON' : 'OFF'}`, st.terminal ? 'ok' : '');
  $('#dock-term-state').textContent = st.terminal ? 'on' : 'off';
  $('#stage-foot').textContent = ['V2', st.vault ? 'Connected vault' : 'No vault', st.terminal ? 'Shared terminal' : 'Terminal off', `${online} device${online === 1 ? '' : 's'} online`].join(' · ');
  renderActivity();
}

const LOCAL_KINDS = {
  ollama: { name: 'Ollama', download: 'https://ollama.com/download' },
  lmstudio: { name: 'LM Studio', download: 'https://lmstudio.ai/download' },
};
const OFF = ['no-key', 'not-installed', 'stopped'];
function renderProviders() {
  $('#providers').innerHTML = S.state.providers.map((p) => {
    const models = S.models[p.id] || p.models;
    const lk = p.local && LOCAL_KINDS[p.local.kind];
    const status = p.status === 'no-key' ? `needs ${p.keyEnv}` : p.status === 'not-installed' ? (lk ? 'not installed' : `install the "${p.command}" command`)
      : p.status === 'stopped' ? 'not running'
      : `${models.length} model${models.length === 1 ? '' : 's'}`;
    const localBtns = lk ? (p.status === 'not-installed' ? `<a class="btn small primary" href="${lk.download}" target="_blank" rel="noopener" title="Download ${lk.name} for the GodEye computer">Get it</a>`
      : p.status === 'stopped' ? `<button class="btn small primary" data-start="${esc(p.id)}" title="Start ${lk.name} on the GodEye computer">▶ Start</button>`
      : p.local.kind === 'ollama' ? `<button class="btn small ${models.length ? '' : 'primary'}" data-pull="${esc(p.id)}" title="Download a model">⤓ ${models.length ? 'Add model' : 'Get a model'}</button>` : '')
      + (p.status !== 'not-installed' ? `<label class="mini auto-start" title="Start ${lk.name} whenever GodEye starts"><input type="checkbox" data-autostart="${esc(p.id)}" ${p.local.autoStart ? 'checked' : ''}> auto</label>` : '') : '';
    return `<li class="item"><span class="dot ${p.status}"></span><div class="grow"><div class="t">${esc(p.id)}</div>
      <div class="s">${esc(p.type)} · ${esc(status)}</div></div>${localBtns}${p.type === 'cli' && ['claude', 'codex'].includes(p.command)
        ? `<button class="btn small ${p.status === 'not-installed' ? 'primary' : ''}" data-setup="${esc(p.id)}" title="${p.status === 'not-installed' ? 'Install it on the GodEye computer' : 'Update to the newest version'}">${p.status === 'not-installed' ? 'Install' : 'Update'}</button>` : ''}
      <span class="badge">${esc(p.status)}</span></li>`;
  }).join('');
}

function allModels() {
  const out = [];
  for (const p of S.state.providers) {
    for (const m of S.models[p.id] || p.models) out.push({ ref: `${p.id}:${m}`, provider: p.id, model: m, status: p.status });
  }
  return out;
}

function modelOptions(selected, { blank, auto } = {}) {
  const groups = {};
  for (const m of allModels()) (groups[m.provider] ||= []).push(m);
  let html = blank ? `<option value="">${esc(blank)}</option>` : '';
  if (auto) html += `<option value="auto" ${selected === 'auto' ? 'selected' : ''}>auto · router picks</option>`;
  for (const [pid, ms] of Object.entries(groups)) {
    const off = ms[0].status === 'no-key' ? ' (no key)' : ms[0].status === 'not-installed' ? ' (not installed)' : ms[0].status === 'stopped' ? ' (not running)' : '';
    html += `<optgroup label="${esc(pid + off)}">` + ms.map((m) =>
      `<option value="${esc(m.ref)}" ${m.ref === selected ? 'selected' : ''}>${esc(m.model)}</option>`).join('') + '</optgroup>';
  }
  return html;
}

function renderSelects() {
  const cur = localStorage.model || S.state.defaultModel;
  $('#model-select').innerHTML = modelOptions(cur, { auto: true });
  if (!$('#model-select').value) $('#model-select').value = allModels()[0]?.ref || '';
  const agentOpts = S.state.agents.map((a) => `<option value="${esc(a.id)}">${esc(a.icon)} ${esc(a.name)}</option>`).join('');
  $('#agent-select').innerHTML = agentOpts;
  $('#agent-select').value = localStorage.agent || 'nexus';
  $('#m-agent').innerHTML = agentOpts;
  $('#m-model').innerHTML = modelOptions('', { blank: 'Agent default model', auto: true });
  $('#a-model').innerHTML = modelOptions('', { blank: `Default (${S.state.defaultModel})` });
  $('#council-picker').innerHTML = allModels().filter((m) => !OFF.includes(m.status)).map((m) =>
    `<button type="button" class="chip ${S.council.includes(m.ref) ? 'on' : ''}" data-ref="${esc(m.ref)}">${esc(m.ref)}</button>`).join('')
    || '<span class="dim small">Connect at least two models to convene a council.</span>';
}

function renderAgents() {
  $('#agents').innerHTML = S.state.agents.map((a) => `<li class="item click" data-agent="${esc(a.id)}">
    <span class="agent-ico">${esc(a.icon)}</span><div class="grow"><div class="t">${esc(a.name)}</div>
    <div class="s">${esc(a.model || 'default model')} · ${a.tools.includes('*') ? 'all tools' : esc(a.tools.join(', '))}</div></div></li>`).join('');
}

const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function renderMissions() {
  const list = S.state.missions;
  $('#missions').innerHTML = list.length ? list.map((m) => {
    const open = S.expanded.has(m.id);
    const acts = [];
    if (['running', 'queued', 'scheduled'].includes(m.status)) acts.push(['pause', 'Pause']);
    if (m.status === 'paused') acts.push(['resume', 'Resume']);
    if (['done', 'failed'].includes(m.status)) acts.push(['resume', 'Run again']);
    acts.push(['delete', 'Delete']);
    return `<li class="item" data-mission="${m.id}">
      <div class="m-head click" data-toggle="${m.id}"><div class="grow"><div class="t">${esc(m.title)}</div>
        <div class="s">${esc(m.agent)} · cycle ${m.cycle}/${m.maxCycles}${m.repeatMinutes ? ` · every ${m.repeatMinutes}m` : ''}</div></div>
        <span class="badge status-${m.status}">${m.status}</span></div>
      <div class="progress"><i style="width:${m.status === 'done' ? 100 : m.progress}%"></i></div>
      ${open ? `<div class="m-log">${m.log.slice(-40).map((l) => `<div class="${l.type}">[${fmtTime(l.t)}] ${esc(l.type.toUpperCase())} ${esc(l.text)}</div>`).join('')}</div>
        ${m.result ? `<div class="msg"><div class="meta">Result</div><div class="body">${md(m.result)}</div></div>` : ''}
        <div class="m-actions">${acts.map(([a, l]) => `<button class="btn small ${a === 'delete' ? 'danger' : ''}" data-mact="${a}" data-id="${m.id}">${l}</button>`).join('')}</div>` : ''}
    </li>`;
  }).join('') : '<li class="dim small">No missions yet. Give GodEye a goal and it will work on it in cycles until a reviewer judges it done, even while you are away.</li>';
  $$('.m-log').forEach((el) => { el.scrollTop = el.scrollHeight; });
}

function renderDevices() {
  const me = S.state.me.id;
  $('#devices').innerHTML = S.state.devices.map((d) => {
    const icon = { phone: '▯', tablet: '▭', computer: '▣', cli: '⌘' }[d.kind] || '◇';
    const batt = d.info?.battery != null ? ` · 🔋${Math.round(d.info.battery * 100)}%${d.info.charging ? '⚡' : ''}` : '';
    return `<li class="item"><span class="dot ${d.online ? 'ready' : ''}"></span><span>${icon}</span>
      <div class="grow"><div class="t">${esc(d.name)}${d.id === me ? ' <span class="badge">this</span>' : ''}</div>
      <div class="s">${d.online ? 'online' : 'last seen ' + new Date(d.lastSeen).toLocaleString()}${batt}</div></div>
      ${d.online ? `<button class="icon-btn" title="Ping" data-ping="${d.id}">📣</button>` : ''}
      ${d.id !== me ? `<button class="icon-btn" title="Revoke" data-revoke="${d.id}">✕</button>` : ''}</li>`;
  }).join('');
}

function renderSystem() {
  const t = S.state.telemetry;
  const cpu = Math.min(1, t.load / t.cpus);
  $('#cpu-bar').style.width = `${cpu * 100}%`;
  $('#cpu-val').textContent = `${(cpu * 100).toFixed(0)}%`;
  const mem = t.memUsed / t.memTotal;
  $('#ram-bar').style.width = `${mem * 100}%`;
  $('#ram-val').textContent = `${(t.memUsed / 2 ** 30).toFixed(1)}G`;
  $('#host-line').textContent = `${t.host} · ${t.platform} · ${t.cpus} cores · up ${(t.uptime / 3600).toFixed(1)}h`;
  $('#t-awake').checked = S.state.keepAwake.active;
  $('#awake-err').textContent = S.state.keepAwake.error || '';
  $('#t-speak').checked = S.speak;
  $('#t-wake').checked = S.wake;
  $('#t-screen').checked = !!S.wakeLock;
  $('#t-push').checked = !!S.state.pushEnabled;
  renderSecurity();
  renderControl();
  renderBriefing();
  if (!S.busy) S.energy = 0.15 + Math.min(0.5, t.activeMissions * 0.15);
  $('#core-sub').textContent = t.activeMissions ? `${t.activeMissions} mission${t.activeMissions > 1 ? 's' : ''} in progress` : 'all systems nominal';
}

// ================= conversations (shared across devices) =================
function setThread(id) { S.threadId = id; localStorage.thread = id; if (!id) S.history = []; }
async function loadThread(id) {
  if (!id) { S.history = []; return; }
  try { S.history = (await api(`/api/threads/${id}`)).messages; }
  catch { setThread(''); }
}
function renderThreads() {
  const list = S.state.threads || [];
  const ago = (t) => { const m = (Date.now() - t) / 60000; return m < 60 ? `${Math.max(1, Math.round(m))}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  $('#thread-select').innerHTML = `<option value="">＋ New conversation</option>` + list.map((t) =>
    `<option value="${esc(t.id)}" ${t.id === S.threadId ? 'selected' : ''}>${esc(t.title)} · ${ago(t.updatedAt)}</option>`).join('');
  $('#delete-chat').classList.toggle('hidden', !S.threadId);
}
$('#thread-select').onchange = async (e) => {
  if (S.busy) { e.target.value = S.threadId; return toast('Busy', 'Wait for the current answer or press Stop.'); }
  setThread(e.target.value);
  await loadThread(S.threadId);
  renderHistory(); renderThreads();
};
$('#delete-chat').onclick = async () => {
  if (!S.threadId || !confirm('Delete this conversation on all devices?')) return;
  await api(`/api/threads/${S.threadId}`, { method: 'DELETE' });
  setThread(''); renderHistory(); renderThreads();
};

/** The https:// address for this page, if there is one: the trusted public address, or this computer's own HTTPS. */
function secureUrl() {
  if (window.isSecureContext) return '';
  if (S.state?.publicUrl) return S.state.publicUrl.replace(/\/$/, '') + location.pathname;
  if (S.state?.httpsLan?.length && location.protocol === 'http:') return `https://${location.host}${location.pathname}`;
  return '';
}
/** Ask to reopen GodEye on its https:// address. Returns true if the page is leaving. */
function offerSecure(why) {
  const url = secureUrl();
  if (!url) { toast(why, 'This needs HTTPS. Set up Tailscale Serve (README: HTTPS for your phone), then open GodEye on its https:// address.'); return false; }
  const selfMade = !S.state.publicUrl;
  if (!confirm(`${why} needs a secure (https://) connection.\n\nSwitch to ${url} now?` +
    (selfMade ? '\n\nThe browser will warn that the certificate is not trusted, because GodEye made it itself. Tap "Advanced", then "Proceed". You only do this once.' : ''))) return false;
  location.href = url;
  return true;
}
function renderSecurity() {
  const box = $('#insecure');
  if (window.isSecureContext) return box.classList.add('hidden');
  const url = secureUrl();
  box.innerHTML = `⚠ This page is on plain HTTP, so the browser blocks the microphone, push notifications, screen wake lock and installing as an app.
    ${url ? `<a class="btn small primary" href="${esc(url)}">Switch to secure address</a> <span class="dim">${esc(url)}</span>` +
      (S.state.publicUrl ? '' : '<br><span class="dim">The browser warns once because GodEye made its own certificate: tap Advanced → Proceed. That turns on the microphone; for push notifications and installing as an app, set up Tailscale (README).</span>')
      : 'Set up HTTPS with Tailscale Serve (see the README), then pair this device again on the https:// address.'}`;
  box.classList.remove('hidden');
}

// ================= push notifications =================
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
async function setPush(on) {
  try {
    if (!window.isSecureContext) throw new Error('Push needs HTTPS. See the warning above.');
    if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
      throw new Error(IS_IOS && !IS_STANDALONE ? 'On iPhone/iPad, first use Share → Add to Home Screen, then open GodEye from the home screen.' : 'This browser does not support push notifications.');
    }
    const reg = await navigator.serviceWorker.ready;
    if (on) {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notification permission was not granted.');
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(S.state.pushKey) });
      await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
      S.state.pushEnabled = true;
      api('/api/push/test', { method: 'POST' }).then(() => toast('Push', 'Test notification sent.')).catch((e) => toast('Push test failed', e.message));
    } else {
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      await api('/api/push/subscribe', { method: 'POST', body: { subscription: null } });
      S.state.pushEnabled = false;
    }
  } catch (err) { toast('Push notifications', err.message); }
  $('#t-push').checked = !!S.state.pushEnabled;
}
$('#t-push').onchange = (e) => setPush(e.target.checked);

function renderMode() {
  $$('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === S.mode));
  $('#agent-select').classList.toggle('hidden', S.mode !== 'agent');
  $('#council-picker').classList.toggle('hidden', S.mode !== 'council');
  $('#model-select').title = S.mode === 'council' ? 'Fusion model (merges the council answers)' : S.mode === 'agent' ? 'Model for this agent run' : 'Model';
}

// ================= markdown (safe subset) =================
function md(src) {
  const blocks = [];
  let s = String(src).replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => { blocks.push(`<pre><code>${esc(code)}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  s = esc(s)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/(?:^[-*] .*(?:\n|$))+/gm, (m) => `<ul>${m.trim().split('\n').map((l) => `<li>${l.slice(2)}</li>`).join('')}</ul>`)
    .replace(/(?:^\d+\. .*(?:\n|$))+/gm, (m) => `<ol>${m.trim().split('\n').map((l) => `<li>${l.replace(/^\d+\. /, '')}</li>`).join('')}</ol>`)
    .split(/\n{2,}/).map((p) => /^<(h\d|ul|ol|pre)|^\u0000/.test(p.trim()) ? p : `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

// ================= console =================
function msgEl(role, meta = '') {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.innerHTML = `<div class="meta">${meta}</div><div class="extra"></div><div class="body"></div>`;
  $('#log').append(el);
  return el;
}
const scrollLog = () => { const l = $('#log'); l.scrollTop = l.scrollHeight; };

function renderHistory() {
  $('#log').innerHTML = '';
  if (!S.history.length) {
    const el = msgEl('assistant', 'GODEYE');
    $('.body', el).innerHTML = md('**GodEye online.** Choose a mode:\n\n- **Direct**: talk to any connected model. Pick **auto** and the router answers from saved work, a fast model, or the most capable one.\n- **Agent**: an agent uses tools (files, your second brain, web, shell with your approval, other models, other agents) to get things done.\n- **Council**: several models answer at once and a fusion model merges the best answer.\n\n**Skills** run with one click or on a schedule, in the background. Every conversation and output is saved to your **second brain**, a Markdown vault you can open in Obsidian. Long jobs go in **Missions**.');
  }
  for (const m of S.history) {
    const el = msgEl(m.role, m.role === 'user' ? `You${m.from ? ' · ' + esc(m.from) : ''}` : esc(m.meta || 'GODEYE'));
    $('.body', el).innerHTML = m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : md(m.content);
  }
  scrollLog();
}


async function send(text) {
  text = text.trim();
  if (!text || S.busy) return;
  const mode = S.mode;
  const model = $('#model-select').value;
  if (mode === 'council' && S.council.length < 2) return toast('Council', 'Pick at least two models above the console.');
  if (!S.history.length) $('#log').innerHTML = '';
  openTranscript(true);
  S.history.push({ role: 'user', content: text, from: S.state.me.name });
  $('.body', msgEl('user', `You · ${esc(S.state.me.name)}`)).innerHTML = esc(text).replace(/\n/g, '<br>');
  const agent = $('#agent-select').value;
  let meta = mode === 'agent' ? `${esc(agent)} · ${esc(model)}` : mode === 'council' ? `council · ${S.council.length} models → ${esc(model)}` : esc(model);
  const el = msgEl('assistant', meta);
  const body = $('.body', el), extra = $('.extra', el);
  body.classList.add('cursor');
  scrollLog();

  const ac = new AbortController();
  S.busy = ac;
  // With server speech (VoiceStudio or Kokoro), say each sentence as soon as it is written, not after the whole answer.
  const sq = serverTts() && (LIVE.on || S.speak) ? new SpeechQueue() : null;
  S.speaking = S.lastQueue = sq;
  setBusy(true, mode === 'council' ? 'CONVENING' : mode === 'agent' ? 'EXECUTING' : 'THINKING');
  let answer = '', lanes = null;
  try {
    const r = await fetch('/api/chat', {
      method: 'POST', signal: ac.signal, credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-nexus': '1' },
      body: JSON.stringify({ mode, model, agent, models: S.council, threadId: S.threadId, text, spoken: LIVE.on || undefined }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    let rendered = 0;
    const paint = () => { body.innerHTML = md(answer); scrollLog(); rendered = performance.now(); };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const e = JSON.parse(line);
        if (e.type === 'thread') { if (e.id !== S.threadId) { setThread(e.id); S.history = [{ role: 'user', content: text }]; } }
        else if (e.type === 'token') { answer += e.text; sq?.push(e.text); pulse(0.25); if (performance.now() - rendered > 60) paint(); }
        else if (e.type === 'step' && e.step > 1) { answer += '\n\n'; sq?.push('\n\n'); }
        else if (e.type === 'route') {
          const t = document.createElement('div'); t.className = 'trace route';
          t.textContent = `↯ router: tier ${e.tier} → ${e.tier === 1 ? 'saved skill output, no model call' : e.model}${e.reason ? ` (${e.reason})` : ''}`;
          extra.append(t);
          setBusy(true, e.tier === 1 ? 'RECALLING' : e.tier === 2 ? 'FAST LANE' : 'DEEP THINK');
        }
        else if (e.type === 'tool') {
          const t = document.createElement('div'); t.className = 'trace tool';
          t.textContent = `⚙ ${e.via ? e.via + ' → ' : ''}${e.tool} ${JSON.stringify(e.args)}`;
          extra.append(t);
          answer = answer.replace(/```action[\s\S]*?```/g, '').trimEnd();
          setBusy(true, `TOOL: ${e.tool.toUpperCase()}`);
          paint();
        } else if (e.type === 'observation') {
          const t = document.createElement('div'); t.className = 'trace'; t.textContent = e.text.slice(0, 1500);
          extra.append(t); setBusy(true, 'EXECUTING'); scrollLog();
        } else if (e.type === 'lane') {
          if (!lanes) { lanes = document.createElement('div'); lanes.className = 'lanes'; extra.append(lanes); }
          let lane = lanes.querySelector(`[data-lane="${CSS.escape(e.model)}"]`);
          if (!lane) { lane = document.createElement('div'); lane.className = 'lane'; lane.dataset.lane = e.model; lane.innerHTML = `<b>${esc(e.model)}</b><span></span>`; lanes.append(lane); }
          lane.querySelector('span').textContent += e.text; lane.scrollTop = lane.scrollHeight; pulse(0.15);
        } else if (e.type === 'lane-done') {
          lanes?.querySelector(`[data-lane="${CSS.escape(e.model)}"]`)?.classList.add('done');
          setBusy(true, 'FUSING');
        } else if (e.type === 'done') {
          answer = e.answer || answer;
          if (e.meta) meta = esc(e.meta);
          $('.meta', el).innerHTML = `${meta} · ${(e.ms / 1000).toFixed(1)}s${e.steps ? ` · ${e.steps} step${e.steps > 1 ? 's' : ''}` : ''}`;
        } else if (e.type === 'error') throw new Error(e.error);
      }
    }
    answer = answer.replace(/```action[\s\S]*?```/g, '').trim();
    paint();
    S.history.push({ role: 'assistant', content: answer, meta });
    if (sq) sq.end(answer);
    else if (S.speak && !LIVE.on) speak(answer);
    return answer;
  } catch (err) {
    sq?.cancel();
    if (err.name === 'AbortError') { body.innerHTML = md(answer + '\n\n*[stopped]*'); if (answer) S.history.push({ role: 'assistant', content: answer, meta }); else S.history.pop(); }
    else { el.classList.add('err'); body.textContent = `⚠ ${err.message}`; S.history.pop(); S.errorAt = Date.now(); updateChips(); }
  } finally {
    body.classList.remove('cursor');
    S.busy = null;
    setBusy(false);
  }
}

function setBusy(on, label = '') {
  $('#send').classList.toggle('hidden', on);
  $('#stop').classList.toggle('hidden', !on);
  $('#core-state').textContent = on ? label : 'STANDBY';
  if (on) S.energy = Math.max(S.energy, 0.7);
}
function pulse(n) { S.energy = Math.min(1.4, S.energy + n * 0.2); }

$('#prompt-form').onsubmit = (e) => { e.preventDefault(); unlockSpeech(); const p = $('#prompt'); send(p.value); p.value = ''; autosize(); };
$('#prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#prompt-form').requestSubmit(); } });
const autosize = () => { const p = $('#prompt'); p.style.height = 'auto'; p.style.height = Math.min(200, p.scrollHeight) + 'px'; };
$('#prompt').addEventListener('input', autosize);
$('#stop').onclick = () => S.busy?.abort();
$('#clear-chat').onclick = () => { if (S.busy) return; setThread(''); renderHistory(); renderThreads(); };
$$('[data-mode]').forEach((b) => b.onclick = () => { S.mode = localStorage.mode = b.dataset.mode; renderMode(); });
$('#model-select').onchange = (e) => { localStorage.model = e.target.value; };
$('#agent-select').onchange = (e) => { localStorage.agent = e.target.value; };
$('#council-picker').onclick = (e) => {
  const ref = e.target.dataset?.ref; if (!ref) return;
  S.council = S.council.includes(ref) ? S.council.filter((r) => r !== ref) : [...S.council, ref].slice(-6);
  localStorage.council = JSON.stringify(S.council);
  e.target.classList.toggle('on');
};

async function discoverModels() {
  try { S.models = await api('/api/models'); renderProviders(); renderSelects(); } catch { /* offline */ }
}
$('#refresh-models').onclick = () => { toast('Neural links', 'Scanning providers for models…'); discoverModels(); };

// ================= missions =================
$('#new-mission-toggle').onclick = () => $('#mission-form').classList.toggle('hidden');
$('#mission-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const m = await api('/api/missions', { method: 'POST', body: {
      title: $('#m-title').value, goal: $('#m-goal').value, agent: $('#m-agent').value, model: $('#m-model').value,
      maxCycles: $('#m-cycles').value, repeatMinutes: $('#m-repeat').value } });
    S.expanded.add(m.id);
    e.target.reset(); e.target.classList.add('hidden');
    toast('Mission launched', m.title);
    refresh();
  } catch (err) { toast('Mission error', err.message); }
};
$('#missions').onclick = async (e) => {
  const tog = e.target.closest('[data-toggle]');
  if (tog) { const id = tog.dataset.toggle; S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id); return renderMissions(); }
  const b = e.target.closest('[data-mact]');
  if (!b) return;
  if (b.dataset.mact === 'delete' && !confirm('Delete this mission and its log?')) return;
  try { await api(`/api/missions/${b.dataset.id}/${b.dataset.mact}`, { method: 'POST' }); refresh(); } catch (err) { toast('Mission', err.message); }
};

// ================= agents =================
let editingAgent = null;
function openAgent(a) {
  editingAgent = a;
  $('#a-icon').value = a?.icon || '◇';
  $('#a-name').value = a?.name || '';
  $('#a-model').innerHTML = modelOptions(a?.model || '', { blank: `Default (${S.state.defaultModel})` });
  $('#a-system').value = a?.system || '';
  const tools = a?.tools || ['*'];
  $('#a-tools').innerHTML = [{ name: '*', desc: 'All tools' }, ...S.state.tools].map((t) =>
    `<button type="button" class="chip ${tools.includes(t.name) ? 'on' : ''}" data-tool="${esc(t.name)}" title="${esc(t.desc)}">${t.name === '*' ? 'all tools' : esc(t.name)}</button>`).join('');
  $('#a-delete').classList.toggle('hidden', !a || a.id === 'nexus');
  $('#agent-dialog').showModal();
}
$('#a-tools').onclick = (e) => e.target.dataset?.tool && e.target.classList.toggle('on');
$('#new-agent').onclick = () => openAgent(null);
$('#agents').onclick = (e) => { const li = e.target.closest('[data-agent]'); if (li) openAgent(S.state.agents.find((a) => a.id === li.dataset.agent)); };
$('#agent-form').onsubmit = async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const tools = $$('#a-tools .chip.on').map((c) => c.dataset.tool);
  try {
    await api('/api/agents', { method: 'POST', body: { id: editingAgent?.id, name: $('#a-name').value, icon: $('#a-icon').value,
      model: $('#a-model').value, system: $('#a-system').value, tools: tools.includes('*') ? ['*'] : tools } });
    $('#agent-dialog').close();
    refresh();
  } catch (err) { toast('Agent', err.message); }
};
$('#a-delete').onclick = async () => {
  if (!confirm(`Delete agent ${editingAgent.name}?`)) return;
  await api(`/api/agents/${editingAgent.id}`, { method: 'DELETE' });
  $('#agent-dialog').close(); refresh();
};

// ================= memory =================
$('#mem-form').onsubmit = async (e) => {
  e.preventDefault();
  await api('/api/memory', { method: 'POST', body: { key: $('#mem-key').value, value: $('#mem-val').value } });
  e.target.reset(); S.state.memory++; $('#mem-count').textContent = S.state.memory; toast('Memory', 'Fact stored. Agents can recall it.');
};

// ================= devices & commands =================
$('#pair-btn').onclick = async () => {
  const box = $('#pair-box');
  const r = await api('/api/pairing-code', { method: 'POST' });
  const urls = r.urls.length ? r.urls : [location.origin];
  box.innerHTML = `<div class="dim small">On your phone, open</div>
    ${urls.map((u) => `<div><a href="${esc(u)}/#pair=${r.code}" target="_blank">${esc(u)}</a></div>`).join('')}
    <div class="dim small" style="margin-top:6px">and enter code</div><div class="code">${r.code}</div>
    <div class="dim small">Valid for 10 minutes · one use</div>`;
  box.classList.remove('hidden');
  setTimeout(() => box.classList.add('hidden'), 10 * 60 * 1000);
};
$('#devices').onclick = async (e) => {
  const ping = e.target.closest('[data-ping]'), rev = e.target.closest('[data-revoke]');
  if (ping) {
    const r = await api(`/api/devices/${ping.dataset.ping}/command`, { method: 'POST', body: { type: 'notify', title: 'GodEye ping', body: `From ${S.state.me.name}` } });
    toast('Ping', `Delivered to ${r.delivered} stream(s)`);
  }
  if (rev && confirm('Revoke this device? It will need to pair again.')) { await api(`/api/devices/${rev.dataset.revoke}`, { method: 'DELETE' }); }
};

// ================= skills: one-click, scheduled, background =================
const ago = (t) => { const m = (Date.now() - t) / 60000; return m < 1 ? 'now' : m < 60 ? `${Math.round(m)}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
function renderSkills() {
  const runs = S.state.skillRuns || [];
  const busy = new Set(runs.filter((r) => ['queued', 'running'].includes(r.status)).map((r) => r.skill));
  const q = ($('#skill-filter')?.value || '').trim().toLowerCase();
  $('#skills').innerHTML = (S.state.skills || []).filter((s) => !q || `${s.name} ${s.description}`.toLowerCase().includes(q)).map((s) => `<div class="skill ${busy.has(s.id) ? 'running' : ''}" role="button" tabindex="0" data-skill="${esc(s.id)}" title="${esc(s.description)}">
      <span class="n">${esc(s.name)}</span><span class="d">${esc(s.description)}</span>
      <span class="f">${s.claude ? '<span class="from-claude" title="From Claude">✳ Claude</span>' : ''}${s.schedule ? `<span class="sch">⏰ ${esc(s.schedule)}</span>` : ''}${s.input ? '<span>✎ input</span>' : ''}
        ${!busy.has(s.id) && s.lastRun ? `<span>${s.lastRun.status === 'done' ? '✓' : s.lastRun.status === 'failed' ? '⚠' : '·'} ${ago(s.lastRun.at)}</span>` : ''}</span>
      <button class="icon-btn edit" data-edit-skill="${esc(s.id)}" title="Edit, schedule or delete">⋯</button></div>`).join('')
    || '<p class="dim small">No skills yet. Click ✨ From my day to create some.</p>';
  $('#skill-runs').innerHTML = runs.slice(0, 8).map((r) => `<li class="item click run-item" data-run="${esc(r.id)}">
      <div class="grow"><div class="t">${esc(r.name)}${r.trigger === 'schedule' ? ' ⏰' : ''}</div>
      <div class="s">${esc(r.status === 'failed' ? r.error : r.preview || r.input || '')}</div></div>
      <span class="dim small">${ago(r.finishedAt || r.startedAt)}</span><span class="badge status-${r.status}">${r.status}</span></li>`).join('')
    || '<li class="dim small">Runs appear here. Every output is also saved in your second brain.</li>';
  renderSkillsHud(busy);
  renderClaudeSkills();
}
function renderClaudeSkills() {
  const c = S.state.claudeSkills;
  if (!c) return;
  $('#claude-auto').checked = !!c.sync;
  const n = (S.state.skills || []).filter((s) => s.claude).length;
  $('#claude-status').textContent = n ? `${n} from Claude${c.last?.at ? ` · checked ${ago(c.last.at)}` : ''}` : c.last?.at ? 'No Claude skills found on this computer yet. Use Import .zip.' : '';
}
function claudeResult(r) {
  const parts = [r.imported?.length && `${r.imported.length} added`, r.updated?.length && `${r.updated.length} updated`].filter(Boolean);
  toast('Skills from Claude', (parts.join(', ') || 'Nothing new') + (r.skipped?.length ? `. Skipped: ${r.skipped.slice(0, 3).join('; ')}` : ''));
  if (r.skills) { S.state.skills = r.skills; renderSkills(); }
}
$('#skill-filter').oninput = () => renderSkills();
function renderMorningList() {
  const chosen = new Set([...$('#morning-list').querySelectorAll('input:checked')].map((i) => i.value));
  const q = $('#morning-filter').value.trim().toLowerCase();
  const skills = [...(S.state.skills || [])].sort((a, b) => (b.persona - a.persona) || a.name.localeCompare(b.name));
  $('#morning-list').innerHTML = skills.map((s) => `<label class="${q && !`${s.name} ${s.description}`.toLowerCase().includes(q) ? 'hidden' : ''}">
      <input type="checkbox" value="${esc(s.id)}" ${chosen.has(s.id) ? 'checked' : ''}> <span><b>${esc(s.name)}</b>${s.persona ? ' <span class="from-claude small">agent</span>' : ''}</span>
      <span class="dim small">${esc(s.description)}</span></label>`).join('');
}
$('#morning-btn').onclick = () => {
  const m = S.state.morning || { ids: [], start: '07:00', gap: 10 };
  const pre = new Set(m.ids.length ? m.ids : (S.state.skills || []).filter((s) => s.persona).map((s) => s.id));
  $('#morning-start').value = m.start; $('#morning-gap').value = m.gap; $('#morning-filter').value = '';
  $('#morning-list').innerHTML = [...pre].map((id) => `<input type="checkbox" value="${esc(id)}" checked>`).join('');
  renderMorningList();
  $('#morning-dialog').showModal();
};
$('#morning-filter').oninput = renderMorningList;
$('#morning-form').onsubmit = async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  const ids = [...$('#morning-list').querySelectorAll('input:checked')].map((i) => i.value);
  try {
    const r = await api('/api/skills/morning', { method: 'POST', body: { ids, start: $('#morning-start').value, gap: Number($('#morning-gap').value) } });
    S.state.morning = r.morning; S.state.skills = r.skills; renderSkills();
    $('#morning-dialog').close();
    toast('Every morning', ids.length ? `${ids.length} agents run from ${r.morning.start}, ${r.morning.gap} minutes apart.` : 'Morning runs turned off.');
  } catch (err) { toast('Every morning', err.message); }
};
$('#claude-sync').onclick = async () => {
  try {
    const r = await api('/api/skills/claude/sync', { method: 'POST' });
    S.state.claudeSkills = { ...(S.state.claudeSkills || {}), last: r };
    claudeResult(r);
  } catch (err) { toast('Skills from Claude', err.message); }
};
$('#claude-auto').onchange = async (e) => {
  try { S.state.claudeSkills = await api('/api/skills/claude/auto', { method: 'POST', body: { on: e.target.checked } }); renderClaudeSkills(); }
  catch (err) { toast('Skills from Claude', err.message); }
};
$('#claude-zip').onchange = async (e) => {
  for (const f of e.target.files) {
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = no; fr.readAsDataURL(f); });
      claudeResult(await api('/api/skills/import', { method: 'POST', body: { name: f.name, data } }));
    } catch (err) { toast(f.name, err.message); }
  }
  e.target.value = '';
};
async function startSkill(s, input = '') {
  try {
    await api(`/api/skills/${s.id}/run`, { method: 'POST', body: { input } });
    toast(`${s.name} started`, 'Runs in the background. You will be notified when it is ready.');
    navigator.vibrate?.(30);
  } catch (err) { toast(s.name, err.message); }
}
$('#skills').onclick = $('#quick-skills').onclick = $('#dash-workflows').onclick = (e) => {
  const ed = e.target.closest('[data-edit-skill]');
  if (ed) return openSkill(ed.dataset.editSkill);
  const b = e.target.closest('[data-skill]');
  if (!b) return;
  const s = S.state.skills.find((x) => x.id === b.dataset.skill);
  if (!s) return;
  if (b.classList.contains('running')) {
    const r = S.state.skillRuns.find((x) => x.skill === s.id && ['queued', 'running'].includes(x.status));
    if (r && confirm(`${s.name} is running. Stop it?`)) api(`/api/skill-runs/${r.id}/cancel`, { method: 'POST' }).catch((err) => toast(s.name, err.message));
    return;
  }
  if (!s.input) return startSkill(s);
  $('#run-title').textContent = s.name; $('#run-desc').textContent = s.description;
  $('#run-input').placeholder = s.input; $('#run-input').value = '';
  $('#run-dialog').dataset.skill = s.id;
  $('#run-dialog').showModal(); $('#run-input').focus();
};
$('#skills').onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.skill) e.target.click(); };
$('#run-form').onsubmit = (e) => {
  if (e.submitter?.value !== 'run') return;
  const s = S.state.skills.find((x) => x.id === $('#run-dialog').dataset.skill);
  if (s) startSkill(s, $('#run-input').value.trim());
};
let editingSkill = null;
async function openSkill(id) {
  editingSkill = id ? await api(`/api/skills/${id}`).catch((err) => { toast('Skill', err.message); return undefined; }) : null;
  if (editingSkill === undefined) return;
  const s = editingSkill || {};
  $('#sk-title').textContent = id ? 'Edit skill' : 'New skill';
  $('#sk-name').value = s.name || ''; $('#sk-desc').value = s.description || ''; $('#sk-body').value = s.body || '';
  $('#sk-time').value = s.schedule || ''; $('#sk-inputlabel').value = s.input || '';
  $('#sk-file').textContent = id ? `Saved in your vault as skills/${id}/SKILL.md. You can also edit it there (Obsidian, Claude Code).` : 'Saved in your vault under skills/.';
  $('#sk-delete').classList.toggle('hidden', !id);
  $('#skill-dialog').showModal();
}
$('#new-skill').onclick = () => openSkill(null);
$('#skill-form').onsubmit = async (e) => {
  if (e.submitter?.value !== 'save') return;
  e.preventDefault();
  try {
    await api('/api/skills', { method: 'POST', body: { id: editingSkill?.id, name: $('#sk-name').value, description: $('#sk-desc').value,
      body: $('#sk-body').value, schedule: $('#sk-time').value, input: $('#sk-inputlabel').value } });
    $('#skill-dialog').close();
    toast('Skill saved', $('#sk-time').value ? `Runs every day at ${$('#sk-time').value}.` : 'Click it to run.');
  } catch (err) { toast('Skill', err.message); }
};
$('#sk-delete').onclick = async () => {
  if (!editingSkill || !confirm(`Delete the skill "${editingSkill.name}"? Its past outputs stay in the vault.`)) return;
  try { await api(`/api/skills/${editingSkill.id}`, { method: 'DELETE' }); $('#skill-dialog').close(); } catch (err) { toast('Skill', err.message); }
};
$('#skill-runs').onclick = $('#hud-runs').onclick = (e) => { const li = e.target.closest('[data-run]'); if (li) openRun(li.dataset.run); };
async function openRun(id) {
  const r = await api(`/api/skill-runs/${id}`).catch((err) => toast('Run', err.message));
  if (!r) return;
  if (['queued', 'running'].includes(r.status)) return toast(r.name, 'Still running. You will be notified when it is ready.');
  showView(r.name, `${r.status} · ${new Date(r.finishedAt).toLocaleString()}${r.file ? ` · vault/${r.file}` : ''}${r.input ? ` · input: ${r.input}` : ''}`,
    r.status === 'done' ? r.output : `⚠ ${r.error}`, r.file);
};

// "Turn my day into skills"
$('#forge-btn').onclick = () => { $('#forge-model').innerHTML = modelOptions(S.state.defaultModel, { auto: true }); $('#forge-dialog').showModal(); };
$('#forge-form').onsubmit = async (e) => {
  if (e.submitter?.value !== 'go') return;
  e.preventDefault();
  const go = $('#forge-go'); go.disabled = true; go.textContent = 'Creating…';
  try {
    const { created } = await api('/api/skills/generate', { method: 'POST', body: { text: $('#forge-text').value, model: $('#forge-model').value } });
    $('#forge-dialog').close(); $('#forge-text').value = '';
    toast(`${created.length} new skill${created.length === 1 ? '' : 's'}`, created.map((s) => s.name).join(', '));
  } catch (err) { toast('Skills', err.message); } finally { go.disabled = false; go.textContent = 'Create skills'; }
};
$('#forge-mic').onclick = () => {
  if (!SR) return toast('Voice', 'Speech recognition is not available in this browser.');
  const r = new SR(); r.lang = navigator.language || 'en-US'; r.continuous = true; r.interimResults = false;
  const box = $('#forge-text'), btn = $('#forge-mic');
  if (btn.classList.contains('live')) { btn._rec?.stop(); return; }
  btn.classList.add('live'); btn._rec = r;
  r.onresult = (e) => { const t = e.results[e.results.length - 1][0].transcript; box.value = (box.value ? box.value.trimEnd() + ' ' : '') + t.trim(); };
  r.onend = () => btn.classList.remove('live');
  r.onerror = (e) => toast('Voice', e.error);
  r.start();
};

// ================= second brain (vault) =================
function renderVault() {
  const v = S.state.vault;
  if (!v) return;
  $('#vault-stats').innerHTML = [['conversations', v.conversations], ['wiki pages', v.wiki], ['outputs', v.outputs]]
    .map(([l, n]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
  $('#vault-path').innerHTML = `Vault folder: <code>${esc(v.path)}</code>. Open it in Obsidian to browse and edit; agents read and write it as <code>vault/</code>.`;
  renderDocs(); renderActivity();
  if (!$('#vault-q').value) showVaultList(v.recent.map((f) => ({ path: f.path, lines: [ago(f.mtime)] })), 'Newest outputs will appear here.');
}
function showVaultList(items, empty) {
  $('#vault-list').innerHTML = items.length ? items.map((h) => `<li class="item click" data-vfile="${esc(h.path)}"><div class="grow">
    <div class="t">${esc(h.path.split('/').pop().replace(/\.md$/, ''))}</div><div class="s">${esc(h.path.split('/').slice(0, -1).join('/'))} · ${esc((h.lines || []).join(' … '))}</div></div></li>`).join('')
    : `<li class="dim small">${esc(empty)}</li>`;
}
async function refreshVault() { try { S.state.vault = await api('/api/vault'); renderVault(); } catch { /* offline */ } }
$('#vault-refresh').onclick = () => { $('#vault-q').value = ''; refreshVault(); };
$('#vault-search').onsubmit = async (e) => {
  e.preventDefault();
  const q = $('#vault-q').value.trim();
  if (!q) return refreshVault();
  try { showVaultList(await api(`/api/vault/search?q=${encodeURIComponent(q)}`), 'Nothing in the vault matches.'); } catch (err) { toast('Vault', err.message); }
};
async function openVaultFile(path) {
  try {
    const f = await api(`/api/vault/file?path=${encodeURIComponent(path)}`);
    showView(f.path.split('/').pop().replace(/\.md$/, ''), `vault/${f.path}`, f.content.replace(/^---[\s\S]*?---\n/, ''), f.path);
  } catch (err) { toast('Vault', err.message); }
}
$('#vault-list').onclick = $('#docs').onclick = (e) => { const li = e.target.closest('[data-vfile]'); if (li) openVaultFile(li.dataset.vfile); };
let viewing = null;
function showView(title, sub, content, file) {
  viewing = { title, content, file };
  $('#view-title').textContent = title; $('#view-sub').textContent = sub;
  $('#view-body').innerHTML = md(content || '');
  $('#view-dialog').showModal();
}
$('#view-copy').onclick = async () => { try { await navigator.clipboard.writeText(viewing.content); toast('Copied'); } catch { toast('Copy', 'The browser blocked the clipboard.'); } };
$('#view-discuss').onclick = () => {
  $('#view-dialog').close();
  goView('hud'); openTranscript(true);
  if (!S.busy) { setThread(''); renderHistory(); renderThreads(); }
  if (S.mode === 'council') { S.mode = localStorage.mode = 'agent'; renderMode(); }
  const p = $('#prompt');
  p.value = `About "${viewing.title}"${viewing.file ? ` (vault/${viewing.file})` : ''}:\n\n`;
  autosize(); p.focus();
  if (S.mode === 'direct' && viewing.content) p.value = `Here is "${viewing.title}":\n\n${viewing.content.slice(0, 6000)}\n\n---\n`;
};

// ================= engine: one-click switch =================
const ENGINES = [['auto', 'Auto'], ['claude-code:default', 'Claude Code'], ['codex:default', 'Codex'], ['anthropic:claude-opus-5-6', 'Claude API']];
const shortRef = (r) => r === 'auto' ? 'AUTO' : (ENGINES.find(([ref]) => ref === r)?.[1] || r.split(':').pop()).toUpperCase();
function renderEngine() {
  const cur = S.state.defaultModel;
  const pill = $('#pill-engine');
  pill.textContent = `ENGINE ${shortRef(cur)}`;
  $('#engine-select').innerHTML = modelOptions(cur, { auto: true });
  $('#engine-select').value = cur;
  const prov = Object.fromEntries(S.state.providers.map((p) => [p.id, p]));
  $('#engine-quick').innerHTML = ENGINES.filter(([ref]) => ref === 'auto' || prov[ref.split(':')[0]]).map(([ref, label]) => {
    const p = prov[ref.split(':')[0]];
    const off = p && OFF.includes(p.status);
    return `<button type="button" class="chip ${cur === ref ? 'on' : ''}" data-engine="${esc(ref)}" ${off ? `title="${esc(p.status === 'no-key' ? `Needs ${p.keyEnv}` : `Install the ${p.command} command on the GodEye computer`)}"` : ''}>${esc(label)}${off ? ' ·' : ''}</button>`;
  }).join('');
  const label = cur === 'auto' ? 'Auto' : (ENGINES.find(([ref]) => ref === cur)?.[1] || cur.split(':').pop());
  $('#core-mode').textContent = `GodEye core · ${label} mode`;
  $('#engine-seg').innerHTML = ENGINES.filter(([ref]) => ref === 'auto' || prov[ref.split(':')[0]]).map(([ref, l]) => {
    const p = prov[ref.split(':')[0]];
    const off = p && OFF.includes(p.status);
    return `<button type="button" class="${cur === ref ? 'on' : ''} ${off ? 'off' : ''}" data-engine="${esc(ref)}" title="${esc(off ? (p.status === 'no-key' ? `Needs ${p.keyEnv}` : `Install the ${p.command} command on the GodEye computer`) : `Use ${l} for everything`)}">${esc(l)}</button>`;
  }).join('');
  if (!ENGINES.some(([ref]) => ref === cur)) $('#engine-seg').insertAdjacentHTML('beforeend', `<button type="button" class="on" data-engine="${esc(cur)}">${esc(label)}</button>`);
  for (const box of document.querySelectorAll('#claude-powers [data-power]')) box.checked = !!S.state.claudePowers?.[box.dataset.power];
  const r = S.state.router;
  $('#router-line').textContent = r ? `Auto: saved skill outputs first, then ${r.smallNow} for quick asks, ${r.bigNow} for deep work.` : '';
}
async function setEngine(ref) {
  try { await api('/api/settings', { method: 'POST', body: { defaultModel: ref } }); toast('Engine', `Default model is now ${ref}.`); localStorage.model = ref; }
  catch (err) { toast('Engine', err.message); }
}
$('#engine-select').onchange = (e) => setEngine(e.target.value);
$('#claude-powers').onchange = async (e) => {
  const box = e.target.closest('[data-power]');
  if (!box) return;
  try { await api('/api/settings', { method: 'POST', body: { claudePowers: { [box.dataset.power]: box.checked } } }); }
  catch (err) { box.checked = !box.checked; toast('Claude powers', err.message); }
};
$('#engine-quick').onclick = $('#engine-seg').onclick = (e) => {
  const b = e.target.closest('[data-engine]');
  if (!b || b.classList.contains('on')) return;
  const p = S.state.providers.find((x) => x.id === b.dataset.engine.split(':')[0]);
  if (p?.status === 'stopped') return startLocal(p.id).then((ok) => ok && setEngine(b.dataset.engine));
  if (p?.status === 'not-installed') {
    showPanel('#links-panel');
    return toast(`${b.textContent.replace(' ·', '')} is not installed`, 'Tap Install next to it in Neural links. It installs on the GodEye computer.');
  }
  setEngine(b.dataset.engine);
};

// Install or update Claude Code / Codex on the GodEye computer, with the output shown under Neural links.
let setupBusy = false;
$('#providers').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-setup]');
  if (!b || setupBusy) return;
  const p = S.state.providers.find((x) => x.id === b.dataset.setup);
  const name = p.command === 'claude' ? 'Claude Code' : 'Codex';
  const installing = p.status === 'not-installed';
  if (!confirm(`${installing ? 'Install' : 'Update'} ${name} on the GodEye computer?${installing && p.command === 'claude' ? ' It uses the official installer from claude.ai.' : ''}`)) return;
  setupBusy = true; b.disabled = true; b.textContent = installing ? 'Installing…' : 'Updating…';
  const out = $('#setup-out'); out.textContent = ''; out.classList.remove('hidden');
  const write = (t, cls = '') => { const sp = document.createElement('span'); if (cls) sp.className = cls; sp.textContent = t; out.append(sp); out.scrollTop = out.scrollHeight; };
  let result = null;
  try {
    const r = await fetch(`/api/providers/${encodeURIComponent(p.id)}/setup`, { method: 'POST', credentials: 'same-origin', headers: { 'x-nexus': '1' } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'out') write(ev.text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''), ev.stream === 'stderr' ? 'err' : '');
        else if (ev.type === 'exit') result = ev;
      }
    }
    if (result?.installed && !result.code) {
      write(`\n✓ ${name} is ready (${result.path}).\n`, 'cmd');
      toast(name, p.command === 'claude' && installing ? 'Installed. Sign in once: open a terminal on the GodEye computer and run "claude".' : 'Done.');
    } else write(`\n${name} did not finish${result ? ` (exit ${result.code})` : ''}. See the lines above.\n`, 'err');
  } catch (err) { write(`${err.message}\n`, 'err'); }
  finally { setupBusy = false; renderProviders(); }
});
// Local model servers: start, start with GodEye, download Ollama models.
async function startLocal(id) {
  const p = S.state.providers.find((x) => x.id === id);
  const name = LOCAL_KINDS[p?.local?.kind]?.name || id;
  const b = $(`[data-start="${CSS.escape(id)}"]`); if (b) { b.disabled = true; b.textContent = 'Starting…'; }
  toast(name, 'Starting on the GodEye computer…');
  try {
    const r = await api(`/api/providers/${encodeURIComponent(id)}/start`, { method: 'POST' });
    S.state.providers = r.providers; renderProviders(); renderEngine?.(); renderPills();
    toast(name, 'Running.');
    return true;
  } catch (err) { toast(name, err.message); renderProviders(); return false; }
}
async function pullModel(id) {
  const model = prompt('Ollama model to download (see ollama.com/library):', 'llama3.2');
  if (!model || setupBusy) return;
  setupBusy = true;
  const out = $('#setup-out'); out.textContent = `Downloading ${model}…\n`; out.classList.remove('hidden');
  let last = null;
  try {
    const r = await fetch(`/api/providers/${encodeURIComponent(id)}/pull`, { method: 'POST', credentials: 'same-origin', headers: { 'x-nexus': '1', 'content-type': 'application/json' }, body: JSON.stringify({ model }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'out') {
          // Progress lines replace each other; other lines are kept.
          const t = ev.text;
          if (last && /\d+%$/.test(last.textContent.trim()) && t.split(' ')[0] === last.textContent.split(' ')[0]) last.textContent = t;
          else { last = document.createElement('span'); if (ev.stream === 'stderr') last.className = 'err'; last.textContent = t; out.append(last); }
          out.scrollTop = out.scrollHeight;
        } else if (ev.type === 'exit') toast('Ollama', ev.code ? `${model} did not download. See Neural links.` : `${model} is ready. Pick it in the Engine list.`);
      }
    }
  } catch (err) { out.append(err.message + '\n'); }
  finally { setupBusy = false; }
}
$('#providers').addEventListener('click', (e) => {
  const s = e.target.closest('[data-start]'); if (s) return startLocal(s.dataset.start);
  const p = e.target.closest('[data-pull]'); if (p) return pullModel(p.dataset.pull);
});
$('#providers').addEventListener('change', async (e) => {
  const c = e.target.closest('[data-autostart]'); if (!c) return;
  try { S.state.providers = (await api(`/api/providers/${encodeURIComponent(c.dataset.autostart)}/autostart`, { method: 'POST', body: { on: c.checked } })).providers; renderProviders(); }
  catch (err) { c.checked = !c.checked; toast('Auto start', err.message); }
});
function showPanel(id) { goView('ops'); requestAnimationFrame(() => $(id).scrollIntoView({ behavior: 'smooth', block: 'start' })); }
$('#pill-engine').onclick = () => showPanel('#engine-panel');

// ================= terminal =================
let termAc = null;
function renderTerminal() {
  const on = !!S.state.terminal;
  $('#term-form').classList.toggle('hidden', !on);
  $('#term-out').classList.toggle('hidden', !on);
  $('#term-off').classList.toggle('hidden', on);
}
function termWrite(text, cls = '') {
  const out = $('#term-out');
  const span = document.createElement('span'); if (cls) span.className = cls; span.textContent = text;
  out.append(span); out.scrollTop = out.scrollHeight;
}
const termHist = JSON.parse(localStorage.termHist || '[]'); let termPos = termHist.length;
$('#term-form').onsubmit = async (e) => {
  e.preventDefault();
  const cmd = $('#term-cmd').value.trim();
  if (!cmd || termAc) return;
  termHist.push(cmd); localStorage.termHist = JSON.stringify(termHist.slice(-50)); termPos = termHist.length;
  $('#term-cmd').value = '';
  termWrite(`❯ ${cmd}\n`, 'cmd');
  termAc = new AbortController(); $('#term-stop').classList.remove('hidden');
  try {
    const r = await fetch('/api/terminal', { method: 'POST', signal: termAc.signal, credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-nexus': '1' }, body: JSON.stringify({ command: cmd }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === 'out') termWrite(ev.text, ev.stream === 'stderr' ? 'err' : '');
        else if (ev.type === 'exit' && ev.code) termWrite(`[exit ${ev.code}]\n`, 'err');
      }
    }
  } catch (err) { termWrite(err.name === 'AbortError' ? '[stopped]\n' : `${err.message}\n`, 'err'); }
  finally { termAc = null; $('#term-stop').classList.add('hidden'); }
};
$('#term-cmd').onkeydown = (e) => {
  if (e.key === 'ArrowUp' && termPos > 0) { e.preventDefault(); $('#term-cmd').value = termHist[--termPos]; }
  else if (e.key === 'ArrowDown') { e.preventDefault(); termPos = Math.min(termHist.length, termPos + 1); $('#term-cmd').value = termHist[termPos] || ''; }
};
$('#term-stop').onclick = () => termAc?.abort();
$('#term-clear').onclick = () => { $('#term-out').textContent = ''; };

async function runCommand(c) {
  if (c.type === 'speak') return speak(c.body);
  if (c.type === 'open' && c.url) return window.open(c.url, '_blank', 'noopener');
  toast(c.title || 'GodEye', c.body || '');
  navigator.vibrate?.([80, 40, 80]);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opts = { body: c.body, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: c.title, vibrate: [120, 60, 120] };
    reg ? reg.showNotification(c.title || 'GodEye', opts) : new Notification(c.title || 'GodEye', opts);
  }
}

// ================= approvals =================
function handleApproval(a) {
  const existing = $(`[data-approval="${a.id}"]`);
  if (a.state !== 'pending') { existing?.remove(); setBusyLabelIfIdle(); return; }
  if (existing) return;
  const el = document.createElement('div');
  el.className = 'approval'; el.dataset.approval = a.id;
  el.innerHTML = `<h3>⚠ Approval required · ${esc(a.tool)}</h3><div class="dim small">Requested by ${esc(a.source)}</div>
    <pre>${esc(a.detail)}</pre><div class="row end"><button class="btn danger" data-dec="0">Deny</button><button class="btn primary" data-dec="1">Approve</button></div>`;
  el.onclick = async (e) => {
    const d = e.target.dataset?.dec; if (d == null) return;
    await api(`/api/approvals/${a.id}`, { method: 'POST', body: { approve: d === '1' } }).catch(() => {});
    el.remove();
  };
  $('#approvals').append(el);
  $('#core-state').textContent = 'AWAITING APPROVAL';
  navigator.vibrate?.([200, 100, 200]);
}
function setBusyLabelIfIdle() { if (!S.busy) $('#core-state').textContent = 'STANDBY'; }

// ================= system toggles =================
$('#t-awake').onchange = async (e) => {
  try { S.state.keepAwake = await api('/api/keepawake', { method: 'POST', body: { on: e.target.checked } }); renderSystem(); renderPills(); }
  catch (err) { toast('Keep awake', err.message); }
};
async function setScreenLock(on) {
  try {
    if (on) {
      S.wakeLock = await navigator.wakeLock.request('screen');
      S.wakeLock.addEventListener('release', () => { if (localStorage.screen !== '1') S.wakeLock = null; });
    } else { await S.wakeLock?.release(); S.wakeLock = null; }
    localStorage.screen = on ? '1' : '0';
  } catch (err) { toast('Screen wake lock', err.message || 'Not supported in this browser'); localStorage.screen = '0'; S.wakeLock = null; }
  $('#t-screen').checked = !!S.wakeLock;
  $('#t-push').checked = !!S.state.pushEnabled;
  renderSecurity();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); stopWakeWord(); } else {
    if (localStorage.screen === '1') setScreenLock(true);
    // iPhone (and Android) freeze background pages; after a while the live stream is silently gone.
    if (S.state && (es?.readyState === EventSource.CLOSED || Date.now() - hiddenAt > 20000)) { connectEvents(); refresh().catch(() => {}); }
    if (S.wake) startWakeWord();
  }
  heartbeat();
});
// Back-forward cache (Safari) restores the page with a closed stream.
window.addEventListener('pageshow', (e) => { if (e.persisted && S.state) { connectEvents(); refresh().catch(() => {}); } });
$('#t-screen').onchange = (e) => setScreenLock(e.target.checked);
$('#t-speak').onchange = (e) => { S.speak = e.target.checked; localStorage.speak = S.speak ? '1' : '0'; speechUnlocked = false; S.speak ? unlockSpeech() : speechSynthesis.cancel(); };
$('#t-wake').onchange = (e) => { S.wake = e.target.checked; localStorage.wake = S.wake ? '1' : '0'; S.wake ? startWakeWord() : stopWakeWord(); };
$('#logout').onclick = async () => { if (!confirm('Disconnect and forget this device?')) return; await api('/api/logout', { method: 'POST' }); location.reload(); };

async function heartbeat() {
  if (!S.state) return;
  const info = { platform: navigator.userAgentData?.platform || navigator.platform, screen: `${screen.width}x${screen.height}`, visible: !document.hidden, wakeLock: !!S.wakeLock };
  try { const b = await navigator.getBattery?.(); if (b) Object.assign(info, { battery: b.level, charging: b.charging }); } catch { /* not supported */ }
  api('/api/heartbeat', { method: 'POST', body: info }).catch(() => {});
}

// ================= voice =================
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
// iPadOS reports itself as a Mac; touch support tells them apart.
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let rec = null, wakeRec = null, wakeFails = 0;
let speechUnlocked = false;
function unlockSpeech() {
  if (speechUnlocked || !S.speak || !('speechSynthesis' in window)) return;
  speechUnlocked = true;
  const u = new SpeechSynthesisUtterance(' '); u.volume = 0;
  speechSynthesis.speak(u);
}
function speak(text) { speakAsync(text).catch((e) => toast('Voice', e.message)); }
let ttsAudio = null;
/** Speak text and resolve when done: Kokoro (local mode) or VoiceStudio's cloned voice, otherwise the browser's voice. */
async function speakAsync(text) {
  if (!text) return;
  if (serverTts()) {
    const q = new SpeechQueue();
    S.speaking = q;
    q.end(text);
    return q.done;
  }
  if (!('speechSynthesis' in window)) return;
  await new Promise((resolve) => {
    speakBrowser(text, resolve);
    setTimeout(resolve, 60000);
  });
}
function speakBrowser(text, onend) {
  speechSynthesis.cancel();
  const clean = text.replace(/```[\s\S]*?```/g, ' code block omitted. ').replace(/[#*_`>|]/g, '').slice(0, 1500);
  const u = new SpeechSynthesisUtterance(clean);
  u.rate = 1.05;
  const v = speechSynthesis.getVoices().find((x) => /en(-|_)GB/i.test(x.lang) && /male|daniel|arthur/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
  if (v) u.voice = v;
  if (onend) u.onend = u.onerror = onend;
  speechSynthesis.speak(u);
}

const serverTts = () => { const v = S.state?.voice; return !!v && (v.mode === 'voicestudio' || (v.mode === 'local' && v.localReady)); };
/** Text in, speech out, one piece at a time: the first sentence is sent to the speech server as soon as it is complete,
 *  later pieces are made while earlier ones play. Code blocks are skipped. `done` resolves when everything has been said. */
class SpeechQueue {
  constructor() {
    this.buf = ''; this.text = ''; this.inFence = false; this.got = false; this.ended = false; this.cancelled = false;
    this.pieces = []; this.made = []; this.sentFirst = false; this.ac = new AbortController();
    this.done = new Promise((r) => { this.finish = r; });
    S.speaking?.cancel?.(); // only one thing speaks at a time
    this.play();
  }
  push(delta) {
    if (this.cancelled) return;
    this.got = true; this.buf += delta;
    for (;;) { // move text out of the raw buffer, dropping ``` fenced blocks (a fence can be split across tokens)
      const i = this.buf.indexOf('```');
      if (this.inFence) { if (i < 0) { this.buf = this.buf.slice(-2); break; } this.buf = this.buf.slice(i + 3); this.inFence = false; this.text += ' '; }
      else if (i >= 0) { this.text += this.buf.slice(0, i); this.buf = this.buf.slice(i + 3); this.inFence = true; }
      else { this.text += this.buf.slice(0, -2); this.buf = this.buf.slice(-2); break; }
    }
    this.cut(false);
  }
  /** Cut complete sentences off the text: a short first piece so speech starts fast, then longer ones. */
  cut(final) {
    for (;;) {
      const min = this.sentFirst ? 140 : 12;
      const re = /[.!?…]+["')\]]*\s+|\n\s*\n|[:;]\s*\n/g;
      let m, at = -1;
      while ((m = re.exec(this.text))) { if (m.index + m[0].length >= min) { at = m.index + m[0].length; break; } }
      if (at < 0 && this.text.length > (this.sentFirst ? 450 : 160)) { // a long run with no sentence end: cut at a comma or space
        const lim = this.sentFirst ? 450 : 160, c = this.text.lastIndexOf(', ', lim), sp = this.text.lastIndexOf(' ', lim);
        at = (c > 40 ? c + 2 : sp > 40 ? sp + 1 : lim);
      }
      if (at < 0) break;
      this.add(this.text.slice(0, at)); this.text = this.text.slice(at);
    }
    if (final) { this.add(this.text); this.text = ''; }
  }
  add(piece) {
    const clean = piece.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'a link').replace(/[#*_`>|~]/g, '').replace(/\s+/g, ' ').trim();
    if (!/[\p{L}\p{N}]/u.test(clean)) return;
    this.sentFirst = true;
    this.pieces.push(clean);
    this.make();
  }
  /** Ask the server for the audio of each piece in order, one at a time (the speech engine is busy anyway). */
  async make() {
    if (this.making) return;
    this.making = true;
    while (!this.cancelled && this.made.length < this.pieces.length) {
      const i = this.made.length, slot = {};
      slot.audio = fetch('/api/voice/speak', { method: 'POST', credentials: 'same-origin', signal: this.ac.signal,
        headers: { 'content-type': 'application/json', 'x-nexus': '1' }, body: JSON.stringify({ text: this.pieces[i] }) })
        .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText); return r.blob(); });
      this.made.push(slot);
      this.wake?.();
      await slot.audio.catch(() => {});
    }
    this.making = false;
  }
  end(full) {
    if (this.cancelled) return;
    if (!this.got) this.push(full || ''); // nothing streamed (council, saved output): speak the final answer
    this.text += this.inFence ? '' : this.buf; this.buf = '';
    this.ended = true; this.cut(true); this.wake?.();
  }
  async play() {
    for (let i = 0; ; i++) {
      while (!this.cancelled && i >= this.made.length && !(this.ended && i >= this.pieces.length)) await new Promise((r) => { this.wake = r; });
      if (this.cancelled || i >= this.made.length) break;
      let blob;
      try { blob = await this.made[i].audio; } catch (err) { if (!this.cancelled) toast('Voice', err.message); break; }
      if (this.cancelled) break;
      const url = URL.createObjectURL(blob);
      ttsAudio?.pause();
      ttsAudio = new Audio(url);
      if (i === 0 && LIVE.on) $('#core-state').textContent = 'SPEAKING';
      await new Promise((resolve) => { this.stopNow = resolve; ttsAudio.onended = ttsAudio.onerror = resolve; ttsAudio.play().catch(resolve); });
      URL.revokeObjectURL(url);
    }
    if (S.speaking === this) S.speaking = null;
    this.finish();
  }
  cancel() {
    if (this.cancelled) return;
    this.cancelled = true; this.ac.abort();
    if (this.stopNow) { ttsAudio?.pause(); this.stopNow(); }
    this.wake?.();
  }
}

// ================= live voice: OpenAI Realtime (WebRTC) or local Whisper + Kokoro =================
const LIVE = { on: false, stopFns: [], turn: null };
function renderVoice() {
  const v = S.state.voice;
  if (!v) return;
  $('#voice-mode').value = v.mode;
  $('#voice-name').innerHTML = v.voices.map((n) => `<option ${n === v.voice ? 'selected' : ''}>${esc(n)}</option>`).join('');
  $('#voice-name-wrap').classList.toggle('hidden', v.mode !== 'realtime');
  $('#voice-profile-wrap').classList.toggle('hidden', v.mode !== 'voicestudio');
  $('#voice-steps-wrap').classList.toggle('hidden', v.mode !== 'voicestudio');
  $('#voice-steps').value = String(v.studio.steps);
  const turnBased = v.mode === 'voicestudio' || v.mode === 'local';
  $('#voice-turn-wrap').classList.toggle('hidden', !turnBased);
  const ps = $('#voice-pause');
  if (![...ps.options].some((o) => o.value === String(v.pauseMs))) ps.insertAdjacentHTML('beforeend', `<option value="${v.pauseMs}">${v.pauseMs / 1000} s</option>`);
  ps.value = String(v.pauseMs);
  $('#voice-interrupt').checked = !!v.interrupt;
  $('#voice-fast').checked = !!v.fastRoute;
  if (v.mode === 'voicestudio') loadStudioVoices();
  $('#voice-line').innerHTML = v.mode === 'realtime'
    ? (v.realtimeReady ? `Ready: ${esc(v.model)}, voice ${esc(v.voice)}. Tap LIVE and talk; interrupt any time. It can run your skills, read their outputs, search your notes and hand hard questions to Claude. Billed by OpenAI per minute.`
      : `Needs <code>${esc(v.realtimeKeyEnv)}</code> (an OpenAI API key) on the GodEye computer. The installer asks for it.`)
    : v.mode === 'local'
      ? `Speech-to-text: <code>${esc(v.stt || 'not set')}</code><br>Text-to-speech: <code>${esc(v.tts || 'not set')}</code><br>Tap LIVE and talk; it answers when you pause. Answers to typed messages use this voice too when "Speak answers" is on.`
      : v.mode === 'voicestudio'
        ? `Speaks in your VoiceStudio voice (<code>${esc(v.studio.url)}</code>)${v.studio.listens ? ' and listens through VoiceStudio' : `; listens through <code>${esc(v.stt || 'not set')}</code>`}. Keep the VoiceStudio app open on the GodEye computer. Tap LIVE and talk; it answers when you pause. Answers to typed messages use this voice too when "Speak answers" is on.`
      : 'Uses the browser\'s own speech. Tap 🎙 to talk, or turn on the wake word. Pick another mode for hands-free live voice.';
  const btn = $('#live');
  btn.classList.toggle('on', LIVE.on);
  btn.title = v.mode === 'browser' ? 'Push to talk (choose a live voice mode in Systems → Voice)' : LIVE.on ? 'End live voice' : 'Start live voice';
  $('span', btn).textContent = LIVE.on ? 'End live talk' : 'Tap to talk';
  $('#voice-state').textContent = LIVE.on ? 'Live' : v.mode === 'browser' ? 'Push to talk' : 'Tap to talk';
  $('#voice-state').classList.toggle('on', LIVE.on);
  $('#voice-mode-line').textContent = { browser: 'Browser · speech', realtime: `OpenAI Realtime · ${v.voice}`, local: 'Whisper / Kokoro · local speech', voicestudio: 'VoiceStudio · your voice' }[v.mode] || v.mode;
  $('#voice-hint').textContent = v.mode === 'realtime' ? 'Tap to talk and interrupt any time. Escape ends.'
    : v.mode === 'browser' ? 'Tap to talk for one message. Escape cancels.' : 'Tap to talk, then pause to send. Escape cancels.';
  updateChips();
}
// ================= full control and the morning briefing =================
function renderControl() {
  const c = S.state.control;
  if (!c) return;
  $('#t-control').checked = c.full;
  $('#control-box').classList.toggle('on', c.full);
  $('#control-line').innerHTML = c.full
    ? `ON: agents run commands, open apps and change files anywhere on this computer (from <code>${esc(c.home)}</code>) without asking. Destructive commands (formatting, wiping drives, shutting down) still ask on your devices. Every command is listed below and saved in <code>data/control-log.jsonl</code>.`
    : 'Off: agents work only inside the GodEye workspace and vault, and each command needs your approval.';
  $('#control-log').innerHTML = (c.recent || []).map((e) => `<li><span class="mono small">${esc(e.command)}</span><span class="dim small">${e.exit ? '✗ ' + e.exit : '✓'} · ${new Date(e.at).toLocaleTimeString()} · ${esc(e.source || '')}</span></li>`).join('');
}
$('#t-control').onchange = async (e) => {
  const on = e.target.checked;
  if (on && !confirm('Give GodEye full control of this computer?\n\nIts agents will run commands, open apps and read, change or delete files anywhere you can, without asking first. ' +
    'Only destructive commands (formatting, wiping drives, shutting down) will still ask.\n\nAnyone signed in to GodEye can use this. Turn it on only on a computer you own.')) { e.target.checked = false; return; }
  try { S.state.control = await api('/api/control', { method: 'POST', body: { full: on } }); renderControl(); renderPills(); toast('Full control', on ? 'On' : 'Off'); }
  catch (err) { e.target.checked = !on; toast('Full control', err.message); }
};

function renderBriefing() {
  const b = S.state.briefing;
  if (!b) return;
  $('#brief-on').checked = b.on;
  if (document.activeElement !== $('#brief-time')) $('#brief-time').value = b.time;
  $('#brief-host').checked = b.host;
  $('#brief-screens').checked = b.screens;
  $('#brief-skill').innerHTML = (S.state.skills || []).map((s) => `<option value="${esc(s.id)}" ${s.id === b.skill ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  const where = [b.host && 'this computer\'s speakers', b.screens && 'open screens'].filter(Boolean).join(' and ') || 'a notification only';
  const ls = b.lastSpoken || {};
  $('#brief-line').innerHTML = (b.on ? `Every day at <b>${esc(b.time)}</b> GodEye prepares your brief and reads it on ${where}, with a notification on your phone. The computer must be on and awake then.` : 'Off.') +
    (ls.at ? `<br>Last read ${new Date(ls.at).toLocaleString()}${ls.via ? ` (${esc(ls.via === 'system' ? 'system voice' : ls.via)})` : ''}${ls.error ? ` · <span class="warn">${esc(ls.error)}</span>` : ''}.` : '');
}
async function setBriefing(body) {
  try { S.state.briefing = await api('/api/briefing', { method: 'POST', body }); renderBriefing(); }
  catch (err) { toast('Briefing', err.message); renderBriefing(); }
}
$('#brief-on').onchange = (e) => setBriefing({ on: e.target.checked });
$('#brief-time').onchange = (e) => e.target.value && setBriefing({ time: e.target.value });
$('#brief-skill').onchange = (e) => setBriefing({ skill: e.target.value });
$('#brief-host').onchange = (e) => setBriefing({ host: e.target.checked });
$('#brief-screens').onchange = (e) => setBriefing({ screens: e.target.checked });
$('#brief-now').onclick = async () => {
  try { await api('/api/briefing/run', { method: 'POST' }); toast('Briefing', 'Preparing it now; it will be read aloud when ready.'); }
  catch (err) { toast('Briefing', err.message); }
};
$('#brief-test').onclick = () => api('/api/briefing/say', { method: 'POST', body: {} }).catch((err) => toast('Briefing', err.message));

async function setVoice(body) {
  try { const r = await api('/api/settings', { method: 'POST', body }); S.state.voice = r.voice; renderVoice(); }
  catch (err) { toast('Voice', err.message); }
}
$('#voice-mode').onchange = (e) => { if (LIVE.on) stopLive(); setVoice({ voiceMode: e.target.value }); };
$('#voice-name').onchange = (e) => setVoice({ voiceName: e.target.value });
$('#voice-profile').onchange = (e) => setVoice({ voiceProfile: e.target.value });
$('#voice-steps').onchange = (e) => setVoice({ voiceSteps: Number(e.target.value) });
$('#voice-pause').onchange = (e) => setVoice({ voicePause: Number(e.target.value) });
$('#voice-interrupt').onchange = (e) => setVoice({ voiceInterrupt: e.target.checked });
$('#voice-fast').onchange = (e) => setVoice({ voiceFastRoute: e.target.checked });
let studioVoices = null; // null = not loaded yet
async function loadStudioVoices(force) {
  const sel = $('#voice-profile');
  const fill = () => {
    const cur = S.state.voice.studio.profileId;
    const opts = [`<option value="">VoiceStudio's choice (bound or default voice)</option>`,
      ...(studioVoices || []).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.kind ? ` · ${esc(p.kind)}` : ''}</option>`)];
    if (cur && !(studioVoices || []).some((p) => p.id === cur)) opts.push(`<option value="${esc(cur)}">${esc(cur)}</option>`);
    sel.innerHTML = opts.join('');
    sel.value = cur || '';
  };
  if (studioVoices && !force) return fill();
  studioVoices = [];
  fill();
  try { studioVoices = await api('/api/voice/studio/voices'); }
  catch (err) { studioVoices = null; $('#voice-line').innerHTML += `<br><span class="warn">VoiceStudio: ${esc(err.message)}</span>`; return; }
  fill();
}
$('#live').onclick = () => (LIVE.on ? stopLive() : startLive());

async function startLive() {
  const v = S.state.voice;
  if (v.mode === 'browser') {
    if (!localStorage.liveHint) { localStorage.liveHint = '1'; toast('Live voice', 'Choose OpenAI Realtime, Whisper + Kokoro or VoiceStudio in Systems → Voice for hands-free talk. Using push-to-talk now.'); }
    return $('#mic').click();
  }
  if (!navigator.mediaDevices?.getUserMedia) return void offerSecure('Live voice');
  if (S.busy) return toast('Live voice', 'Wait for the current answer to finish.');
  stopWakeWord(); rec?.stop();
  LIVE.on = true; LIVE.turn = null;
  $('#live').classList.add('connecting'); renderVoice();
  goView('hud');
  try {
    if (v.mode === 'realtime') await startRealtime(); else await startLocalLive();
    $('#core-state').textContent = 'LIVE';
    $('#core-sub').textContent = v.mode === 'realtime' ? 'listening · interrupt any time' : 'listening · pause to send';
    navigator.vibrate?.(40);
  } catch (err) {
    toast('Live voice', err.name === 'NotAllowedError' ? 'Microphone permission was denied.' : err.message);
    stopLive();
  } finally { $('#live').classList.remove('connecting'); }
}
function stopLive() {
  LIVE.on = false;
  for (const f of LIVE.stopFns.splice(0)) { try { f(); } catch { /* already closed */ } }
  S.speaking?.cancel(); ttsAudio?.pause();
  setBusyLabelIfIdle();
  renderVoice();
  if (S.wake) startWakeWord();
}
// Drive the reactor from a sound level, so the core visibly listens and speaks.
function meter(stream, gain = 6) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const an = ctx.createAnalyser(); an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  const level = () => { an.getFloatTimeDomainData(buf); let sum = 0; for (const x of buf) sum += x * x; return Math.sqrt(sum / buf.length); };
  const iv = setInterval(() => { S.energy = Math.max(S.energy, Math.min(1.4, 0.2 + level() * gain)); }, 60);
  LIVE.stopFns.push(() => { clearInterval(iv); ctx.close(); });
  return level;
}
// Show a spoken line in the console as it is said.
function liveLine(role, text, append = false) {
  openTranscript(true);
  if (!S.history.length && !$('#log .msg.voice')) $('#log').innerHTML = '';
  const key = role === 'user' ? 'userEl' : 'asstEl';
  LIVE.turn ||= {};
  if (!LIVE.turn[key]) {
    LIVE.turn[key] = msgEl(role, role === 'user' ? ` You · ${esc(S.state.me.name)}` : ' GodEye · live');
    LIVE.turn[key].classList.add('voice');
  }
  const t = LIVE.turn;
  t[role] = append ? (t[role] || '') + text : text;
  $('.body', t[key]).innerHTML = role === 'user' ? esc(t[role]) : md(t[role]);
  scrollLog();
}
async function saveExchange() {
  const t = LIVE.turn;
  if (!t?.user || t.user === '…' || !t.assistant || !t.done) return;
  LIVE.turn = null;
  try {
    const r = await api('/api/voice/exchange', { method: 'POST', body: { threadId: S.threadId, user: t.user, assistant: t.assistant } });
    if (r.threadId !== S.threadId) { setThread(r.threadId); renderThreads(); }
    S.history.push({ role: 'user', content: `🎙 ${t.user}` }, { role: 'assistant', content: t.assistant });
  } catch { /* the conversation still happened; saving is best effort */ }
}

async function startRealtime() {
  const sess = await api('/api/voice/realtime/session', { method: 'POST', body: { voice: S.state.voice.voice } });
  if (!LIVE.on) return;
  const pc = new RTCPeerConnection();
  LIVE.stopFns.push(() => pc.close());
  const out = new Audio(); out.autoplay = true; out.playsInline = true;
  LIVE.stopFns.push(() => { out.srcObject = null; });
  pc.ontrack = (e) => { out.srcObject = e.streams[0]; meter(e.streams[0], 5); };
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  LIVE.stopFns.push(() => mic.getTracks().forEach((t) => t.stop()));
  if (!LIVE.on) return;
  meter(mic, 4);
  pc.addTrack(mic.getAudioTracks()[0], mic);
  const dc = pc.createDataChannel('oai-events');
  dc.onmessage = (m) => onRealtimeEvent(JSON.parse(m.data), dc);
  pc.onconnectionstatechange = () => { if (['failed', 'disconnected'].includes(pc.connectionState) && LIVE.on) { toast('Live voice', 'Connection lost.'); stopLive(); } };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  const r = await fetch(sess.callsUrl, { method: 'POST', body: offer.sdp, headers: { authorization: `Bearer ${sess.value}`, 'content-type': 'application/sdp' } });
  if (!r.ok) throw new Error(`OpenAI Realtime did not connect (${r.status}): ${(await r.text()).slice(0, 200)}`);
  await pc.setRemoteDescription({ type: 'answer', sdp: await r.text() });
  // Hang up by itself after 10 quiet minutes, so a forgotten session does not keep billing.
  let last = Date.now();
  dc.addEventListener('message', () => { last = Date.now(); });
  const idle = setInterval(() => { if (Date.now() - last > 600000) { toast('Live voice', 'Ended after 10 quiet minutes.'); stopLive(); } }, 15000);
  LIVE.stopFns.push(() => clearInterval(idle));
}
async function onRealtimeEvent(e, dc) {
  switch (e.type) {
    case 'input_audio_buffer.speech_started':
      $('#core-state').textContent = 'LISTENING';
      if (LIVE.turn?.asstEl) { LIVE.turn.done = true; saveExchange(); LIVE.turn = null; } // the user interrupted: start a new turn
      if (!LIVE.turn?.userEl) liveLine('user', '…'); // hold the place, so the words appear above the answer
      break;
    case 'conversation.item.input_audio_transcription.completed':
      if (e.transcript?.trim()) { liveLine('user', e.transcript.trim()); saveExchange(); }
      break;
    case 'response.output_audio_transcript.delta': case 'response.audio_transcript.delta':
      $('#core-state').textContent = 'SPEAKING';
      liveLine('assistant', e.delta, true);
      break;
    case 'response.function_call_arguments.done': {
      let args = {};
      try { args = JSON.parse(e.arguments || '{}'); } catch { /* bad JSON: send empty args */ }
      $('#core-state').textContent = `TOOL: ${e.name.toUpperCase()}`;
      LIVE.turn ||= {};
      const host = LIVE.turn.asstEl || (liveLine('assistant', ''), LIVE.turn.asstEl);
      const tr = document.createElement('div'); tr.className = 'trace tool'; tr.textContent = `⚙ ${e.name} ${JSON.stringify(args)}`;
      $('.extra', host).append(tr); scrollLog();
      const { output } = await api('/api/voice/tool', { method: 'POST', body: { name: e.name, args, threadId: S.threadId } })
        .catch((err) => ({ output: `The tool failed: ${err.message}` }));
      if (dc.readyState !== 'open') return;
      dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: e.call_id, output } }));
      dc.send(JSON.stringify({ type: 'response.create' }));
      break;
    }
    case 'response.done':
      if (LIVE.turn) { LIVE.turn.done = true; saveExchange(); }
      if (LIVE.on) $('#core-state').textContent = 'LIVE';
      break;
    case 'error':
      toast('Live voice', e.error?.message || 'Realtime error');
      break;
  }
}

async function startLocalLive() {
  const v = S.state.voice;
  if (v.mode === 'local' && !v.localReady) throw new Error('Set the speech-to-text and text-to-speech servers in config/godeye.json (voice.local).');
  if (!window.MediaRecorder) throw new Error('This browser cannot record audio.');
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  LIVE.stopFns.push(() => mic.getTracks().forEach((t) => t.stop()));
  const level = meter(mic, 6);
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  let recorder = null, chunks = [], speaking = false, startedAt = 0, quietSince = 0, busy = false, noise = 0.01, talkingOver = 0;
  const handle = async (blob, ms) => {
    try {
      if (ms < 500 || blob.size < 1500) return;
      $('#core-state').textContent = 'TRANSCRIBING';
      const audio = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      const { text } = await api('/api/voice/transcribe', { method: 'POST', body: { audio, mime: blob.type || mime } });
      if (!LIVE.on || !text || text.length < 2) return;
      const answer = await send(text);
      if (!LIVE.on || !answer) return;
      if (S.lastQueue) await S.lastQueue.done; // already spoken (or speaking) sentence by sentence
      else { $('#core-state').textContent = 'SPEAKING'; await speakAsync(answer); }
    } catch (err) { toast('Live voice', err.message); }
    finally { busy = false; if (LIVE.on && !speaking) $('#core-state').textContent = 'LIVE'; }
  };
  const iv = setInterval(() => {
    if (!LIVE.on) return;
    const l = level(), now = Date.now();
    if (busy) {
      // Interrupt by talking: a loud, steady voice while the answer plays stops it and starts a new turn.
      // The bar is high and needs a third of a second, so the answer's own sound from the speaker does not count.
      const q = S.lastQueue;
      if (S.state.voice.interrupt && q && !q.cancelled && ttsAudio && !ttsAudio.paused && l > Math.max(0.08, noise * 8)) {
        if (!talkingOver) talkingOver = now;
        else if (now - talkingOver > 300) { talkingOver = 0; q.cancel(); S.busy?.abort(); busy = false; } // and listen at once
      } else talkingOver = 0;
      if (busy) return;
    }
    const loud = l > Math.max(0.02, noise * 3);
    if (!speaking) {
      if (!loud) { noise = noise * 0.95 + l * 0.05; return; }
      speaking = true; startedAt = now; quietSince = 0; chunks = [];
      recorder = new MediaRecorder(mic, mime ? { mimeType: mime } : {});
      recorder.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      recorder.onstop = () => handle(new Blob(chunks, { type: recorder.mimeType || mime }), recorder.spokeMs);
      recorder.start();
      $('#core-state').textContent = 'LISTENING';
    } else if (loud) quietSince = 0;
    else if (!quietSince) quietSince = now;
    else if (now - quietSince > (S.state.voice.pauseMs || 700) || now - startedAt > 30000) {
      speaking = false; busy = true; recorder.spokeMs = (quietSince || now) - startedAt; recorder.stop();
    }
  }, 50);
  LIVE.stopFns.push(() => { clearInterval(iv); if (recorder?.state === 'recording') { recorder.onstop = null; recorder.stop(); } });
}
$('#mic').onclick = () => {
  if (!SR) return toast('Voice', 'Speech recognition is not available in this browser. Try Chrome, Edge or Safari.');
  if (rec) { rec.stop(); return; }
  if (!window.isSecureContext && secureUrl()) return void offerSecure('The microphone');
  unlockSpeech();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  stopWakeWord();
  rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
  $('#mic').classList.add('live'); $('#core-state').textContent = 'LISTENING';
  let final = '';
  rec.onresult = (e) => {
    let interim = '';
    for (const r of e.results) (r.isFinal ? (final = r[0].transcript) : (interim += r[0].transcript));
    $('#prompt').value = final || interim; autosize();
  };
  rec.onend = () => {
    rec = null; $('#mic').classList.remove('live'); setBusyLabelIfIdle();
    if (final.trim()) { $('#prompt').value = ''; send(final); }
    if (S.wake) startWakeWord();
  };
  rec.onerror = (e) => toast('Voice', e.error);
  rec.start();
};
function startWakeWord() {
  if (!SR) { toast('Wake word', 'Speech recognition is not available in this browser.'); return; }
  if (wakeRec || rec) return;
  wakeRec = new SR(); wakeRec.continuous = true; wakeRec.interimResults = false; wakeRec.lang = navigator.language || 'en-US';
  wakeRec.onresult = (e) => {
    const said = e.results[e.results.length - 1][0].transcript.trim();
    const m = said.match(/^(?:hey |ok |okay )?(?:god ?eye|god i|good eye|claude|cloud|clawed|klaud|claud)[,.!]?\s*(.*)$/i);
    if (!m) return;
    if (m[1]) send(m[1]); else { stopWakeWord(); $('#mic').click(); }
  };
  const started = Date.now();
  wakeRec.onend = () => {
    const was = wakeRec; wakeRec = null;
    if (!S.wake || !was || rec || document.hidden) return;
    wakeFails = Date.now() - started < 3000 ? wakeFails + 1 : 0;
    if (wakeFails >= 4) {
      S.wake = false; localStorage.wake = '0'; wakeFails = 0; renderSystem();
      return toast('Wake word', IS_IOS ? 'iPhone and iPad stop always-on listening. Tap the mic instead, or use the Siri shortcut in the README.' : 'This browser keeps stopping the microphone. Tap the mic instead.');
    }
    setTimeout(startWakeWord, 400 * 2 ** wakeFails);
  };
  wakeRec.onerror = (e) => { if (e.error === 'not-allowed') { S.wake = false; localStorage.wake = '0'; renderSystem(); toast('Wake word', 'Microphone permission denied.'); } };
  try { wakeRec.start(); } catch { wakeRec = null; }
}
function stopWakeWord() { const w = wakeRec; wakeRec = null; w?.abort(); }

// ================= views: HUD, Dashboard, Systems (Android back button moves between them) =================
const VIEW_ALIAS = { console: 'hud', links: 'ops', skills: 'dash' };
function goView(view, push = true) {
  view = VIEW_ALIAS[view] || view;
  const cur = $('.view.show')?.dataset.view;
  $$('[data-go]').forEach((x) => x.classList.toggle('active', x.dataset.go === view));
  $$('.view').forEach((c) => c.classList.toggle('show', c.dataset.view === view));
  if (view !== 'hud') openTranscript(false, true);
  if (push && view !== cur) {
    // The HUD is the root: the back button returns there, and from there it leaves the app.
    view === 'hud' ? history.back() : cur === 'hud' ? history.pushState({ view }, '') : history.replaceState({ view }, '');
  }
}
$$('[data-go]').forEach((b) => b.onclick = () => goView(b.dataset.go));
window.addEventListener('popstate', (e) => {
  const open = $('dialog[open]');
  if (open) { open.close(); return; }
  if ($('.hud-center.open') && mobileMQ.matches) { openTranscript(false); return; }
  goView(e.state?.view || 'hud', false);
});
const isField = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range'].includes(el.type)) || el.tagName === 'SELECT');
document.addEventListener('focusin', (e) => { if (isField(e.target)) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('typing'); }, 50));

// ================= launch actions: share target, app-icon shortcuts =================
(() => {
  const q = new URLSearchParams(location.search);
  const shared = ['share_title', 'share_text', 'share_url'].map((k) => q.get(k)).filter(Boolean);
  const launch = { action: q.get('action'), view: q.get('view'), shared: shared.join('\n') };
  if (launch.action || launch.view || launch.shared) sessionStorage.setItem('launch', JSON.stringify(launch));
  if (location.search) history.replaceState(null, '', '/' + location.hash);
})();
function runLaunchAction() {
  const raw = sessionStorage.getItem('launch');
  if (!raw) return;
  sessionStorage.removeItem('launch');
  const l = JSON.parse(raw);
  if (l.shared) {
    goView('hud', false);
    const p = $('#prompt');
    p.value = (p.value ? p.value + '\n' : '') + l.shared + '\n\n';
    autosize(); p.focus();
    toast('Shared into GodEye', 'Add what you want done with it, then Send.');
  } else if (l.action === 'voice') {
    goView('hud', false);
    $('#mic').click();
  } else if (l.action === 'mission') {
    goView('ops');
    $('#mission-form').classList.remove('hidden');
    $('#m-goal').focus();
  } else if (l.view === 'ops') {
    goView('ops');
  } else if (l.view === 'skills' || l.view === 'dash') {
    goView('dash');
  }
}

// ================= install as an app (Android Chrome, desktop Chrome/Edge) =================
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#install-app').classList.remove('hidden');
});
if (IS_IOS && !IS_STANDALONE) {
  $('#install-app').textContent = 'Add to Home Screen';
  $('#install-app').classList.remove('hidden');
  if (!localStorage.iosHint) {
    localStorage.iosHint = '1';
    setTimeout(() => S.state && toast('Install GodEye', 'Open Systems → Add to Home Screen for full screen and notifications.'), 1500);
  }
}
$('#install-app').onclick = async () => {
  if (IS_IOS && !installPrompt) return $('#ios-install').showModal();
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#install-app').classList.add('hidden');
};
window.addEventListener('appinstalled', () => toast('Installed', 'GodEye is now in your app drawer.'));
function tick() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  $('#clock').innerHTML = `${p(d.getHours())}:${p(d.getMinutes())}<small>:${p(d.getSeconds())}</small>`;
  const day = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  if ($('#date').textContent !== day) { $('#date').textContent = day; $('#dash-date').textContent = day; }
  if (S.state && d.getSeconds() === 0) renderToday();
}
tick(); setInterval(tick, 1000);

// ================= HUD: state chips, transcript, vitals, week, directives, documents =================
const pad2 = (n) => String(n).padStart(2, '0');
const WORKING = /^(THINKING|EXECUTING|CONVENING|TOOL|FUSING|FAST LANE|DEEP THINK|RECALLING|AWAITING)/;
function currentMood() {
  const st = $('#core-state').textContent;
  if (Date.now() - S.errorAt < 5000) return 'error';
  if (st === 'SPEAKING') return 'speaking';
  if (/^(LISTENING|TRANSCRIBING|LIVE)/.test(st)) return 'listening';
  if (WORKING.test(st) || S.busy) return 'working';
  return 'idle';
}
function updateChips() {
  const m = S.mood = currentMood();
  $$('#state-chips [data-chip]').forEach((c) => c.classList.toggle('on', c.dataset.chip === m || (c.dataset.chip === 'auto' && LIVE.on)));
  $('#core-mood').textContent = m.toUpperCase();
  $('#core-led').className = `core-led ${m}`;
}
new MutationObserver(updateChips).observe($('#core-state'), { childList: true, characterData: true, subtree: true });
setInterval(updateChips, 1000);
$('#state-chips').onclick = (e) => { if (e.target.dataset.chip === 'auto') $('#live').click(); };

S.motionOff = localStorage.motion === 'off';
const motionLabel = () => { $('#pause-motion').textContent = S.motionOff ? 'Resume motion' : 'Pause motion'; };
$('#pause-motion').onclick = () => { S.motionOff = !S.motionOff; localStorage.motion = S.motionOff ? 'off' : 'on'; motionLabel(); };
motionLabel();

// The transcript slides up over the core. On a phone it fills the screen and the back button closes it.
const mobileMQ = matchMedia('(max-width: 900px)');
function placePrompt() {
  const slot = $(mobileMQ.matches && $('.hud-center').classList.contains('open') ? '#prompt-slot-mobile' : '#prompt-slot');
  if ($('#prompt-form').parentElement !== slot) slot.append($('#prompt-form'));
}
function openTranscript(on, quiet = false) {
  const c = $('.hud-center');
  if (c.classList.contains('open') === on) return;
  c.classList.toggle('open', on);
  $('#transcript-btn').classList.toggle('primary', on);
  if (on && mobileMQ.matches && !quiet) history.pushState({ view: 'hud', transcript: true }, '');
  placePrompt();
  if (on) scrollLog();
}
mobileMQ.addEventListener?.('change', placePrompt);
placePrompt();
$('#transcript-btn').onclick = () => { const open = $('.hud-center').classList.contains('open'); open ? closeTranscript() : openTranscript(true); };
function closeTranscript() { if (mobileMQ.matches && history.state?.transcript) history.back(); else openTranscript(false); }
$('#transcript-close').onclick = closeTranscript;

// Terminal drawer above the dock.
function toggleTerm(on = !$('#app').classList.contains('term-open')) {
  $('#app').classList.toggle('term-open', on);
  $('#term-drawer').setAttribute('aria-hidden', String(!on));
  if (on && S.state?.terminal) setTimeout(() => $('#term-cmd').focus(), 60);
}
$('#dock-term').onclick = () => toggleTerm();
$('#term-hide').onclick = () => toggleTerm(false);
$('#dock-newterm').onclick = $('#open-term').onclick = $('#pill-term').onclick = () => toggleTerm(true);
$('#dock-talk').onclick = () => $('#live').click();
$('#dock-vault').onclick = $('#pill-vault').onclick = () => showPanel('#vault-panel');
$('#voice-more').onclick = () => showPanel('#voice-panel');
$('#browse-skills').onclick = $('#directives-more').onclick = () => goView('dash');
$('#more-workflows').onclick = () => showPanel('#skills-panel');
$('#today-open').onclick = () => openVaultFile('TODAY.md');

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('dialog[open]')) return;
  if (LIVE.on) stopLive();
  else if (rec) rec.abort();
  else if (S.busy) S.busy.abort();
  else if ($('#app').classList.contains('term-open')) toggleTerm(false);
  else if ($('.hud-center.open')) closeTranscript();
});

// System vitals: sparklines from the telemetry the server sends every few seconds.
function pushVitals(t) {
  const v = S.vitals;
  v.cpu.push(Math.min(1, t.load / t.cpus)); v.mem.push(t.memUsed / t.memTotal);
  for (const k of ['cpu', 'mem']) if (v[k].length > 48) v[k].shift();
  renderVitals();
}
function spark(c, data) {
  const dpr = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;
  c.width = w * dpr; c.height = h * dpr;
  const x = c.getContext('2d'); x.scale(dpr, dpr);
  const pts = data.map((v, i) => [data.length > 1 ? (i / (data.length - 1)) * w : w, h - 2 - Math.min(1, v) * (h - 4)]);
  if (pts.length === 1) pts.unshift([0, pts[0][1]]);
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(60,230,214,.35)'); g.addColorStop(1, 'rgba(60,230,214,0)');
  x.beginPath(); pts.forEach(([px, py], i) => x[i ? 'lineTo' : 'moveTo'](px, py)); x.lineTo(w, h); x.lineTo(pts[0][0], h); x.closePath(); x.fillStyle = g; x.fill();
  x.beginPath(); pts.forEach(([px, py], i) => x[i ? 'lineTo' : 'moveTo'](px, py)); x.strokeStyle = '#3ce6d6'; x.lineWidth = 1.4; x.stroke();
  const [lx, ly] = pts[pts.length - 1];
  x.beginPath(); x.arc(lx - 2, ly, 2.4, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill();
}
function renderVitals() {
  const t = S.state?.telemetry;
  if (!t) return;
  if (!S.vitals.cpu.length) { S.vitals.cpu.push(Math.min(1, t.load / t.cpus)); S.vitals.mem.push(t.memUsed / t.memTotal); }
  $('#vit-cpu').textContent = `${Math.round(Math.min(1, t.load / t.cpus) * 100)}%`;
  $('#vit-mem').textContent = `${(t.memUsed / 2 ** 30).toFixed(1)}G`;
  $('#vit-missions').textContent = t.activeMissions;
  $('#vit-missions-t').textContent = t.activeMissions ? `${t.activeMissions} running` : 'idle';
  const up = t.uptime / 3600;
  $('#vit-up').textContent = `up ${up >= 48 ? `${Math.round(up / 24)}d` : `${up.toFixed(1)}h`}`;
  spark($('#spark-cpu'), S.vitals.cpu); spark($('#spark-mem'), S.vitals.mem);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function renderActivity() {
  const st = S.state, a = st.activity || { days: Array(7).fill(0), total: 0 };
  const max = Math.max(1, ...a.days);
  const names = a.days.map((_, i) => DAYS[new Date(Date.now() - (6 - i) * 86400000).getDay()]);
  const bars = (full) => a.days.map((n, i) => `<div class="${i === 6 ? 'today' : ''}" title="${names[i]}: ${n}">${full ? `<b>${n}</b>` : ''}
    <i style="height:${Math.max(2, (n / max) * (full ? 72 : 78))}%"></i><span>${full ? names[i] : names[i][0]}</span></div>`).join('');
  $('#week-bars').innerHTML = bars(false);
  $('#week-total').textContent = a.total;
  $('#week-today').textContent = `today ${a.days[6]}`;
  $('#dash-week').innerHTML = bars(true);
  $('#dash-week-total').textContent = `${a.total} answers & skill runs`;
  const v = st.vault || {}, online = st.devices.filter((d) => d.online).length, running = st.missions.filter((m) => m.status === 'running').length;
  $('#dash-stats').innerHTML = [
    [st.threads.length, 'Conversations', 'shared by all your devices'],
    [v.wiki ?? 0, 'Wiki pages', 'in your second brain'],
    [v.outputs ?? 0, 'Skill outputs', `${(st.skills || []).length} skills ready`],
    [`${online}/${st.devices.length}`, 'Devices online', `${running} mission${running === 1 ? '' : 's'} running`],
  ].map(([n, l, s]) => `<div class="card stat-card"><span>${l}</span><b>${esc(n)}</b><small>${esc(s)}</small></div>`).join('');
  const r = (st.skillRuns || []).find((x) => x.status === 'done');
  $('#dash-latest').dataset.run = r?.id || '';
  $('#dash-latest').innerHTML = r
    ? `<span class="tag">Latest output</span><h4>${esc(r.name)}</h4><p>${esc(r.preview || '')}</p><span class="open">Open · ${ago(r.finishedAt)} →</span>`
    : '<span class="tag">Latest output</span><h4>Nothing yet</h4><p>Run a workflow below. Its report lands here and in your vault.</p>';
}
$('#dash-latest').onclick = () => { const id = $('#dash-latest').dataset.run; if (id) openRun(id); };

let todayTimer = 0;
function refreshToday() {
  clearTimeout(todayTimer);
  todayTimer = setTimeout(async () => {
    try { const { activity: a, ...t } = await api('/api/today'); S.state.activity = a; S.state.today = t; renderToday(); renderActivity(); } catch { /* offline */ }
  }, 800);
}
function renderToday() {
  const t = S.state.today;
  if (!t) return;
  const open = t.tasks.filter((x) => !x.done);
  const box = (x, id) => `<input type="checkbox" class="check" id="${id}" data-line="${x.line}" data-text="${esc(x.text)}" ${x.done ? 'checked' : ''}><label for="${id}">${esc(x.text)}</label>`;
  $('#directives').innerHTML = open.slice(0, 3).map((x, i) => `<li><span class="n">${pad2(i + 1)}</span>${box(x, `dir-${x.line}`)}</li>`).join('')
    || `<li class="dim small">${t.tasks.length ? 'All directives done.' : 'No tasks yet.'} Add some in the Dashboard.</li>`;
  $('#dash-tasks').innerHTML = t.tasks.map((x) => `<li class="${x.done ? 'done' : ''}">${box(x, `task-${x.line}`)}</li>`).join('')
    || '<li class="empty">No tasks. Add one below.</li>';
  $('#task-count').textContent = t.tasks.length ? `${t.tasks.length - open.length}/${t.tasks.length} done` : '';
  const d = new Date(), hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  let now = -1;
  t.schedule.forEach((x, i) => { if (x.time <= hm) now = i; });
  $('#dash-schedule').innerHTML = t.schedule.map((x, i) => `<li class="${i < now ? 'past' : i === now ? 'now' : ''}"><time>${esc(x.time)}</time><span>${esc(x.text)}</span></li>`).join('')
    || '<li class="empty">Nothing scheduled. Add lines like "- 09:30 Standup" to TODAY.md, or use Plan today.</li>';
  const h = t.headlines;
  const brief = (S.state.skills || []).find((s) => s.id === 'morning-brief') || (S.state.skills || []).find((s) => /brief/.test(s.id));
  $('#headlines-at').textContent = h?.items.length ? ago(h.at) : '';
  $('#dash-headlines').innerHTML = h?.items.length ? h.items.map((x) => `<li data-run="${esc(h.run)}">${esc(x)}</li>`).join('')
    : `<li class="empty">${brief ? `<button type="button" data-skill="${esc(brief.id)}">Run ${esc(brief.name)}</button> to fill this in.` : 'Make a "Morning brief" skill and its bullet points show up here.'}</li>`;
}
async function toggleTask(el) {
  try { Object.assign(S.state.today, await api('/api/today/toggle', { method: 'POST', body: { line: Number(el.dataset.line), text: el.dataset.text } })); renderToday(); }
  catch (err) { toast('Tasks', err.message); refreshToday(); }
}
$('#directives').onchange = $('#dash-tasks').onchange = (e) => { if (e.target.dataset.line) toggleTask(e.target); };
$('#task-form').onsubmit = async (e) => {
  e.preventDefault();
  const i = $('#task-input');
  if (!i.value.trim()) return;
  try { Object.assign(S.state.today, await api('/api/today/task', { method: 'POST', body: { text: i.value } })); i.value = ''; renderToday(); }
  catch (err) { toast('Tasks', err.message); }
};
$('#dash-headlines').onclick = (e) => {
  const b = e.target.closest('[data-skill]');
  if (b) { const s = S.state.skills.find((x) => x.id === b.dataset.skill); if (s) startSkill(s); return; }
  const li = e.target.closest('[data-run]');
  if (li) openRun(li.dataset.run);
};

function renderDocs() {
  const v = S.state.vault;
  $('#docs').innerHTML = v?.recent?.length ? v.recent.slice(0, 4).map((f) => `<li class="item click" data-vfile="${esc(f.path)}"><span class="dim">▤</span><div class="grow">
    <div class="t">${esc(f.path.split('/').pop().replace(/\.md$/, ''))}</div><div class="s">${esc(f.path.split('/').slice(0, -1).join('/') || 'vault')} · ${ago(f.mtime)}</div></div></li>`).join('')
    : '<li class="dim small">Notes and outputs appear here.</li>';
  $('#dock-vault').textContent = v ? `Shared with Obsidian · ${String(v.path).split(/[\\/]/).filter(Boolean).pop()}` : 'Shared with Obsidian';
}

// Quick access (first four skills), recent runs and the dashboard's workflow buttons.
const PLAN_TODAY = 'Plan my day. Read vault/TODAY.md and my recent notes, then rewrite the Schedule and Tasks sections of vault/TODAY.md for today. Keep the format: "- HH:MM what" for the schedule and "- [ ] task" for tasks. Then tell me the plan in a few lines.';
function renderSkillsHud(busy) {
  const skills = S.state.skills || [], runs = S.state.skillRuns || [];
  $('#quick-skills').innerHTML = skills.slice(0, 4).map((s) => `<button type="button" class="qs ${busy.has(s.id) ? 'running' : ''}" data-skill="${esc(s.id)}" title="${esc(s.description)}">
      ${esc(s.name)}<small>${s.schedule ? `⏰ ${esc(s.schedule)} · ` : ''}${esc(s.description)}</small></button>`).join('')
    || '<p class="dim small">No skills yet. Open Systems → Skills → ✨ From my day.</p>';
  $('#skill-count').textContent = skills.length;
  $('#hud-runs').innerHTML = runs.slice(0, 3).map((r) => `<li class="item click run-item" data-run="${esc(r.id)}"><div class="grow"><div class="t">${esc(r.name)}</div>
      <div class="s">${esc(r.status === 'failed' ? r.error : r.preview || r.input || '')}</div></div>
      <span class="badge status-${r.status}">${r.status === 'done' ? ago(r.finishedAt) : r.status}</span></li>`).join('')
    || '<li class="dim small">Nothing has run yet.</li>';
  $('#dash-workflows').innerHTML = `<button type="button" class="wf" data-action="plan">Plan today<small>An agent fills in TODAY.md: schedule and tasks</small></button>`
    + skills.map((s) => `<button type="button" class="wf ${busy.has(s.id) ? 'running' : ''}" data-skill="${esc(s.id)}">${esc(s.name)}${s.schedule ? `<span class="sch">⏰ ${esc(s.schedule)}</span>` : ''}
      <small>${esc(busy.has(s.id) ? 'Running… click to stop' : s.description)}</small></button>`).join('')
    + '<button type="button" class="wf more" data-action="more">More workflows…<small>Create, edit or schedule skills</small></button>';
  renderActivity();
}
$('#dash-workflows').addEventListener('click', (e) => {
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (a === 'more') showPanel('#skills-panel');
  if (a === 'plan') {
    if (S.busy) return toast('Plan today', 'Wait for the current answer to finish.');
    goView('hud');
    if (S.mode !== 'agent') { S.mode = localStorage.mode = 'agent'; renderMode(); }
    send(PLAN_TODAY);
  }
});

// ================= the core: a rotating particle network =================
const MOOD_RGB = { idle: [60, 230, 214], listening: [90, 255, 200], working: [255, 190, 90], speaking: [150, 255, 245], error: [255, 77, 109] };
class Sphere {
  constructor(canvas, standalone = false) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.t = 0; this.rot = 0; this.standalone = standalone;
    const n = standalone ? 240 : 420, ga = Math.PI * (3 - Math.sqrt(5));
    this.p = Array.from({ length: n }, (_, i) => {
      const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), th = ga * i;
      return { x: Math.cos(th) * r, y, z: Math.sin(th) * r, j: Math.random() * Math.PI * 2, hot: Math.random() < 0.05 };
    });
    // Link every point to its three nearest neighbours, once.
    const seen = new Set(), links = [];
    this.p.forEach((a, i) => {
      this.p.map((b, j) => [j, (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2]).filter(([j]) => j !== i)
        .sort((u, v) => u[1] - v[1]).slice(0, 3).forEach(([j]) => { const k = Math.min(i, j) * n + Math.max(i, j); if (!seen.has(k)) { seen.add(k); links.push(i, j); } });
    });
    this.links = links;
    this.sx = new Float32Array(n); this.sy = new Float32Array(n); this.front = new Float32Array(n);
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.col = [...MOOD_RGB.idle];
    requestAnimationFrame(() => this.frame());
  }
  frame() {
    requestAnimationFrame(() => this.frame());
    const { c, x } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h || document.hidden) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    const e = this.standalone ? 0.4 : Math.min(1.4, S.energy);
    if (!this.standalone) S.energy += ((S.busy ? 0.75 : 0.18) - S.energy) * 0.02;
    if (!this.reduced && !(S.motionOff && !this.standalone)) { this.t += 0.016; this.rot += 0.0022 + e * 0.009; }
    const target = MOOD_RGB[this.standalone ? 'idle' : S.mood] || MOOD_RGB.idle;
    this.col = this.col.map((v, i) => v + (target[i] - v) * 0.06);
    const [r0, g0, b0] = this.col.map(Math.round), rgb = (a) => `rgba(${r0},${g0},${b0},${a})`;
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.38 * (1 + Math.sin(this.t * 2.2) * 0.015 * (1 + e * 2));

    const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
    g.addColorStop(0, rgb(0.16 + e * 0.12)); g.addColorStop(0.55, rgb(0.04)); g.addColorStop(1, rgb(0));
    x.fillStyle = g; x.fillRect(0, 0, w, h);

    // outer ring with ticks
    x.strokeStyle = rgb(0.14); x.lineWidth = 1;
    x.beginPath(); x.arc(cx, cy, R * 1.22, 0, Math.PI * 2); x.stroke();
    x.strokeStyle = rgb(0.3);
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2 - this.rot * 0.5, l = k % 6 ? 3 : 8;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 1.22, cy + Math.sin(a) * R * 1.22); x.lineTo(cx + Math.cos(a) * (R * 1.22 + l), cy + Math.sin(a) * (R * 1.22 + l)); x.stroke();
    }
    x.strokeStyle = rgb(0.45 + e * 0.3); x.lineWidth = 2;
    x.beginPath(); x.arc(cx, cy, R * 1.22, this.rot * 1.3, this.rot * 1.3 + 0.9); x.stroke();
    x.beginPath(); x.arc(cx, cy, R * 1.22, this.rot * 1.3 + Math.PI, this.rot * 1.3 + Math.PI + 0.5); x.stroke();

    // project points
    const cr = Math.cos(this.rot), sr = Math.sin(this.rot), tilt = 0.38, ct = Math.cos(tilt), st = Math.sin(tilt);
    const { p, sx, sy, front } = this;
    for (let i = 0; i < p.length; i++) {
      const q = p[i], d = 1 + Math.sin(this.t * 3 + q.j) * 0.045 * e;
      const x1 = q.x * cr - q.z * sr, z1 = q.x * sr + q.z * cr;
      const y2 = q.y * ct - z1 * st, z2 = q.y * st + z1 * ct;
      const f = 2.6 / (2.6 + z2);
      sx[i] = cx + x1 * d * R * f; sy[i] = cy + y2 * d * R * f; front[i] = (1 - z2) / 2;
    }
    // links, batched in four depth bands
    const L = this.links;
    x.lineWidth = 0.7;
    for (let band = 0; band < 4; band++) {
      x.beginPath();
      for (let k = 0; k < L.length; k += 2) {
        const a = L[k], b = L[k + 1], fr = (front[a] + front[b]) / 2;
        if (Math.min(3, Math.floor(fr * 4)) !== band) continue;
        x.moveTo(sx[a], sy[a]); x.lineTo(sx[b], sy[b]);
      }
      x.strokeStyle = rgb((0.05 + band * 0.11) * (0.75 + e * 0.35)); x.stroke();
    }
    for (let i = 0; i < p.length; i++) {
      const fr = front[i], hot = p[i].hot && fr > 0.5;
      x.fillStyle = hot ? `rgba(255,255,255,${0.6 + 0.4 * Math.sin(this.t * 4 + p[i].j)})` : rgb(0.18 + fr * 0.8);
      x.beginPath(); x.arc(sx[i], sy[i], (hot ? 1.6 : 0.5) + fr * 1.5, 0, Math.PI * 2); x.fill();
    }
    const cg = x.createRadialGradient(cx, cy, 0, cx, cy, R * 0.35);
    cg.addColorStop(0, `rgba(255,255,255,${0.12 + e * 0.12})`); cg.addColorStop(1, rgb(0));
    x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, R * 0.35, 0, Math.PI * 2); x.fill();
    if (!this.standalone) this.wave(rgb);
  }
  // The voice card's waveform follows the same energy as the core.
  wave(rgb) {
    const c = $('#wave'), w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    const active = LIVE.on || ['listening', 'speaking'].includes(S.mood);
    const amp = (active ? 0.18 + Math.min(1.2, S.energy) * 0.6 : 0.04 + S.energy * 0.08) * (h / 2);
    for (let k = 0; k < 3; k++) {
      x.beginPath();
      for (let px = 0; px <= w; px += 3) {
        const u = px / w, env = Math.sin(u * Math.PI) ** 1.5;
        const py = h / 2 + Math.sin(u * (7 + k * 4) * Math.PI + this.t * (3 + k * 1.7)) * amp * env * (1 - k * 0.3);
        x[px ? 'lineTo' : 'moveTo'](px, py);
      }
      x.strokeStyle = rgb(0.85 - k * 0.28); x.lineWidth = k ? 1 : 1.6; x.stroke();
    }
  }
}
new Sphere($('#core'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
