// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of terminal-page.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { page, create, S1 } = require('./helpers/terminal-page-world');

test('the globals on another platform', () => {
  const p = page({ platform: 'linux' });
  assert.equal(p.run('isMac'), false);
  assert.equal(p.run('terminalContrast()'), 1);
});

test("the app's shortcuts stay out of the terminal", () => {
  const p = page();
  const t = create(p, S1).terminal;
  p.take();
  const sent = (code, over = {}) => t.key({ key: code.slice(-1), code, metaKey: true, shiftKey: true, ...over }).result;
  assert.deepEqual([sent('KeyK'), sent('KeyP'), sent('KeyJ'), sent('KeyN'), sent('KeyN', { shiftKey: false })], [false, false, false, false, false]);
  assert.deepEqual([sent('KeyQ'), sent('KeyK', { metaKey: false, shiftKey: false })], [true, true]);
  assert.deepEqual(p.take(), []);
});

test('intentional exits', () => {
  const p = page();
  const cases = [{ exitCode: 0 }, { exitCode: 0, signal: 15 }, { exitCode: 1 }, { exitCode: 1, userStopped: true }];
  assert.deepEqual(
    cases.map((c) => p.window.wasIntentionalExit(c)),
    [true, false, false, true],
  );
});
