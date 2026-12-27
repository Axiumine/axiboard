// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The frame that is on the screen while Axiboard has the mouse and the
// keyboard: where it stands, when it counts as seen, and who has its buttons.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('../testing/paths');

const { FrameWindow } = require(srcPaths.file('src/main/screen-control/frame-window'));
const { registerScreenControl } = require(srcPaths.file('src/main/ipc/screen-control'));
const { pathToFileURL } = require('node:url');
const { page } = require(srcPaths.file('app-paths'));

const NOW = { app: 'Numbers', place: 1, text: 'Write the total', doing: 'looking', why: null, act: null, asks: null, leftMs: null, sent: null };
const DISPLAY = { workArea: { x: 0, y: 25, width: 1440, height: 875 } };
/** What is under a point, by the ids of the windows; the frame has 41. */
const FRAME = { id: '41' };

function framed({ platform = 'darwin', under = () => FRAME, workArea = DISPLAY.workArea, load = () => Promise.resolve() } = {}) {
  const world = { made: [], others: [], asked: [], errors: [], isCloaked: false, app: new EventEmitter() };
  class Win extends EventEmitter {
    calls = [];
    sent = [];
    isShown = false;
    isGone = false;
    bounds = null;
    constructor(options) {
      super();
      this.options = options;
      this.page = Object.assign(new EventEmitter(), {
        send: (...args) => {
          this.sent = [...this.sent, args];
        },
        setWindowOpenHandler: (handler) => {
          this.opens = handler;
        },
      });
      this.webContents = this.page;
      world.made.push(this);
      world.app.emit('browser-window-created', {}, this);
    }
    static getAllWindows() {
      return [...world.made.filter((win) => !win.isGone), ...world.others];
    }
    isFocusable() {
      return false;
    }
    loadFile(file) {
      this.file = file;
      return load();
    }
    setAlwaysOnTop(...args) {
      this.calls = [...this.calls, ['top', ...args]];
    }
    setVisibleOnAllWorkspaces(...args) {
      this.calls = [...this.calls, ['everywhere', ...args]];
    }
    setContentProtection(isOn) {
      this.calls = [...this.calls, ['hidden from pictures', isOn]];
    }
    setBounds(bounds) {
      this.bounds = bounds;
    }
    showInactive() {
      this.isShown = true;
    }
    isVisible() {
      return this.isShown;
    }
    getNativeWindowHandle() {
      return Buffer.from([7]);
    }
    getMediaSourceId() {
      return 'window:41:0';
    }
    isDestroyed() {
      return this.isGone;
    }
    destroy() {
      this.isGone = true;
      this.emit('closed');
    }
  }
  const frame = new FrameWindow({
    app: world.app,
    BrowserWindow: Win,
    platform,
    isCloaked: () => world.isCloaked,
    log: {
      error: (...args) => {
        world.errors.push(args);
      },
    },
    screen: { getCursorScreenPoint: () => ({ x: 5, y: 5 }), getDisplayNearestPoint: () => ({ workArea }) },
    appPaths: { page: (name) => `/pages/${name}`, preload: () => '/preload.js' },
    under: async (at) => {
      world.asked.push(at);
      return under(at);
    },
  });
  return Object.assign(world, { frame, last: () => world.made.at(-1) });
}

test('it opens with the control and goes with it, above everything, in no picture of the screen and without the keyboard', () => {
  const world = framed();
  world.frame.show(null);
  assert.equal(world.made.length, 0);
  world.frame.show(NOW);
  world.frame.show({ ...NOW, doing: 'thinking' });
  assert.equal(world.made.length, 1);
  const { options, calls, sent, file, bounds, opens, page: contents } = world.last();
  assert.deepEqual([options.focusable, options.acceptFirstMouse, options.show, options.skipTaskbar, options.type], [false, true, false, true, 'panel']);
  assert.deepEqual([options.webPreferences.contextIsolation, options.webPreferences.nodeIntegration], [true, false]);
  assert.deepEqual(calls, [
    ['hidden from pictures', true],
    ['top', true, 'screen-saver'],
    ['everywhere', true, { visibleOnFullScreen: true, skipTransformProcessType: true }],
  ]);
  assert.deepEqual(
    [file, sent.map(([channel, { doing }]) => [channel, doing])],
    [
      '/pages/screen-control.html',
      [
        ['screen-control-changed', 'looking'],
        ['screen-control-changed', 'thinking'],
      ],
    ],
  );
  // In the corner at the bottom, on the right.
  assert.deepEqual([bounds.x + bounds.width, bounds.y + bounds.height], [1440 - 16, 900 - 16]);
  assert.equal(opens().action, 'deny');
  let isStopped = false;
  contents.emit('will-navigate', {
    preventDefault: () => {
      isStopped = true;
    },
  });
  assert.equal(isStopped, true);
  world.frame.show(null);
  assert.equal(world.last().isGone, true);
});

test('Windows and Linux: a tool window, and none that pictures can be kept from', () => {
  for (const [platform, type, isHidden] of [
    ['win32', 'toolbar', true],
    ['linux', undefined, false],
  ]) {
    const world = framed({ platform });
    world.frame.show(NOW);
    assert.deepEqual([world.last().options.type, world.last().calls.some(([what]) => what === 'hidden from pictures')], [type, isHidden], platform);
  }
});

test('it is seen when it is drawn, shown, on this desktop and under nothing at all, corners included', async () => {
  const world = framed();
  assert.equal(await world.frame.isSeen(), false, 'there is none');
  world.frame.show(NOW);
  assert.equal(await world.frame.isSeen(), true);
  assert.equal(world.asked.length, 5);
  world.isCloaked = true;
  assert.equal(await world.frame.isSeen(), false, 'another desktop');
  world.isCloaked = false;
  world.last().isShown = false;
  assert.equal(await world.frame.isSeen(), false, 'the app is hidden');
  world.last().isShown = true;
  world.last().isGone = true;
  assert.equal(await world.frame.isSeen(), false, 'it is gone');
});

test('a window over any part of it, or nobody who can tell, and it is not seen', async () => {
  let corner = null;
  const covered = framed({ under: (at) => (at === corner ? { id: '99' } : FRAME) });
  covered.frame.show(NOW);
  await covered.frame.isSeen();
  for (const at of [...covered.asked]) {
    const { frame } = framed({ under: (point) => (point.x === at.x && point.y === at.y ? { id: '99' } : FRAME) });
    frame.show(NOW);
    assert.equal(await frame.isSeen(), false, JSON.stringify(at));
  }
  corner = null;
  const blind = framed({ under: () => null });
  blind.frame.show(NOW);
  assert.equal(await blind.frame.isSeen(), false);
});

test('one whose page does not open is not seen, and one whose page falls is made again', async () => {
  const broken = framed({ load: () => Promise.reject(new Error('no such page')) });
  broken.frame.show(NOW);
  assert.equal(await broken.frame.isSeen(), false);
  assert.equal(broken.errors.length, 1);
  const world = framed();
  world.frame.show(NOW);
  world.last().page.emit('render-process-gone', {});
  assert.deepEqual([world.last().isGone, await world.frame.isSeen()], [true, false]);
  world.frame.show(NOW);
  assert.deepEqual([world.made.length, await world.frame.isSeen()], [2, true]);
});

test('it makes room for a click under it or beside it, in another corner of the same display, and stays where it is otherwise', () => {
  const world = framed();
  world.frame.makeRoom([{ x: 1300, y: 800 }]);
  world.frame.show(NOW);
  const { x, y } = world.last().bounds;
  world.frame.makeRoom([]);
  world.frame.makeRoom([{ x: 400, y: 300 }]);
  assert.deepEqual([world.last().bounds.x, world.last().bounds.y], [x, y]);
  world.frame.makeRoom([{ x: x - 10, y: y - 10 }]);
  assert.deepEqual([world.last().bounds.x, world.last().bounds.y], [16, y]);
  // A drag from one corner to another leaves two.
  world.frame.makeRoom([
    { x: 30, y: 850 },
    { x: 1400, y: 850 },
  ]);
  assert.deepEqual([world.last().bounds.x, world.last().bounds.y], [x, 25 + 16]);
});

test('while it asks it is larger, in the corner it is in, and no taller than its display', () => {
  const world = framed();
  const asks = { ...NOW, doing: 'paused', why: 'sure', asks: { name: 'click', text: '', warns: [] } };
  world.frame.show(NOW);
  world.frame.show(asks);
  assert.deepEqual(world.last().bounds, { x: 1440 - 360 - 16, y: 25 + 875 - 530 - 16, width: 360, height: 530 });
  world.last().bounds = null;
  world.frame.show(asks);
  assert.equal(world.last().bounds, null, 'it is put there once');
  world.frame.show(NOW);
  assert.deepEqual(world.last().bounds, { x: 1440 - 360 - 16, y: 25 + 875 - 190 - 16, width: 360, height: 190 });
  // It went to the top for a click, and grows down from there.
  world.frame.makeRoom([
    { x: 1300, y: 850 },
    { x: 30, y: 850 },
  ]);
  world.frame.show(asks);
  assert.deepEqual([world.last().bounds.y, world.last().bounds.height], [25 + 16, 530]);
  world.frame.show({ ...asks, asks: { name: 'type', text: 'x'.repeat(101), warns: [] } });
  assert.equal(world.last().bounds.height, 660);
  world.frame.show(asks);
  world.frame.show({ ...asks, asks: { name: 'click', text: '', warns: ['again'] } });
  assert.equal(world.last().bounds.height, 660, 'a warning is to be in sight');
  const small = framed({ workArea: { x: 0, y: 0, width: 800, height: 400 } });
  small.frame.show(NOW);
  small.frame.show(asks);
  assert.deepEqual([small.last().bounds.y, small.last().bounds.height], [16, 368]);
});

test('on a display too small for that it stays, and the click is not done, as it is under it', () => {
  const world = framed({ workArea: { x: 0, y: 0, width: 400, height: 220 } });
  world.frame.show(NOW);
  const { x, y } = world.last().bounds;
  world.frame.makeRoom([{ x: 200, y: 110 }]);
  assert.deepEqual([world.last().bounds.x, world.last().bounds.y], [x, y]);
});

test('where an app ends with its last window, this one does not keep it alive; on a Mac the app stays', () => {
  for (const [platform, isGone] of [
    ['win32', true],
    ['linux', true],
    ['darwin', false],
  ]) {
    const world = framed({ platform });
    const [main, other] = [new EventEmitter(), new EventEmitter()].map((win) => Object.assign(win, { isFocusable: () => true }));
    world.others.push(main, other, { isFocusable: () => false });
    for (const win of [main, other]) world.app.emit('browser-window-created', {}, win);
    world.frame.show(NOW);
    world.others.shift();
    main.emit('closed');
    assert.equal(world.last().isGone, false, 'there is still one');
    world.others.shift();
    other.emit('closed');
    assert.equal(world.last().isGone, isGone, platform);
  }
});

test('its page alone is told what is done, and has its buttons', () => {
  const handlers = {};
  const asked = [];
  const its = { getType: () => 'window' };
  registerScreenControl(
    {
      handle: (channel, handler) => {
        handlers[channel] = handler;
      },
    },
    {
      isFrame: (sender) => sender === its,
      now: () => NOW,
      ask: { pause: () => asked.push('pause'), resume: () => asked.push('resume'), stop: () => asked.push('stop'), 'do-it': () => asked.push('do-it') },
    },
  );
  const from = (sender, file = 'screen-control.html', parent = null) => ({ sender, senderFrame: { url: pathToFileURL(page(file)).href, parent } });
  const others = [null, from({ getType: () => 'window' }), from(its, 'screen-control.html', {}), { sender: its, senderFrame: { url: 'https://example.com/', parent: null } }];
  for (const event of others) {
    assert.equal(handlers['get-screen-control'](event), null);
    handlers['ask-screen-control'](event, 'resume');
  }
  assert.deepEqual(asked, []);
  assert.equal(handlers['get-screen-control'](from(its)), NOW);
  for (const what of ['pause', 'resume', 'stop', 'do-it', 'toString', 'click', null]) handlers['ask-screen-control'](from(its), what);
  assert.deepEqual(asked, ['pause', 'resume', 'stop', 'do-it']);
});
