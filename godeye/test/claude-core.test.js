// The Claude core: request shape (server tools, caching, MCP, fast mode, fallbacks), paused turns and the power switches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, upgradeModel } from '../server/config.js';
import { createGodEye } from '../server/index.js';
import { Providers, claudeRequest } from '../server/providers.js';

const msgs = [{ role: 'user', content: 'hi' }];

test('a current Claude model gets the newest server tools, caching and fallbacks', () => {
  const { body, betas } = claudeRequest({ effort: 'high' }, 'claude-opus-5-6', { system: 's', messages: msgs });
  assert.deepEqual(body.tools.map((t) => t.type), ['web_search_20260318', 'web_fetch_20260318', 'code_execution_20260521']);
  assert.deepEqual(body.cache_control, { type: 'ephemeral' });
  assert.deepEqual(body.output_config, { effort: 'high' });
  assert.equal(body.fallbacks, 'default');
  assert.deepEqual(betas, ['server-side-fallback-2026-07-01']);
  assert.equal(body.speed, undefined);
  assert.notEqual(body.messages, msgs); // the caller's history is never changed
});

test('older models get the basic web tools, and switches turn each power off', () => {
  const old = claudeRequest({}, 'claude-haiku-4-5', { messages: msgs }).body;
  assert.deepEqual(old.tools.map((t) => t.type), ['web_search_20250305', 'web_fetch_20250910']);
  assert.equal(old.fallbacks, undefined);
  const off = claudeRequest({ webSearch: false, webFetch: false, codeExecution: false, cache: false }, 'claude-opus-5-6', { messages: msgs }).body;
  assert.equal(off.tools, undefined);
  assert.equal(off.cache_control, undefined);
  assert.equal(claudeRequest({}, 'claude-opus-5-6', { messages: msgs, plain: true }).body.tools, undefined);
});

test('fast mode only on models that offer it; MCP servers need https and add the connector beta', () => {
  assert.equal(claudeRequest({ fast: true }, 'claude-opus-5-5', { messages: msgs }).body.speed, 'fast');
  assert.equal(claudeRequest({ fast: true }, 'claude-opus-5-6', { messages: msgs }).body.speed, undefined);
  process.env.TEST_MCP_TOKEN = 'tok';
  const { body, betas } = claudeRequest({ codeExecution: false, mcpServers: [
    { name: 'notes', url: 'https://mcp.example.com/sse', tokenEnv: 'TEST_MCP_TOKEN' }, { name: 'plain', url: 'http://insecure.example.com' }] },
  'claude-sonnet-5-6', { messages: msgs });
  delete process.env.TEST_MCP_TOKEN;
  assert.deepEqual(body.mcp_servers, [{ type: 'url', name: 'notes', url: 'https://mcp.example.com/sse', authorization_token: 'tok' }]);
  assert.ok(body.tools.some((t) => t.type === 'mcp_toolset' && t.mcp_server_name === 'notes'));
  assert.deepEqual(betas, ['mcp-client-2025-11-20', 'server-side-fallback-2026-07-01']);
});

test('the earlier default model moves to its successor; other choices stay', () => {
  assert.equal(upgradeModel('anthropic:claude-opus-5-5'), 'anthropic:claude-opus-5-6');
  assert.equal(upgradeModel('anthropic:claude-sonnet-5-5'), 'anthropic:claude-sonnet-5-5');
  assert.equal(upgradeModel('auto'), 'auto');
});

test('a paused turn is sent back unchanged with its container, and the answer continues', async () => {
  const sent = [];
  const replies = [
    { text: 'Searching. ', final: { stop_reason: 'pause_turn', container: { id: 'cnt_1' }, content: [{ type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'x' } }] } },
    { text: 'Found it.', final: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Found it.' }] } },
  ];
  const fake = (req) => {
    sent.push(structuredClone(req));
    const r = replies.shift();
    return {
      async *[Symbol.asyncIterator]() { yield { type: 'content_block_delta', delta: { type: 'text_delta', text: r.text } }; },
      finalMessage: async () => r.final,
    };
  };
  const providers = new Providers({ providers: { anthropic: { type: 'anthropic', webSearch: true } } });
  providers.clients.set('anthropic', { messages: { stream: fake }, beta: { messages: { stream: fake } } });
  let out = '';
  for await (const t of providers.stream('anthropic:claude-opus-5-6', { messages: msgs })) out += t;
  assert.equal(out, 'Searching. Found it.');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].container, 'cnt_1');
  assert.equal(sent[1].messages.at(-1).role, 'assistant');
  assert.equal(sent[1].messages.at(-1).content[0].type, 'server_tool_use');
  assert.equal(msgs.length, 1);
});

test('Claude power switches are saved, shown in state and checked', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'godeye-claude-'));
  const cfgFile = path.join(tmp, 'godeye.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ dataDir: path.join(tmp, 'data'), skills: { claudeRoots: [] }, workspace: path.join(tmp, 'ws'),
    vault: path.join(tmp, 'vault'), defaultModel: 'simulator:godeye-sim' }));
  const core = createGodEye(loadConfig(cfgFile));
  await new Promise((r) => core.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${core.server.address().port}`;
  try {
    const token = core.ownerToken();
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nexus': '1' }, body: JSON.stringify({ token }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const call = (p, body) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { cookie, 'x-nexus': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    assert.deepEqual((await (await call('/api/state')).json()).claudePowers, { webSearch: true, webFetch: true, codeExecution: true, fast: false });
    const r = await call('/api/settings', { claudePowers: { codeExecution: false, fast: true } });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).claudePowers, { webSearch: true, webFetch: true, codeExecution: false, fast: true });
    assert.equal(core.cfg.providers.anthropic.codeExecution, false);
    assert.deepEqual(core.settings.data.claudePowers, { codeExecution: false, fast: true });
    assert.equal((await call('/api/settings', { claudePowers: { shell: true } })).status, 400);
    assert.equal((await call('/api/settings', { claudePowers: { fast: 'yes' } })).status, 400);
  } finally {
    await core.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
