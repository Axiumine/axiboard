// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks put together from what the app has (src/main/app/checks-wiring.ts): the folder of a session, the two
// sessions on one file, what is typed, and who changed a file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { tempDir, write, repository } = require('./helpers/checks-repo');
const { activityDb, addSession, addWrite } = require('./helpers/checks-activity');

const { wireChecks } = require(paths.file('src/main/app/checks-wiring.ts'));
const { createSquadStore } = require(paths.file('src/main/squad-store.ts'));

const TEST = "const assert = require('node:assert');\nassert.ok(value);\n";

function setup({ states = [], rows = {}, metas = {}, blocked = null } = {}) {
  const database = activityDb(memoryDatabase());
  const handlers = new Map();
  const quit = [];
  const errors = [];
  const inputs = [];
  const written = [];
  const contexts = [];
  const DATA_DIR = tempDir();
  const links = { gone: { profileId: 'p-gone', profileName: 'Old name' }, kept: { profileId: 'p1', profileName: 'Before' } };
  const pty = { write: (data) => written.push(data) };
  const activeSessions = new Map([
    ['key', { exited: false, realSessionId: 'live', pty }],
    ['done', { exited: true, pty }],
  ]);
  wireChecks({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) },
    db: {
      DATA_DIR,
      database,
      getMeta: (id) => metas[id] ?? null,
      getCachedSessionInfo: (id) => rows[id] ?? null,
      getProject: () => null,
      listProjects: () => [],
      listProjectFolders: () => [],
    },
    agents: { store: { links: { linkOf: (id) => links[id] ?? null }, get: (id) => (id === 'p1' ? { name: 'Reviewer' } : null) } },
    activeSessions,
    states: () => states,
    delivery: { canSendNow: () => blocked, onUserInput: (id, data) => inputs.push([id, data]) },
    contextOf: async (id, cli) => {
      contexts.push([id, cli]);
      return { launch: { shell: '/bin/sh' }, env: {} };
    },
    onQuit: (stop) => quit.push(stop),
    log: { error: (...args) => errors.push(args) },
  });
  return { invoke: (channel, ...args) => handlers.get(channel)({}, ...args), database, DATA_DIR, quit, errors, inputs, written, contexts, activeSessions };
}

const state = (sessionId, more = {}) => ({ sessionId, type: 'cli', exited: false, startedAt: Date.parse('2026-05-01T10:00:00Z'), projectPath: '/srv/shop', ...more });

function weakened() {
  const root = repository({ 'package.json': '{"scripts":{"test":"node --test"}}', 'test/a.test.js': TEST });
  write(root, { 'test/a.test.js': '\n' });
  return root;
}

test('the branch of a live or a saved session is read in its folder; a shell has none', async () => {
  const root = weakened();
  const { invoke, quit } = setup({ states: [state('live', { projectPath: root }), state('shell', { type: 'terminal', projectPath: root })], rows: { saved: { projectPath: root } } });
  for (const id of ['live', 'saved']) assert.equal((await invoke('get-branch-report', id)).weakened.length, 1, id);
  for (const id of ['shell', 'unknown']) assert.deepEqual(await invoke('get-branch-report', id), { error: 'This session has no folder to check.' });
  assert.equal(quit.length, 1);
  quit[0]();
});

test('the changes of a branch are read only in a folder of the project', async () => {
  const { invoke } = setup();
  assert.match((await invoke('get-branch-changes', 'no such project', repository({ 'a.js': 'x\n' }))).error, /[Pp]roject/);
});

test('the findings are typed into the terminal of the running session and counted as input of the user', async () => {
  const root = weakened();
  const world = setup({ states: [state('live', { projectPath: root })], blocked: 'has-draft' });
  const answer = await world.invoke('draft-branch-findings', 'live', 'type');
  assert.equal(answer.ok, true);
  assert.equal(world.written.join(''), `\u001b[200~${answer.text}\u001b[201~`);
  assert.equal(world.inputs[0][0], 'live');
  const busy = setup({ states: [state('live', { projectPath: root })], blocked: 'not-ready' });
  assert.match((await busy.invoke('draft-branch-findings', 'live', 'type')).error, /idle/);
  assert.deepEqual(busy.written, []);
});

test('the comments on a diff go to a running session of the project, with its name, as a draft', async () => {
  const states = [state('live', { projectId: 'p1', runtime: 'codex', busy: true }), state('bare', { projectPath: null, runtime: null, startedAt: null, attention: true }), state('over', { projectId: 'p1', exited: true }), state('shell', { projectId: 'p1', type: 'terminal' })];
  const world = setup({ states, rows: { live: { summary: 'Fix the cart', modified: '2026-05-01T12:00:00Z' }, bare: { projectPath: '/srv/board', runtime: 'claude' } }, metas: { bare: { projectId: 'p1', name: 'Board' } } });
  assert.deepEqual(await world.invoke('get-diff-comment-sessions', 'p1', '/srv/shop'), [
    { sessionId: 'live', title: 'Fix the cart', cli: 'codex', isHere: true, state: 'working', at: Date.parse('2026-05-01T12:00:00Z') },
    { sessionId: 'bare', title: 'Board', cli: 'claude', isHere: false, state: 'waiting', at: 0 },
  ]);
  const comment = { path: 'a.ts', where: 'unstaged', old: null, new: [3, 3], code: '+a\u001b[201~\r', more: 0, text: 'Why?\r', isOutdated: false };
  const answer = await world.invoke('draft-diff-comments', 'live', 'type', { repo: '/srv/shop', comments: [comment] });
  assert.equal(answer.ok, true);
  assert.deepEqual(world.written, [`\u001b[200~${answer.text}\u001b[201~`]);
  assert.equal(world.written[0].includes('\r'), false);
  assert.equal(world.written[0].split('\u001b[201~').length, 2);
  assert.deepEqual(world.inputs, [['live', world.written[0]]]);
});

test('a session the app knows nothing of has no folder, and is Claude', async () => {
  const world = setup({ states: [state('new', { projectId: 'p1', projectPath: null, startedAt: null })] });
  assert.deepEqual(await world.invoke('get-diff-comment-sessions', 'p1', '/srv/shop'), [{ sessionId: 'new', title: 'New session', cli: 'claude', isHere: false, state: 'idle', at: 0 }]);
});

test('a session with no transcript yet is named by the title of its terminal, as in the side bar', async () => {
  const world = setup({ states: [state('live', { projectId: 'p1' })] });
  // Kept under the id it started with; the session has another one by now.
  world.activeSessions.get('key')._cliTitle = 'Task 1 of alpha';
  assert.equal((await world.invoke('get-diff-comment-sessions', 'p1', '/srv/shop'))[0].title, 'Task 1 of alpha');
});

test('the proof asks for the shell of the CLI of the session', async () => {
  const root = weakened();
  write(root, { 'test/b.test.js': TEST });
  const world = setup({ states: [state('new', { projectPath: root })], rows: { saved: { projectPath: root, runtime: 'codex' } } });
  await world.invoke('prepare-red-proof', 'saved');
  await world.invoke('prepare-red-proof', 'new');
  assert.deepEqual(world.contexts, [
    ['saved', 'codex'],
    ['new', 'claude'],
  ]);
});

test('two running sessions are told of a file both wrote since they started, and of a claim of their squad', async () => {
  const world = setup({
    states: [state('one'), state('two'), state('three', { startedAt: null, projectPath: null }), state('over', { exited: true }), state('shell', { type: 'terminal' })],
    metas: { one: { squadId: 'sq', squadName: 'ada', name: 'First' }, two: { squadId: 'sq', squadName: 'bo', name: 'Second' } },
  });
  createSquadStore({ dir: path.join(world.DATA_DIR, 'squads') }).claim('sq', 'bo', { folder: '/srv/shop', paths: ['docs/'], minutes: 30 });
  addSession(world.database, 'one', '/srv/shop');
  addWrite(world.database, 'one', 'a.ts', { at: '2026-05-01T11:00:00.000Z' });
  addWrite(world.database, 'one', 'docs/x.md', { at: '2026-05-01T11:00:00.000Z' });
  addWrite(world.database, 'one', 'before.ts', { at: '2026-04-01T00:00:00.000Z' });
  // The index has no folder of this one yet: its relative path is from where it runs.
  addWrite(world.database, 'two', 'a.ts', { at: '2026-05-01T12:00:00.000Z' });
  addWrite(world.database, 'two', 'before.ts', { at: '2026-05-01T12:00:00.000Z' });
  // With no start known, only what was written lately counts.
  addWrite(world.database, 'three', '/srv/shop/a.ts', { at: new Date().toISOString() });
  addWrite(world.database, 'three', '/srv/shop/before.ts', { at: '2020-01-01T00:00:00.000Z' });
  const found = await world.invoke('get-file-conflicts');
  const told = (id) => found[id].map((one) => `${one.file} ${one.how} ${one.by}`).sort();
  assert.deepEqual(told('one'), ['a.ts changed New session', 'a.ts changed Second', 'x.md claimed Second']);
  assert.deepEqual(told('two'), ['a.ts changed First', 'a.ts changed New session', 'x.md changed First']);
  assert.deepEqual(Object.keys(found).sort(), ['one', 'three', 'two']);
});

test('with one running session there is nothing to compare', async () => {
  assert.deepEqual(await setup({ states: [state('one')] }).invoke('get-file-conflicts'), {});
});

test('who changed a file names the agent as it is now, or as it was when it is gone, and whether the session is there', async () => {
  const world = setup({ rows: { kept: { runtime: 'codex', summary: 'Fix the cart' }, plain: {} } });
  for (const id of ['kept', 'gone', 'plain']) {
    addSession(world.database, id, '/srv/shop');
    addWrite(world.database, id, 'a.ts', { at: `2026-05-0${id.length}` });
  }
  const found = await world.invoke('get-file-sessions', '/srv/shop/a.ts');
  assert.deepEqual(Object.fromEntries(found.map((one) => [one.sessionId, [one.title, one.cli, one.agent, one.canAsk]])), { kept: ['Fix the cart', 'codex', { id: 'p1', name: 'Reviewer' }, true], gone: ['New session', 'claude', { id: 'p-gone', name: 'Old name' }, false], plain: ['New session', 'claude', null, true] });
  assert.deepEqual(await world.invoke('get-agent-experience', 'kept'), {});
});

test('what an earlier proof left that cannot be swept is logged and breaks nothing', async (t) => {
  const tmp = process.env.TMPDIR;
  const world = (() => {
    const DATA = tempDir();
    process.env.TMPDIR = path.join(DATA, 'missing');
    t.after(() => (process.env.TMPDIR = tmp));
    assert.equal(os.tmpdir(), process.env.TMPDIR);
    const errors = [];
    wireChecks({ ipcMain: { handle() {} }, db: { DATA_DIR: DATA }, agents: {}, activeSessions: new Map(), states: () => [], delivery: {}, contextOf: async () => ({}), onQuit() {}, log: { error: (...args) => errors.push(args) } });
    return { errors };
  })();
  while (!world.errors.length) await new Promise((resolve) => setImmediate(resolve));
  assert.match(world.errors[0][0], /could not be removed/);
  assert.equal(fs.existsSync(process.env.TMPDIR), false);
});

test('a squad whose claims cannot be read does not take the conflicts of the others away', async () => {
  const world = setup({ states: [state('one'), state('two')], metas: { one: { squadId: 'sq', squadName: 'ada' } } });
  write(world.DATA_DIR, { 'squads/sq/claims.json': '{' });
  for (const id of ['one', 'two']) addWrite(world.database, id, '/srv/shop/a.ts', { at: '2026-05-01T11:00:00.000Z' });
  const found = await world.invoke('get-file-conflicts');
  assert.deepEqual(Object.keys(found).sort(), ['one', 'two']);
  assert.match(world.errors[0][0], /claims of the squad sq/);
});
