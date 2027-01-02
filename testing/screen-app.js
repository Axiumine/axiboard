// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Looking at the screen as it is in the app (src/main/app/screen-wiring.ts), with
// a system, a user and sessions that are made up. Its timers are the test's.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('./paths');
const { fakeImage, fakeScreenElectron } = require('./fake-screen-electron');

/** @typedef {import('../src/main/app/screen-wiring').ScreenDeps} ScreenDeps */
/** @typedef {import('../src/main/screen/screen-tools').ScreenTools} ScreenTools */
/** @typedef {import('../src/main/broadcast').Sink} Sink */

/** @type {typeof import('../src/main/app/screen-wiring')} */
const { createScreen } = require(srcPaths.file('src/main/app/screen-wiring'));
/** @type {typeof import('../src/main/manage/confirmations')} */
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));

const FIREFOX = { id: '7', app: 'Firefox', title: 'News', pid: 1, area: { x: 0, y: 0, width: 800, height: 600 } };
/** @returns {Promise<void>} */
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/**
 * A desktop with Firefox on it, of X11 unless it is said otherwise, and a test package, which has all there is on every system.
 * @param {Partial<Pick<ScreenDeps, 'platform' | 'arch' | 'env' | 'execPath' | 'macProgram' | 'spawn' | 'isServer'>> & { settings?: Record<string, boolean> }} [options]
 */
function screenApp({ platform = 'linux', arch = 'x64', env = { XDG_SESSION_TYPE: 'x11' }, execPath = 'axiboard-test', macProgram, spawn, settings = { agentsSeeScreen: true }, isServer = false } = {}) {
  const state = {
    settings,
    idle: 'active',
    hint: 'no',
    isBoardAsking: false,
    front: /** @type {unknown} */ (null),
    asks: 0,
    /** What the system tells is on the screen, and the windows of Axiboard's that Electron knows. */
    onScreen: [FIREFOX],
    own: /** @type {{ isFocusable(): boolean; getMediaSourceId(): string }[]} */ ([]),
  };
  /** @type {FakeWindow[]} */
  const windows = [];
  /** @type {Map<string, () => void>} */
  const held = new Map();
  /** @type {Sink[]} */
  const sinks = [];
  /** @type {[file: string, args: string[], options: object][]} */
  const forked = [];
  class FakeWindow {
    constructor() {
      /** @type {boolean} */
      this.isGone = false;
      windows.push(this);
    }

    isDestroyed() {
      return this.isGone;
    }

    destroy() {
      this.isGone = true;
    }

    getMediaSourceId() {
      return 'window:99:0';
    }

    loadFile() {
      return Promise.resolve();
    }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setIgnoreMouseEvents', 'setContentProtection', 'showInactive']) FakeWindow.prototype[name] = () => {};
  const { electron } = fakeScreenElectron({ sources: [{ id: 'window:7:0', thumbnail: fakeImage({ width: 800, height: 600 }) }] });
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => state.idle });
  const confirmations = new Confirmations({
    changed: (open) => {
      for (const sink of sinks) sink('confirmations-changed', [open]);
    },
  });
  const db = {
    getSetting: () => state.settings,
    setSetting: (/** @type {string} */ _key, /** @type {Record<string, boolean>} */ value) => {
      state.settings = value;
    },
    withImmediateTransaction: (/** @type {() => void} */ write) => {
      write();
    },
    getMeta: () => null,
    getCachedSessionInfo: () => ({ aiTitle: 'Fix the parser' }),
  };
  /** @type {ScreenTools} */
  let tools;
  const screen = createScreen({
    isBoardAsking: () => state.isBoardAsking,
    platform,
    arch,
    env,
    execPath,
    isServer,
    db,
    log: { error: () => {} },
    addSink: (sink) => sinks.push(sink),
    run: () => {
      state.asks += 1;
      return Promise.resolve({ stdout: state.hint });
    },
    ...(macProgram ? { macProgram } : {}),
    ...(spawn ? { spawn } : {}),
    electron: {
      ...electron,
      powerMonitor,
      BrowserWindow: Object.assign(FakeWindow, { getAllWindows: () => state.own, getFocusedWindow: () => state.front }),
      globalShortcut: {
        register: (keys, pressed) => {
          held.set(keys, pressed);
          return true;
        },
        unregister: (keys) => {
          held.delete(keys);
        },
        isRegistered: (keys) => [...held.keys()].some((each) => each.toLowerCase() === keys.toLowerCase()),
      },
      utilityProcess: {
        fork: (file, args, options) => {
          const child = Object.assign(new EventEmitter(), { kill: () => true });
          child.postMessage = (/** @type {{ id: number }} */ { id }) => {
            queueMicrotask(() => {
              child.emit('message', { id, windows: state.onScreen });
            });
          };
          forked.push([file, args, options]);
          // The app has it for a while after the last question; a test does not wait for that.
          return child;
        },
      },
    },
    sessionTools: {
      host: { app: { confirmations: () => confirmations }, settingsFor: () => ({ agentSessions: true }), liveState: (id) => ({ sessionId: id, type: 'cli', projectPath: '/work' }) },
      serveScreen: (made) => {
        tools = made;
      },
    },
  });
  /** @param {string} name */
  const named = (name) => tools.toolsFor({ callerId: 's1' }).find((tool) => tool.name === name);
  /** One call of a session; the user says yes to what it asks. `asked` is how many questions there were. @param {string} name @param {Record<string, unknown>} args */
  const call = async (name, args, id = 's1') => {
    let asked = 0;
    const done = tools.call(id, named(name), args);
    for (let turn = 0; turn < 5; turn += 1) {
      await settled();
      for (const question of confirmations.list()) {
        asked += 1;
        confirmations.answer(question.id, true);
      }
    }
    return { ...(await done), asked };
  };
  /**
   * @param {string} channel
   * @param {unknown[]} args
   */
  const tell = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  /** A look and a drawing on it, and what is left of them. */
  const draw = async () => {
    const { value } = await call('look_at_screen', {});
    const { shot } = /** @type {{ shot: string }} */ (JSON.parse(value.text));
    const { ok } = await call('annotate_screen', { shot, marks: [{ kind: 'pointer', x: 5, y: 5 }] });
    assert.equal(ok, true);
    return shot;
  };
  const drawnNow = () => windows.filter(({ isGone }) => !isGone).length;
  return { state, held, forked, sinks, powerMonitor, call, tell, draw, drawnNow, tools, confirmations, screen };
}

/** A look whose question is open, and stays open. @param {Pick<ReturnType<typeof screenApp>, 'tools' | 'confirmations'>} app */
async function asked(app) {
  const looking = app.tools.call('s1', app.tools.toolsFor({ callerId: 's1' })[0], {});
  for (let turn = 0; turn < 20 && !app.confirmations.list().length; turn += 1) await settled();
  assert.equal(app.confirmations.list().length, 1);
  return { looking };
}

module.exports = { asked, FIREFOX, screenApp, settled };
