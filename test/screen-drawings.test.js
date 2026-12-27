// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows a drawing is on (src/main/screen/drawings.ts), and the keys that
// take it away (stop-keys.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Drawings } = require(srcPaths.file('src/main/screen/drawings'));
const { DRAWN_SECONDS } = require(srcPaths.file('src/main/screen/marking'));
const { StopKeys } = require(srcPaths.file('src/main/screen/stop-keys'));
const { readDrawing } = require(srcPaths.file('src/common/screen-drawing'));

const DISPLAYS = [
  { id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 } },
  { id: 2, bounds: { x: -800, y: 0, width: 800, height: 600 } },
];
const NEAR = { x: 100, y: 50, width: 800, height: 600 };
const pointer = (x, y) => ({ kind: 'pointer', at: { x, y }, text: null });

/** Windows that write down what is done to them. */
function world({ platform = 'linux', loads = () => Promise.resolve() } = {}) {
  const windows = [];
  class FakeWindow {
    constructor(options) {
      Object.assign(this, { options, calls: [], isGone: false });
      windows.push(this);
    }

    isDestroyed() {
      return this.isGone;
    }

    destroy() {
      this.isGone = true;
    }

    getMediaSourceId() {
      return `window:${40 + windows.indexOf(this)}:0`;
    }

    loadFile(file, { hash }) {
      this.file = file;
      this.hash = hash;
      return loads();
    }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setIgnoreMouseEvents', 'setContentProtection', 'showInactive', 'hide', 'setBounds']) {
    FakeWindow.prototype[name] = function note(...args) {
      this.calls.push([name, ...args]);
    };
  }
  const held = [];
  // Whether something was drawn each time the keys were told to look again.
  const keys = { name: 'Ctrl+Shift+Backspace', follow: () => held.push(drawings.isShown) };
  const drawings = new Drawings({ platform, BrowserWindow: FakeWindow, screen: { getAllDisplays: () => DISPLAYS }, page: '/out/annotations.html', keys });
  const show = drawings.show.bind(drawings);
  drawings.show = (drawing, gone) => {
    const showing = show({ clearOf: [], ...drawing }, gone);
    // Most of these tests take it away before it is there.
    showing.catch(() => {});
    return showing;
  };
  return { drawings, windows, held, open: () => windows.filter((window) => !window.isGone) };
}
const callsOf = (window, name) => window.calls.filter(([called]) => called === name);
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('a long name is cut, and a session with no name yet is not given one', () => {
  const { drawings, windows } = world();
  drawings.show({ by: 'x'.repeat(41), near: NEAR, marks: [pointer(120, 60)] });
  assert.equal(readDrawing(windows[0].hash).by, `"${'x'.repeat(40)}…"`);
  drawings.show({ by: null, near: NEAR, marks: [pointer(120, 60)] });
  assert.equal(readDrawing(windows[1].hash).by, 'a session');
  drawings.clear();
});

test('a drawing covers the display it is about, lets clicks through and never takes the keyboard', async () => {
  const { drawings, windows, held } = world();
  drawings.show({ by: 'Fix the parser', near: NEAR, marks: [pointer(120, 60)] });
  await settled();
  const [window] = windows;
  assert.equal(windows.length, 1);
  const { x, y, width, height, focusable, transparent, frame, show, skipTaskbar, webPreferences } = window.options;
  assert.deepEqual({ x, y, width, height, focusable, transparent, frame, show, skipTaskbar }, { ...DISPLAYS[0].bounds, focusable: false, transparent: true, frame: false, show: false, skipTaskbar: true });
  assert.deepEqual(webPreferences, { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false });
  assert.deepEqual(callsOf(window, 'setIgnoreMouseEvents'), [['setIgnoreMouseEvents', true]]);
  assert.equal(callsOf(window, 'showInactive').length, 1);
  assert.equal(window.file, '/out/annotations.html');
  assert.deepEqual(readDrawing(window.hash), { by: '"Fix the parser"', keys: 'Ctrl+Shift+Backspace', about: NEAR, within: [NEAR], marks: [pointer(120, 60)] });
  assert.equal(held.at(-1), true);
  drawings.clear();
});

test('on each display a place is from its own corner, whichever kind of mark it is', () => {
  const { drawings, windows } = world();
  const at = { x: -700, y: 100 };
  const marks = [{ kind: 'circle', at, radius: { width: 5, height: 6 }, text: null }, { kind: 'box', area: { ...at, width: 9, height: 8 }, text: 'Here' }, { kind: 'arrow', from: at, to: { x: 0, y: 0 }, text: null }, { kind: 'step', at, number: 2, text: null }, { kind: 'label', at, text: 'A' }, pointer(-700, 100)];
  drawings.show({ by: 's', near: { x: -800, y: 0, width: 1000, height: 200 }, marks });
  assert.equal(windows.length, 2);
  const there = { x: 100, y: 100 };
  assert.deepEqual(readDrawing(windows[1].hash).marks, [
    { ...marks[0], at: there },
    { ...marks[1], area: { ...there, width: 9, height: 8 } },
    { ...marks[2], from: there, to: { x: 800, y: 0 } },
    { ...marks[3], at: there },
    { ...marks[4], at: there },
    { ...marks[5], at: there },
  ]);
  // The shapes may go from one to the other; the words are on the one their mark begins on.
  assert.deepEqual(
    readDrawing(windows[0].hash).marks.map(({ text }) => text),
    marks.map(() => null),
  );
  drawings.clear();
});

test('the words of a mark that is on no display are on the nearest one, once', () => {
  const { drawings, windows } = world();
  drawings.show({
    by: 's',
    near: { x: -1200, y: 100, width: 1600, height: 300 },
    marks: [
      { kind: 'label', at: { x: -1100, y: 200 }, text: 'Far' },
      { kind: 'label', at: { x: 300, y: 200 }, text: 'Here' },
    ],
  });
  assert.deepEqual(
    windows.map(({ hash }) => readDrawing(hash).marks.map(({ text }) => text)),
    [
      [null, 'Here'],
      ['Far', null],
    ],
  );
  drawings.clear();
});

test('a display with a strip of the window alone has nothing drawn on it', () => {
  const { drawings, windows } = world();
  const strip = { by: 's', marks: [{ kind: 'label', at: { x: 5, y: 300 }, text: 'x'.repeat(60) }] };
  const near = { x: -590, y: 100, width: 600, height: 400 };
  drawings.show({ ...strip, near });
  assert.deepEqual(
    windows.map(({ options }) => options.x),
    [-800],
  );
  assert.ok(drawings.extentsOf({ ...strip, near }).every(({ x, width }) => width > 0 && x + width <= 0));
  assert.deepEqual(drawings.extentsOf({ ...strip, near: { x: 1590, y: 100, width: 600, height: 400 } }), []);
  drawings.clear();
});

test('it may be seen in what it is about alone, and never where Axiboard is', () => {
  const { drawings, windows } = world();
  drawings.show({ by: 's', near: { x: -400, y: 0, width: 600, height: 200 }, marks: [], clearOf: [{ x: -100, y: -10, width: 200, height: 300 }] });
  const within = windows.map(({ hash }) => readDrawing(hash).within);
  assert.deepEqual(within, [[{ x: 100, y: 0, width: 100, height: 200 }], [{ x: 400, y: 0, width: 300, height: 200 }]]);
  drawings.clear();
});

test('what it covers is told in points of the screen, on each display it is on', () => {
  const { drawings } = world();
  const near = { x: -200, y: 0, width: 400, height: 100 };
  const extents = drawings.extentsOf({ by: 's', near, marks: [pointer(-50, 40)] });
  // Its mark and whose it is, on each of the two: the mark is in one place, whichever display tells of it.
  assert.equal(extents.length, 4);
  assert.deepEqual(extents[2], extents[0]);
  assert.ok(extents[0].x < -61 && extents[0].x + extents[0].width > -39);
  assert.deepEqual(drawings.extentsOf({ by: 's', near: { x: 5000, y: 0, width: 10, height: 10 }, marks: [] }), []);
});

test('its windows are known by the number the system gives them, while they are there', () => {
  const { drawings } = world();
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  assert.deepEqual([drawings.owns('40'), drawings.owns('41')], [true, false]);
  drawings.clear();
  assert.equal(drawings.owns('40'), false);
});

test('whoever drew is told once when what was seen is gone, whatever took it away', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  const ways = [
    ({ drawings }) => {
      drawings.clear();
    },
    ({ drawings }) => {
      drawings.show(drawing);
    },
    () => {
      t.mock.timers.tick(DRAWN_SECONDS * 1000);
    },
  ];
  for (const takeAway of ways) {
    const app = world();
    let told = 0;
    await app.drawings.show(drawing, () => {
      told += 1;
      assert.equal(app.drawings.isShown, false);
    });
    assert.equal(told, 0);
    takeAway(app);
    assert.equal(told, 1);
    app.drawings.clear();
    assert.equal(told, 1);
  }
  // One that never was on the screen is an error of the drawing, and nothing that went.
  const { drawings } = world({ loads: () => Promise.reject(new Error('no page')) });
  await assert.rejects(
    drawings.show(drawing, () => assert.fail('it was never there')),
    /no page/,
  );
  drawings.clear();
});

test('a place of a window that hangs over the edge of the screen is on no display', () => {
  const { drawings } = world();
  assert.deepEqual(
    [
      { x: 0, y: 0 },
      { x: -800, y: 599 },
      { x: -1, y: 700 },
      { x: 1600, y: 5 },
    ].map((at) => drawings.shows(at)),
    [true, true, false, false],
  );
});

test('a new drawing takes the place of the one before, and it goes by itself after its time', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { drawings, windows, open } = world();
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  drawings.show(drawing);
  t.mock.timers.tick(DRAWN_SECONDS * 1000 - 1);
  drawings.show(drawing);
  assert.deepEqual(
    windows.map(({ isGone }) => isGone),
    [true, false],
  );
  t.mock.timers.tick(DRAWN_SECONDS * 1000 - 1);
  assert.equal(open().length, 1);
  t.mock.timers.tick(1);
  assert.equal(open().length, 0);
});

test('one taken away while its page loads is not shown, and whoever drew it is told', async () => {
  let loaded;
  const { drawings, windows } = world({
    loads: () =>
      new Promise((resolve) => {
        loaded = resolve;
      }),
  });
  const showing = drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  drawings.clear();
  loaded();
  await assert.rejects(showing, /taken away/);
  assert.deepEqual(callsOf(windows[0], 'showInactive'), []);
});

test('it is there once each of its windows is', async () => {
  const loaded = [];
  const { drawings, windows } = world({
    loads: () =>
      new Promise((resolve) => {
        loaded.push(resolve);
      }),
  });
  let isThere = false;
  const showing = drawings.show({ by: 's', near: { x: -400, y: 0, width: 800, height: 200 }, marks: [pointer(1, 1)] }).then(() => {
    isThere = true;
  });
  loaded[0]();
  await settled();
  assert.deepEqual([isThere, callsOf(windows[0], 'showInactive').length], [false, 1]);
  loaded[1]();
  await showing;
  drawings.clear();
});

test('a page that does not load, or takes too long, is no drawing', async (t) => {
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  const broken = world({ loads: () => Promise.reject(new Error('no file')) });
  await assert.rejects(broken.drawings.show(drawing), /no file/);
  broken.drawings.clear();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = world({
    loads: () =>
      new Promise(() => {
        /* Never. */
      }),
  });
  const showing = slow.drawings.show(drawing);
  t.mock.timers.tick(10_000);
  await assert.rejects(showing, /too long/);
  slow.drawings.clear();
});

test('it is taken away for a picture of the screen, and put back in its place', async () => {
  const { drawings, windows } = world();
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  await settled();
  windows[0].calls.length = 0;
  assert.equal(
    await drawings.aside(() => {
      assert.deepEqual(windows[0].calls, [['hide']]);
      return Promise.resolve('picture');
    }),
    'picture',
  );
  assert.deepEqual(windows[0].calls, [['hide'], ['showInactive'], ['setBounds', DISPLAYS[0].bounds]]);
  // Also when the picture failed; and not one that went meanwhile.
  await assert.rejects(
    drawings.aside(() => Promise.reject(new Error('no'))),
    /no/,
  );
  assert.equal(callsOf(windows[0], 'showInactive').length, 2);
  await drawings.aside(() => {
    drawings.clear();
    return Promise.resolve();
  });
  assert.equal(callsOf(windows[0], 'showInactive').length, 2);
});

test('on a Mac and on Windows it is never in a picture of the screen, and over a full screen too', () => {
  const drawing = { by: 's', near: NEAR, marks: [pointer(1, 1)] };
  for (const [platform, type, isProtected] of [
    ['darwin', 'panel', true],
    ['win32', undefined, true],
    ['linux', undefined, false],
  ]) {
    const { drawings, windows } = world({ platform });
    drawings.show(drawing);
    assert.equal(windows[0].options.type, type);
    assert.equal(callsOf(windows[0], 'setContentProtection').length, isProtected ? 1 : 0, platform);
    assert.deepEqual(callsOf(windows[0], 'setVisibleOnAllWorkspaces'), [['setVisibleOnAllWorkspaces', true, { visibleOnFullScreen: true, skipTransformProcessType: true }]]);
    drawings.clear();
  }
});

test('whether anything is drawn is known, and told when it changes', () => {
  const { drawings, held } = world();
  assert.equal(drawings.isShown, false);
  drawings.show({ by: 's', near: NEAR, marks: [pointer(1, 1)] });
  assert.equal(drawings.isShown, true);
  assert.equal(held.at(-1), true);
  drawings.clear();
  assert.deepEqual([drawings.isShown, held.at(-1)], [false, false]);
});

// --- The keys ---

function keyboard({ isTaken = false } = {}) {
  const held = new Map();
  const state = { isTaken };
  const register = (keys, pressed) => {
    if (!state.isTaken) held.set(keys, pressed);
    return !state.isTaken;
  };
  return {
    held,
    state,
    shortcuts: {
      register,
      unregister: (keys) => {
        held.delete(keys);
      },
    },
  };
}

test('the keys are held only while there is something to stop, and are back within a second, or as soon as it is told', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { held, shortcuts } = keyboard();
  const state = { stopped: 0, isNeeded: false };
  const keys = new StopKeys({
    platform: 'linux',
    shortcuts,
    pressed: () => {
      state.stopped += 1;
    },
    isNeeded: () => state.isNeeded,
  });
  assert.equal(keys.name, 'Ctrl+Shift+Backspace');
  keys.follow();
  assert.equal(held.size, 0);
  state.isNeeded = true;
  keys.follow();
  keys.follow();
  assert.equal(keys.name, 'Ctrl+Shift+Backspace');
  t.mock.timers.tick(60 * 60 * 1000);
  held.get('Control+Shift+Backspace')();
  assert.equal(state.stopped, 1);
  state.isNeeded = false;
  t.mock.timers.tick(1000);
  assert.equal(held.size, 0);
  state.isNeeded = true;
  keys.follow();
  assert.equal(held.size, 1);
  state.isNeeded = false;
  keys.follow();
  assert.equal(held.size, 0);
});

test('keys that another program has are not promised to the user, and are taken once that one gives them back', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { shortcuts, held, state } = keyboard({ isTaken: true });
  const keys = new StopKeys({ platform: 'linux', shortcuts, pressed: () => {}, isNeeded: () => true });
  assert.equal(keys.name, null);
  keys.follow();
  assert.equal(keys.name, null);
  state.isTaken = false;
  t.mock.timers.tick(1000);
  assert.equal(held.size, 1);
});

test('on a Mac the keys have their own signs', () => {
  assert.equal(new StopKeys({ platform: 'darwin', shortcuts: keyboard().shortcuts, pressed: () => {}, isNeeded: () => false }).name, '⌃⇧⌫');
});
