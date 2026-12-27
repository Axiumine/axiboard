// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The little window that has the microphone and shows that it is open: where it stands, and when.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { ListeningWindow } = require(srcPaths.file('src/main/listening/window'));
const { fakeElectron } = require('../testing/listening-fakes');

const OFF = { mode: 'off', isHearing: false, isReady: false, isSpeaking: false, isWriting: false, isCalled: false, isForStop: false, isAlwaysOn: false, level: 0, problem: null };

function setUp(t, over = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const electron = fakeElectron();
  const gone = [];
  const page = new ListeningWindow({
    ...electron.deps,
    platform: 'darwin',
    isCloaked: () => false,
    onGone: () => {
      gone.push(true);
    },
    ...over,
  });
  return {
    page,
    electron,
    gone,
    windows: electron.windows,
    last: () => electron.windows.at(-1),
    wait: (ms) => {
      t.mock.timers.tick(ms);
    },
  };
}

test('there is no window until the microphone is wanted, and then it is told which one', () => {
  const { page, windows, last } = setUp({ mock: { timers: { enable() {} } } });
  assert.deepEqual([windows.length, page.bounds()], [0, null]);
  page.want(false, '');
  assert.equal(windows.length, 0);
  page.want(true, 'USB Microphone');
  assert.equal(windows.length, 1);
  assert.match(last().file, /listening\.html$/);
  assert.deepEqual(page.wanted, { isWanted: true, name: 'USB Microphone' });
  assert.deepEqual(last().sent, [['microphone-wanted', { isWanted: true, name: 'USB Microphone' }]]);
  page.want(false, 'USB Microphone');
  assert.deepEqual([windows.length, last().sent.length, page.wanted.isWanted], [1, 2, false]);
});

test('it takes no focus, stays above the others on every desktop, and its page is as closed as the others', () => {
  const { page, last } = setUp({ mock: { timers: { enable() {} } } });
  page.want(true, '');
  const { options, calls } = last();
  assert.deepEqual([options.focusable, options.show, options.skipTaskbar, options.frame, options.type, options.acceptFirstMouse], [false, false, true, false, 'panel', true]);
  assert.deepEqual([options.webPreferences.contextIsolation, options.webPreferences.nodeIntegration, options.webPreferences.backgroundThrottling], [true, false, false]);
  assert.ok(calls.some(([name, isOn, level]) => name === 'setAlwaysOnTop' && isOn && level === 'screen-saver'));
  assert.ok(calls.some(([name, isOn]) => name === 'setVisibleOnAllWorkspaces' && isOn));
  assert.equal(last().openWindow().action, 'deny');
  let isStopped = false;
  last().contents.emit('will-navigate', {
    preventDefault: () => {
      isStopped = true;
    },
  });
  assert.equal(isStopped, true);
});

test('on Windows it is a tool window, which every virtual desktop shows, and on Linux a plain one', () => {
  for (const [platform, type] of [
    ['win32', 'toolbar'],
    ['linux', undefined],
  ]) {
    const { page, last } = setUp({ mock: { timers: { enable() {} } } }, { platform });
    page.want(true, '');
    assert.equal(last().options.type, type, platform);
  }
});

test('it is out of sight when the app is hidden or its user is on another desktop, and only while it has to be seen', (t) => {
  const cloaked = { is: false, asked: [] };
  const { page, last } = setUp(t, {
    isCloaked: (handle) => {
      cloaked.asked.push(handle[0]);
      return cloaked.is;
    },
  });
  assert.equal(page.isUnseen(), false, 'there is none');
  page.prepare();
  assert.equal(page.isUnseen(), false, 'the microphone is closed');
  page.want(true, '');
  assert.equal(page.isUnseen(), true, 'open, and not shown yet');
  page.show({ ...OFF, mode: 'command' });
  assert.equal(page.isUnseen(), false);
  last().isAppHidden = true;
  assert.equal(page.isUnseen(), true);
  last().isAppHidden = false;
  cloaked.is = true;
  assert.equal(page.isUnseen(), true);
  assert.deepEqual([...new Set(cloaked.asked)], [7], 'its own window');
  page.want(false, '');
  page.show(OFF);
  assert.equal(page.isUnseen(), false);
});

test('an app that the user has hidden stays hidden, until they open the microphone again', (t) => {
  const { page, last } = setUp(t);
  page.want(true, '');
  page.show({ ...OFF, mode: 'dictation' });
  last().isAppHidden = true;
  page.want(false, '');
  page.show({ ...OFF, mode: 'always', isWriting: true });
  page.show({ ...OFF, mode: 'always' });
  assert.equal(last().isAppHidden, true, 'a sign that only changes does not bring the app back');
  page.want(true, '');
  page.show({ ...OFF, mode: 'command' });
  assert.deepEqual([last().isAppHidden, page.isUnseen()], [false, false]);
});

test('it is seen as long as the microphone is open, at the bottom of the screen the user is on', (t) => {
  const { page, electron, last } = setUp(t);
  electron.pointer({ x: 2000, y: 100 });
  page.want(true, '');
  page.show({ ...OFF, mode: 'command' });
  assert.equal(last().isShown, true);
  const { x, y, width, height } = page.bounds();
  assert.deepEqual([x + width / 2, y + height], [1440 + 960, 1000 - 24], 'in the middle of the second screen, above its edge');
  page.show({ ...OFF, isWriting: true, mode: 'command' });
  assert.equal(last().isShown, true);
  page.show(OFF);
  assert.deepEqual([last().isShown, page.bounds()], [false, null]);
});

test('while it only waits for the name it is small, and grows to say something', (t) => {
  const { page } = setUp(t);
  page.want(true, '');
  page.show({ ...OFF, mode: 'always' });
  const small = page.bounds();
  page.show({ ...OFF, mode: 'always', isCalled: true });
  assert.ok(page.bounds().width > small.width);
  page.show({ ...OFF, mode: 'always', isForStop: true });
  assert.ok(page.bounds().width > small.width);
  page.show({ ...OFF, mode: 'always', problem: 'No microphone' });
  assert.ok(page.bounds().width > small.width);
  page.show({ ...OFF, mode: 'always' });
  assert.deepEqual(page.bounds(), small);
});

test('it does not move while it is up, whatever the pointer does', (t) => {
  const { page, electron, last } = setUp(t);
  page.want(true, '');
  page.show({ ...OFF, mode: 'command' });
  const moves = last().calls.filter(([name]) => name === 'setBounds').length;
  electron.pointer({ x: 2000, y: 100 });
  page.show({ ...OFF, mode: 'command', level: 0.4 });
  assert.equal(last().calls.filter(([name]) => name === 'setBounds').length, moves);
});

test('what went wrong stays to be read for a moment after the microphone is closed', (t) => {
  const { page, last, wait } = setUp(t);
  page.want(true, '');
  page.show({ ...OFF, mode: 'command' });
  page.show({ ...OFF, problem: 'Axiboard heard nothing.' });
  page.show({ ...OFF, problem: 'Axiboard heard nothing.' });
  assert.equal(last().isShown, true);
  wait(4000);
  assert.equal(last().isShown, false);
  page.show({ ...OFF, problem: 'Axiboard heard nothing.' });
  assert.equal(last().isShown, false, 'said once');
  page.show({ ...OFF, mode: 'command' });
  page.show({ ...OFF, problem: 'It stopped' });
  page.show({ ...OFF, mode: 'command' });
  wait(4000);
  assert.equal(last().isShown, true, 'opened again meanwhile');
});

test('nothing is shown for a microphone that was never opened', (t) => {
  const { page, windows } = setUp(t);
  page.show({ ...OFF, problem: 'No engine is downloaded' });
  assert.equal(windows.length, 0);
});

test('a page that falls takes the microphone with it: it is told, and another one is made', (t) => {
  const { page, gone, windows, last } = setUp(t);
  page.want(true, '');
  last().contents.emit('render-process-gone', {}, { reason: 'crashed' });
  assert.deepEqual([gone.length, windows[0].isDestroyed()], [1, true]);
  page.want(true, '');
  assert.equal(windows.length, 2);
});

test('only its own page is its own', (t) => {
  const { page, last } = setUp(t);
  assert.equal(page.isPage({}), false);
  page.want(true, '');
  assert.equal(page.isPage(last().webContents), true);
  assert.equal(page.isPage({}), false);
});

test('it does not keep the app open alone where an app ends with its last window', (t) => {
  for (const [platform, isGone] of [
    ['linux', true],
    ['win32', true],
    ['darwin', false],
  ]) {
    const { page, electron, last } = setUp({ mock: { timers: { enable() {} } } }, { platform });
    const main = electron.openWindow();
    const second = electron.openWindow();
    page.want(true, '');
    const mine = last();
    second.destroy();
    assert.equal(mine.isDestroyed(), false);
    main.destroy();
    assert.equal(mine.isDestroyed(), isGone, platform);
  }
  assert.ok(t);
});

test('at the end it is gone, and stays so', (t) => {
  const { page, windows } = setUp(t);
  page.dispose();
  page.want(true, '');
  page.dispose();
  assert.equal(windows[0].isDestroyed(), true);
  page.show({ ...OFF, mode: 'command' });
  assert.equal(page.bounds(), null);
});
