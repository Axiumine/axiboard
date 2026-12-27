// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of the voice: where it opens, when it comes by itself and goes
// again, and that it takes no keyboard from whoever is typing somewhere else.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('../testing/paths');

const { VoiceWindow } = require(srcPaths.file('src/main/voice/window'));
const { createVoiceWindow } = require(srcPaths.file('src/main/app/voice-window-wiring'));

const AREA = { x: 0, y: 25, width: 1440, height: 875 };

/** The app around it: `say` changes the last thing said, `ask` the voice's open question. */
function appWith({ saved = {}, area = AREA, main = new EventEmitter() } = {}) {
  const made = [];
  const state = { turns: [], questions: [], dropped: 0, closed: 0, board: null };
  let sink = () => {};
  const createPageWindow = (kind, spec, options) => {
    const win = Object.assign(new EventEmitter(), {
      kind,
      spec,
      options,
      did: [],
      sent: [],
      focused: false,
      webContents: Object.assign(new EventEmitter(), {
        send: (...args) => {
          win.sent.push(args);
        },
        setWindowOpenHandler: (handler) => {
          win.opens = handler;
        },
      }),
      isFocused: () => win.focused,
      getBounds: () => win.bounds,
      setBounds: (bounds) => {
        win.bounds = bounds;
      },
      bounds: options.bounds,
      loadFile: async (file) => {
        win.file = file;
      },
      show: () => {
        win.did.push('show');
      },
      focus: () => {
        win.did.push('focus');
      },
      showInactive: () => {
        win.did.push('showInactive');
      },
      close: () => {
        win.emit('closed');
      },
      destroy: () => {
        win.emit('closed');
      },
    });
    made.push(win);
    return win;
  };
  const window = createVoiceWindow({
    windows: { createPageWindow, toolWindowSettings: () => saved },
    mainWindow: () => main,
    addSink: (each) => {
      sink = each;
    },
    screen: { getCursorScreenPoint: () => ({ x: 1, y: 1 }), getDisplayNearestPoint: () => ({ workArea: area }) },
    confirmations: () => ({ list: () => state.questions }),
    immediate: () => ({
      turns: () => state.turns,
      dropList: () => {
        state.dropped++;
      },
    }),
    board: {
      view: () => state.board,
      windowClosed: () => {
        state.closed++;
      },
    },
  });
  return {
    window,
    made,
    state,
    main,
    hear: (channel, ...args) => {
      sink(channel, args);
    },
    say: (id, turn, more = {}) => {
      state.turns = [{ id, state: turn, ...more }];
      sink('voice-turns-changed', [state.turns]);
    },
    ask: (...ids) => {
      state.questions = ids.map((id) => ({ id, sessionId: 'user:voice' }));
      sink('confirmations-changed', [state.questions]);
    },
    plan: (board) => {
      state.board = board;
      sink('voice-board-changed', [board]);
    },
  };
}
const clock = (t) => t.mock.timers.enable({ apis: ['setTimeout'] });

test('the user opens it: in the corner of their screen, with the keyboard; once more, it comes forward', () => {
  const app = appWith();
  app.window.open();
  const [win] = app.made;
  assert.deepEqual([win.kind, win.spec.onTop, win.spec.isPanel, win.options], ['voice', true, true, { inactive: false, bounds: { x: 1440 - 460 - 24, y: 49, width: 460, height: 560 } }]);
  assert.match(win.file, /voice\.html$/);
  assert.deepEqual(win.opens({ url: 'https://example.com' }), { action: 'deny' });
  assert.deepEqual(win.did, []);
  win.emit('ready-to-show');
  app.window.open();
  assert.deepEqual([win.did, app.made.length], [['focus', 'show', 'focus'], 1]);
});

test('it opens where it was left, when that is on the screen the user is on, and never larger than it', () => {
  const at = (options) => {
    const app = appWith(options);
    app.window.open();
    return app.made[0].options.bounds;
  };
  assert.deepEqual(at({ saved: { x: 100, y: 200, width: 500, height: 400 } }), { x: 100, y: 200, width: 500, height: 400 });
  assert.deepEqual(at({ saved: { x: 3000, y: 200, width: 500, height: 400 } }), { x: 1440 - 500 - 24, y: 49, width: 500, height: 400 });
  assert.deepEqual(at({ saved: { x: 100, y: null } }).x, 1440 - 460 - 24);
  assert.deepEqual(at({ area: { x: 0, y: 0, width: 320, height: 300 } }), { x: 0, y: 0, width: 320, height: 300 });
});

test('a question, a list or something not done brings it, without the keyboard; a command that was done does not', () => {
  for (const does of [(app) => app.ask('q1'), (app) => app.say(1, 'asks'), (app) => app.say(1, 'failed'), (app) => app.say(1, 'unknown')]) {
    const app = appWith();
    app.say(0, 'working');
    app.say(0, 'done');
    app.state.questions = [{ id: 'x', sessionId: 's1' }];
    app.hear('confirmations-changed', app.state.questions);
    assert.equal(app.made.length, 0);
    does(app);
    assert.deepEqual([app.made.length, app.made[0].options.inactive, app.made[0].did], [1, true, []]);
  }
});

test('one that came by itself goes a moment after there is nothing to answer', (t) => {
  clock(t);
  const app = appWith();
  app.ask('q1');
  t.mock.timers.tick(60_000);
  assert.equal(app.state.dropped, 0, 'the question is still there');
  app.say(1, 'working');
  app.ask();
  t.mock.timers.tick(60_000);
  assert.equal(app.state.dropped, 0, 'something is being done');
  app.say(1, 'done');
  t.mock.timers.tick(3999);
  assert.equal(app.state.dropped, 0);
  t.mock.timers.tick(1);
  assert.equal(app.state.dropped, 1, 'closed, and its list with it');
  app.say(2, 'failed');
  t.mock.timers.tick(9999);
  assert.deepEqual([app.made.length, app.state.dropped], [2, 1]);
  t.mock.timers.tick(1);
  assert.equal(app.state.dropped, 2);
  app.say(2, 'failed');
  assert.equal(app.made.length, 2, 'it does not come back for what was read');
});

test('what the local model is at brings it, and what it said stays for as long as it takes to read', (t) => {
  clock(t);
  const app = appWith();
  app.say(1, 'working');
  assert.equal(app.made.length, 0);
  app.say(1, 'working', { isThinking: true, outcome: 'Thinking…' });
  assert.deepEqual([app.made.length, app.made[0].options.inactive], [1, true]);
  t.mock.timers.tick(60_000);
  app.say(1, 'done', { isThinking: true, outcome: 'Read.' });
  t.mock.timers.tick(60_000);
  assert.equal(app.state.dropped, 0, 'it is still at work');
  app.say(1, 'done', { isThinking: false, outcome: 'x'.repeat(100) });
  t.mock.timers.tick(9999);
  assert.equal(app.state.dropped, 0);
  t.mock.timers.tick(1);
  assert.equal(app.state.dropped, 1);
  app.say(2, 'done', { isThinking: false, outcome: 'x'.repeat(5000) });
  t.mock.timers.tick(30_000);
  assert.deepEqual([app.made.length, app.state.dropped], [2, 2], 'and no longer than this');
});

test('it stays when the user opened it, went into it, or is typing in it', (t) => {
  clock(t);
  const opened = appWith();
  opened.window.open();
  opened.say(1, 'failed');
  const entered = appWith();
  entered.say(1, 'failed');
  entered.made[0].emit('focus');
  const typing = appWith();
  typing.say(1, 'failed');
  typing.made[0].focused = true;
  t.mock.timers.tick(60_000);
  assert.deepEqual(
    [opened, entered, typing].map(({ state }) => state.dropped),
    [0, 0, 0],
  );
  opened.say(2, 'failed');
  assert.deepEqual(opened.made[0].did, ['showInactive', 'showInactive'], 'above the others again');
});

test('one the user closed comes back for something else, and when what waits is to be looked at', () => {
  const app = appWith();
  app.ask('q1');
  app.made[0].close();
  app.hear('confirmations-changed', app.state.questions);
  assert.equal(app.made.length, 1);
  app.window.show();
  assert.equal(app.made.length, 2);
  app.made[1].close();
  app.ask('q2');
  assert.equal(app.made.length, 3);
});

test('its page hears what it shows, and nothing else', () => {
  const app = appWith();
  app.hear('voice-turns-changed', []);
  app.window.open();
  for (const channel of ['voice-turns-changed', 'session-changes-changed', 'shortcuts-changed', 'terminal-data']) app.hear(channel, 1);
  assert.deepEqual(app.made[0].sent, [
    ['voice-turns-changed', 1],
    ['session-changes-changed', 1],
    ['shortcuts-changed', 1],
  ]);
});

test('it closes with the main window, and is made again after its page fell', () => {
  const app = appWith();
  app.window.open();
  app.main.emit('closed');
  assert.equal(app.state.dropped, 1);
  app.window.open();
  assert.equal(app.main.listenerCount('closed'), 1);
  app.made[1].webContents.emit('render-process-gone');
  app.window.open();
  assert.deepEqual([app.made.length, app.state.dropped], [3, 2]);
  const alone = appWith({ main: null });
  alone.window.open();
  alone.made[0].close();
  assert.equal(alone.state.dropped, 1);
});

test('a plan that waits for the user brings it and keeps it, one that is over does not; closed, the board is cleared of what is over', (t) => {
  clock(t);
  const board = (state, more = {}) => ({ thinking: null, problem: null, plan: { id: 'p', revision: 1, state, steps: [] }, ...more });
  const app = appWith();
  app.plan(board('approved'));
  assert.equal(app.made.length, 0);
  app.plan(board('proposed'));
  assert.deepEqual([app.made.length, app.made[0].options.inactive], [1, true]);
  app.plan(board('proposed', { problem: 'No.' }));
  assert.deepEqual(app.made[0].sent, [['voice-board-changed', app.state.board]]);
  t.mock.timers.tick(60_000);
  assert.equal(app.state.closed, 0);
  app.made[0].close();
  assert.equal(app.state.closed, 1);
});

test('one that is not there has no keyboard, sends nothing and takes no room', () => {
  const window = new VoiceWindow({});
  window.send('voice-turns-changed', []);
  window.roomForPlan();
  window.close();
  assert.deepEqual([window.isOpen(), window.isFocused()], [false, false]);
});

test('with a plan it is taller, where there is room, but not when the user made it their own size', () => {
  const plan = { thinking: null, problem: null, plan: { id: 'p', revision: 1, state: 'proposed', steps: [] } };
  const heightWith = (options, board = plan) => {
    const app = appWith(options);
    app.window.open();
    app.plan(board);
    return app.made[0].bounds;
  };
  assert.deepEqual(heightWith(), { x: 1440 - 460 - 24, y: 49, width: 460, height: 780 });
  assert.deepEqual(heightWith({ area: { x: 0, y: 25, width: 1440, height: 700 } }), { x: 956, y: 25, width: 460, height: 700 });
  assert.equal(heightWith({ saved: { width: 460, height: 400 } }).height, 400);
  assert.equal(heightWith({}, { ...plan, plan: null }).height, 560);
  const next = appWith({ saved: { width: 460, height: 780 } });
  next.window.open();
  assert.equal(next.made[0].options.bounds.height, 560, 'the height of a plan is not kept for what comes after');
});
