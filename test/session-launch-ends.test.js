// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a session's launch (its first prompt, kept in the database: app/session-launches.ts) is no longer asked for, it
// goes: the session took its real id, its process ended for good, or the app started with no process of it left.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createSessionLaunches, sessionLaunches, launchEngineOf } = require(srcPaths.file('src/main/app/session-launches.ts'));
const { createLaunchStore } = require(srcPaths.file('src/main/app/session-launch-store.ts'));
const { register } = require(srcPaths.file('src/main/ipc/session-launches.ts'));
const { createPendingLaunch } = require(srcPaths.file('src/main/app/pending-launch.ts'));
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));
const { emit } = require(srcPaths.file('src/main/broadcast.ts'));
const transitions = require(srcPaths.file('session-transitions'));

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const none = () => null;

/** The ids of the launches in the database. */
const stored = (db) =>
  db
    .prepare('SELECT sessionId FROM session_launches ORDER BY rowid')
    .all()
    .map((row) => row.sessionId);

// The launches of the app, in a database of their own: the handlers are registered as main registers them.
const database = memoryDatabase();
const handlers = new Map();
register({ handle: (channel, listener) => handlers.set(channel, listener) }, { dbModule: { database }, getCachedSession: none, log: quiet });

beforeEach(() => {
  for (const id of stored(database)) sessionLaunches.forget(id);
});

// --- A session that took its real id ---

test('a Codex session that took its real id is not kept under the temporary one, in memory or in the database', () => {
  sessionLaunches.remember('temp-codex', { runtime: 'codex', initialPrompt: 'first prompt', projectId: 'p1' });
  sessionLaunches.remember('other', { initialPrompt: 'stays' });
  assert.deepEqual(stored(database), ['temp-codex', 'other']);
  const session = { runtime: 'codex', pendingLaunch: { tag: 't', spawnedAt: 0 }, realSessionId: null, exited: false };
  const context = Object.assign({
    activeSessions: new Map([['temp-codex', session]]),
    getHarness: () => ({ id: 'codex', matchesLaunch: () => true, readLaunchSignals: () => ({ sessionId: 'real-codex' }) }),
    log: quiet,
    emit,
    moveSessionAssignment() {},
    rekeyPlanLinks() {},
    rekeyMcpServer() {},
    dbModule: { rekeyScheduleSession() {}, rekeySessionLaunch() {} },
    isSessionIdClaimed: (id) => transitions.isSessionIdClaimed(id),
    claimSessionId: (id) => transitions.claimSessionId(id),
  });
  Object.assign(
    context,
    createPendingLaunch(() => context),
  );
  transitions.init({ PROJECTS_DIR: os.tmpdir(), activeSessions: context.activeSessions, log: quiet, rekeyMcpServer() {} });
  context.resolvePendingLaunches(['/transcripts/real-codex.jsonl']);
  assert.equal(session.realSessionId, 'real-codex');
  assert.equal(handlers.get('get-session-launch')({}, 'temp-codex'), null);
  assert.deepEqual(stored(database), ['other'], 'its row is gone: nothing asks for it, and the prompt does not stay on disk');
});

test('a fork or an accepted plan that took its id, and only that, lets go of the launch it left', () => {
  sessionLaunches.remember('fork-launch', { forkFrom: 'src', initialPrompt: 'go' });
  sessionLaunches.remember('plan-old', { initialPrompt: 'plan' });
  sessionLaunches.remember('bystander', { initialPrompt: 'stays' });
  emit('session-forked', 'fork-launch', 'fork-real');
  emit('session-detected', 'plan-old', 'plan-new');
  emit('session-detected', 7, 'x');
  emit('terminal-data', 'bystander', 'text');
  assert.deepEqual(stored(database), ['bystander']);
});

// --- A session whose process ended for good ---

/** A session of `ids` in the wiring main has, ended with `exit`: what wire-session-pty does when its PTY ends. */
function ends({ id = 's1', realId = null, exit, stopRequested = false, quitting = false, other = null, relabel = undefined }) {
  let onExit;
  const session = {
    pty: {
      onData() {},
      onExit: (listener) => {
        onExit = listener;
      },
      relabel,
    },
    outputBuffer: [],
    outputBufferSize: 0,
    stopRequested,
    realSessionId: realId,
  };
  const activeSessions = new Map([[realId || id, session]]);
  if (other) activeSessions.set(other, { outputBuffer: [], outputBufferSize: 0, exited: false });
  const context = { log: quiet, emit() {}, endSessionTools() {}, closeMcpServer() {}, detachMcpServer() {}, appIsQuitting: quitting, activeSessions, knowledge: { sessionEnded() {} } };
  createWireSessionPty({ data: () => context, exit: () => context, sessions: () => activeSessions }).wireSessionPty(id, session, null);
  onExit(exit);
}

const remembered = (...ids) => ids.forEach((id) => sessionLaunches.remember(id, { initialPrompt: `prompt of ${id}` }));

test('a session the user stopped, or that ended by itself, before it wrote a transcript, has no row to start it again: its launch goes', () => {
  remembered('stopped', 'clean', 'killed', 'bystander');
  ends({ id: 'stopped', exit: { exitCode: 0, signal: 15 }, stopRequested: true });
  assert.deepEqual(stored(database), ['clean', 'killed', 'bystander']);
  ends({ id: 'clean', exit: { exitCode: 0 } });
  assert.deepEqual(stored(database), ['killed', 'bystander']);
  assert.equal(handlers.get('get-session-launch')({}, 'clean'), null);
});

test('a session that died, with a code or a signal nobody sent, keeps its launch: its row stays, to start it again', () => {
  remembered('crashed', 'segfault');
  ends({ id: 'crashed', exit: { exitCode: 1 } });
  ends({ id: 'segfault', exit: { exitCode: 0, signal: 11 } });
  assert.deepEqual(stored(database), ['crashed', 'segfault']);
  assert.deepEqual(handlers.get('get-session-launch')({}, 'crashed'), { options: { initialPrompt: 'prompt of crashed' } });
});

test('the end of the processes of the app, as it quits, takes their launches, whatever their code', () => {
  remembered('quit-1');
  ends({ id: 'quit-1', exit: { exitCode: 1 }, quitting: true });
  assert.deepEqual(stored(database), []);
});

test('a session herdr-core may still run (its connection was lost) keeps its launch, whatever its code', () => {
  remembered('lost-1');
  ends({ id: 'lost-1', exit: { exitCode: 0, lost: true } });
  ends({ id: 'lost-1', exit: { exitCode: 0, lost: true }, quitting: true });
  assert.deepEqual(stored(database), ['lost-1']);
});

test('a session of herdr-core that its window started again inside the app keeps its launch as the quit ends that process, and the user stopping it takes it', () => {
  sessionLaunches.remember('hc-moved', { initialPrompt: 'first' }, none, 'hc');
  sessionLaunches.remember('hc-moved', null, none, 'inside');
  ends({ id: 'hc-moved', exit: { exitCode: 0, signal: 15 }, quitting: true });
  assert.deepEqual(stored(database), ['hc-moved'], 'the process in herdr-core may still run');
  ends({ id: 'hc-moved', exit: { exitCode: 0 }, quitting: true });
  assert.deepEqual(stored(database), ['hc-moved'], 'whatever its code');
  ends({ id: 'hc-moved', exit: { exitCode: 0, signal: 15 }, stopRequested: true });
  assert.deepEqual(stored(database), [], 'the user ended it');
});

test('a process of herdr-core that the quit ends, and is not lost, takes its launch', () => {
  sessionLaunches.remember('hc-quit', { initialPrompt: 'first' }, none, 'hc');
  ends({ id: 'hc-quit', exit: { exitCode: 1 }, quitting: true, relabel() {} });
  assert.deepEqual(stored(database), []);
});

test('the launch is let go under both ids of a session that changed its id, and not under one that another live session has', () => {
  remembered('temp-id', 'real-id', 'taken');
  ends({ id: 'temp-id', realId: 'real-id', exit: { exitCode: 0 } });
  assert.deepEqual(stored(database), ['taken']);
  // The process that ends is an old one: another session was opened under the same id, and needs its launch.
  ends({ id: 'taken', exit: { exitCode: 0 }, other: 'taken' });
  assert.deepEqual(stored(database), ['taken']);
});

// --- The app starts again ---

let launches;
let db;
let store;
const row = (id) => (id.startsWith('written') ? { id } : null);

beforeEach(() => {
  db = memoryDatabase();
  store = createLaunchStore(db, quiet);
  launches = createSessionLaunches();
  launches.keepIn(store, none);
});

/** The app was closed with these launches, and starts again: what survives of them once the sessions are picked up. */
function restart(open, kept) {
  const again = createSessionLaunches();
  again.keepIn(createLaunchStore(db, quiet), none);
  again.settle(new Map(open), kept, row);
  return [again, stored(db)];
}

/** A launch of a session whose process ran in `engine`, kept with the options its first prompt makes. */
const start = (id, engine) => launches.remember(id, { initialPrompt: id }, none, engine);

test('a restart lets go of the launches of the sessions that have no process any more, in the database too', () => {
  start('gone', 'inside');
  start('running', 'inside');
  start('running-new', 'hc');
  start('hc-kept', 'hc');
  start('unlisted', 'hc');
  const [again, left] = restart(
    [
      ['running', {}],
      ['temp', { realSessionId: 'running-new' }],
    ],
    ['hc-kept'],
  );
  assert.deepEqual(left, ['running', 'running-new', 'hc-kept']);
  assert.equal(again.of('gone', none), null);
  assert.deepEqual(again.of('running', none), { options: { initialPrompt: 'running' } });
  assert.deepEqual(again.of('hc-kept', none), { options: { initialPrompt: 'hc-kept' } });
});

test('with no herdr-core to ask, the launches of its sessions stay and those of the sessions that ran inside the app go', () => {
  start('in-hc', 'hc');
  start('inside', 'inside');
  launches.remember('plain', null, none, 'hc');
  const [again, left] = restart([], null);
  assert.deepEqual(left, ['in-hc', 'plain']);
  assert.deepEqual(again.of('in-hc', none), { options: { initialPrompt: 'in-hc' } });
  assert.equal(again.of('inside', none), null);
});

test('a launch of herdr-core that stayed is let go once a herdr-core that can be asked does not list its session', () => {
  start('in-hc', 'hc');
  assert.deepEqual(restart([], null)[1], ['in-hc'], 'herdr-core failed to start');
  assert.deepEqual(restart([], null)[1], ['in-hc'], 'and again');
  assert.deepEqual(restart([], ['other'])[1], [], 'it runs, and its list does not have the session');
});

test('a launch of herdr-core that stayed is what a session picked up again, and ended before its transcript, is started with', () => {
  start('in-hc', 'hc');
  restart([], null);
  const [again] = restart([], ['in-hc']);
  assert.deepEqual(again.startWith('in-hc', null), { initialPrompt: 'in-hc' });
});

test('a launch kept by an app that did not keep the engine is let go as soon as herdr-core can be asked, and stays while it cannot', () => {
  launches.remember('older', { initialPrompt: 'older' });
  assert.deepEqual(restart([], null)[1], ['older']);
  assert.deepEqual(restart([], ['older'])[1], ['older']);
  assert.deepEqual(restart([], [])[1], []);
});

test('a session of herdr-core that its window starts again inside the app stays a session of herdr-core: its process there may still run', () => {
  start('moved', 'hc');
  launches.remember('moved', null, none, 'inside');
  launches.remember('moved', { initialPrompt: 'again' }, none, 'inside');
  assert.deepEqual(launches.of('moved', none), { options: { initialPrompt: 'again' } });
  assert.deepEqual(restart([], null)[1], ['moved'], 'herdr-core cannot be asked');
  assert.deepEqual(restart([], [])[1], [], 'a herdr-core that can be asked does not list it');
});

test('a session of the app that is started in herdr-core takes the engine of its new process, and one of an unknown engine too', () => {
  start('was-inside', 'inside');
  launches.remember('was-inside', null, none, 'hc');
  launches.remember('was-unknown', { initialPrompt: 'x' });
  launches.remember('was-unknown', null, none, 'inside');
  assert.deepEqual(restart([], null)[1], ['was-inside']);
});

test('the engine of a launch is not written again when it is the same', () => {
  start('same', 'hc');
  launches.remember('same', null, none, 'hc');
  launches.remember('same', null, none, 'inside');
  assert.deepEqual(restart([], null)[1], ['same']);
});

test('the engine a PTY runs in is herdr-core when it can be relabelled', () => {
  assert.equal(launchEngineOf({ relabel() {} }), 'hc');
  assert.equal(launchEngineOf({}), 'inside');
});

test('the quit ends a process inside the app: the launch of a session of herdr-core that it started again stays, any other goes', () => {
  start('in-hc', 'hc');
  start('inside', 'inside');
  launches.remember('unknown', { initialPrompt: 'x' });
  launches.endedWithApp('in-hc', 'inside');
  launches.endedWithApp('inside', 'inside');
  launches.endedWithApp('unknown', 'inside');
  launches.endedWithApp('nobody', 'inside');
  assert.deepEqual(restart([], null)[1], ['in-hc']);
  // A process of herdr-core that ends with the app is not one that may still run: it goes.
  launches.endedWithApp('in-hc', 'hc');
  assert.deepEqual(restart([], null)[1], []);
});

test('the launch of a session with a transcript goes whether or not herdr-core can be asked', () => {
  launches.remember('written-hc', { initialPrompt: 'gone' }, none, 'hc');
  launches.remember('written-in', { initialPrompt: 'gone' }, none, 'inside');
  assert.deepEqual(restart([['written-hc', {}]], null)[1], []);
});

test('a running session that has a transcript by now has no launch either', () => {
  launches.remember('written-1', { initialPrompt: 'gone' });
  launches.remember('running', { initialPrompt: 'stays' });
  assert.deepEqual(
    restart(
      [
        ['written-1', {}],
        ['running', {}],
      ],
      [],
    )[1],
    ['running'],
  );
});

const { createLaunchHelpers } = require(srcPaths.file('src/main/app/open-terminal-launch.ts'));

test('settleLaunches gives the launches the sessions that run, those herdr-core lists, and no list when herdr-core cannot be asked', () => {
  const errors = [];
  const seen = [];
  const real = sessionLaunches.settle;
  sessionLaunches.settle = (...args) => {
    seen.push(args);
    return real.apply(sessionLaunches, args);
  };
  try {
    const activeSessions = new Map([['settle-1', {}]]);
    const deps = { activeSessions, getCachedSession: none, log: { error: (...args) => errors.push(args.join(' ')) } };
    createLaunchHelpers(() => ({ ...deps, hcEngine: { isConnected: () => true } })).settleLaunches(['k1']);
    createLaunchHelpers(() => ({ ...deps, hcEngine: { isConnected: () => true } })).settleLaunches(null);
    createLaunchHelpers(() => ({ ...deps, hcEngine: null })).settleLaunches(null);
    assert.deepEqual(
      seen.map(([open, kept, cachedFn]) => [open === activeSessions, kept, cachedFn === none]),
      [
        [true, ['k1'], true],
        [true, null, true],
        [true, null, true],
      ],
    );
    assert.deepEqual(errors, []);
    // A cache that cannot be read is logged, without the launch, and the start goes on.
    sessionLaunches.remember('settle-1', { initialPrompt: 'a secret prompt' });
    const broken = {
      ...deps,
      getCachedSession: () => {
        throw new Error('cache is closed');
      },
      hcEngine: null,
    };
    createLaunchHelpers(() => broken).settleLaunches(null);
    assert.deepEqual(errors, ['[session-launches] could not let go of the launches of ended sessions cache is closed']);
  } finally {
    sessionLaunches.settle = real;
  }
});

test('settleLaunches with no herdr-core (off, not installed, failed to start) keeps the launch of a session herdr-core may hold', () => {
  const deps = { activeSessions: new Map(), getCachedSession: none, log: quiet };
  sessionLaunches.remember('settle-hc', { initialPrompt: 'first' }, none, 'hc');
  sessionLaunches.remember('settle-in', { initialPrompt: 'first' }, none, 'inside');
  createLaunchHelpers(() => ({ ...deps, hcEngine: null })).settleLaunches(null);
  assert.deepEqual(stored(database), ['settle-hc']);
  // herdr-core runs the next time, and the session is not in its list: it is gone.
  createLaunchHelpers(() => ({ ...deps, hcEngine: { isConnected: () => true } })).settleLaunches([]);
  assert.deepEqual(stored(database), []);
});

test('main settles the launches once the sessions herdr-core kept are picked up, with what it keeps', () => {
  const main = require('node:fs').readFileSync(srcPaths.file('src/main/app/lifecycle-boot.ts'), 'utf8');
  const start = main.slice(main.indexOf('function startTerminals()'), main.indexOf('function importLegacySchedules()'));
  assert.ok(start.indexOf('sessionsReady.then(') < start.indexOf('launchHelpers.settleLaunches(state.keptSessionIds)'), 'after the engine is ready');
});
