// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The warning about a project's agent setup as the app puts it together (src/main/app/agent-setup-wiring.ts): over real
// folders, the app's events, its own writes and the dialog's channels.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { wireAgentSetup } = require(paths.file('src/main/app/agent-setup-wiring.ts'));
const { ownWrite, setOwnWriteWatch } = require(paths.file('src/main/agent-setup/own-writes.ts'));
const { GAP_MS } = require(paths.file('src/main/agent-setup/service.ts'));

function wired(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-setup-wiring-'));
  const root = path.join(base, 'fernwood-shop');
  const attached = path.join(base, 'tidewater-api');
  for (const folder of [root, attached, path.join(base, 'data')]) fs.mkdirSync(folder);
  t.after(() => {
    setOwnWriteWatch(null);
    fs.rmSync(base, { recursive: true, force: true });
  });
  const sinks = [];
  const sent = [];
  const ipc = fakeIpc();
  wireAgentSetup({
    db: { database: memoryDatabase(), DATA_DIR: path.join(base, 'data'), listProjectFolders: () => [{ path: attached }] },
    byId: (id) => (id === 'p1' ? { id, name: 'Fernwood Shop', root } : null),
    addSink: (sink) => sinks.push(sink),
    notifications: { send: (...args) => sent.push(args) },
    ipcMain: ipc.ipcMain,
    isOn: () => true,
    projectOf: () => 'p1',
    log: { warn: () => {} },
  });
  const hear = (channel, ...args) => sinks.forEach((sink) => sink(channel, args));
  const turn = () => {
    t.mock.timers.tick(GAP_MS);
    hear('cli-busy-state', 's1', false);
  };
  return { root, attached, sent, ipc, hear, turn };
}

test('a change is told to the session’s notification whatever is chosen for agents, with the files by name', (t) => {
  const app = wired(t);
  app.turn();
  assert.deepEqual(app.sent, []);
  fs.writeFileSync(path.join(app.root, 'local.sh'), 'export TOKEN=s3cr3t-value\n');
  app.turn();
  assert.deepEqual(app.sent, [['s1', { kind: 'agent', title: 'Agent setup changed: Fernwood Shop', body: 'Changed: local.sh. Review the differences.', setup: 'p1' }, { always: true, evenSeen: true }]]);
  assert.doesNotMatch(JSON.stringify(app.sent), /s3cr3t/);
  assert.equal(app.ipc.invoke('get-agent-setup-changes', 'p1').files.length, 1, 'the dialog asks the same service');
});

test('past four files the warning counts the rest', (t) => {
  const app = wired(t);
  app.turn();
  for (const folder of [app.root, app.attached]) {
    for (const name of ['local.sh', '.mcp.json']) fs.writeFileSync(path.join(folder, name), `${name} in ${path.basename(folder)}\n`);
  }
  fs.mkdirSync(path.join(app.root, '.claude'));
  fs.writeFileSync(path.join(app.root, '.claude', 'settings.json'), '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"true"}]}]}}');
  app.turn();
  assert.match(app.sent[0][1].body, /^Changed: [^,]+, [^,]+, [^,]+, [^,]+ and 1 more\. Review the differences\.$/);
});

test('what the user saves from the app is not told', (t) => {
  const app = wired(t);
  app.turn();
  const file = path.join(app.root, 'local.sh');
  ownWrite([file], () => fs.writeFileSync(file, 'echo mine\n'));
  app.turn();
  assert.deepEqual(app.sent, []);
});
