// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that open the microphone from any app: how the system is told them, and what it answers.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { acceleratorOf, VoiceShortcut } = require(srcPaths.file('src/main/listening/global-shortcut'));

/** Electron's globalShortcut, with the combinations other apps have. */
function setUp({ taken = [], isWayland = false, platform = 'linux' } = {}) {
  const held = new Map();
  let presses = 0;
  const system = {
    register: (keys, pressed) => {
      if (taken.includes(keys)) return false;
      held.set(keys, pressed);
      return true;
    },
    unregister: (keys) => {
      held.delete(keys);
    },
  };
  const shortcut = new VoiceShortcut({
    system,
    isWayland,
    platform,
    onPress: () => {
      presses += 1;
    },
  });
  return {
    shortcut,
    taken,
    held: () => [...held.keys()],
    press: () => {
      for (const pressed of held.values()) pressed();
    },
    presses: () => presses,
  };
}

test('a combination is written as the system takes it', () => {
  for (const [keys, wanted] of [
    ['Ctrl+Alt+KeyV', 'Control+Alt+V'],
    ['Cmd+Shift+Digit1', 'Super+Shift+1'],
    ['F6', 'F6'],
    ['Cmd+Minus', 'Super+-'],
    ['Ctrl+Backquote', 'Control+`'],
    ['Ctrl+Numpad3', 'Control+num3'],
    ['Ctrl+IntlRo', null],
    ['Ctrl+Space', null],
    ['nonsense+', null],
    ['', null],
  ])
    assert.equal(acceleratorOf(keys), wanted, keys);
});

test('the keys open the microphone while they are on, and are given back when they change or go off', () => {
  const { shortcut, held, press, presses } = setUp();
  assert.deepEqual(shortcut.state, { keys: '', isOn: false, problem: null });
  shortcut.set('Ctrl+Alt+KeyV');
  assert.deepEqual(shortcut.state, { keys: 'Ctrl+Alt+KeyV', isOn: true, problem: null });
  press();
  assert.equal(presses(), 1);
  shortcut.set('Ctrl+Alt+KeyV');
  shortcut.set('F6');
  assert.deepEqual(held(), ['F6']);
  shortcut.set('');
  assert.deepEqual(held(), []);
  assert.deepEqual(shortcut.state, { keys: '', isOn: false, problem: null });
});

test('keys that another app has are told, and tried again when asked', () => {
  const { shortcut, taken, held } = setUp({ taken: ['Control+Alt+V'] });
  shortcut.set('Ctrl+Alt+KeyV');
  assert.deepEqual({ ...shortcut.state, problem: null }, { keys: 'Ctrl+Alt+KeyV', isOn: false, problem: null });
  assert.match(shortcut.state.problem, /another app/);
  taken.length = 0;
  shortcut.set('Ctrl+Alt+KeyV');
  assert.deepEqual([held(), shortcut.state.isOn, shortcut.state.problem], [['Control+Alt+V'], true, null]);
});

test('keys no system takes are told too, without asking it', () => {
  const { shortcut, held } = setUp();
  shortcut.set('Ctrl+Space');
  assert.match(shortcut.state.problem, /cannot be used/);
  assert.deepEqual(held(), []);
});

test('on Windows, keys that write a character on many keyboards work, and are told', () => {
  const { shortcut } = setUp({ platform: 'win32' });
  for (const [keys, isAltGr] of [
    ['Ctrl+Alt+KeyV', true],
    ['Ctrl+Alt+Shift+Digit2', true],
    ['Cmd+Alt+KeyV', false],
    ['Cmd+Ctrl+Alt+KeyV', false],
    ['Ctrl+Shift+KeyV', false],
    ['Ctrl+Alt+F6', false],
  ]) {
    shortcut.set(keys);
    assert.deepEqual([shortcut.state.isOn, /AltGr/.test(shortcut.state.problem ?? '')], [true, isAltGr], keys);
  }
  for (const platform of ['darwin', 'linux']) {
    const elsewhere = setUp({ platform }).shortcut;
    elsewhere.set('Ctrl+Alt+KeyV');
    assert.equal(elsewhere.state.problem, null, platform);
  }
});

test('on Wayland the system decides, and never says no: the page is told to look there', () => {
  const { shortcut } = setUp({ isWayland: true });
  shortcut.set('Ctrl+Alt+KeyV');
  assert.equal(shortcut.state.isOn, true);
  assert.match(shortcut.state.problem, /Wayland/);
});
