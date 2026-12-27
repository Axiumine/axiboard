// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert of the Commands window in a session the main window shows as a chat (src/main/app/chat-insert-relay.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { registerChatInsert } = require(paths.file('src/main/app/chat-insert-relay'));

function setup({ window = true } = {}) {
  const handlers = new Map();
  const sent = [];
  const forward = [];
  const mainWindow = window ? { destroyed: false, isDestroyed: () => mainWindow.destroyed, webContents: { send: (...event) => sent.push(event) } } : null;
  const ask = registerChatInsert({ handle: (channel, fn) => handlers.set(channel, fn) }, () => ({ bringForward: (win) => forward.push(win), mainWindow }));
  return {
    mainWindow,
    sent,
    forward,
    ask,
    insert: (...args) => handlers.get('insert-in-chat')(null, ...args),
    done: (...args) => handlers.get('chat-insert-done')(null, ...args),
  };
}

test('the main window is asked to take the text, and comes forward when it did', async () => {
  const h = setup();
  const answer = h.insert('s1', '/compact ', 'command');
  assert.deepEqual(h.sent, [['chat-insert-request', { id: 1, sessionId: 's1', text: '/compact ', kind: 'command' }]]);
  h.done(1, true);
  assert.equal(await answer, true);
  assert.deepEqual(h.forward, [h.mainWindow]);
});

test('a session that is not in Chat mode is a no, and nothing comes forward', async () => {
  const h = setup();
  const answer = h.insert('s1', 'Install it', 'text');
  assert.equal(h.sent[0][1].kind, 'text');
  h.done('1', true); // not an id: ignored
  h.done(9, true); // not asked: ignored
  h.done(1, false);
  assert.equal(await answer, false);
  assert.deepEqual(h.forward, []);
});

test('no answer in time is a no', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = setup();
  const answer = h.insert('s1', '/model ');
  assert.equal(h.sent[0][1].kind, 'command');
  t.mock.timers.tick(2000);
  assert.equal(await answer, false);
  h.done(1, true); // late: ignored
  assert.deepEqual(h.forward, []);
});

test('without a main window, or a session and a text, there is nothing to ask', async () => {
  assert.equal(await setup({ window: false }).insert('s1', 'x', 'command'), false);
  const h = setup();
  assert.equal(await h.insert(7, 'x', 'command'), false);
  assert.equal(await h.insert('s1', null, 'command'), false);
  h.mainWindow.destroyed = true;
  assert.equal(await h.insert('s1', 'x', 'command'), false);
  assert.deepEqual(h.sent, []);
});

test('what was dictated is asked from here, and leaves the windows where they are', async () => {
  const h = setup();
  const answer = h.ask('s1', 'Correggi il test', 'said');
  assert.deepEqual(h.sent, [['chat-insert-request', { id: 1, sessionId: 's1', text: 'Correggi il test', kind: 'said' }]]);
  h.done(1, true);
  assert.equal(await answer, true);
  assert.deepEqual(h.forward, []);
  h.insert('s1', 'Install it', 'said');
  assert.equal(h.sent[1][1].kind, 'command', 'a page does not dictate');
});
