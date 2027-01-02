// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project for its Overview (src/main/overview/project-sessions.ts, listed-sessions.ts): which ones they
// are, by the rule of the project's own list, and what waits for the user or works (readers/sessions.ts,
// readers/session-signs.ts). What the app keeps of them (the tree, later, pull requests, changes) is in overview-session-lists.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { createProjectSessions } = main('overview/project-sessions');
const { OPEN_EVENTS, openStates, sessionsReader, waitingReader } = main('overview/readers/sessions');
const { createLastAction, marksReader, signsReader } = main('overview/readers/session-signs');
const { ATTENTION_BODY } = main('alert-words');
const { memoryDatabase } = require('../testing/memory-sqlite');

const ROOT = path.join(os.tmpdir(), 'axiboard-ov-none', 'one');
const NOW = Date.UTC(2026, 11, 24, 12);

/** The database's part: rows of the sessions on disk, and what is kept of each. */
function dbWith({ cached = [], meta = {} } = {}) {
  const projects = [
    { id: 'p1', root: ROOT },
    { id: 'p2', root: path.join(ROOT, '..', 'two') },
  ];
  const world = { listed: 0 };
  return Object.assign(world, {
    listProjects: () => {
      world.listed += 1;
      return projects;
    },
    getProject: (id) => projects.find((one) => one.id === id),
    getMeta: (id) => meta[id] ?? null,
    getAllMeta: () => new Map(Object.entries(meta)),
    getAllCached: () => cached,
    getCachedSessionInfo: (id) => cached.find(({ sessionId }) => sessionId === id) ?? null,
  });
}

test('which project a session is in: where it is filed, else by its folder, live or not', () => {
  const live = new Map([
    ['new', { projectPath: path.join(ROOT, 'src') }],
    ['launched', { realSessionId: 'real', projectId: 'p1', projectPath: '/elsewhere' }],
    ['alone', { projectPath: '/elsewhere' }],
    ['nowhere', {}],
    ['ended', { projectId: 'p1', exited: true, projectPath: ROOT }],
    ['shell', { isPlainTerminal: true, projectPath: ROOT }],
  ]);
  const db = dbWith({
    cached: [
      { sessionId: 'old', projectPath: ROOT, summary: 'As it began' },
      { sessionId: 'moved', projectPath: ROOT },
      { sessionId: 'lost', projectPath: ROOT },
    ],
    meta: { moved: { projectId: 'p2' }, lost: { projectId: 'deleted' }, real: { name: 'Named' }, kept: { name: 'Only kept' } },
  });
  const sessions = createProjectSessions({ db, live });
  const owners = Object.fromEntries(['new', 'real', 'launched', 'alone', 'nowhere', 'old', 'moved', 'lost', 'kept', 'unknown'].map((id) => [id, sessions.ownerOf(id)]));
  assert.deepEqual(owners, { new: 'p1', real: 'p1', launched: 'p1', alone: null, nowhere: null, old: 'p1', moved: 'p2', lost: 'p1', kept: null, unknown: undefined });
  assert.deepEqual([...sessions.idsOf('p1')].sort(), ['ended', 'lost', 'new', 'old', 'real', 'shell']);
  assert.deepEqual(
    sessions.openIn('p1').map(({ id }) => id),
    ['new', 'real', 'ended', 'shell'],
    'one is told by the id its CLI gave it',
  );
  db.listed = 0;
  assert.deepEqual([...sessions.among('p1', ['old', 'moved', 'new', 'alone'])], ['old', 'new']);
  assert.equal(db.listed, 1, 'the folders of the projects are looked up once');
  assert.deepEqual(['launched', 'real', 'unknown'].map(sessions.idNow), ['real', 'real', 'unknown']);
  assert.deepEqual(['real', 'old', 'kept', 'unknown'].map(sessions.isKnown), [true, true, false, false]);
  assert.deepEqual(['kept', 'unknown'].map(sessions.isSession), [true, false]);
  assert.deepEqual(['real', 'old', 'unknown'].map(sessions.titleOf), ['Named', 'As it began', '']);
  assert.deepEqual(sessions.running(), [
    { id: 'new', title: '', folder: path.join(ROOT, 'src') },
    { id: 'real', title: 'Named', folder: '/elsewhere' },
    { id: 'alone', title: '', folder: '/elsewhere' },
  ]);
});

const state = (sessionId, about = {}) => ({ sessionId, busy: false, attention: false, exited: false, starting: false, subagents: false, ...about });
const question = (sessionId, about = {}) => ({ sessionId, callId: `c-${sessionId}`, text: 'Red or blue?', more: 0, at: 5, ...about });
const confirmation = (sessionId, about = {}) => ({ id: `q-${sessionId}`, sessionId, askedAt: 1, title: 'Delete it?', ...about });
/** The project of each session; p1 for the others. */
const OWNERS = { other: 'p2', alone: null, 'client:2': undefined, 'client:3': undefined };
/** What the app answers, with every session of the project named after its id. */
function worldOf(answers = {}, { marks = {}, diffs = [], open = [], ids = {} } = {}) {
  const all = { 'get-confirmations': [], 'get-open-questions': [], 'get-session-states': [], 'get-asked-permission': null, ...answers };
  const asked = [];
  const ask = async (channel, ...args) => {
    asked.push([channel, ...args]);
    if (channel === 'get-open-questions' && !args[0]) return all[channel].filter(({ isDismissed }) => !isDismissed);
    return typeof all[channel] === 'function' ? all[channel](...args) : all[channel];
  };
  const sessions = {
    idNow: (id) => ids[id] ?? id,
    ownerOf: (id) => (id in OWNERS ? OWNERS[id] : 'p1'),
    titleOf: (id) => (id.startsWith('new') ? '' : `T ${id}`),
    among: (_id, list) => new Set([...list].filter((id) => !/^(?:other|client:)/.test(id))),
    openIn: () => open,
    isArchived: (id) => id === 'archived',
  };
  return { ask, asked, sessions, pendingDiffs: () => diffs, marks: { of: (list) => new Map(Object.entries(marks).filter(([id]) => list.has(id))) }, answers: all };
}

test('what waits: questions, changes to review, and the sessions whose terminal says that they wait', async () => {
  const world = worldOf(
    {
      'get-confirmations': [confirmation('c1'), confirmation('client:1', { projectId: 'p1' }), confirmation('client:2', { projectId: 'p2' })],
      'get-open-questions': [question('old'), question('off', { text: ATTENTION_BODY }), question('gone', { isDismissed: true }), question('other')],
      'get-session-states': [
        state('new-id', { attention: true }),
        state('perm', { attention: true }),
        state('plan', { attention: true }),
        state('asks', { attention: true }),
        state('unmarked', { attention: true }),
        state('ended', { attention: true, exited: true }),
        state('gone', { attention: true }),
        state('busy', { busy: true }),
      ],
    },
    {
      ids: { old: 'new-id' },
      diffs: [
        { sessionId: 'd1', diffId: 'x', oldFilePath: 'a.ts', tabName: 'A', openedAt: 3 },
        { sessionId: 'd2', diffId: 'y', oldFilePath: undefined, tabName: 'New file', openedAt: 4 },
        { sessionId: 'd3', diffId: 'z', openedAt: 4 },
      ],
      marks: {
        perm: { isAsking: true, askedAt: new Date(NOW).toISOString(), askedKind: 'permission' },
        plan: { isAsking: true, askedAt: new Date(NOW).toISOString(), askedKind: 'plan' },
        asks: { isAsking: true, askedAt: new Date(NOW).toISOString(), askedKind: 'question' },
        unmarked: { isAsking: false, askedAt: 'x', askedKind: 'plan' },
      },
    },
  );
  const { value } = await waitingReader(world).read({ id: 'p1' }, world);
  assert.deepEqual(
    value.items.map(({ kind, sessionId, askedAt }) => [kind, sessionId, askedAt]),
    [
      ['confirmation', 'c1', 1],
      ['confirmation', 'client:1', 1],
      ['question', 'new-id', 5],
      ['question', 'off', 5],
      ['diff', 'd1', 3],
      ['diff', 'd2', 4],
      ['diff', 'd3', 4],
      ['permission', 'perm', NOW],
      ['plan', 'plan', NOW],
      ['attention', 'asks', NOW],
      ['attention', 'unmarked', undefined],
    ],
  );
  const by = Object.fromEntries(value.items.map((item) => [item.sessionId, item]));
  assert.deepEqual([by['new-id'].text, by.off.text, by['new-id'].session], ['Red or blue?', null, ''], 'with the words switched off no text is told');
  assert.deepEqual([by.d1.file, by.d2.file, by.d3.file], ['a.ts', 'New file', null]);
  world.answers['get-open-questions'] = null;
  await assert.rejects(waitingReader(world).read({ id: 'p1' }, world), { message: 'The computer did not list the open questions.' });
});

test('what waits in every project, each with the one it is of, and what a permission is asked for', async () => {
  const call = { callId: 'c1', tool: 'Bash', text: 'npm test' };
  const world = worldOf(
    {
      'get-confirmations': [confirmation('client:2', { projectId: 'p2' }), confirmation('client:3')],
      'get-open-questions': [question('other')],
      'get-session-states': [state('perm', { attention: true }), state('vague', { attention: true }), state('alone', { attention: true })],
      'get-asked-permission': (id) => (id === 'perm' ? call : null),
    },
    { marks: Object.fromEntries(['perm', 'vague'].map((id) => [id, { isAsking: true, askedAt: new Date(NOW).toISOString(), askedKind: 'permission' }])) },
  );
  const { value } = await waitingReader(world).read({ id: '*' }, world);
  assert.deepEqual(
    value.items.map((item) => [item.kind, item.sessionId, item.projectId, item.call]),
    [
      ['confirmation', 'client:2', 'p2', undefined],
      ['confirmation', 'client:3', null, undefined],
      ['question', 'other', 'p2', undefined],
      ['permission', 'perm', 'p1', call],
      ['permission', 'vague', 'p1', undefined],
      ['attention', 'alone', null, undefined],
    ],
  );
});

test('the open sessions: what each is and does, since when it works, and whether it asks', async () => {
  const context = { percent: 40 };
  const quiet = { since: 5 };
  const awaiting = { since: 5, until: 6, for: [] };
  const open = [
    { id: 'works', session: { projectPath: ROOT, runtime: 'codex', _workingSince: 7 } },
    { id: 'agents', session: { projectPath: ROOT, _workingSince: 8 } },
    { id: 'asks', session: { _workingSince: 9 } },
    { id: 'new-shell', session: { projectPath: ROOT, isPlainTerminal: true } },
    { id: 'new', session: { projectPath: ROOT } },
    { id: 'ended', session: { projectPath: ROOT, exited: true, _workingSince: 3 } },
    { id: 'unsaid', session: {} },
  ];
  const world = worldOf(
    {
      'get-session-states': [state('works', { busy: true, context, quiet, awaiting, other: 'left out' }), state('agents', { subagents: true }), state('asks', { attention: true }), state('new-shell'), state('new'), state('ended', { busy: true, exited: true })],
      'get-open-questions': [question('ended')],
    },
    { open },
  );
  const { sessions } = (await sessionsReader(world).read({ id: 'p1' }, world)).value;
  assert.deepEqual(
    sessions.map((one) => [one.session.sessionId, one.title, one.asks, one.workingSince]),
    [
      ['works', 'T works', false, 7],
      ['agents', 'T agents', false, 8],
      ['asks', 'T asks', true, undefined],
      ['new-shell', 'Terminal', false, undefined],
      ['new', '', false, undefined],
      ['ended', 'T ended', false, undefined],
    ],
  );
  assert.deepEqual(sessions[0], { session: { sessionId: 'works', projectPath: ROOT, runtime: 'codex', type: 'cli' }, live: { busy: true, attention: false, exited: false, starting: false, subagents: false, context, quiet, awaiting }, title: 'T works', asks: false, workingSince: 7 });
  assert.deepEqual([sessions[2].session, sessions[3].session.type], [{ sessionId: 'asks', projectPath: '', runtime: null, type: 'cli' }, 'terminal']);
  assert.deepEqual([...(await openStates(world.ask, world)).asking], ['ended', 'asks']);
});

test('what was left to read: the latest first, with the first lines of five, but not of one that asks', async () => {
  const at = (minutes) => new Date(NOW - minutes * 60_000).toISOString();
  const unread = ['never', 'f', 'b', 'a', 'c', 'd', 'e', 'never-2', 'asks', 'archived', 'other'];
  const marks = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => [id, { finishedAt: at(i + 1) }]));
  const said = { a: '# Done\nAll of it', b: '', c: null };
  const world = worldOf({ 'get-open-questions': [question('asks')], 'get-session-last-message': (id) => (id === 'c' ? { ok: false, text: 5 } : { text: said[id] ?? `Of ${id}` }) }, { marks });
  let mayQuote = true;
  const reader = marksReader({ ...world, unread: () => unread, mayQuote: () => mayQuote });
  const read = async (last = null) => {
    world.asked.length = 0;
    return (await reader.read({ id: 'p1' }, { ask: world.ask, last })).value;
  };
  const value = await read();
  assert.deepEqual(
    value.unread.map((one) => [one.sessionId, one.said]),
    [
      ['a', 'Done\nAll of it'],
      ['b', null],
      ['c', null],
      ['d', 'Of d'],
      ['e', 'Of e'],
      ['f', null],
      ['never', null],
      ['never-2', null],
    ],
  );
  assert.deepEqual([value.unread[0].finishedAt, value.unread[6].finishedAt], [NOW - 60_000, null]);
  await read({ value, readAt: NOW });
  assert.deepEqual(
    world.asked.slice(1).map(([, id]) => id),
    ['b', 'c'],
    'what was read of the same message is not read again',
  );
  await read({ value, readAt: NOW - 60_000 + 10_000 });
  assert.ok(
    world.asked.some(([, id]) => id === 'a'),
    'unless it was read a moment after it finished: the CLI may still have been writing',
  );
  marks.a.finishedAt = at(0);
  await read({ value, readAt: NOW });
  assert.ok(
    world.asked.some(([, id]) => id === 'a'),
    'a new message is read',
  );
  mayQuote = false;
  assert.deepEqual(
    (await read()).unread.map((one) => one.said),
    Array.from({ length: 8 }, () => null),
  );
  assert.deepEqual(
    world.asked.map(([channel]) => channel),
    ['get-open-questions'],
    'nothing is read that may be shown nowhere',
  );
});

test('what the sessions at work are doing: the command that runs, else the last action, by the place of its file', async () => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const works = (id, about = {}) => ({ id, session: { _cliBusy: true, _workingSince: 100, ...about } });
  const open = [
    works('command', { _cliTitle: ' Fixing ' }),
    works('file'),
    works('gist'),
    works('bare', { _workingSince: undefined, _openedAt: 50 }),
    works('idle-index'),
    works('no-row'),
    works('no-time', { _workingSince: undefined }),
    works('agents', { _cliBusy: false, _subagentsBusy: true }),
    works('ended', { exited: true }),
    works('quiet', { _cliBusy: false }),
  ];
  const actions = { file: { tool: 'Edit', target: `${ROOT}/src/a.ts`, gist: null }, gist: { tool: 'Bash', target: 'x', gist: `Runs   the\ntests ${'long '.repeat(30)}` }, bare: { tool: 'WebSearch', target: '', gist: null } };
  let index = true;
  const since = [];
  const source = signsReader({
    sessions: { openIn: () => open },
    row: (id) => (id === 'no-row' ? null : { id }),
    signsOf: ({ id }) => ({ command: id === 'command' ? { command: `curl -H ${token}`, since: 5, ofSubagent: true } : null }),
    lastActionOf: (id, from) => {
      since.push([id, from]);
      return actions[id] ? { ...actions[id], at: new Date(NOW).toISOString() } : null;
    },
  });
  const project = { id: 'p1', root: ROOT, folders: [] };
  const read = async () => Object.fromEntries((await source.read(project, { ask: async () => ({ index }) })).value.signs.map(({ sessionId, doing, cliTitle }) => [sessionId, [doing, cliTitle]]));
  const signs = await read();
  assert.deepEqual(Object.keys(signs), ['command', 'file', 'gist', 'bare', 'idle-index', 'no-row', 'no-time', 'agents']);
  assert.deepEqual([signs.command[0].kind, signs.command[0].since, signs.command[0].ofSubagent, signs.command[1]], ['command', 5, true, 'Fixing']);
  assert.ok(!signs.command[0].text.includes(token));
  assert.deepEqual(signs.file, [{ kind: 'action', text: 'Edit · src/a.ts', at: NOW }, null]);
  assert.ok(signs.gist[0].text.includes('Runs the tests') && signs.gist[0].text.length === 80 && signs.gist[0].text.endsWith('…'));
  assert.equal(signs.bare[0].text.includes('·'), false);
  assert.deepEqual([signs['idle-index'][0], signs['no-row'][0], signs['no-time'][0]], [null, null, null]);
  assert.deepEqual(
    since.find(([id]) => id === 'bare'),
    ['bare', 50],
    'of one that does not say since when it works, from its start',
  );
  index = false;
  assert.deepEqual((await read()).command, [null, 'Fixing'], 'a project can turn its index off');
});

test('the last action of a session is the last one since a time', () => {
  const db = memoryDatabase();
  db.exec('CREATE TABLE activity_actions (id INTEGER PRIMARY KEY, sessionId TEXT, tool TEXT, target TEXT, gist TEXT, at TEXT)');
  const add = db.prepare('INSERT INTO activity_actions (sessionId, tool, target, gist, at) VALUES (?, ?, ?, ?, ?)');
  for (const [id, tool, at] of [
    ['a', 'Read', NOW],
    ['a', 'Edit', NOW + 5],
    ['a', 'Bash', NOW + 5],
    ['b', 'Write', NOW + 9],
  ])
    add.run(id, tool, 'x', null, new Date(at).toISOString());
  const lastActionOf = createLastAction(db);
  assert.deepEqual([lastActionOf('a', NOW)?.tool, lastActionOf('a', NOW + 6), lastActionOf('b', 0)?.tool], ['Bash', null, 'Write']);
});

test('what the open sessions wait for is read again when a question or the settings change', () => {
  for (const event of ['terminal-notification', 'global-settings-changed', 'open-questions-changed']) assert.ok(OPEN_EVENTS.includes(event), event);
});
