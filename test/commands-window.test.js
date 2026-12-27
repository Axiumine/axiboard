// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette in a window of its own (src/main/app/commands-window.ts):
// one window for each session, what its page is told of the session, and the
// events it hears: the session's state, newer docs, the installers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createCommandsWindow } = require(paths.file('src/main/app/commands-window'));

function setup() {
  const made = [];
  const forward = [];
  let open = null;
  let sink = null;
  const { commandsWindows } = createCommandsWindow(
    {
      handle: (channel, fn) => {
        if (channel === 'open-commands-window') open = (info) => fn(null, info);
      },
    },
    (fn) => {
      sink = fn;
    },
    () => ({
      bringForward: (win) => forward.push(win),
      appPaths: { page: (name) => `/app/${name}` },
      createPageWindow: (kind, spec, { offset }) => {
        const win = {
          kind,
          title: spec.title,
          offset,
          sent: [],
          gone: false,
          isDestroyed: () => win.gone,
          webContents: { send: (...event) => win.sent.push(event) },
          loadFile: (file, { query }) => Object.assign(win, { file, query }),
          on: (event, fn) => {
            win[event] = fn;
          },
        };
        made.push(win);
        return win;
      },
    }),
  );
  return { made, forward, commandsWindows, open: (info) => open(info), emit: (channel, ...args) => sink(channel, args) };
}

test('the page is told of its session, the folder as it is', () => {
  const { made, open } = setup();
  assert.equal(open({ sessionId: ' s1 ', title: ' Fix \n the cart ', runtime: 'codex', type: null, cli: 5, folder: '/work/my  shop' }), true);
  assert.equal(made[0].title, 'Commands · Fix the cart');
  assert.equal(made[0].file, '/app/commands.html');
  assert.deepEqual(made[0].query, { session: 's1', title: 'Fix the cart', runtime: 'codex', folder: '/work/my  shop' });
  open({ sessionId: 's2' });
  assert.equal(made[1].title, 'Commands');
  assert.deepEqual(made[1].query, { session: 's2', title: '' });
  assert.deepEqual(
    made.map((win) => win.offset),
    [0, 24],
  );
});

test('without a session there is no window', () => {
  const { made, open } = setup();
  for (const info of [null, {}, { sessionId: ' ' }, { sessionId: 4 }]) assert.equal(open(info), false);
  assert.equal(made.length, 0);
});

test('a session has one window, until it closes', () => {
  const { made, forward, commandsWindows, open } = setup();
  open({ sessionId: 's1' });
  open({ sessionId: 's1' });
  assert.deepEqual(forward, [made[0]]);
  made[0].gone = true;
  open({ sessionId: 's1' });
  made[0].closed();
  assert.equal(commandsWindows.get('s1'), made[1], 'the one that closed is not the one there is');
  made[1].closed();
  assert.equal(commandsWindows.size, 0);
});

test("it hears the session's state, newer docs and the installers, and nothing else", () => {
  const { made, open, emit } = setup();
  open({ sessionId: 's1' });
  open({ sessionId: 's2' });
  made[1].gone = true;
  for (const channel of ['cli-busy-state', 'terminal-notification', 'command-catalog-updated', 'installers-changed', 'terminal-data']) emit(channel, 's1', 1);
  assert.deepEqual(
    made[0].sent.map(([channel]) => channel),
    ['cli-busy-state', 'terminal-notification', 'command-catalog-updated', 'installers-changed'],
  );
  assert.deepEqual(made[0].sent[0], ['cli-busy-state', 's1', 1]);
  assert.deepEqual(made[1].sent, []);
});
