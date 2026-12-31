// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles as a window changes them (src/main/agents/service.ts, ipc.ts), put together as the app does
// (src/main/app/agents-wiring.ts), on Node's own SQLite.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createAgents } = require(paths.file('src/main/app/agents-wiring.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const plain = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

function setup({ global = {}, enabled = ['claude', 'codex', 'opencode'] } = {}) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const handlers = new Map();
  const events = [];
  const active = new Map();
  const on = new Set(enabled);
  let paused = 0;
  const agents = createAgents({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    db: {
      database,
      getSetting: () => global,
      getMeta: (id) => (id === 'named' ? { name: 'By the user' } : null),
      getCachedSessionInfo: (id) => (id === 'read' ? { aiTitle: 'From the transcript', summary: null } : null),
      getProject: (id) => (id === 'p1' ? { id } : null),
      getTrack: (id) => (id === 't1' ? { id, projectId: 'p1' } : null),
      listProjects: () => [{ id: 'p1' }],
      listProjectFolders: () => [],
    },
    // Nothing is written there: no agent here has a skill.
    userDataDir: path.join(os.tmpdir(), 'agent-profiles-service'),
    addSink: () => () => {},
    log: { info() {}, warn() {}, error() {} },
    notifications: { send() {} },
    activeSessions: active,
    emit: (...args) => events.push(args),
    isCliEnabled: (cli) => on.has(cli),
    isClaudeAccount: (id) => id === 'default',
    schedulesChanged: () => {
      paused += 1;
    },
  });
  const ask = (channel, ...args) => plain(handlers.get(channel)(null, ...args));
  return { agents, ask, events, active, database, handlers, pausedTold: () => paused };
}

test('a blank agent is made with the user’s CLI, and told of', () => {
  const { ask, events } = setup({ global: { workSessionsProvider: 'codex' } });
  const first = ask('create-agent-profile', {});
  assert.equal(first.name, 'New agent');
  assert.equal(first.slug, 'new-agent');
  assert.equal(first.cli, 'codex');
  assert.equal(first.origin, 'user');
  assert.equal(first.approved, true);
  assert.equal(first.revision, 1);
  assert.deepEqual(events, [['agent-profiles-changed', first.id]]);
  const second = ask('create-agent-profile', {});
  assert.deepEqual([second.name, second.slug, second.sortOrder], ['New agent 2', 'new-agent-2', 1]);
  assert.deepEqual(plain(ask('get-agent-profile', first.id)), first);
  assert.equal(ask('get-agent-profile', 'none'), null);
});

test('the CLI of a new agent is one that is on', () => {
  assert.equal(setup({ global: { workSessionsProvider: 'codex' }, enabled: ['opencode'] }).ask('create-agent-profile', {}).cli, 'opencode');
  assert.equal(setup({ enabled: [] }).ask('create-agent-profile', {}).cli, 'claude');
});

test('a ready agent comes with its instructions, the reviewer on another CLI when there is one', () => {
  const { ask } = setup();
  const reviewer = ask('create-agent-profile', { templateId: 'reviewer' });
  assert.equal(reviewer.name, 'Reviewer');
  assert.equal(reviewer.cli, 'codex');
  assert.equal(reviewer.origin, 'template');
  assert.match(reviewer.instructions, /^# Reviewer/);
  const writer = ask('create-agent-profile', { templateId: 'test-writer', name: 'Mine' });
  assert.deepEqual([writer.name, writer.cli, writer.icon], ['Mine', 'claude', 'check']);
  assert.equal(setup({ enabled: ['claude'] }).ask('create-agent-profile', { templateId: 'reviewer' }).cli, 'claude');
  assert.match(ask('create-agent-profile', { templateId: 'none' }).error, /no such template/);
  assert.equal(ask('get-agent-templates').length, 6);
});

test('instructions make a revision only when they change, and an old one comes back as a new one', () => {
  const { ask } = setup();
  const { id } = ask('create-agent-profile', { instructions: 'one' });
  assert.equal(ask('update-agent-profile', id, { role: 'r' }).revision, 1);
  assert.equal(ask('update-agent-profile', id, { instructions: 'two' }).revision, 2);
  assert.deepEqual(
    ask('get-agent-revisions', id).map((one) => [one.revision, one.instructions]),
    [
      [2, 'two'],
      [1, 'one'],
    ],
  );
  const back = ask('restore-agent-revision', id, 1);
  assert.deepEqual([back.revision, back.instructions], [3, 'one']);
  assert.equal(ask('restore-agent-revision', id, 1).revision, 3, 'the same text is no new one');
  assert.match(ask('restore-agent-revision', id, 9).error, /no such revision/);
  assert.match(ask('restore-agent-revision', id, -1).error, /not a number/);
});

test('a new name is a new slug; another CLI leaves the model of the old one; the account must be known', () => {
  const { ask } = setup();
  const { id } = ask('create-agent-profile', { name: 'Same', model: 'opus', effort: 'max' });
  ask('create-agent-profile', { name: 'Other' });
  const renamed = ask('update-agent-profile', id, { name: 'Other' });
  assert.deepEqual([renamed.slug, renamed.model], ['other-2', 'opus']);
  const moved = ask('update-agent-profile', id, { cli: 'codex' });
  assert.deepEqual([moved.model, moved.effort], ['', '']);
  assert.match(ask('update-agent-profile', id, { effort: 'nothing' }).error, /Invalid effort/);
  assert.equal(ask('update-agent-profile', id, { claudeConfigDir: 'default' }).claudeConfigDir, 'default');
  assert.match(ask('update-agent-profile', id, { claudeConfigDir: '/tmp/x' }).error, /not known/);
  assert.match(ask('update-agent-profile', 'none', {}).error, /no such agent/);
  assert.match(ask('update-agent-profile', 3, {}).error, /not an id/);
  assert.match(ask('update-agent-profile', id, { env: 'X=1' }).error, /Unsupported/);
});

test('an agent that was not approved is, when the user says so; a copy is as approved as the first', () => {
  const { ask, agents } = setup();
  const made = ask('create-agent-profile', { name: 'Imported' });
  agents.store.save({ ...made, approved: false, origin: 'import' });
  const copy = ask('duplicate-agent-profile', made.id);
  assert.deepEqual([copy.name, copy.slug, copy.approved, copy.origin, copy.sortOrder], ['Imported copy', 'imported-copy', false, 'user', 1]);
  assert.equal(ask('duplicate-agent-profile', made.id).name, 'Imported copy 2');
  const long = ask('create-agent-profile', { name: 'x'.repeat(60) });
  assert.equal(ask('duplicate-agent-profile', long.id).name, `${'x'.repeat(55)} copy`);
  assert.equal(ask('duplicate-agent-profile', long.id).name, `${'x'.repeat(55)} co 2`);
  assert.equal(ask('approve-agent-profile', made.id).approved, true);
});

test('archiving and moving keep the places of the others', () => {
  const { ask } = setup();
  const [a, b, c] = ['a', 'b', 'c'].map((name) => ask('create-agent-profile', { name }));
  assert.equal(ask('set-agent-profile-status', b.id, 'archived').status, 'archived');
  assert.match(ask('set-agent-profile-status', b.id, 'gone').error, /not a choice/);
  const names = () => ask('get-agent-profiles').map((row) => row.name);
  assert.deepEqual(ask('move-agent-profile', c.id, 0), { ok: true });
  assert.deepEqual(names(), ['c', 'b', 'a']);
  ask('move-agent-profile', c.id, 99);
  assert.deepEqual(names(), ['a', 'b', 'c']);
  assert.equal(ask('get-agent-profiles')[0].id, a.id);
});

test('the rows have the figures of the open sessions and no instructions', () => {
  const { ask, agents, active } = setup();
  const { id } = ask('create-agent-profile', { instructions: 'secret' });
  const linked = (sessionId, more = {}) => agents.store.links.linkSession({ sessionId, profileId: id, profileName: 'A', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', choices: { cli: 'claude', model: 'opus', effort: '', permissions: {} }, toolLimit: null, startedAt: sessionId, ...more });
  for (const sessionId of ['named', 'read', 'shown', 'ended']) linked(sessionId);
  linked('lost', { choices: null });
  active.set('temporary', { realSessionId: 'named', _needsAttention: true });
  active.set('read', { _titleAttention: false });
  active.set('shown', { _cliTitle: 'On the terminal', _titleAttention: true });
  active.set('ended', { exited: true });
  active.set('no-agent', {});
  const [row] = ask('get-agent-profiles');
  assert.equal('instructions' in row, false);
  assert.equal(row.scheduled, false);
  assert.deepEqual(row.figures, { memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 5, running: 3, attention: 2 });
  const page = ask('get-agent-sessions', id, 0);
  assert.equal(page.total, 5);
  assert.deepEqual(
    page.rows.map((one) => [one.sessionId, one.title, one.running, one.attention, one.cli, one.model]),
    [
      ['shown', 'On the terminal', true, true, 'claude', 'opus'],
      ['read', 'From the transcript', true, false, 'claude', 'opus'],
      ['named', 'By the user', true, true, 'claude', 'opus'],
      ['lost', '', false, false, null, ''],
      ['ended', '', false, false, 'claude', 'opus'],
    ],
  );
});

test('the default agent of a project or a track is an active one', () => {
  const { ask } = setup();
  const { id } = ask('create-agent-profile', {});
  assert.deepEqual(ask('set-agent-default', 'project', 'p1', id), { ok: true });
  assert.deepEqual(ask('set-agent-default', 'track', 't1', id), { ok: true });
  assert.deepEqual(ask('get-agent-defaults', 'p1'), { project: id, tracks: { t1: id } });
  assert.deepEqual(ask('set-agent-default', 'track', 't1', null), { ok: true });
  assert.match(ask('set-agent-default', 'project', 'none', id).error, /no such project/);
  assert.match(ask('set-agent-default', 'track', 'none', id).error, /no such track/);
  assert.match(ask('set-agent-default', 'folder', 'p1', id).error, /not a choice/);
  assert.match(ask('set-agent-default', 'project', 'p1', 'none').error, /no such agent/);
  ask('set-agent-profile-status', id, 'archived');
  assert.match(ask('set-agent-default', 'project', 'p1', id).error, /archived/);
});

test('deleting tells how many scheduled tasks were paused', () => {
  const { ask, database, pausedTold, agents, events } = setup();
  const [a, b] = [ask('create-agent-profile', {}), ask('create-agent-profile', {})];
  database.prepare('INSERT INTO schedules (id, name, prompt, every, created, agentProfileId) VALUES (?, ?, ?, ?, ?, ?)').run('s', 's', 'p', 'day', 'c', a.id);
  assert.equal(ask('get-agent-profiles')[0].scheduled, true);
  assert.deepEqual(ask('delete-agent-profile', a.id), { ok: true, pausedSchedules: 1 });
  assert.deepEqual(ask('delete-agent-profile', b.id), { ok: true, pausedSchedules: 0 });
  assert.equal(pausedTold(), 1);
  assert.match(ask('delete-agent-profile', a.id).error, /no such agent/);
  agents.changed(null);
  assert.deepEqual(events.at(-1), ['agent-profiles-changed', null]);
});

test('another CLI does not take the bypass given for the one before; what restricts stays', () => {
  const { ask } = setup();
  const made = (permissions) => ask('create-agent-profile', { name: 'Builder', cli: 'codex', permissions }).id;
  const loose = made({ dangerouslySkipPermissions: true, codexSandbox: 'read-only' });
  assert.deepEqual(ask('update-agent-profile', loose, { cli: 'codex' }).permissions, { dangerouslySkipPermissions: true, codexSandbox: 'read-only' });
  assert.deepEqual(ask('update-agent-profile', loose, { cli: 'opencode' }).permissions, { codexSandbox: 'read-only' });
  const strict = made({ dangerouslySkipPermissions: false });
  assert.deepEqual(ask('update-agent-profile', strict, { cli: 'opencode' }).permissions, { dangerouslySkipPermissions: false });
  const again = made({ dangerouslySkipPermissions: true });
  assert.deepEqual(ask('update-agent-profile', again, { cli: 'opencode', permissions: { dangerouslySkipPermissions: true } }).permissions, { dangerouslySkipPermissions: true });
});
