// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with, kept in main by session id until it has a transcript (app/session-launches.ts):
// what open-terminal hands to recordLaunchLink, what that keeps, and what a window that did not start the session is
// given (get-session-launch, ipc/sessions.ts).
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createSessionLaunches, sessionLaunches: shared, SESSION_LAUNCHES_MAX } = require(srcPaths.file('src/main/app/session-launches.ts'));
const { createLaunchHelpers } = require(srcPaths.file('src/main/app/open-terminal-launch.ts'));
const { createLaunchStore } = require(srcPaths.file('src/main/app/session-launch-store.ts'));
const { memoryDatabase } = require('../testing/memory-sqlite');
const { fixture } = require('../testing/open-terminal-fixture');

let cached;
let launches;
const written = new Set();
/** The cache of the transcripts, as main.js gives it: a row, or none. */
const row = (id) => (cached.has(id) ? { id } : null);

beforeEach(() => {
  cached = new Set();
  launches = createSessionLaunches();
});

test('a session started with options has them, whole, until it has a transcript', () => {
  const options = { model: 'opus', initialPrompt: 'go', forkFrom: 'src', worktree: true, planItem: { itemText: 'x' }, scheduleId: 's1', projectId: 'p1' };
  launches.remember('a', options);
  assert.deepEqual(launches.of('a', row), { options });
  assert.deepEqual(launches.of('a', row), { options }, 'asked again: still there');
  cached.add('a');
  assert.equal(launches.of('a', row), null, 'it wrote a transcript');
  cached.clear();
  assert.equal(launches.of('a', row), null, 'and the launch was let go');
});

test('a session started with no options is known, with none; one never started here is not', () => {
  launches.remember('plain', null);
  launches.remember('empty', {});
  launches.remember('only-launch', { launch: { parent: 'boss' } });
  assert.deepEqual(launches.of('plain', row), { options: null });
  assert.deepEqual(launches.of('empty', row), { options: null });
  assert.deepEqual(launches.of('only-launch', row), { options: null });
  assert.equal(launches.of('nobody', row), null);
  assert.equal(launches.of(undefined, row), null);
  assert.equal(launches.of({ id: 'plain' }, row), null);
});

test('the launch of a session another one started is not given to a window', () => {
  launches.remember('child', { model: 'opus', origin: 'phone', renewTrust: true, launch: { parent: 'boss', token: 'secret' } });
  assert.deepEqual(launches.of('child', row), { options: { model: 'opus' } });
});

test('a start of the same session again replaces its launch; the newest SESSION_LAUNCHES_MAX stay', () => {
  launches.remember('a', { model: 'one' });
  launches.remember('a', { model: 'two' });
  assert.deepEqual(launches.of('a', row), { options: { model: 'two' } });
  for (let i = 0; i < SESSION_LAUNCHES_MAX - 1; i++) launches.remember(`s${i}`, { i });
  assert.notEqual(launches.of('a', row), null, 'the cap is not passed yet');
  launches.remember('newest', { i: 'newest' });
  assert.equal(launches.of('a', row), null, 'the oldest goes');
  assert.notEqual(launches.of('s0', row), null);
  assert.notEqual(launches.of('newest', row), null);
  // Started again, it is the newest.
  launches.remember('s0', { i: 'again' });
  launches.remember('another', {});
  assert.notEqual(launches.of('s0', row), null);
  assert.equal(launches.of('s1', row), null);
});

test('a start that gives no options leaves the launch kept before as it is', () => {
  const options = { model: 'opus', initialPrompt: 'go', forkFrom: 'src' };
  launches.remember('a', options);
  // A window brings the session back to itself while its CLI is gone: main starts it again with none.
  launches.remember('a', null);
  launches.remember('a', undefined);
  launches.remember('a', {});
  launches.remember('a', { launch: { parent: 'boss' } });
  assert.deepEqual(launches.of('a', row), { options });
  launches.remember('a', { model: 'sonnet' });
  assert.deepEqual(launches.of('a', row), { options: { model: 'sonnet' } }, 'options given are a new choice');
  launches.remember('b', {});
  assert.deepEqual(launches.of('b', row), { options: null }, 'a first start with none is known, with none');
});

test('past the cap the launches of sessions with a transcript go first, and only then the oldest', () => {
  launches.remember('died-at-once', { initialPrompt: 'go' });
  for (let i = 0; i < SESSION_LAUNCHES_MAX - 1; i++) {
    launches.remember(`healthy${i}`, { i }, row);
    if (i % 2 === 0) cached.add(`healthy${i}`);
  }
  // At the cap: nothing goes yet.
  assert.notEqual(launches.of('died-at-once', row), null);
  launches.remember('newest', { i: 'newest' }, row);
  assert.deepEqual(launches.of('died-at-once', row), { options: { initialPrompt: 'go' } }, 'it has no transcript: it stays');
  assert.equal(launches.of('healthy0', row), null, 'it has one: it went');
  assert.notEqual(launches.of('healthy1', row), null, 'the one just after it has none: it stays');
  assert.notEqual(launches.of('newest', row), null);
  // With none that has a transcript, the oldest goes, as before.
  const all = createSessionLaunches();
  for (let i = 0; i <= SESSION_LAUNCHES_MAX; i++) all.remember(`s${i}`, { i }, () => null);
  assert.equal(
    all.of('s0', () => null),
    null,
  );
  assert.notEqual(
    all.of('s1', () => null),
    null,
  );
});

test('a new session that spawned is kept as its window asked for it, not as a plain terminal or a resume', () => {
  const { recordLaunchLink } = createLaunchHelpers(() => ({ projects: { recordSessionLaunch: () => true }, log: { error: () => {} } }));
  const asked = { model: 'opus', initialPrompt: 'go', forkFrom: 'src', launch: { parent: 'boss' } };
  const none = () => null;
  recordLaunchLink('kept-new-1', { startFresh: true, isPlainTerminal: false, sessionOptions: { ...asked, projectId: 'fork-project' }, asked });
  assert.deepEqual(shared.of('kept-new-1', none), { options: { model: 'opus', initialPrompt: 'go', forkFrom: 'src' } });
  recordLaunchLink('kept-none-1', { startFresh: true, isPlainTerminal: false });
  assert.deepEqual(shared.of('kept-none-1', none), { options: null });
  recordLaunchLink('kept-term-1', { startFresh: true, isPlainTerminal: true, sessionOptions: { type: 'terminal' }, asked: { type: 'terminal' } });
  recordLaunchLink('kept-resumed-1', { startFresh: false, isPlainTerminal: false, sessionOptions: asked, asked });
  assert.equal(shared.of('kept-term-1', none), null);
  assert.equal(shared.of('kept-resumed-1', none), null);
  assert.equal(
    shared.of('kept-new-1', () => ({ row: true })),
    null,
    'it wrote a transcript',
  );
});

test('open-terminal hands the options as the window gave them, before the folders of the project and a fork are added', async () => {
  const seen = [];
  const options = { model: 'opus', initialPrompt: 'go', forkFrom: 'src' };
  const { launch } = fixture({
    deps: { recordLaunchLink: (id, link) => seen.push([id, link]), withForkProject: (given) => ({ ...given, projectId: 'fork-project', trackId: null }) },
  });
  assert.equal((await launch('new-1', true, options)).ok, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], 'new-1');
  assert.equal(seen[0][1].asked, options, 'the object the window gave');
  assert.equal(seen[0][1].startFresh, true);
  assert.equal(seen[0][1].sessionOptions.projectId, 'fork-project', 'what the start itself used');
  assert.equal(options.projectId, undefined);
});

test('the launch is kept with the engine its process runs in: only one in herdr-core can outlive the app', () => {
  const { recordLaunchLink } = createLaunchHelpers(() => ({ projects: { recordSessionLaunch: () => true }, log: { error: () => {} } }));
  const none = () => null;
  recordLaunchLink('engine-hc', { startFresh: true, isPlainTerminal: false, asked: { initialPrompt: 'go' }, engine: 'hc' });
  recordLaunchLink('engine-in', { startFresh: true, isPlainTerminal: false, asked: { initialPrompt: 'go' }, engine: 'inside' });
  recordLaunchLink('engine-unknown', { startFresh: true, isPlainTerminal: false, asked: { initialPrompt: 'go' } });
  shared.settle(new Map(), null, none);
  assert.notEqual(shared.of('engine-hc', none), null, 'herdr-core cannot be asked: its session may run');
  assert.equal(shared.of('engine-in', none), null, 'it ended with the app');
  assert.notEqual(shared.of('engine-unknown', none), null);
  shared.settle(new Map(), [], none);
  assert.equal(shared.of('engine-hc', none), null, 'herdr-core runs and does not list it');
  assert.equal(shared.of('engine-unknown', none), null);
});

test("open-terminal hands over the engine of the process: herdr-core's can be relabelled, node-pty's cannot", async () => {
  const seen = [];
  let spawned = { pid: 1 };
  const { launch } = fixture({
    deps: { recordLaunchLink: (id, link) => seen.push([id, link.engine]), spawnSessionPty: () => spawned },
  });
  assert.equal((await launch('engine-1', true, { initialPrompt: 'go' })).ok, true);
  spawned = { pid: 2, relabel() {} };
  assert.equal((await launch('engine-2', true, { initialPrompt: 'go' })).ok, true);
  assert.deepEqual(seen, [
    ['engine-1', 'inside'],
    ['engine-2', 'hc'],
  ]);
});

test('what main asks of its cache of the transcripts decides which launches the cap lets go', () => {
  const written = new Set();
  const { recordLaunchLink } = createLaunchHelpers(() => ({
    projects: { recordSessionLaunch: () => true },
    log: { error: () => {} },
    getCachedSession: (id) => (written.has(id) ? { id } : null),
  }));
  recordLaunchLink('cap-died-at-once', { startFresh: true, isPlainTerminal: false, asked: { initialPrompt: 'go' } });
  for (let i = 0; i <= SESSION_LAUNCHES_MAX; i++) {
    written.add(`cap-written${i}`);
    recordLaunchLink(`cap-written${i}`, { startFresh: true, isPlainTerminal: false, asked: { i } });
  }
  assert.deepEqual(
    shared.of('cap-died-at-once', () => null),
    { options: { initialPrompt: 'go' } },
  );
  assert.equal(
    shared.of('cap-written0', () => null),
    null,
    'older than the next, and written: it went',
  );
  assert.notEqual(
    shared.of(`cap-written${SESSION_LAUNCHES_MAX}`, () => null),
    null,
  );
});

// --- After a restart of the app ---

/** A run of the app over `db`: its own launches, opened from what an earlier run kept. */
function run(db, wrote = () => null) {
  const own = createSessionLaunches();
  const store = createLaunchStore(db, { error: () => {} });
  own.keepIn(store, wrote);
  return own;
}

test('the launches survive a restart of the app: the first prompt and the options come back', () => {
  const db = memoryDatabase();
  const options = { initialPrompt: 'write the report', model: 'opus', forkFrom: 'src', worktree: true, planItem: { itemText: 'x' }, scheduleId: 's1', projectId: 'p1' };
  const first = run(db);
  first.remember('died', options);
  first.remember('plain', null);
  first.remember('child', { model: 'sonnet', launch: { parent: 'boss', token: 'secret' } });
  const second = run(db);
  assert.deepEqual(second.of('died', row), { options }, 'whole, as it was kept');
  assert.deepEqual(second.of('plain', row), { options: null }, 'started with none: known, with none');
  assert.deepEqual(second.of('child', row), { options: { model: 'sonnet' } }, 'what only main may set was never kept');
  assert.equal(second.of('never', row), null);
  assert.equal(JSON.stringify(db.prepare('SELECT * FROM session_launches').all()).includes('secret'), false);
});

test('a launch is let go in the database as soon as it is not asked for: a transcript, a dismissed row, a newer start', () => {
  const db = memoryDatabase();
  const ids = () =>
    db
      .prepare('SELECT sessionId FROM session_launches ORDER BY rowid')
      .all()
      .map((r) => r.sessionId);
  const first = run(db);
  for (const id of ['a', 'b', 'c', 'd']) first.remember(id, { initialPrompt: id });
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd']);
  cached.add('a');
  assert.equal(first.of('a', row), null, 'asked for after its transcript');
  assert.deepEqual(ids(), ['b', 'c', 'd']);
  first.forget('b');
  first.forget(7);
  first.forget('nobody');
  assert.deepEqual(ids(), ['c', 'd']);
  cached.add('c');
  first.remember('e', { initialPrompt: 'e' }, row);
  assert.deepEqual(ids(), ['d', 'e'], 'a start sweeps the launches of the sessions that wrote a transcript');
  first.remember('d', { initialPrompt: 'again' });
  assert.deepEqual(ids(), ['e', 'd'], 'started again, it is the newest');
  assert.deepEqual(run(db).of('d', row), { options: { initialPrompt: 'again' } });
  // A transcript written while the app was closed: it goes as the app starts.
  cached.add('e');
  run(db, row);
  assert.deepEqual(ids(), ['d']);
});

test('the newest SESSION_LAUNCHES_MAX stay in the database too, also when an older run left more', () => {
  const db = memoryDatabase();
  const first = run(db);
  for (let i = 0; i < SESSION_LAUNCHES_MAX + 1; i++) first.remember(`s${i}`, { i });
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM session_launches').get().n;
  assert.equal(count(), SESSION_LAUNCHES_MAX);
  assert.equal(first.of('s0', row), null);
  const store = createLaunchStore(db, { error: () => {} });
  for (let i = 0; i < 5; i++) store.save(`more${i}`, { i }, null);
  assert.equal(count(), SESSION_LAUNCHES_MAX + 5);
  const second = run(db);
  assert.equal(count(), SESSION_LAUNCHES_MAX);
  assert.equal(second.of('s1', row), null, 'the oldest went');
  assert.notEqual(second.of('more4', row), null);
});

test('a start of a session that never wrote a transcript, with no options, takes the launch kept: a window brought it back after its CLI ended', async () => {
  const options = { initialPrompt: 'write the report', model: 'opus', forkFrom: 'src', worktree: true, projectId: 'p1', planItem: { itemText: 'x', file: 'f' }, scheduleId: 's1' };
  const helpers = createLaunchHelpers(() => ({ projects: { recordSessionLaunch: () => true }, log: { error: () => {} }, getCachedSession: (id) => (written.has(id) ? { id } : null) }));
  const { launch, calls, sessions } = fixture({
    deps: { recordLaunchLink: helpers.recordLaunchLink, getCachedSession: (id) => (written.has(id) ? { runtime: 'claude' } : null) },
    projects: { recordLaunchAssignment: () => ({ projectId: 'p1', trackId: null }) },
  });
  // What the harness was last given, read through a function: the assignments to null below are not what a read here sees.
  const launched = () => calls.launchInput;
  assert.equal((await launch('race-1', true, options)).ok, true, 'the first start');
  assert.equal(launched().options.initialPrompt, 'write the report');
  assert.equal(calls.link.length, 1);
  assert.equal(calls.schedule.length, 1);
  // Its CLI died before a transcript, in the instant its window closed; the window brings it back, with no options.
  sessions.delete('race-1');
  calls.launchInput = null;
  assert.equal((await launch('race-1', false, null)).ok, true);
  const again = { ...options };
  delete again.planItem;
  delete again.scheduleId;
  assert.deepEqual(launched().options, again, 'its first prompt, fork source and worktree; not what is recorded once');
  assert.equal(launched().isNew, true, 'a new session again: --session-id');
  assert.equal(calls.link.length, 1, 'no plan link twice');
  assert.equal(calls.schedule.length, 1, 'no schedule run twice');
  assert.deepEqual(
    shared.of('race-1', () => null),
    { options },
    'the launch kept stays whole',
  );
  // With a transcript by now it is a resume, which no launch is kept for.
  written.add('race-1');
  sessions.delete('race-1');
  calls.launchInput = null;
  await launch('race-1', false, null);
  assert.equal(launched().isNew, false);
  assert.equal(launched().options, null);
  assert.equal(
    shared.of('race-1', (id) => ({ id })),
    null,
    'and the launch is let go',
  );
});

test('a start that gives options, a plain terminal or a new session does not take the launch kept, nor does a session with none', async () => {
  for (const id of ['not-1', 'not-2', 'not-3', 'not-4']) shared.remember(id, { initialPrompt: `kept ${id}` });
  const { launch, calls, sessions } = fixture();
  await launch('not-1', false, { model: 'sonnet' });
  assert.deepEqual(calls.launchInput.options, { model: 'sonnet' }, 'options given');
  await launch('not-2', false, { type: 'terminal' });
  await launch('not-3', true, { model: 'opus' });
  assert.deepEqual(calls.launchInput.options, { model: 'opus' }, 'a new session');
  sessions.clear();
  await launch('not-4', false, null);
  assert.deepEqual(calls.launchInput.options, { initialPrompt: 'kept not-4' }, 'none given: the one kept');
  sessions.clear();
  await launch('not-5', false, null);
  assert.equal(calls.launchInput.options, null, 'none kept');
  shared.remember('not-6', null);
  sessions.clear();
  await launch('not-6', false, null);
  assert.equal(calls.launchInput.options, null, 'started with none: none');
  sessions.clear();
  await launch('not-4', false, {});
  assert.deepEqual(calls.launchInput.options, { initialPrompt: 'kept not-4' }, 'an empty object is none');
});

test('startWith gives the options a window gave, else the launch kept less what is recorded once', () => {
  launches.remember('s', { initialPrompt: 'go', planItem: { itemText: 'x' }, scheduleId: 'c1' });
  const given = { model: 'sonnet' };
  assert.equal(launches.startWith('s', given), given);
  assert.deepEqual(launches.startWith('s', null), { initialPrompt: 'go' });
  assert.deepEqual(launches.startWith('s', {}), { initialPrompt: 'go' });
  assert.deepEqual(launches.of('s', row), { options: { initialPrompt: 'go', planItem: { itemText: 'x' }, scheduleId: 'c1' } }, 'the launch kept is whole');
  launches.remember('only-recorded', { planItem: { itemText: 'x' } });
  launches.remember('none', null);
  assert.equal(launches.startWith('only-recorded', null), null);
  assert.equal(launches.startWith('none', undefined), undefined);
  assert.equal(launches.startWith('nobody', undefined), undefined);
});
