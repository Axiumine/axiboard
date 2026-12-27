// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/session-control.ts where test/session-control.test.js does not go: what a caller that nobody has a record of
// (no squad, no project, no folder) gets of each tool, the rows of a project's sessions with no date, a start whose
// project cannot say where it goes, and what a transcript says when a block has no text.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createSessionControl, lastMessages } = require(srcPaths.file('session-control'));

const APP = '/work/app';
const OTHER = '/work/other';
const NOT_OPEN = 'This session is not open in Axiboard. Open it there to use these tools.';
const VALID_UI = 'root = Stack([t])\nt = TextContent("Hi")';

const liveState = (id, projectPath = APP) => ({ sessionId: id, type: 'cli', runtime: 'claude', projectPath, exited: false, busy: false, attention: false, starting: false });

/** The core over fakes: `meta` and `live` by session id, `over` replaces any dependency. */
function world({ meta = {}, live = [], over = {}, dbOver = {}, projectsOver = {} } = {}) {
  const states = new Map(live.map((state) => [state.sessionId, state]));
  const saved = [];
  const control = createSessionControl({
    launcher: { launch: async () => ({ sessionId: 'new-session' }) },
    db: {
      getMeta: (id) => meta[id] ?? null,
      getCachedSessionInfo: () => null,
      setSessionLaunch() {},
      countLaunchedBy: () => 0,
      squadMembers: () => [],
      ...dbOver,
    },
    projects: {
      listProjects: () => [{ id: 'p1', name: 'App', root: APP }],
      listProjectFolders: () => [],
      listTracks: () => [],
      resolveScheduleContext: () => ({ target: { projectPath: APP } }),
      isInside: (folder, root) => folder === root || folder.startsWith(`${root}/`),
      listProjectSessions: () => [],
      hasSessions: () => false,
      ...projectsOver,
    },
    liveState: (id) => states.get(id) ?? null,
    liveStates: () => [...states.values()],
    readTail: async () => ({ messages: [] }),
    stopSession: async () => ({ ok: true }),
    settingsFor: () => ({ agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10 }),
    isCliEnabled: () => true,
    newId: () => 'squad-new',
    log: { error() {} },
    setTimer: () => ({}),
    clearTimer() {},
    squads: { post: () => ({ number: 1 }), unread: () => ['unread'], writeStory() {}, setStatus: () => ({}), statusOf: () => null, claim: () => ({ conflicts: [] }), release: () => 0, claims: () => [] },
    wake() {},
    hasTools: () => true,
    notify: () => ({ id: 1 }),
    createWorktree: async () => ({ worktree: { path: '/x' } }),
    genUi: {
      save: (input) => {
        saved.push(input);
        return { id: 'ui-1' };
      },
    },
    ...over,
  });
  return { control, saved };
}

test('a session in no squad has no messages, no claim to release, and cannot send to a name', async () => {
  const { control } = world({ live: [liveState('solo')] });
  assert.deepEqual(await control.call('solo', 'read_messages', {}), { ok: true, value: [] });
  assert.deepEqual(await control.call('solo', 'release_files', {}), { ok: true, value: { released: 0 } });
  const refused = await control.call('solo', 'send_message', { to: 'helper', subject: 'Hello', body: 'Are you there?' });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /squad|"helper"/);
});

test('files are claimed and released from the folder a session runs in: one that has none is not open', async () => {
  const { control } = world({ live: [liveState('nowhere', null)] });
  for (const [tool, args] of [
    ['claim_files', { paths: ['a.txt'], minutes: 5 }],
    ['release_files', {}],
  ]) {
    assert.deepEqual(await control.call('nowhere', tool, args), { ok: false, error: NOT_OPEN }, tool);
  }
});

test('an interface shown from a session in no project is kept with no project', async () => {
  const { control, saved } = world({ live: [liveState('free', OTHER)] });
  const answer = await control.call('free', 'show_ui', { title: 'Pick', ui: VALID_UI });
  assert.equal(answer.ok, true);
  assert.deepEqual(
    saved.map(({ sessionId, projectId, title }) => [sessionId, projectId, title]),
    [['free', null, 'Pick']],
  );
});

test('a squad member nobody has a record of is listed without a project, a title or a place', async () => {
  const meta = { lead: { squadId: 'squad', squadName: 'lead' } };
  const members = [
    { sessionId: 'lead', squadName: 'lead' },
    { sessionId: 'gone', squadName: 'gone' },
  ];
  const { control } = world({ meta, live: [liveState('lead')], dbOver: { squadMembers: () => members } });
  const { value } = await control.call('lead', 'list_sessions', { scope: 'squad' });
  assert.deepEqual(
    value.map((row) => [row.sessionId, row.projectName, row.folder, row.cli]),
    [
      ['lead', 'App', APP, 'claude'],
      ['gone', null, null, null],
    ],
  );
});

test('the sessions of a project with no date keep the order they came in, the running ones first', async () => {
  const rows = ['a', 'b', 'c'].map((sessionId) => ({ sessionId, projectId: 'p1', projectPath: APP, runtime: 'claude', type: 'cli' }));
  const { control } = world({ live: [liveState('lead'), liveState('c')], projectsOver: { listProjectSessions: () => rows } });
  const { value } = await control.call('lead', 'list_sessions', { scope: 'project' });
  assert.deepEqual(
    value.map((row) => row.sessionId),
    ['c', 'a', 'b'],
  );
});

test('a session starts only where its project says it can: what the project answers is what the agent reads', async () => {
  const { control } = world({
    live: [liveState('lead')],
    projectsOver: { resolveScheduleContext: () => ({ error: 'This track has no folder yet.' }) },
  });
  const answer = await control.call('lead', 'start_session', { prompt: 'Work on it', project: 'App' });
  assert.deepEqual(answer, { ok: false, error: 'This track has no folder yet.' });
});

test('a message written with no text in a block is read without it', () => {
  const entry = { type: 'user', uuid: 'u1', message: { role: 'user', content: [{ type: 'text', text: 'Hello <system-reminder>hidden</system-reminder>' }, { type: 'text' }] } };
  assert.deepEqual(
    lastMessages([entry], 5, 'claude').map(({ role, text }) => [role, text.trim()]),
    [['user', 'Hello']],
  );
});
