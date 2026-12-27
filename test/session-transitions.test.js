// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { line, appFork, branchOf, world, waitingFork } = require('./helpers/session-transitions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const transitions = require(srcPaths.file('session-transitions'));

// A fork launched from `source` and still waiting for the id its CLI mints.
const WAITING_ON_SOURCE = { forkFrom: 'source', pendingLaunch: { forkFrom: 'source', spawnedAt: 0 } };

/** One live Claude session in a folder, and the folder's projects dir to write a new transcript into. */
function setup(sessionExtra = {}, ctxExtra = {}) {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-'));
  const folder = '-Users-demo-app';
  fs.mkdirSync(path.join(projectsDir, folder));
  const session = { exited: false, isPlainTerminal: false, projectFolder: folder, knownJsonlFiles: new Set(), ...sessionExtra };
  const activeSessions = new Map([['launch-key', session]]);
  const calls = [];
  transitions.init({
    PROJECTS_DIR: projectsDir,
    activeSessions,
    log: { info() {}, debug() {}, error: (...args) => calls.push(['error', ...args]) },
    rekeyMcpServer: (...args) => calls.push(['rekeyMcpServer', ...args]),
    ...ctxExtra,
  });
  const write = (id, ...entries) => fs.writeFileSync(path.join(projectsDir, folder, id + '.jsonl'), entries.map(line).join(''));
  return { session, activeSessions, calls, write, folder, cleanup: () => fs.rmSync(projectsDir, { recursive: true, force: true }) };
}

test('a fork moves the launch data of its launch key onto the new id', () => {
  const rekeyed = [];
  const t = setup(WAITING_ON_SOURCE, { rekeySessionLaunch: (...args) => rekeyed.push(args) });
  try {
    t.write('forked-id', ...appFork('forked-id'));
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, 'forked-id');
    assert.deepEqual(rekeyed, [['launch-key', 'forked-id']]);
    assert.equal(t.activeSessions.get('forked-id'), t.session);
  } finally {
    t.cleanup();
  }
});

test('an accepted plan moves the launch data onto the new id too', () => {
  const rekeyed = [];
  const t = setup({}, { rekeySessionLaunch: (...args) => rekeyed.push(args) });
  try {
    // The old transcript ends in ExitPlanMode; the new one shares its slug and starts from the plan.
    t.write('launch-key', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    t.session.knownJsonlFiles = new Set(['launch-key.jsonl']);
    t.write('plan-id', { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'plan-id' });
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, 'plan-id');
    assert.deepEqual(rekeyed, [['launch-key', 'plan-id']]);
  } finally {
    t.cleanup();
  }
});

test('a launch that cannot be moved does not stop the assignment copy or the event', () => {
  const t = setup(WAITING_ON_SOURCE, {
    rekeySessionLaunch: () => {
      throw new Error('database is locked');
    },
    copySessionAssignment: (...args) => {
      t.calls.push(['copySessionAssignment', ...args]);
      return true;
    },
  });
  try {
    const { addSink } = require(srcPaths.file('broadcast'));
    const events = [];
    const remove = addSink((channel, args) => events.push([channel, ...args]));
    t.write('forked-id', ...appFork('forked-id'));
    try {
      transitions.detectSessionTransitions(t.folder);
    } finally {
      remove();
    }
    assert.equal(t.session.realSessionId, 'forked-id');
    assert.deepEqual(events, [['session-forked', 'launch-key', 'forked-id']]);
    assert.ok(t.calls.some((c) => c[0] === 'copySessionAssignment' && c[1] === 'launch-key' && c[2] === 'forked-id'));
    assert.ok(
      t.calls.some((c) => c[0] === 'error' && /launch/.test(String(c[1]))),
      'the failure is logged',
    );
  } finally {
    t.cleanup();
  }
});

test('detection works without the launch move, as before', () => {
  const t = setup(WAITING_ON_SOURCE);
  try {
    t.write('forked-id', ...appFork('forked-id'));
    assert.doesNotThrow(() => transitions.detectSessionTransitions(t.folder));
    assert.equal(t.session.realSessionId, 'forked-id');
  } finally {
    t.cleanup();
  }
});
const claimedFork = (forkFrom, id) => ({ forkFrom, realSessionId: id, pendingLaunch: null, knownJsonlFiles: new Set([id + '.jsonl']) });

/** The source did not take the transcript: same session under its own key, nothing moved, nothing announced. */
function assertSourceStayed(w, name = 'A') {
  assert.equal(w.sessions[name].realSessionId, undefined);
  assert.equal(w.activeSessions.get('A'), w.sessions[name]);
  assert.deepEqual(w.rekeyed, []);
  assert.deepEqual(w.events, []);
}

for (const order of ['source first', 'fork first']) {
  const entries = (a, b) => (order === 'source first' ? [a, b] : [b, a]);

  test(`a live source does not take the transcript of its fork that is already claimed (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['B', 'B', claimedFork('A', 'B')]));
    try {
      w.write('B', ...appFork('B'));
      w.detect();
      assertSourceStayed(w);
      assert.equal(w.activeSessions.get('B'), w.sessions.B, 'the fork keeps its place');
      assert.ok(w.sessions.A.knownJsonlFiles.has('B.jsonl'), "it is another session's: not checked again");
    } finally {
      w.cleanup();
    }
  });

  test(`a live source leaves a transcript to its fork that is still waiting, and checks it again (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['B', 'temp-b', waitingFork('A', ['B.jsonl'])]));
    try {
      w.write('B', ...branchOf('B', 'A'));
      w.detect();
      assertSourceStayed(w);
      assert.ok(!w.sessions.A.knownJsonlFiles.has('B.jsonl'), 'left out of the known files, to be checked again');
      // The fork gets its id (resolvePendingLaunches does this): the source still stays.
      const fork = w.sessions.B;
      fork.realSessionId = 'B';
      fork.pendingLaunch = null;
      w.activeSessions.delete('temp-b');
      w.activeSessions.set('B', fork);
      w.detect();
      assertSourceStayed(w);
      assert.ok(w.sessions.A.knownJsonlFiles.has('B.jsonl'));
    } finally {
      w.cleanup();
    }
  });
}

test('when the waiting fork exits, its source can match the transcript after all', () => {
  const w = world([
    ['A', 'A', {}],
    ['B', 'temp-b', waitingFork('A', ['B.jsonl'])],
  ]);
  try {
    w.write('B', ...branchOf('B', 'A'));
    w.detect();
    assertSourceStayed(w);
    w.sessions.B.exited = true;
    w.detect();
    assert.equal(w.sessions.A.realSessionId, 'B');
    assert.deepEqual(w.rekeyed, [['A', 'B']]);
    assert.equal(w.activeSessions.get('B'), w.sessions.A);
  } finally {
    w.cleanup();
  }
});

test('when the waiting fork takes another transcript, its source can match this one', () => {
  const w = world([
    ['A', 'A', {}],
    ['B', 'temp-b', waitingFork('A', ['B.jsonl'])],
  ]);
  try {
    w.write('B', ...branchOf('B', 'A'));
    w.detect();
    assertSourceStayed(w);
    const fork = w.sessions.B;
    fork.realSessionId = 'other';
    fork.pendingLaunch = null;
    w.activeSessions.delete('temp-b');
    w.activeSessions.set('other', fork);
    w.detect();
    assert.equal(w.sessions.A.realSessionId, 'B');
    assert.deepEqual(w.rekeyed, [['A', 'B']]);
  } finally {
    w.cleanup();
  }
});

test('a transcript left to a waiting fork is not marked known when the source matches another one in the same pass', () => {
  const w = world([
    ['A', 'A', {}],
    ['W', 'temp-w', waitingFork('A', ['a-fork.jsonl'])],
  ]);
  try {
    // The fork file is left to the waiting fork; the accepted plan is the source's own.
    w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
    w.write('a-fork', ...branchOf('a-fork', 'A'));
    w.write('z-plan', { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'z-plan' });
    const order = fs.readdirSync(path.join(w.dir, w.folder));
    w.detect();
    assert.equal(w.sessions.A.realSessionId, 'z-plan');
    assert.deepEqual(w.rekeyed, [['A', 'z-plan']]);
    // The pass that matches sets the known files again from every file; a file it skipped stays out of them.
    if (order.indexOf('a-fork.jsonl') < order.indexOf('z-plan.jsonl')) assert.ok(!w.sessions.A.knownJsonlFiles.has('a-fork.jsonl'));
  } finally {
    w.cleanup();
  }
});

test('a source that forks inside its own CLI, with no other session involved, still changes to the new id', () => {
  const w = world([['A', 'A', {}]]);
  try {
    w.write('B', ...branchOf('B', 'A'));
    w.detect();
    assert.equal(w.sessions.A.realSessionId, 'B');
    assert.deepEqual(w.rekeyed, [['A', 'B']], 'its launch data moves with it');
    assert.equal(w.activeSessions.get('B'), w.sessions.A);
    assert.equal(w.activeSessions.has('A'), false);
    assert.deepEqual(w.events, [['session-forked', 'A', 'B']]);
  } finally {
    w.cleanup();
  }
});

test("a fork taken back from herdr-core, with its id as its key, blocks nobody and takes no waiting fork's transcript", () => {
  const adopted = { forkFrom: 'A', pendingLaunch: null, knownJsonlFiles: new Set(['F.jsonl']) };
  // It does not block its source.
  let w = world([
    ['A', 'A', {}],
    ['F', 'F', adopted],
  ]);
  try {
    w.write('X', ...branchOf('X', 'A'));
    w.detect();
    assert.equal(w.sessions.A.realSessionId, 'X');
    assert.deepEqual(w.rekeyed, [['A', 'X']]);
    assert.equal(w.activeSessions.get('F'), w.sessions.F);
  } finally {
    w.cleanup();
  }
  // It does not take the transcript of a fork that is waiting.
  w = world([
    ['A', 'A', {}],
    ['F', 'F', adopted],
    ['W', 'temp-w', waitingFork('A', ['W.jsonl'])],
  ]);
  try {
    w.write('W', ...appFork('W'));
    w.detect();
    assert.equal(w.sessions.F.realSessionId, undefined);
    assertSourceStayed(w);
    assert.equal(w.activeSessions.get('F'), w.sessions.F);
  } finally {
    w.cleanup();
  }
});

test('a transcript with only snapshots goes to a fork that is waiting, and to no other', () => {
  const snapshot = { type: 'file-history-snapshot', snapshot: {} };
  // The waiting fork takes it.
  let w = world([['W', 'temp-w', waitingFork('A')]]);
  try {
    w.write('S', snapshot);
    w.detect();
    assert.equal(w.sessions.W.realSessionId, 'S');
    assert.equal(w.sessions.W.pendingLaunch, null);
  } finally {
    w.cleanup();
  }
  // A fork whose id is already known (no pendingLaunch) does not, with a waiting fork or without.
  for (const others of [[], [['W', 'temp-w', waitingFork('A', ['S.jsonl'])]]]) {
    w = world([['C', 'C', { forkFrom: 'A', pendingLaunch: null }], ...others]);
    try {
      w.write('S', snapshot);
      w.detect();
      assert.equal(w.sessions.C.realSessionId, undefined);
      assert.ok(!w.sessions.C.knownJsonlFiles.has('S.jsonl'), 'checked again later');
      assert.deepEqual(w.rekeyed, []);
    } finally {
      w.cleanup();
    }
  }
});
