// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Claude folder that an agent uses is not forgotten (src/main/ipc/claude-accounts.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { launchRig } = require('./helpers/agent-launch-rig');
const { createClaudeAccounts } = require(paths.file('claude-accounts'));
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const ipcAccounts = require(paths.file('ipc/claude-accounts'));

test('removing the account of an agent is refused, and names the agent', async (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-accounts-agent-')));
  const rig = launchRig();
  t.after(() => {
    rig.close();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const settings = {};
  const accounts = createClaudeAccounts({ home, env: {}, getSetting: (k) => settings[k] ?? null, setSetting: (k, v) => (settings[k] = v) });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
  const work = accounts.add('~/.claude-work').id;
  rig.add('a', { name: 'Release helper', claudeConfigDir: work });
  agentLaunches.connect(rig.deps);
  const ipc = fakeIpc();
  ipcAccounts.register(ipc.ipcMain, () => ({ accounts, liveSessions: () => [], listSchedules: () => [], indexedFolders: () => [], listProjects: () => [], removeIndexedFolder() {}, accountsChanged() {} }));
  assert.deepEqual(await ipc.invoke('forget-claude-folder', work), { ok: false, error: 'The agent Release helper uses it. Choose another account there first.' });
  assert.ok(accounts.has(work), 'it is still there');
  rig.store.delete('a');
  assert.equal((await ipc.invoke('forget-claude-folder', work)).ok, true);
});
