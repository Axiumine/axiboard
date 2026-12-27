// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-transitions.test.js.

const srcPaths = require('../testing/paths');
const { appFork, branchOf, forkOfBranched, world, waitingFork } = require('./helpers/session-transitions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');

const transitions = require(srcPaths.file('session-transitions'));
const claimedFork = (forkFrom, id) => ({ forkFrom, realSessionId: id, pendingLaunch: null, knownJsonlFiles: new Set([id + '.jsonl']) });

/** The source did not take the transcript: same session under its own key, nothing moved, nothing announced. */
function assertSourceStayed(w, name = 'A') {
  assert.equal(w.sessions[name].realSessionId, undefined);
  assert.equal(w.activeSessions.get('A'), w.sessions[name]);
  assert.deepEqual(w.rekeyed, []);
  assert.deepEqual(w.events, []);
}

test('an accepted plan still works while an unrelated fork is waiting', () => {
  for (const waitingSource of ['somewhere-else', 'A']) {
    const w = world([
      ['A', 'A', {}],
      ['W', 'temp-w', waitingFork(waitingSource, ['W.jsonl'])],
    ]);
    try {
      w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
      w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
      w.write('P', { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'P' });
      w.detect();
      assert.equal(w.sessions.A.realSessionId, 'P', `waiting for ${waitingSource}`);
      assert.deepEqual(w.rekeyed, [['A', 'P']]);
    } finally {
      w.cleanup();
    }
  }
});

test('a transcript that belongs to another live session is skipped for an accepted plan too', () => {
  const w = world([
    ['A', 'A', {}],
    ['P', 'P', claimedFork('somewhere', 'P')],
  ]);
  try {
    w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
    w.write('P', { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'P' });
    w.detect();
    assertSourceStayed(w);
  } finally {
    w.cleanup();
  }
});

// --- A fork whose id is already known never matches on its source ---

const identifiedFork = (forkFrom, id = 'F') => ({ forkFrom, pendingLaunch: null, knownJsonlFiles: new Set([id + '.jsonl']) });
const snapshotLine = { type: 'file-history-snapshot', snapshot: {} };

for (const order of ['source first', 'fork first']) {
  const entries = (a, f) => (order === 'source first' ? [a, f] : [f, a]);

  for (const kind of ['full transcript', 'snapshots first', 'parentSessionId']) {
    test(`a fork that is already identified never takes its source's new transcript: ${kind} (${order})`, () => {
      const w = world(entries(['A', 'A', {}], ['F', 'F', identifiedFork('A')]));
      try {
        const own = kind !== 'parentSessionId';
        if (kind === 'snapshots first') {
          w.write('X', snapshotLine);
          w.detect();
          assert.equal(w.sessions.F.realSessionId, undefined, 'not on snapshots alone');
          assert.deepEqual(w.rekeyed, []);
        }
        // The parentSessionId kind is a fixture for an older CLI, which wrote the source's id on a fork's rows.
        if (kind === 'parentSessionId') w.write('X', { type: 'user', sessionId: 'A', message: 'hi' });
        else w.write('X', ...branchOf('X', 'A'));
        w.detect();
        assert.equal(w.activeSessions.get('F'), w.sessions.F, 'F keeps its place');
        assert.equal(w.sessions.F.realSessionId, undefined);
        assert.equal(
          w.rekeyed.some(([from]) => from === 'F'),
          false,
          "F's launch data stays",
        );
        if (own) {
          // The source still gets its own fork from inside its CLI.
          assert.equal(w.sessions.A.realSessionId, 'X');
          assert.deepEqual(w.rekeyed, [['A', 'X']]);
          assert.equal(w.activeSessions.get('X'), w.sessions.A);
        } else {
          assert.deepEqual(w.rekeyed, []);
        }
      } finally {
        w.cleanup();
      }
    });
  }

  test(`an identified fork does not take another fork's transcript, and still changes id when it forks in its own CLI (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['F', 'F', identifiedFork('A')]));
    try {
      w.write('Y', ...branchOf('Y', 'F'));
      w.detect();
      assert.equal(w.sessions.F.realSessionId, 'Y');
      assert.deepEqual(w.rekeyed, [['F', 'Y']]);
      assert.equal(w.sessions.A.realSessionId, undefined, 'a fork of F is not a fork of A');
    } finally {
      w.cleanup();
    }
  });
}

// --- Plans and snapshots ---

for (const order of ['unrelated waiting fork first', 'identified fork first', 'source first']) {
  test(`an accepted plan that starts with a snapshot goes to its session (${order})`, () => {
    const other = order === 'identified fork first' ? ['F', 'F', identifiedFork('Z')] : ['W', 'temp-w', waitingFork('Z', ['A.jsonl'])];
    const w = world(order === 'source first' ? [['A', 'A', {}], other] : [other, ['A', 'A', {}]]);
    try {
      w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
      w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
      w.write('P', snapshotLine, { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'P' });
      w.detect();
      const stranger = w.sessions[other[0]];
      assert.equal(w.sessions.A.realSessionId, 'P');
      assert.deepEqual(w.rekeyed, [['A', 'P']]);
      assert.equal(w.activeSessions.get('P'), w.sessions.A);
      assert.equal(stranger.realSessionId, undefined);
      assert.equal(stranger.pendingLaunch === null, other[0] === 'F', 'the waiting fork is still waiting');
    } finally {
      w.cleanup();
    }
  });
}

test('a waiting fork does not take a snapshots file that also has a slug, a parent id or plan content', () => {
  for (const [what, entry] of [
    ['a slug', { type: 'user', slug: 'some-slug', message: 'hi' }],
    ['a parent id', { type: 'user', sessionId: 'Q', message: 'hi' }],
    ['plan content', { type: 'user', planContent: 'plan', message: 'hi' }],
  ]) {
    const w = world([['W', 'temp-w', waitingFork('A')]]);
    try {
      w.write('S', snapshotLine, entry);
      w.detect();
      assert.equal(w.sessions.W.realSessionId, undefined, what);
      assert.ok(w.sessions.W.pendingLaunch, 'still waiting');
    } finally {
      w.cleanup();
    }
  }
});

// --- A transcript is given to a session only once ---

test('a transcript given to a fork is not given again once that fork has exited', () => {
  const w = world([
    ['A', 'A', {}],
    ['W', 'temp-w', waitingFork('A')],
  ]);
  try {
    w.write('B', ...branchOf('B', 'A'));
    w.detect();
    // In this pass A left B to W, and W took it.
    assert.equal(w.sessions.W.realSessionId, 'B');
    assert.deepEqual(w.rekeyed, [['temp-w', 'B']]);
    w.sessions.W.exited = true;
    w.detect();
    assert.equal(w.sessions.A.realSessionId, undefined, "B is not A's any more");
    assert.deepEqual(w.rekeyed, [['temp-w', 'B']]);
    assert.ok(w.sessions.A.knownJsonlFiles.has('B.jsonl'), 'and counts as known');
  } finally {
    w.cleanup();
  }
});

test('a claimed id is never given again, accepted plans included', () => {
  const w = world([['A', 'A', {}]]);
  try {
    transitions.claimSessionId('P');
    w.write('A', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    w.sessions.A.knownJsonlFiles = new Set(['A.jsonl']);
    w.write('P', { type: 'user', slug: 'calm-river', planContent: 'the plan', sessionId: 'P' });
    w.detect();
    assertSourceStayed(w);
  } finally {
    w.cleanup();
  }
});

test('init forgets the claimed ids', () => {
  transitions.init({ PROJECTS_DIR: os.tmpdir(), activeSessions: new Map(), log: {}, rekeyMcpServer() {} });
  transitions.claimSessionId('once');
  assert.equal(transitions.isSessionIdClaimed('once'), true);
  transitions.init({ PROJECTS_DIR: os.tmpdir(), activeSessions: new Map(), log: {}, rekeyMcpServer() {} });
  assert.equal(transitions.isSessionIdClaimed('once'), false);
});

// --- Forks started with the id chosen for them: their key is their real id ---

/** A fork started by this build: its own id as its key, no pendingLaunch, and the folder as it was before its transcript. */
const newFork = (forkFrom) => ({ forkFrom, pendingLaunch: null, knownJsonlFiles: new Set() });

for (const order of ['source first', 'fork first']) {
  const entries = (a, b) => (order === 'source first' ? [a, b] : [b, a]);

  test(`a new fork's own transcript changes nothing for it or for its source (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['B', 'B', newFork('A')]));
    try {
      w.write('B', ...appFork('B'));
      w.detect();
      assertSourceStayed(w);
      assert.equal(w.sessions.B.realSessionId, undefined);
      assert.equal(w.activeSessions.get('B'), w.sessions.B);
      assert.ok(w.sessions.A.knownJsonlFiles.has('B.jsonl') && w.sessions.B.knownJsonlFiles.has('B.jsonl'), 'known to both');
    } finally {
      w.cleanup();
    }
  });

  test(`two new forks of one source, whose transcripts appear in the opposite order, change nothing (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['B1', 'B1', newFork('A')]).concat([['B2', 'B2', newFork('A')]]));
    try {
      w.write('B2', ...appFork('B2'));
      w.detect();
      w.write('B1', ...appFork('B1'));
      w.detect();
      assertSourceStayed(w);
      for (const name of ['B1', 'B2']) {
        assert.equal(w.sessions[name].realSessionId, undefined, name);
        assert.equal(w.activeSessions.get(name), w.sessions[name], name);
      }
      assert.deepEqual([...w.sessions.A.knownJsonlFiles].sort(), ['B1.jsonl', 'B2.jsonl']);
    } finally {
      w.cleanup();
    }
  });

  test(`/branch in a source gets its new id in the same pass while a new fork of it has no transcript yet (${order})`, () => {
    const w = world(entries(['A', 'A', {}], ['B', 'B', newFork('A')]));
    try {
      w.write('C', ...branchOf('C', 'A'));
      w.detect();
      assert.equal(w.sessions.A.realSessionId, 'C');
      assert.deepEqual(w.rekeyed, [['A', 'C']]);
      assert.equal(w.activeSessions.get('C'), w.sessions.A);
      assert.equal(w.activeSessions.get('B'), w.sessions.B);
      assert.equal(w.sessions.B.realSessionId, undefined);
      // The fork's transcript shows up afterwards: still nothing.
      w.write('B', ...appFork('B'));
      w.detect();
      assert.deepEqual(w.rekeyed, [['A', 'C']]);
      assert.equal(w.sessions.B.realSessionId, undefined);
    } finally {
      w.cleanup();
    }
  });

  test(`a new fork of a branched session, whose transcript names an older ancestor, leaves that ancestor alone (${order})`, () => {
    // G is live; Z was branched from G; B is a fork of Z. B's first user row inherits forkedFrom: G.
    const w = world(entries(['G', 'G', {}], ['B', 'B', newFork('Z')]));
    try {
      w.write('B', ...forkOfBranched('B', 'G'));
      w.detect();
      assert.equal(w.sessions.G.realSessionId, undefined);
      assert.equal(w.activeSessions.get('G'), w.sessions.G);
      assert.equal(w.sessions.B.realSessionId, undefined);
      assert.equal(w.activeSessions.get('B'), w.sessions.B);
      assert.deepEqual(w.rekeyed, []);
      assert.deepEqual(w.events, []);
      assert.ok(w.sessions.G.knownJsonlFiles.has('B.jsonl'));
    } finally {
      w.cleanup();
    }
  });
}
