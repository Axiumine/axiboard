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
const { fixture } = require('../testing/open-terminal-fixture');

let cached;
let launches;
/** The cache of the transcripts, as main.js gives it: a row, or none. */
const row = id => (cached.has(id) ? { id } : null);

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
  launches.remember('child', { model: 'opus', launch: { parent: 'boss', token: 'secret' } });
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
  assert.equal(all.of('s0', () => null), null);
  assert.notEqual(all.of('s1', () => null), null);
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
  assert.equal(shared.of('kept-new-1', () => ({ row: true })), null, 'it wrote a transcript');
});

test('open-terminal hands the options as the window gave them, before the folders of the project and a fork are added', async () => {
  const seen = [];
  const options = { model: 'opus', initialPrompt: 'go', forkFrom: 'src' };
  const { launch } = fixture({
    deps: { recordLaunchLink: (id, link) => seen.push([id, link]), withForkProject: given => ({ ...given, projectId: 'fork-project', trackId: null }) },
  });
  assert.equal((await launch('new-1', true, options)).ok, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0], 'new-1');
  assert.equal(seen[0][1].asked, options, 'the object the window gave');
  assert.equal(seen[0][1].startFresh, true);
  assert.equal(seen[0][1].sessionOptions.projectId, 'fork-project', 'what the start itself used');
  assert.equal(options.projectId, undefined);
});

test('what main asks of its cache of the transcripts decides which launches the cap lets go', () => {
  const written = new Set();
  const { recordLaunchLink } = createLaunchHelpers(() => ({
    projects: { recordSessionLaunch: () => true }, log: { error: () => {} }, getCachedSession: id => (written.has(id) ? { id } : null),
  }));
  recordLaunchLink('cap-died-at-once', { startFresh: true, isPlainTerminal: false, asked: { initialPrompt: 'go' } });
  for (let i = 0; i <= SESSION_LAUNCHES_MAX; i++) {
    written.add(`cap-written${i}`);
    recordLaunchLink(`cap-written${i}`, { startFresh: true, isPlainTerminal: false, asked: { i } });
  }
  assert.deepEqual(shared.of('cap-died-at-once', () => null), { options: { initialPrompt: 'go' } });
  assert.equal(shared.of('cap-written0', () => null), null, 'older than the next, and written: it went');
  assert.notEqual(shared.of(`cap-written${SESSION_LAUNCHES_MAX}`, () => null), null);
});
