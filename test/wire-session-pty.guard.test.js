// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/wire-session-pty.ts when something it calls throws: a chunk of output that fails is logged and the
// terminal goes on, and the end of a session runs every step of its cleanup, whichever of them fails.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWireSessionPty } = require(srcPaths.file('src/main/app/wire-session-pty.ts'));

/** A session over a PTY that hands its listeners back; `over` replaces what the app's state gives. */
function wire({ session: extra = {}, over = {}, sessions = new Map() } = {}) {
  const errors = [];
  const emitted = [];
  const listeners = {};
  const session = {
    pty: {
      onData: (fn) => {
        listeners.data = fn;
      },
      onExit: (fn) => {
        listeners.exit = fn;
      },
    },
    outputBuffer: [],
    outputBufferSize: 0,
    ...extra,
  };
  const context = {
    log: { debug() {}, info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    emit: (...args) => emitted.push(args),
    terminalFanout: { feed() {} },
    MAX_BUFFER_SIZE: 1 << 20,
    endSessionTools() {},
    closeMcpServer() {},
    detachMcpServer() {},
    appIsQuitting: false,
    activeSessions: sessions,
    knowledge: { sessionEnded() {} },
    ...over,
  };
  createWireSessionPty({ data: () => context, exit: () => context, sessions: () => sessions }).wireSessionPty('s1', session, null);
  return { listeners, errors, emitted, session, sessions };
}

const refuse = (what) => () => {
  throw new Error(what);
};

test('a chunk of output that makes the app fail is logged, throws nothing, and the next chunk is read', () => {
  let feeds = 0;
  const w = wire({
    over: {
      terminalFanout: {
        feed: () => {
          feeds += 1;
          if (feeds === 1) throw new Error('fanout broke');
        },
      },
    },
  });
  assert.doesNotThrow(() => w.listeners.data('first'));
  assert.equal(w.errors.length, 1);
  assert.match(w.errors[0], /\[session] reading its output failed.*fanout broke/);
  w.listeners.data('second');
  assert.deepEqual(w.session.outputBuffer, ['first', 'second']);
  assert.equal(w.errors.length, 1);
});

test('the end of a session runs every step of its cleanup, whichever of them fails', () => {
  const sessions = new Map();
  const w = wire({
    sessions,
    session: { realSessionId: 'real', mcpServer: { port: 1 }, projectId: 'p1' },
    over: {
      endSessionTools: refuse('tools'),
      closeMcpServer: refuse('server'),
      emit: (channel) => {
        if (channel === 'process-exited') throw new Error('window');
      },
      knowledge: { sessionEnded: refuse('graph') },
    },
  });
  sessions.set('s1', w.session);
  sessions.set('real', w.session);
  assert.doesNotThrow(() => w.listeners.exit({ exitCode: 1 }));
  assert.equal(w.session.exited, true);
  assert.equal(w.session.mcpServer, null);
  assert.equal(sessions.size, 0, 'it is forgotten under both of its ids');
  // The steps are logged as the others of the app are (steps.ts), with the session's id in the name.
  assert.deepEqual(
    w.errors.map((text) => text.replace(/ Error: .*/, '')),
    ['[session] ending its tools for s1 failed', '[session] closing its IDE server for s1 failed', '[session] telling the window for s1 failed', '[session] telling the window for s1 failed', '[session] its project graph for s1 failed'],
  );
});

test('a session that was lost keeps what it holds even when letting go of its IDE server fails', () => {
  const w = wire({ over: { detachMcpServer: refuse('bridge'), endSessionTools: refuse('must not run') } });
  w.listeners.exit({ exitCode: 1, lost: true });
  assert.equal(w.session.exited, true);
  assert.equal(w.errors.length, 1);
  assert.match(w.errors[0], /closing its IDE server for s1 failed.*bridge/);
});

test('an end that cannot even read the app state is logged, not thrown', () => {
  let reads = 0;
  const errors = [];
  const sessions = new Map();
  const session = {
    pty: {
      onData() {},
      onExit: (fn) => {
        session.exit = fn;
      },
    },
    outputBuffer: [],
    outputBufferSize: 0,
  };
  createWireSessionPty({
    data: () => ({ log: { error: (...args) => errors.push(args.map(String).join(' ')) } }),
    exit: () => {
      reads += 1;
      throw new Error('state gone');
    },
    sessions: () => sessions,
  }).wireSessionPty('s1', session, null);
  assert.doesNotThrow(() => session.exit({ exitCode: 0 }));
  assert.equal(reads, 1);
  assert.match(errors[0], /\[session] ending its session failed.*state gone/);
});
