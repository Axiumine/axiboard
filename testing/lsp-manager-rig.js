// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language server manager (lsp/manager.ts) wired to fakes: processes that
// are event emitters with piped streams, timers that run when the test says,
// a clock the test moves, and the log lines it wrote.
'use strict';
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/lsp/framing')} */
const { encodeMessage, MessageReader } = require(srcPaths.file('lsp/framing'));
/** @type {import('./lsp-fakes').LspModule} */
const { createLspManager } = require(srcPaths.file('lsp/manager'));

/** @typedef {import('./lsp-fakes').FakeChild} FakeChild */

/** A fake language server process: what the manager writes (`received`), and a way to answer (`reply`). */
function fakeChild() {
  const emitter = new EventEmitter();
  /** @type {unknown[]} */
  const received = [];
  /** @type {(string | number)[]} */
  const killed = [];
  const stdout = new PassThrough();
  /** @type {FakeChild} */
  const child = Object.assign(emitter, {
    stdin: new PassThrough(),
    stdout,
    stderr: new PassThrough(),
    received,
    killed,
    reply: (/** @type {unknown} */ message) => stdout.write(encodeMessage(message)),
    kill: (/** @type {string | number} */ signal = 'SIGTERM') => {
      killed.push(signal);
      setImmediate(() => emitter.emit('exit', null, signal));
      return true;
    },
  });
  const reader = new MessageReader();
  child.stdin.on('data', (/** @type {Buffer} */ data) => {
    for (const text of reader.push(data)) {
      /** @type {unknown} */
      const message = JSON.parse(text);
      received.push(message);
    }
  });
  return child;
}

/** Lets what the manager awaits and what the fake streams deliver happen. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * `over` replaces the manager's options (spawn, platform, isOn…); `located`
 * is what the locator finds. `clock.now` is the time the manager sees.
 */
function makeManager(/** @type {import('./lsp-fakes').ManagerOverrides} */ { enabled = true, located = { bin: 'gopls', path: '/bin/gopls', args: [] }, ...over } = {}) {
  /** @type {FakeChild[]} */
  const children = [];
  /** @type {[string, string[], unknown][]} */
  const spawned = [];
  /** @type {unknown[][]} */
  const sent = [];
  /** @type {import('./lsp-fakes').FakeTimer[]} */
  const timers = [];
  /** @type {string[]} */
  const logs = [];
  const clock = { now: 1_000_000 };
  const manager = createLspManager({
    projectServers: {
      folderOf: (file) => (file.startsWith('/code/') ? { projectId: 'p1', folder: '/code' } : null),
      isEnabled: async () => enabled,
    },
    locate: async () => located,
    send: (...args) => sent.push(args),
    log: { info: (line) => logs.push(line) },
    dataDir: '/data',
    spawn: (file, args, options) => {
      const child = fakeChild();
      Object.assign(child, { file, args, opts: options });
      spawned.push([file, args, options]);
      children.push(child);
      return child;
    },
    env: async () => ({ PATH: '/bin' }),
    now: () => clock.now,
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timer.cleared = true;
    },
    ...over,
  });
  return { manager, children, spawned, sent, timers, logs, clock };
}

/** The lsp-state events sent so far, as { state, message }. */
const states = (/** @type {unknown[][]} */ sent) =>
  sent
    .filter(([, channel]) => channel === 'lsp-state')
    .map(([, , , state]) => {
      if (!isFields(state)) throw new TypeError('an lsp-state event carries no state');
      return { state: state.state, message: state.message };
    });
/** @returns {value is Record<string, unknown>} */
const isFields = (/** @type {unknown} */ value) => !!value && typeof value === 'object';

/** A message of the window's client to the manager, as the text it sends. */
const rpc = (/** @type {object} */ message) => JSON.stringify({ jsonrpc: '2.0', ...message });

module.exports = { fakeChild, tick, makeManager, states, rpc };
