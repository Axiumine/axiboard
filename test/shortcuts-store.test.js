// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shortcuts the user changed (src/main/shortcuts-store.ts): what is saved,
// what is refused, a combination that moves from one command to another, and
// what the windows hear.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createShortcuts } = require(paths.file('src/main/shortcuts-store.ts'));

function setup({ saved, mac = true } = {}) {
  const settings = new Map(saved ? [['shortcuts', saved]] : []);
  const sent = [];
  const handlers = new Map();
  const reads = [];
  const shortcuts = createShortcuts({
    getSetting: (key) => {
      reads.push(key);
      return settings.get(key) ?? null;
    },
    setSetting: (key, value) => settings.set(key, value),
    emit: (...args) => sent.push(args),
    mac,
  });
  shortcuts.register({ handle: (channel, run) => handlers.set(channel, run) });
  const call = (channel, ...args) => handlers.get(channel)({ sender: 'page' }, ...args);
  return { settings, sent, call, shortcuts, handlers, reads };
}
const N = { key: 'N', code: 'KeyN', metaKey: true, shiftKey: true };

test('with nothing saved the windows get no change', () => {
  const { call } = setup();
  assert.deepEqual(call('get-shortcuts'), {});
});

test('a command gets its keys: saved, and told to every window', () => {
  const { call, settings, sent } = setup();
  assert.deepEqual(call('set-shortcut', 'fork', 'Cmd+Digit1'), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), { fork: 'Cmd+Digit1' });
  assert.deepEqual(sent, [['shortcuts-changed', { fork: 'Cmd+Digit1' }]]);
  assert.deepEqual(call('get-shortcuts'), { fork: 'Cmd+Digit1' });
});

test('a command can have no keys, and go back to its first ones', () => {
  const { call, settings } = setup();
  assert.deepEqual(call('set-shortcut', 'new', null), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), { new: null });
  assert.deepEqual(call('set-shortcut', 'new', undefined), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), {});
});

test('only what differs from the first keys is saved', () => {
  const { call, settings } = setup();
  call('set-shortcut', 'new', null);
  call('set-shortcut', 'new', 'Cmd+KeyN');
  call('set-shortcut', 'fork', null);
  assert.deepEqual(settings.get('shortcuts'), {});
});

test('a combination another command has is refused, until it is taken from it', () => {
  const { call, settings, sent } = setup();
  assert.deepEqual(call('set-shortcut', 'fork', 'Cmd+KeyN'), { ok: false, usedBy: 'new' });
  assert.equal(settings.has('shortcuts'), false);
  assert.equal(sent.length, 0);
  assert.deepEqual(call('set-shortcut', 'fork', 'Cmd+KeyN', true), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), { new: null, fork: 'Cmd+KeyN' });
  // Back to the first keys, which another command has meanwhile.
  assert.deepEqual(call('set-shortcut', 'new', undefined), { ok: false, usedBy: 'fork' });
  assert.deepEqual(call('set-shortcut', 'new', undefined, true), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), {});
  // A command keeps its own keys.
  assert.deepEqual(call('set-shortcut', 'new', 'Cmd+KeyN'), { ok: true });
});

test('what the page should not send is refused and not saved', () => {
  const { call, settings } = setup();
  assert.match(call('set-shortcut', 'fork', 'Cmd+KeyC').error, /already/);
  assert.match(call('set-shortcut', 'fork', 'nonsense').error, /combination/);
  assert.match(call('set-shortcut', 'gone', 'Cmd+Digit1').error, /command/);
  assert.equal(settings.has('shortcuts'), false);
});

test('all the commands go back to their first keys at once', () => {
  const { call, settings, sent } = setup({ saved: { new: null, fork: 'Cmd+Digit1' } });
  assert.deepEqual(call('reset-shortcuts'), { ok: true });
  assert.deepEqual(settings.get('shortcuts'), {});
  assert.deepEqual(sent, [['shortcuts-changed', {}]]);
});

test('the main process recognizes a command by its keys now', () => {
  const { shortcuts, call } = setup();
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), true);
  assert.equal(shortcuts.isFor('new-untitled-file', { ...N, shiftKey: false }, 'page'), false);
  assert.equal(shortcuts.isFor('new-untitled-file', { key: 'Shift', code: 'ShiftLeft', shiftKey: true }, 'page'), false);
  call('set-shortcut', 'new-untitled-file', null);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), false);
  const linux = setup({ mac: false }).shortcuts;
  assert.equal(linux.isFor('new-untitled-file', { key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true }, 'page'), true);
});

test("while a page records a shortcut its presses are its own, the other windows' are not", () => {
  const { shortcuts, call } = setup();
  call('pause-shortcuts', true);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), false);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'another'), true);
  call('pause-shortcuts', false);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), true);
});

test('a press reads no setting: the keys are kept in memory, and follow what is saved', () => {
  const { shortcuts, call, reads } = setup({ saved: { 'new-untitled-file': 'Cmd+Digit1' } });
  for (let i = 0; i < 5; i++) shortcuts.isFor('new-untitled-file', { key: 'a', code: 'KeyA' }, 'page');
  assert.equal(shortcuts.isFor('new-untitled-file', { key: '1', code: 'Digit1', metaKey: true }, 'page'), true);
  assert.deepEqual(reads, ['shortcuts']);
  call('reset-shortcuts');
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), true);
});

test("a page that starts does not end another one's recording", () => {
  const { shortcuts, call, handlers } = setup();
  call('pause-shortcuts', true);
  handlers.get('pause-shortcuts')({ sender: 'another' }, false);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), false);
  call('pause-shortcuts', false);
  assert.equal(shortcuts.isFor('new-untitled-file', N, 'page'), true);
});
