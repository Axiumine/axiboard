// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language server manager (lsp/manager.ts) wired to fakes: processes that
// are event emitters with piped streams, timers that run when the test says,
// a clock the test moves, and the log lines it wrote.
'use strict';
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const srcPaths = require('./paths');

const { encodeMessage, MessageReader } = require(srcPaths.file('lsp/framing'));
const { createLspManager } = require(srcPaths.file('lsp/manager'));

/** A fake language server process: what the manager writes (`received`), and a way to answer (`reply`). */
function fakeChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.received = [];
  const reader = new MessageReader();
  child.stdin.on('data', (data) => child.received.push(...reader.push(data).map((text) => JSON.parse(text))));
  child.reply = (message) => child.stdout.write(encodeMessage(message));
  child.killed = [];
  child.kill = (signal = 'SIGTERM') => {
    child.killed.push(signal);
    setImmediate(() => child.emit('exit', null, signal));
    return true;
  };
  return child;
}

/** Lets what the manager awaits and what the fake streams deliver happen. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/**
 * `over` replaces the manager's options (spawn, platform, isOn…); `located`
 * is what the locator finds. `clock.now` is the time the manager sees.
 */
function makeManager({ enabled = true, located = { bin: 'gopls', path: '/bin/gopls', args: [] }, ...over } = {}) {
  const children = [];
  const spawned = [];
  const sent = [];
  const timers = [];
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
    clearTimer: (timer) => { timer.cleared = true; },
    ...over,
  });
  return { manager, children, spawned, sent, timers, logs, clock };
}

/** The lsp-state events sent so far, as { state, message }. */
const states = (sent) => sent.filter(([, channel]) => channel === 'lsp-state').map(([, , , state]) => ({ state: state.state, message: state.message }));

/** A message of the window's client to the manager, as the text it sends. */
const rpc = (message) => JSON.stringify({ jsonrpc: '2.0', ...message });

module.exports = { fakeChild, tick, makeManager, states, rpc };
