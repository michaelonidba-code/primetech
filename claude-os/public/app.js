// Claude OS web client: one file, no build step. Runs on laptop, phone and tablet.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  state: null, models: {}, mode: localStorage.mode || 'direct', history: [], threadId: localStorage.thread || '',
  council: JSON.parse(localStorage.council || '[]'), busy: null, energy: 0.15, expanded: new Set(),
  speak: localStorage.speak === '1', wake: localStorage.wake === '1', wakeLock: null,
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
  new Core($('#login-core'), true);
}

let loginMode = 'key';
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
  on('telemetry', (t) => { S.state.telemetry = t; renderSystem(); renderPills(); });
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
  on('threads', (list) => {
    S.state.threads = list;
    if (S.threadId && !list.some((t) => t.id === S.threadId) && !S.busy) { setThread(''); renderHistory(); }
    renderThreads();
  });
  on('thread', (t) => {
    const i = S.state.threads.findIndex((x) => x.id === t.id);
    i >= 0 ? Object.assign(S.state.threads[i], t) : S.state.threads.unshift(t);
    S.state.threads.sort((a, b) => b.updatedAt - a.updatedAt);
    renderThreads();
    // Another device added to the conversation on screen: show it live.
    if (t.id === S.threadId && !S.busy && t.count !== S.history.length) loadThread(t.id).then(renderHistory);
  });
  on('command', runCommand);
}

async function refresh() { S.state = await api('/api/state'); renderAll(); }

// ================= rendering =================
function renderAll() {
  renderPills(); renderProviders(); renderAgents(); renderSelects(); renderMissions(); renderDevices(); renderSystem();
  renderMode(); renderHistory(); renderThreads();
  S.state.approvals.forEach((a) => handleApproval({ ...a, state: 'pending' }));
  $('#mem-count').textContent = S.state.memory;
}

function renderPills() {
  const st = S.state;
  const live = st.providers.filter((p) => p.status !== 'no-key' && p.type !== 'mock').length;
  const set = (id, text, cls) => { const el = $(id); el.textContent = text; el.className = 'pill ' + (cls || ''); };
  set('#pill-links', `LINKS ${live}/${st.providers.length - 1}`, live ? 'ok' : 'warn');
  const online = st.devices.filter((d) => d.online).length;
  set('#pill-devices', `DEVICES ${online}/${st.devices.length}`, online > 1 ? 'ok' : '');
  const running = st.missions.filter((m) => m.status === 'running').length;
  set('#pill-missions', `MISSIONS ${running} ACTIVE`, running ? 'hot' : '');
  set('#pill-awake', `AWAKE ${st.keepAwake.active ? 'ON' : 'OFF'}`, st.keepAwake.active ? 'ok' : '');
}

function renderProviders() {
  $('#providers').innerHTML = S.state.providers.map((p) => {
    const models = S.models[p.id] || p.models;
    const status = p.status === 'no-key' ? `needs ${p.keyEnv}` : `${models.length} model${models.length === 1 ? '' : 's'}`;
    return `<li class="item"><span class="dot ${p.status}"></span><div class="grow"><div class="t">${esc(p.id)}</div>
      <div class="s">${esc(p.type)} · ${esc(status)}</div></div><span class="badge">${esc(p.status)}</span></li>`;
  }).join('');
}

function allModels() {
  const out = [];
  for (const p of S.state.providers) {
    for (const m of S.models[p.id] || p.models) out.push({ ref: `${p.id}:${m}`, provider: p.id, model: m, status: p.status });
  }
  return out;
}

function modelOptions(selected, { blank } = {}) {
  const groups = {};
  for (const m of allModels()) (groups[m.provider] ||= []).push(m);
  let html = blank ? `<option value="">${esc(blank)}</option>` : '';
  for (const [pid, ms] of Object.entries(groups)) {
    const off = ms[0].status === 'no-key' ? ' (no key)' : '';
    html += `<optgroup label="${esc(pid + off)}">` + ms.map((m) =>
      `<option value="${esc(m.ref)}" ${m.ref === selected ? 'selected' : ''}>${esc(m.model)}</option>`).join('') + '</optgroup>';
  }
  return html;
}

function renderSelects() {
  const cur = localStorage.model || S.state.defaultModel;
  $('#model-select').innerHTML = modelOptions(cur);
  if (!$('#model-select').value) $('#model-select').value = allModels()[0]?.ref || '';
  const agentOpts = S.state.agents.map((a) => `<option value="${esc(a.id)}">${esc(a.icon)} ${esc(a.name)}</option>`).join('');
  $('#agent-select').innerHTML = agentOpts;
  $('#agent-select').value = localStorage.agent || 'nexus';
  $('#m-agent').innerHTML = agentOpts;
  $('#m-model').innerHTML = modelOptions('', { blank: 'Agent default model' });
  $('#a-model').innerHTML = modelOptions('', { blank: `Default (${S.state.defaultModel})` });
  $('#council-picker').innerHTML = allModels().filter((m) => m.status !== 'no-key').map((m) =>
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
  }).join('') : '<li class="dim small">No missions yet. Give Claude OS a goal and it will work on it in cycles until a reviewer judges it done, even while you are away.</li>';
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

function renderSecurity() {
  const box = $('#insecure');
  if (window.isSecureContext) return box.classList.add('hidden');
  const url = S.state.publicUrl;
  box.innerHTML = `⚠ This page is on plain HTTP, so the browser blocks push notifications, the microphone, screen wake lock and installing as an app.
    ${url ? `Open the secure address instead: <a href="${esc(url)}">${esc(url)}</a>` : 'Set up HTTPS with Tailscale Serve (see the README), then pair this device again on the https:// address.'}`;
  box.classList.remove('hidden');
}

// ================= push notifications =================
const b64ToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
async function setPush(on) {
  try {
    if (!window.isSecureContext) throw new Error('Push needs HTTPS. See the warning above.');
    if (!('PushManager' in window) || !('serviceWorker' in navigator)) {
      throw new Error(IS_IOS && !IS_STANDALONE ? 'On iPhone/iPad, first use Share → Add to Home Screen, then open Claude OS from the home screen.' : 'This browser does not support push notifications.');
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
    const el = msgEl('assistant', 'CLAUDE OS');
    $('.body', el).innerHTML = md('**Command center online.** Choose a mode:\n\n- **Direct**: talk to any connected model.\n- **Agent**: an agent uses tools (files, web, shell with your approval, other models, other agents) to get things done.\n- **Council**: several models answer at once and a fusion model merges the best answer.\n\nLong jobs go in **Missions**: they run in the background, survive restarts, and notify every device when done.');
  }
  for (const m of S.history) {
    const el = msgEl(m.role, m.role === 'user' ? `You${m.from ? ' · ' + esc(m.from) : ''}` : esc(m.meta || 'CLAUDE OS'));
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
  S.history.push({ role: 'user', content: text, from: S.state.me.name });
  $('.body', msgEl('user', `You · ${esc(S.state.me.name)}`)).innerHTML = esc(text).replace(/\n/g, '<br>');
  const agent = $('#agent-select').value;
  const meta = mode === 'agent' ? `${esc(agent)} · ${esc(model)}` : mode === 'council' ? `council · ${S.council.length} models → ${esc(model)}` : esc(model);
  const el = msgEl('assistant', meta);
  const body = $('.body', el), extra = $('.extra', el);
  body.classList.add('cursor');
  scrollLog();

  const ac = new AbortController();
  S.busy = ac;
  setBusy(true, mode === 'council' ? 'CONVENING' : mode === 'agent' ? 'EXECUTING' : 'THINKING');
  let answer = '', lanes = null;
  try {
    const r = await fetch('/api/chat', {
      method: 'POST', signal: ac.signal, credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-nexus': '1' },
      body: JSON.stringify({ mode, model, agent, models: S.council, threadId: S.threadId, text }),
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
        else if (e.type === 'token') { answer += e.text; pulse(0.25); if (performance.now() - rendered > 60) paint(); }
        else if (e.type === 'step' && e.step > 1) { answer += '\n\n'; }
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
          $('.meta', el).innerHTML = `${meta} · ${(e.ms / 1000).toFixed(1)}s${e.steps ? ` · ${e.steps} step${e.steps > 1 ? 's' : ''}` : ''}`;
        } else if (e.type === 'error') throw new Error(e.error);
      }
    }
    answer = answer.replace(/```action[\s\S]*?```/g, '').trim();
    paint();
    S.history.push({ role: 'assistant', content: answer, meta });
    if (S.speak) speak(answer);
  } catch (err) {
    if (err.name === 'AbortError') { body.innerHTML = md(answer + '\n\n*[stopped]*'); if (answer) S.history.push({ role: 'assistant', content: answer, meta }); else S.history.pop(); }
    else { el.classList.add('err'); body.textContent = `⚠ ${err.message}`; S.history.pop(); }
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
    const r = await api(`/api/devices/${ping.dataset.ping}/command`, { method: 'POST', body: { type: 'notify', title: 'Claude OS ping', body: `From ${S.state.me.name}` } });
    toast('Ping', `Delivered to ${r.delivered} stream(s)`);
  }
  if (rev && confirm('Revoke this device? It will need to pair again.')) { await api(`/api/devices/${rev.dataset.revoke}`, { method: 'DELETE' }); }
};

async function runCommand(c) {
  if (c.type === 'speak') return speak(c.body);
  if (c.type === 'open' && c.url) return window.open(c.url, '_blank', 'noopener');
  toast(c.title || 'Claude OS', c.body || '');
  navigator.vibrate?.([80, 40, 80]);
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opts = { body: c.body, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: c.title, vibrate: [120, 60, 120] };
    reg ? reg.showNotification(c.title || 'Claude OS', opts) : new Notification(c.title || 'Claude OS', opts);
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
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const clean = text.replace(/```[\s\S]*?```/g, ' code block omitted. ').replace(/[#*_`>|]/g, '').slice(0, 1500);
  const u = new SpeechSynthesisUtterance(clean);
  u.rate = 1.05;
  const v = speechSynthesis.getVoices().find((x) => /en(-|_)GB/i.test(x.lang) && /male|daniel|arthur/i.test(x.name)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
$('#mic').onclick = () => {
  if (!SR) return toast('Voice', 'Speech recognition is not available in this browser. Try Chrome, Edge or Safari.');
  if (rec) { rec.stop(); return; }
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
    const m = said.match(/^(?:hey |ok |okay )?(?:claude|cloud|clawed|klaud|claud)[,.!]?\s*(.*)$/i);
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

// ================= mobile nav (Android back button moves between tabs) =================
function goView(view, push = true) {
  const cur = $('.mobile-nav button.active')?.dataset.go;
  $$('.mobile-nav button').forEach((x) => x.classList.toggle('active', x.dataset.go === view));
  $$('.layout .col').forEach((c) => c.classList.toggle('show', c.dataset.view === view));
  if (push && view !== cur) {
    // Console is the root: the back button returns there, and from there it leaves the app.
    view === 'console' ? history.back() : cur === 'console' ? history.pushState({ view }, '') : history.replaceState({ view }, '');
  }
}
$$('.mobile-nav button').forEach((b) => b.onclick = () => goView(b.dataset.go));
window.addEventListener('popstate', (e) => {
  if ($('#agent-dialog').open) { $('#agent-dialog').close(); return; }
  goView(e.state?.view || 'console', false);
});
$('.col-center').classList.add('show');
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
    goView('console', false);
    const p = $('#prompt');
    p.value = (p.value ? p.value + '\n' : '') + l.shared + '\n\n';
    autosize(); p.focus();
    toast('Shared into Claude OS', 'Add what you want done with it, then Send.');
  } else if (l.action === 'voice') {
    goView('console', false);
    $('#mic').click();
  } else if (l.action === 'mission') {
    goView('ops');
    $('#mission-form').classList.remove('hidden');
    $('#m-goal').focus();
  } else if (l.view === 'ops') {
    goView('ops');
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
    setTimeout(() => S.state && toast('Install Claude OS', 'Open Ops → Add to Home Screen for full screen and notifications.'), 1500);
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
window.addEventListener('appinstalled', () => toast('Installed', 'Claude OS is now in your app drawer.'));
setInterval(() => { $('#clock').textContent = new Date().toLocaleTimeString([], { hour12: false }); }, 1000);

// ================= the core (animated reactor) =================
class Core {
  constructor(canvas, standalone = false) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.t = 0; this.standalone = standalone;
    this.particles = Array.from({ length: 70 }, () => ({ a: Math.random() * Math.PI * 2, r: 0.4 + Math.random() * 0.6, s: 0.002 + Math.random() * 0.006, z: Math.random() }));
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => this.frame());
  }
  frame() {
    const { c, x } = this;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) { requestAnimationFrame(() => this.frame()); return; }
    if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    const e = this.standalone ? 0.5 : S.energy;
    if (!this.standalone) S.energy += ((S.busy ? 0.75 : 0.18) - S.energy) * 0.02;
    this.t += this.reduced ? 0 : 0.012 + e * 0.03;
    const cx = w / 2, cy = h / 2 - (this.standalone ? 0 : 10), R = Math.min(w, h) * 0.36;
    const cyan = (a) => `rgba(56,225,255,${a})`;

    const g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.6);
    g.addColorStop(0, cyan(0.25 + e * 0.25)); g.addColorStop(0.35, cyan(0.06)); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);

    const rings = [[1, 0.6, 2, 0.5], [0.82, -0.9, 1, 0.75], [0.64, 1.4, 3, 0.35], [0.46, -2, 1, 0.9]];
    rings.forEach(([rf, sp, segs, len], i) => {
      const r = R * rf, rot = this.t * sp;
      x.lineWidth = i === 0 ? 1 : 2; x.strokeStyle = cyan(0.25 + e * 0.4);
      for (let k = 0; k < segs * 2; k++) {
        const a0 = rot + (k / (segs * 2)) * Math.PI * 2;
        x.beginPath(); x.arc(cx, cy, r, a0, a0 + (Math.PI / segs) * len); x.stroke();
      }
    });
    x.strokeStyle = cyan(0.18);
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2 + this.t * 0.2, l = k % 5 ? 4 : 9;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * R * 1.08, cy + Math.sin(a) * R * 1.08);
      x.lineTo(cx + Math.cos(a) * (R * 1.08 + l), cy + Math.sin(a) * (R * 1.08 + l)); x.stroke();
    }
    for (const p of this.particles) {
      p.a += p.s * (1 + e * 3);
      const r = R * (0.3 + p.r * 0.9) + Math.sin(this.t * 2 + p.z * 9) * 4 * e;
      x.fillStyle = p.z > 0.8 ? `rgba(180,124,255,${0.5 + e * 0.4})` : cyan(0.4 + e * 0.5);
      x.beginPath(); x.arc(cx + Math.cos(p.a) * r, cy + Math.sin(p.a) * r * 0.92, 1 + p.z * 1.4, 0, Math.PI * 2); x.fill();
    }
    const core = R * (0.2 + Math.sin(this.t * 3) * 0.015 * (1 + e * 4));
    const cg = x.createRadialGradient(cx, cy, 0, cx, cy, core);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.4, cyan(0.95)); cg.addColorStop(1, cyan(0));
    x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, core, 0, Math.PI * 2); x.fill();
    x.strokeStyle = cyan(0.6); x.lineWidth = 1.5;
    x.beginPath();
    for (let k = 0; k <= 3; k++) {
      const a = this.t * -1.2 + (k / 3) * Math.PI * 2;
      x[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * core * 1.5, cy + Math.sin(a) * core * 1.5);
    }
    x.stroke();
    requestAnimationFrame(() => this.frame());
  }
}
new Core($('#core'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot();
