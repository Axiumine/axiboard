// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What screen-control-wiring.test.js and screen-control-wiring-stops.test.js share.

'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { appPageEvent } = require('../../testing/app-page-event');
const srcPaths = require('../../testing/paths');
const { step } = require('../../testing/reasoning');
const { DONE, next } = require('../../testing/screen-control');
const { pictureOf, windowOf } = require('../../testing/screen-fakes');
const { createVoiceApp, fakeListening } = require('../../testing/voice-app');

const { createScreenControl } = require(srcPaths.file('src/main/app/screen-control-wiring'));
/** The real one: a test has a clock of its own. */
const { setTimeout: later } = globalThis;
const turns = async (count = 40) => {
  for (let turn = 0; turn < count; turn++)
    await new Promise((go) => {
      setImmediate(go);
    });
};

function using(t, { answers = [next()], settings = {}, platform = 'darwin', hasHands = true, canTellLock = true, keys = '⌃⇧⌫', code = null, holdsCli = false } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const saved = { axiboardUsesScreen: true, workReasoningProvider: 'claude', ...settings };
  const app = createVoiceApp({
    listening: fakeListening(saved).listening,
    reasoning: {
      tmpDir: require('node:os').tmpdir(),
      run: async ({ onKill }) => {
        world.asked += 1;
        const result = answers.shift() ?? DONE;
        // `holdsCli`: it thinks until it is stopped. An answer given at once can come and be used between two looks of `until`.
        const cancelled =
          holdsCli &&
          (await new Promise((stop) => {
            onKill?.(() => stop(true));
          }));
        return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result }), stderr: '', timedOut: false, cancelled };
      },
    },
  });
  const world = { asked: 0, did: [], windows: [], heard: [], keysFor: [], stopped: null, hear: null, touched: null, listens: null, isUsed: () => users.some((uses) => uses()), drawn: [], shortcuts: [] };
  const users = [];
  const window = windowOf({ app: 'Numbers' });
  const frameIn = ({ x, y, width, height }, at) => at.x >= x && at.y >= y && at.x < x + width && at.y < y + height;
  const under = (at) => {
    const frame = world.windows.find(({ isGone, bounds }) => !isGone && frameIn(bounds, at));
    return frame ? { id: '41', app: 'Axiboard', title: '', pid: 1 } : { id: window.id, app: window.app, title: '', pid: 2 };
  };
  const hands = {
    begin: async (permit) => {
      world.did.push(['begin', permit]);
    },
    end() {},
    stop() {},
    under: async (at) => under(at),
    front: async () => under({ x: 200, y: 100 }),
    raise: async () => {},
    act: async (act) => {
      world.did.push(['act', act]);
      return { done: true };
    },
  };
  const picture = pictureOf(1600, 1200);
  const part = { x: 0, y: 0, width: 1600, height: 1200 };
  class Win extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      send: (...args) => {
        this.told = args;
      },
      setWindowOpenHandler() {},
    });
    constructor() {
      super();
      world.windows.push(this);
    }
    static getAllWindows() {
      return [];
    }
    loadFile() {
      return Promise.resolve();
    }
    setBounds(bounds) {
      this.bounds = bounds;
    }
    isVisible() {
      return true;
    }
    getNativeWindowHandle() {
      return Buffer.alloc(8);
    }
    getMediaSourceId() {
      return 'window:41:0';
    }
    isDestroyed() {
      return this.isGone === true;
    }
    destroy() {
      this.isGone = true;
    }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setContentProtection', 'showInactive']) Win.prototype[name] = () => {};
  const handlers = new Map();
  const made = createScreenControl({
    app: new EventEmitter(),
    BrowserWindow: Win,
    display: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 1000 } }) },
    appPaths: { page: (name) => name, preload: () => 'preload.js' },
    platform,
    ipcMain: {
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
    },
    voice: {
      ...app.voice,
      listening: {
        onChange: (listener) => {
          world.listens = (state) => listener({ state });
          return () => {};
        },
        during: (hear) => {
          world.hear = (said) => hear({ startedAt: 0, ...said });
          return () => {
            world.hear = null;
          };
        },
      },
    },
    confirmations: () => app.confirmations,
    getSettings: () => saved,
    log: {
      error: (...args) => {
        world.did.push(args);
      },
    },
    screen: {
      canSign: () => Promise.resolve(false),
      canTellLock: async () => canTellLock,
      stopKeys: () => keys,
      isShortcut: ({ key }) => world.shortcuts.includes(key),
      hands: ({ touched }) => {
        world.touched = touched;
        return hasHands ? hands : null;
      },
      onStop: (listener) => {
        world.stopped = listener;
        return () => {};
      },
      holdKeysWhile: (isUsed) => {
        users.push(isUsed);
        return () => {
          world.keysFor.push(isUsed());
        };
      },
      sees: 'windows',
      looks: {
        unlock: async () => {},
        findInFront: async () => ({ window, why: null }),
        firstBare: async () => 0,
        shoot: async (looker, name, signal) => {
          await looker.allow({ kind: 'app', app: name }, { signal, code });
          return { id: 's', sessionId: looker.id, takenAt: 0, place: window.area, area: window.area, part, image: part, window, wanted: { kind: 'app', app: name }, picture };
        },
        drawOn: async (_looker, { marks }) => {
          world.drawn.push(marks);
          return () => {
            world.drawn.push('taken away');
          };
        },
      },
    },
  });
  const { plans, control } = app.voice;
  /** Time goes on until it is so. The files of a CLI are real, and a disk that is busy is given real time. */
  const until = async (isSo) => {
    for (let step = 0, end = performance.now() + 60_000; !isSo() && (step < 2000 || performance.now() < end); step++) {
      now += 20;
      t.mock.timers.tick(20);
      await turns(5);
      if (step > 100)
        await new Promise((go) => {
          later(go, 2);
        });
    }
    assert.ok(isSo());
  };
  const page = () => ({ ...appPageEvent(), sender: Object.assign(world.windows[0].webContents, { getType: () => 'window' }) });
  /** The user's click in the frame, once it asks and they had the time to read. */
  const doIt = async () => {
    await until(() => made.control.now()?.why === 'sure');
    let steps = 0;
    await until(() => {
      steps += 1;
      return steps > 40;
    });
    handlers.get('ask-screen-control')(page(), 'do-it');
  };
  /** `fromDevice`: pressed on a paired device. */
  const start = async (mode = 'do-it', { fromDevice = false } = {}) => {
    control.propose({ goal: 'x', steps: [step({ text: 'Write the total', apps: ['Numbers'] })] }, control.startConversation());
    const plan = plans.current();
    plans.inSight(plan, 1, true);
    t.mock.timers.tick(1000);
    plans.inSight(plan, 1, true);
    if (fromDevice) plans.approveFromDevice(plan, mode);
    else plans.approve(plan, mode);
    await turns();
  };
  const question = () => app.confirmations.list()[0];
  const yes = async () => {
    app.confirmations.answer(question().id, true);
    await turns();
  };
  /** The first step, let go on until it thinks. */
  const allowed = async () => {
    await start();
    await yes();
  };
  t.after(() => {
    app.confirmations.closeAll();
    plans.stop();
  });
  return Object.assign(world, { app, plans, made, saved, handlers, until, page, doIt, start, question, yes, allowed, acts: () => world.did.filter(([what]) => what === 'act').length });
}

module.exports = { turns, using };
