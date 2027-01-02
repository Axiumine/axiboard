// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask of the main process to continue a session
// (src/main/app/handoff-wiring.ts). The links it keeps: activity-wiring.test.js.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { at, call, commit } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');
const { agentStore, NOW } = require('./helpers/agent-launch-rig');

const { wireHandoffs } = require(paths.file('src/main/app/handoff-wiring'));
const { ActivityService } = require(paths.file('src/main/activity/service'));
const registry = require(paths.file('src/main/ipc-registry'));

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-wiring-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The sessions that are open, as the handler of the app lists them. */
function open(...ids) {
  const ipcMain = { handle() {}, on() {} };
  registry.install(ipcMain);
  ipcMain.handle('get-active-sessions', async () => ids);
}

const ENTRIES = [
  { type: 'user', uuid: 'u1', message: { role: 'user', content: 'Fix it, token=abc123' } },
  { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'On it.' }] } },
];

function rig({ entries = ENTRIES, copies, agents } = {}) {
  const app = path.join(dir, 'app');
  fs.mkdirSync(app, { recursive: true });
  const database = memoryDatabase();
  const meta = new Map();
  const cached = new Map([
    ['old', { sessionId: 'old', projectPath: app, runtime: 'claude', summary: 'The "login"' }],
    ['moved', { sessionId: 'moved', projectPath: path.join(dir, 'removed'), runtime: 'claude' }],
    ['nowhere', { sessionId: 'nowhere', projectPath: null, runtime: 'claude' }],
    ['a.b', { sessionId: 'a.b', projectPath: app, runtime: 'claude' }],
    ['odd', { sessionId: 'odd', projectPath: app, runtime: 'other' }],
  ]);
  const db = {
    DATA_DIR: dir,
    listProjects: () => [{ id: 'p1', root: app }],
    getAllMeta: () => meta,
    getMeta: (id) => meta.get(id) ?? null,
    getCachedSessionInfo: (id) => cached.get(id) ?? null,
    ...(agents ? { database: agents.database } : {}),
  };
  const service = new ActivityService({ database, db, progress: () => null, todosOf: () => [] });
  const asked = [];
  const ipc = fakeIpc();
  if (copies) fs.writeFileSync(path.join(dir, 'handoffs'), copies);
  wireHandoffs(ipc.ipcMain, {
    db,
    service,
    wrappers,
    emit() {},
    addSink() {},
    transcripts: {
      lastMessages: async (row, count, fold) => {
        asked.push([row.sessionId, count]);
        return fold(entries, count);
      },
    },
  });
  return { ...ipc, app, meta, service, asked, file: path.join(dir, 'handoffs', 'old.md') };
}

test('the plan of a continuation: where to start it, and what the prompt begins with', async () => {
  const { invoke, app, file } = rig();
  open();
  const { head, ...plan } = await invoke('plan-handoff', 'old');
  assert.deepEqual(plan, { title: 'The "login"', cli: 'claude', projectPath: app, projectId: null, trackId: null, running: false });
  assert.ok(head.includes(`titled 'The login' (Claude, session id old)`), head);
  assert.ok(head.includes(file), head);
  assert.doesNotMatch(head, /search_actions/);
  assert.equal(fs.existsSync(file), false, 'nothing is written yet');
});

test('the plan says that the old session is open, its project and track, and that its actions can be searched', async () => {
  const { invoke, meta, service, app } = rig();
  open('old');
  meta.set('old', { projectId: 'p1', trackId: 't1' });
  commit(service.store, { sessionId: 'old', projectPath: app }, [call('a', at(1), 'Bash', 'ls')]);
  const plan = await invoke('plan-handoff', 'old');
  assert.deepEqual([plan.projectId, plan.trackId, plan.running], ['p1', 't1', true]);
  assert.match(plan.head, /use search_actions with sessionId old/);
  service.saveSetting('p1', 'index', 'off');
  assert.doesNotMatch((await invoke('plan-handoff', 'old')).head, /search_actions/);
});

test('a CLI that is not known is named as it is', async () => {
  const { invoke } = rig({ entries: [{ type: 'user', message: { role: 'user', content: 'Hi' } }] });
  open();
  const plan = await invoke('plan-handoff', 'odd');
  assert.equal(plan.cli, 'other');
  assert.match(plan.head, /\(other, session id odd\)/);
});

test('a session with nothing to continue says why, and writes nothing', async () => {
  const empty = { error: 'This session has no conversation yet.' };
  const gone = { error: 'The folder of this session is gone.' };
  const { invoke } = rig();
  open();
  for (const channel of ['plan-handoff', 'write-handoff']) {
    for (const id of ['unknown', 7]) assert.deepEqual(await invoke(channel, id), empty);
    for (const id of ['moved', 'nowhere']) assert.deepEqual(await invoke(channel, id), gone);
  }
  assert.deepEqual(await invoke('plan-handoff', 'a.b'), empty, 'no file can have this name');
  const silent = rig({ entries: [] });
  for (const channel of ['plan-handoff', 'write-handoff']) assert.deepEqual(await silent.invoke(channel, 'old'), empty);
  assert.equal(fs.existsSync(silent.file), false);
});

test('the copy of the conversation is written when it is asked for, after the old ones are cleared', async () => {
  const { invoke, asked, file } = rig();
  const stale = path.join(dir, 'handoffs', 'stale.md');
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, 'x');
  fs.utimesSync(stale, 1000, 1000);
  assert.deepEqual(await invoke('write-handoff', 'old'), { path: file });
  assert.deepEqual(asked, [['old', 1001]]);
  assert.match(fs.readFileSync(file, 'utf8'), /## User\n\nFix it, token=\*\*\*\n\n## Assistant\n\nOn it\./);
  assert.equal(fs.existsSync(stale), false);
});

test('old copies are cleared as the app starts', () => {
  const stale = path.join(dir, 'handoffs', 'stale.md');
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, 'x');
  fs.utimesSync(stale, 1000, 1000);
  rig();
  assert.equal(fs.existsSync(stale), false);
});

test('a copy that cannot be written is an error for the window', async () => {
  const { invoke } = rig();
  fs.mkdirSync(path.join(dir, 'handoffs', 'old.md'), { recursive: true });
  const { error } = await invoke('write-handoff', 'old');
  assert.match(error, /^The conversation was not saved: /);
});

test('the links the windows show: by the session that continues, the oldest first, with the last title', async () => {
  const { invoke, service } = rig();
  assert.deepEqual(await invoke('get-handoffs'), {});
  const link = (sessionId, fromSessionId, title) => service.store.addHandoff({ sessionId, fromSessionId, projectId: null, title, at: at(1) });
  link('new', 'old', 'Before');
  link('new', 'old-2', 'After');
  link('other', 'old', 'Before');
  const links = { new: { from: ['old', 'old-2'], title: 'After' }, other: { from: ['old'], title: 'Before' } };
  assert.deepEqual(await invoke('get-handoffs'), links);
  // A paired device reads the same.
  const { createRemoteApi } = require(paths.file('src/main/remote-api.ts'));
  const device = createRemoteApi({ getHandler: () => null });
  assert.deepEqual((await device.call('get-handoffs', [], null)).result, links);
  assert.ok(device.forwardsEvent('handoffs-changed'));
});

const linked = (sessionId, how) => ({ sessionId, profileId: 'a', profileName: 'Agent a', revision: 1, how, fromSessionId: null, projectId: null, choices: null, toolLimit: null, startedAt: NOW });

test('the plan goes on with the agent of the old session, while that agent may start', async () => {
  const agents = agentStore();
  agents.add('a', { approved: true });
  agents.store.links.linkSession(linked('old', 'started'));
  const { invoke } = rig({ agents });
  open();
  assert.equal((await invoke('plan-handoff', 'old')).agentProfileId, 'a');
  agents.database.exec("UPDATE agent_profiles SET approved = 0 WHERE id = 'a'");
  assert.equal('agentProfileId' in (await invoke('plan-handoff', 'old')), false);
});

test('a session born from Ask is shown as continuing nothing', async () => {
  const agents = agentStore();
  agents.store.links.linkSession(linked('asked', 'asked'));
  agents.store.links.linkSession(linked('new', 'started'));
  const { invoke, service } = rig({ agents });
  for (const sessionId of ['asked', 'new', 'plain']) service.store.addHandoff({ sessionId, fromSessionId: 'old', projectId: null, title: 'T', at: at(1) });
  const link = { from: ['old'], title: 'T' };
  assert.deepEqual(await invoke('get-handoffs'), { new: link, plain: link });
});
