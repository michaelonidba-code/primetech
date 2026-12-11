// Upgrading from NEXUS (the earlier name): old settings, variables and saved agents keep working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createClaudeOS } from '../server/index.js';

test('a NEXUS install keeps its key and agents, with the built-in agent renamed', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-os-migrate-'));
  const data = path.join(tmp, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'secrets.json'), JSON.stringify({ ownerToken: 'old-key-123' }));
  fs.writeFileSync(path.join(data, 'agents.json'), JSON.stringify({ agents: {
    nexus: { id: 'nexus', name: 'NEXUS Prime', icon: '◉', model: '', tools: ['*'], system: 'You are NEXUS Prime, of NEXUS.' },
    mine: { id: 'mine', name: 'My NEXUS helper', icon: '*', model: '', tools: [], system: 'Mine.' },
  } }));
  const cfgFile = path.join(tmp, 'nexus.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ port: 0, host: '127.0.0.1', dataDir: data, workspace: path.join(tmp, 'ws'), vault: path.join(tmp, 'vault') }));
  process.env.NEXUS_PORT = '0';
  const core = createClaudeOS(loadConfig(cfgFile));
  delete process.env.NEXUS_PORT;
  try {
    assert.equal(core.ownerToken(), 'old-key-123');
    const agents = core.agents.data.agents;
    assert.equal(agents.nexus.name, 'Claude Prime');
    assert.equal(agents.nexus.system, 'You are Claude Prime, of Claude OS.');
    assert.equal(agents.mine.name, 'My NEXUS helper', 'agents the user made are left alone');
  } finally {
    await core.close();
  }
});

test('CLAUDE_OS_* variables win over the old NEXUS_* names', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-os-env-'));
  process.env.NEXUS_PORT = '1111';
  assert.equal(loadConfig(path.join(tmp, 'none.json')).port, 1111);
  process.env.CLAUDE_OS_PORT = '2222';
  assert.equal(loadConfig(path.join(tmp, 'none.json')).port, 2222);
  delete process.env.NEXUS_PORT; delete process.env.CLAUDE_OS_PORT;
});
