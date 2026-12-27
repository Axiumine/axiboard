// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake windows and the app around session-windows.ts for its tests (test/session-windows*.test.js).
const srcPaths = require('../../testing/paths');

const { createSessionWindows } = require(srcPaths.file('session-windows'));
const { createSessionNotices } = require(srcPaths.file('session-notices'));

// A session shown in a window of its own (session-windows.js): its terminal
// output goes to the window that owns it, against fake windows and the main
// window's sink as main.js has it.

/** A webContents as main sees one: what it was sent, and whether it is gone. */
function contents(id) {
  const handlers = {};
  return {
    id,
    destroyed: false,
    sent: [],
    isDestroyed() {
      return this.destroyed;
    },
    send(channel, ...args) {
      this.sent.push([channel, ...args]);
    },
    once(event, fn) {
      handlers[event] ||= [];
      handlers[event].push(fn);
    },
    /** Its page goes, as Electron destroys it: 'destroyed', once. */
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      for (const fn of handlers.destroyed || []) fn();
    },
  };
}

/** `load` stands for loadFile's promise: a page that loads, or one that fails. */
function fakeWindow(webContents, bounds, load) {
  const handlers = {};
  return {
    webContents,
    bounds,
    loaded: null,
    closed: false,
    on(event, fn) {
      handlers[event] ||= [];
      handlers[event].push(fn);
    },
    isDestroyed() {
      return this.closed;
    },
    loadFile(file, options) {
      this.loaded = { file, options };
      return load(this);
    },
    close() {
      if (this.closed) return;
      this.closed = true;
      webContents.destroy();
      for (const fn of handlers.closed || []) fn();
    },
  };
}

function setup() {
  const main = contents(1);
  const mainWindow = { webContents: main, isDestroyed: () => false, getBounds: () => ({ x: 100, y: 50, width: 1200, height: 800 }) };
  const activeSessions = new Map();
  const created = [];
  const forward = [];
  const logged = [];
  // Whether the next window's page loads: windows.open() awaits it.
  let load = Promise.resolve.bind(Promise, undefined);
  let nextId = 2;
  // The broadcast: the main window's sink, as main.js adds it, then the session windows'.
  const sinks = [];
  const emit = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  const sessionNotices = createSessionNotices({ emit });
  const windows = createSessionWindows({
    createPageWindow: (kind, spec, options) => {
      const win = fakeWindow(contents(nextId++), options.bounds, (w) => load(w));
      created.push({ kind, spec, options, win });
      return win;
    },
    getMainWindow: () => mainWindow,
    activeSessions,
    sessionNotices,
    emit,
    bringForward: (win) => forward.push(win),
    changed() {},
    quitting: () => false,
    log: { error: (...args) => logged.push(args.join(' ')) },
  });
  sinks.push((channel, args) => {
    if (!windows.routesAway(channel, args)) main.send(channel, ...args);
  });
  sinks.push(windows.windowSink);

  function session(id, extra = {}) {
    const s = { outputBuffer: [], outputBufferSize: 0, altScreen: false, isPlainTerminal: false, exited: false, ...extra };
    activeSessions.set(id, s);
    return s;
  }
  /** PTY output, as wireSessionPty buffers and emits it. */
  function output(id, s, data) {
    s.outputBuffer.push(data);
    emit('terminal-data', id, data);
  }
  /** A session window opened for `id`, its page loaded. */
  async function popOut(id) {
    await windows.open(id);
    return created[created.length - 1].win;
  }
  const take = (wc) => wc.sent.splice(0);
  const data = (wc) => wc.sent.filter(([channel]) => channel === 'terminal-data');
  const loadWith = (fn) => {
    load = fn;
  };
  return { windows, main, mainWindow, activeSessions, sessionNotices, created, forward, logged, loadWith, emit, session, output, popOut, take, data };
}

module.exports = { setup };
