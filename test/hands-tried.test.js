// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// On which systems a version for everyone has the mouse and the keyboard
// (src/main/hands/tried.ts): where somebody tried them for real. Once one
// more was tried, its name goes in the first test too: the others speak of a
// system where nobody will.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { isActingOn, notHere, whyNotTried } = require(srcPaths.file('src/main/hands/tried'));
const { register } = require(srcPaths.file('src/main/ipc/settings'));

const SYSTEMS = ['linux', 'darwin', 'win32'];
const NOBODY_TRIED = 'freebsd';
const on = (execPath) => SYSTEMS.filter((platform) => whyNotTried({ platform, execPath }) === '');

test('a version for everyone has them only where they were tried', () => {
  for (const execPath of ['/opt/Axiboard/axiboard', '/Applications/Axiboard.app/Contents/MacOS/Axiboard', 'Axiboard.exe']) assert.deepEqual(on(execPath), ['linux', 'darwin'], execPath);
});

test('what a person tries has them everywhere: a test package, and the source', () => {
  for (const execPath of ['/opt/Axiboard-Test/axiboard-test', '/Applications/Axiboard-Test.app/Contents/MacOS/Axiboard-Test', 'Axiboard-Test.exe', '/x/Electron.app/Contents/MacOS/Electron', 'electron.exe']) {
    assert.deepEqual(on(execPath), SYSTEMS, execPath);
  }
});

test('the switch counts as off where they are not there yet, and the settings say why', () => {
  const [everyone, tried] = [
    { platform: NOBODY_TRIED, execPath: 'axiboard' },
    { platform: NOBODY_TRIED, execPath: 'axiboard-test' },
  ];
  const saved = [{ axiboardUsesScreen: true }, { axiboardUsesScreen: 'yes' }, {}, null];
  assert.deepEqual(
    saved.map((settings) => isActingOn(settings, tried)),
    [true, false, false, false],
  );
  assert.deepEqual(
    saved.map((settings) => isActingOn(settings, everyone)),
    [false, false, false, false],
  );
  assert.deepEqual(notHere(tried), {});
  assert.deepEqual(notHere(everyone), { axiboardUsesScreen: 'For now this works only on a Mac and on Linux with X11, so it stays off on this computer.' });
});

const REAL = ['platform', 'execPath'].map((name) => [name, Object.getOwnPropertyDescriptor(process, name)]);
test.afterEach(() => {
  for (const [name, own] of REAL) Object.defineProperty(process, name, own);
});
/** For this test the app is this program, on this system. */
const runAs = (platform, execPath) => {
  for (const [at, value] of [platform, execPath].entries()) Object.defineProperty(process, REAL[at][0], { ...REAL[at][1], value });
};

test('it stays off whoever writes it, and the settings page is told why', () => {
  const handlers = {};
  const saved = {};
  register(
    {
      handle: (channel, handler) => {
        handlers[channel] = (...args) => handler({}, ...args);
      },
    },
    {
      disabledHarnessIds: () => new Set(),
      effectiveSettings: () => ({ theme: 'light' }),
      opencodeTools: { settingsChanged: () => {} },
      setSetting: (key, value) => {
        saved[key] = value;
      },
    },
  );
  runAs(NOBODY_TRIED, 'axiboard');
  assert.deepEqual(handlers['set-setting']('global', { theme: 'light', axiboardUsesScreen: true }), { ok: true });
  assert.deepEqual(saved.global, { theme: 'light', axiboardUsesScreen: false });
  handlers['set-setting']('other', { axiboardUsesScreen: true });
  assert.deepEqual(saved.other, { axiboardUsesScreen: true }, 'only the global settings have that switch');
  assert.deepEqual(handlers['get-effective-settings'](null), { theme: 'light', notHere: notHere({ platform: NOBODY_TRIED, execPath: 'axiboard' }) });
  assert.deepEqual(handlers['get-effective-settings']('/work'), { theme: 'light' }, 'a folder has no such switch');
  runAs('linux', 'axiboard');
  handlers['set-setting']('global', { axiboardUsesScreen: true });
  assert.deepEqual(saved.global, { axiboardUsesScreen: true });
  assert.deepEqual(handlers['get-effective-settings'](null).notHere, {});
});

test('of itself it looks at the computer it runs on', () => {
  assert.equal(whyNotTried(), whyNotTried({ platform: process.platform, execPath: process.execPath }));
  assert.deepEqual(notHere(), notHere(process));
  assert.equal(isActingOn({ axiboardUsesScreen: true }), whyNotTried() === '');
});
