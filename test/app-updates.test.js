// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's own updates (src/main/app-updates.ts): which copies look for one, what each step says to the windows, and
// that nothing is downloaded or installed before the user asks.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { AppUpdates, findUpdater, hasCertificate, saysItCannot, updateProblem } = require(srcPaths.file('app-updates'));

const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** electron-updater's updater, as far as the app uses it; `fails` is what its next call rejects with. */
function fakeUpdater() {
  const updater = Object.assign(new EventEmitter(), {
    calls: [],
    fails: null,
    isUpdaterActive: () => true,
    quitAndInstall: (...args) => {
      updater.calls.push(['install', ...args]);
    },
  });
  for (const name of ['checkForUpdates', 'downloadUpdate']) {
    updater[name] = () => {
      updater.calls.push([name]);
      return updater.fails ? Promise.reject(updater.fails) : Promise.resolve(null);
    };
  }
  return updater;
}

/** The updates of a copy of the app, with what the windows were told, the pages opened and the questions asked. */
function setup({ updater = fakeUpdater(), replaceable = true, inside = 0, answer = 0, settles = true } = {}) {
  const seen = { states: [], pages: [], questions: [], log: [] };
  const updates = new AppUpdates({
    updater,
    log: { info: (...args) => seen.log.push(['info', ...args]), error: (...args) => seen.log.push(['error', ...args]) },
    emit: (state) => seen.states.push(state),
    replaceable: async () => replaceable,
    openPage: (url) => seen.pages.push(url),
    runningInside: () => inside,
    ask: async (options) => {
      seen.questions.push(options);
      return { response: answer };
    },
    settle: async (install) => {
      if (settles) install();
    },
  });
  return { updates, updater, seen, phases: () => seen.states.map((state) => state.phase) };
}

test('nothing is downloaded or installed by itself', () => {
  const { updater } = setup();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
});

test('each step is told to the windows, with the version and how much is downloaded', () => {
  const { updates, updater, seen } = setup();
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'idle' });
  updater.emit('checking-for-update');
  updater.emit('update-not-available', { version: '1.0.0' });
  updater.emit('checking-for-update');
  updater.emit('update-available', { version: '2.0.0', releaseNotes: '<p>long</p>', files: [] });
  updater.emit('download-progress', { percent: 41.6, bytesPerSecond: 9 });
  updater.emit('update-downloaded', { version: '2.0.0' });
  assert.deepEqual(seen.states, [
    { mode: 'auto', phase: 'checking' },
    { mode: 'auto', phase: 'current' },
    { mode: 'auto', phase: 'checking' },
    { mode: 'auto', phase: 'available', version: '2.0.0' },
    { mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 41.6 },
    { mode: 'auto', phase: 'ready', version: '2.0.0' },
  ]);
  assert.deepEqual(updates.state, seen.states.at(-1), 'a window that opens later reads the last one');
});

test("a step that fails says why, in words, and the log has the updater's own", async () => {
  const { updates, updater, seen } = setup();
  updater.emit('update-available', { version: '2.0.0' });
  updater.fails = new Error('net::ERR_INTERNET_DISCONNECTED');
  await updates.download();
  updater.emit('error', updater.fails);
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'failed', version: '2.0.0', problem: 'GitHub did not answer.' });
  assert.deepEqual(
    seen.log.filter(([level]) => level === 'error'),
    [['error', '[updater]', 'net::ERR_INTERNET_DISCONNECTED']],
  );
  updater.emit('error', null);
  assert.equal(updates.state.problem, 'Unknown error');
});

test("the updater's errors in words", () => {
  for (const text of ['net::ERR_NAME_NOT_RESOLVED', 'getaddrinfo ENOTFOUND github.com', 'connect ETIMEDOUT', 'read ECONNRESET']) {
    assert.equal(updateProblem(text), 'GitHub did not answer.', text);
  }
  assert.equal(updateProblem('Cannot update while running on a read-only volume.'), 'Move Axiboard to the Applications folder, open it from there and try again.');
  assert.equal(updateProblem('Code signature at URL file:///x did not pass validation'), 'The download is not signed as this app is: it was not installed.');
  assert.equal(updateProblem('sha512 checksum mismatch, expected a, got b'), 'The download is damaged: it was not installed.');
  assert.equal(updateProblem('HttpError: 404\nHeaders: {"a": 1}'), 'HttpError: 404');
  assert.equal(updateProblem('x'.repeat(500)).length, 200);
});

test('it checks, downloads and restarts when asked', async () => {
  const { updates, updater, seen } = setup();
  await updates.check();
  await updates.download();
  updater.emit('update-available', { version: '2.0.0' });
  await updates.download();
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 0 }, 'said before the first byte');
  await updates.download();
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.install();
  assert.deepEqual(updater.calls, [['checkForUpdates'], ['downloadUpdate'], ['install', true, true]], 'downloaded once, installed without a wizard, then opened again');
  assert.equal(updates.state.phase, 'installing');
  assert.deepEqual(seen.questions, []);
  assert.deepEqual(seen.pages, []);
});

test('while an update is downloaded, ready or being installed it does not look for another', async () => {
  const { updates, updater } = setup();
  for (const [event, data] of [
    ['download-progress', { percent: 1 }],
    ['update-downloaded', { version: '2.0.0' }],
  ]) {
    updater.emit(event, data);
    await updates.check();
  }
  await updates.install();
  await updates.check();
  assert.deepEqual(
    updater.calls.map(([name]) => name),
    ['install'],
  );
});

test('only a downloaded update is installed, and only once', async () => {
  const { updates, updater } = setup();
  await updates.install();
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.install();
  await updates.install();
  assert.deepEqual(
    updater.calls.map(([name]) => name),
    ['install'],
  );
});

test('sessions that run inside the app stop with it: it asks first', async () => {
  const stay = setup({ inside: 2, answer: 1 });
  stay.updater.emit('update-downloaded', { version: '2.0.0' });
  await stay.updates.install();
  assert.deepEqual(stay.updater.calls, []);
  assert.equal(stay.updates.state.phase, 'ready');
  assert.equal(stay.seen.questions[0].message, 'Restart and stop 2 running sessions?');
  assert.deepEqual(stay.seen.questions[0].buttons, ['Restart', 'Cancel']);
  const go = setup({ inside: 1, answer: 0 });
  go.updater.emit('update-downloaded', { version: '2.0.0' });
  await go.updates.install();
  assert.equal(go.seen.questions[0].message, 'Restart and stop 1 running session?');
  assert.deepEqual(
    go.updater.calls.map(([name]) => name),
    ['install'],
  );
});

test('a quit that the app does not make (unsaved text keeps it open) puts the update back to ready, and it can be installed again', async () => {
  const { updates, updater, phases } = setup();
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.install();
  assert.equal(updates.state.phase, 'installing');
  updates.installStopped();
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'ready', version: '2.0.0' });
  await updates.install();
  assert.deepEqual(
    updater.calls.map(([name]) => name),
    ['install', 'install'],
  );
  assert.deepEqual(phases().slice(-3), ['installing', 'ready', 'installing']);
});

test('a stopped quit changes nothing when no install is going on', () => {
  const { updates, updater, seen } = setup();
  updater.emit('update-downloaded', { version: '2.0.0' });
  const before = seen.states.length;
  updates.installStopped();
  assert.equal(seen.states.length, before);
  assert.equal(updates.state.phase, 'ready');
});

test('a restart that throws says why and is not left as installing', async () => {
  const { updates, updater, seen } = setup();
  updater.quitAndInstall = () => {
    throw new Error('Cannot find the installer\nsecond line');
  };
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.install();
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'failed', version: '2.0.0', problem: 'Cannot find the installer' });
  assert.deepEqual(
    seen.log.filter(([level]) => level === 'error'),
    [['error', '[updater]', 'Cannot find the installer\nsecond line']],
  );
  await updates.check();
  assert.equal(updater.calls.at(-1)[0], 'checkForUpdates', 'it looks for a version again');
  const odd = setup();
  odd.updater.quitAndInstall = () => {
    throw 'no installer';
  };
  odd.updater.emit('update-downloaded', { version: '2.0.0' });
  await odd.updates.install();
  assert.equal(odd.updates.state.problem, 'no installer');
});

test('an unsaved file that stays open keeps the app open', async () => {
  const { updates, updater } = setup({ settles: false });
  updater.emit('update-downloaded', { version: '2.0.0' });
  await updates.install();
  assert.deepEqual(updater.calls, []);
  assert.equal(updates.state.phase, 'ready');
});

test('started, it checks after five seconds and every four hours', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { updates, updater } = setup();
  await updates.start();
  assert.deepEqual(updater.calls, []);
  t.mock.timers.tick(5000);
  assert.equal(updater.calls.length, 1);
  t.mock.timers.tick(4 * 60 * 60 * 1000);
  assert.equal(updater.calls.length, 2);
  updater.fails = new Error('offline');
  t.mock.timers.tick(4 * 60 * 60 * 1000);
  await settled();
  assert.equal(updater.calls.length, 3);
});

test('a copy macOS would not replace says there is a version, and opens its page', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { updates, updater, seen } = setup({ replaceable: false });
  await updates.start();
  assert.deepEqual(seen.states, [{ mode: 'manual', phase: 'idle' }]);
  updater.emit('update-available', { version: '2.0.0' });
  assert.deepEqual(updates.state, { mode: 'manual', phase: 'available', version: '2.0.0' });
  await updates.download();
  assert.deepEqual(seen.pages, ['https://github.com/Axiumine/axiboard/releases/tag/v2.0.0']);
  assert.deepEqual(updater.calls, []);
  await updates.install();
  assert.deepEqual(updater.calls, []);
});

test("what Axiboard Server's stand-in says beside a version goes to the windows, and whether it can replace its copy", () => {
  const { updates, updater } = setup();
  updater.emit('update-available', { version: '2.0.0', details: 'run this' });
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'available', version: '2.0.0', details: 'run this' });
  updater.emit('update-downloaded', { version: '2.0.0', details: 'checked' });
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'ready', version: '2.0.0', details: 'checked' });
  updater.emit('update-available', { version: '2.0.0', details: 7 });
  assert.equal(updates.state.details, undefined);
  assert.equal(saysItCannot({ replaceable: false }), true);
  assert.equal(saysItCannot({ replaceable: true }), false);
  assert.equal(saysItCannot(updater), false);
  assert.equal(saysItCannot(null), false);
});

test("the step Axiboard Server's stand-in is at is told with the phase, and gone with it", async () => {
  const updater = fakeUpdater();
  updater.onStep = (listener) => updater.on('step', listener);
  const { updates, seen } = setup({ updater });
  updater.emit('update-available', { version: '2.0.0' });
  updater.emit('download-progress', { percent: 100 });
  updater.emit('step', 'checking');
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 100, step: 'checking' });
  updater.emit('update-downloaded', { version: '2.0.0' });
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'ready', version: '2.0.0' });
  await updates.install();
  updater.emit('step', 'asking');
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'installing', version: '2.0.0', step: 'asking' });
  updater.emit('step', undefined);
  assert.deepEqual(updates.state, { mode: 'auto', phase: 'installing', version: '2.0.0' });
  assert.deepEqual(seen.states.at(-1), updates.state);
});

test('a copy without an updater does nothing but open the page of the releases', async () => {
  const { updates, seen } = setup({ updater: null });
  await updates.start();
  await updates.check();
  await updates.install();
  assert.deepEqual(updates.state, { mode: 'off', phase: 'idle' });
  assert.deepEqual(seen.states, []);
  await updates.download();
  assert.deepEqual(seen.pages, ['https://github.com/Axiumine/axiboard/releases/latest']);
});

/** A packaged copy of the app with an update feed, changed by `copy`; its updater, or null. */
function copyOf(t, copy = {}) {
  const resourcesPath = fs.mkdtempSync(path.join(os.tmpdir(), 'app-updates-'));
  t.after(() => fs.rmSync(resourcesPath, { recursive: true, force: true }));
  if (copy.feed !== false) fs.writeFileSync(path.join(resourcesPath, 'app-update.yml'), 'provider: github');
  const updater = Object.assign(fakeUpdater(), copy.updater);
  return { updater, found: findUpdater({ packaged: true, env: {}, execPath: '/opt/Axiboard/axiboard', resourcesPath, ...copy.app }, () => updater) };
}

test('which copies look for updates', (t) => {
  const release = copyOf(t);
  assert.equal(release.found, release.updater);
  assert.equal(release.updater.forceDevUpdateConfig, undefined);
  assert.equal(copyOf(t, { feed: false }).found, null, 'built without a feed');
  assert.equal(copyOf(t, { app: { packaged: false } }).found, null, 'run from its source');
  assert.equal(copyOf(t, { app: { execPath: '/opt/Axiboard-Test/axiboard-test' } }).found, null, 'a test package');
  assert.equal(copyOf(t, { app: { env: { AXIBOARD_UPDATES: 'off' } } }).found, null, 'switched off');
  assert.equal(copyOf(t, { updater: { isUpdaterActive: () => false } }).found, null, 'a Linux folder that is no package');
});

test('FORCE_UPDATER tries the updates of a copy that has none', (t) => {
  const source = copyOf(t, { feed: false, app: { packaged: false, env: { FORCE_UPDATER: '1' } } });
  assert.equal(source.found, source.updater);
  assert.equal(source.updater.forceDevUpdateConfig, true);
  const testPackage = copyOf(t, { app: { execPath: '/opt/Axiboard-Test/axiboard-test', env: { FORCE_UPDATER: '1' } } });
  assert.equal(testPackage.found, testPackage.updater);
  assert.equal(testPackage.updater.forceDevUpdateConfig, undefined);
});

test('a copy that updates loads electron-updater, and only then', (t) => {
  const file = require.resolve('electron-updater');
  const saved = require.cache[file];
  t.after(() => {
    if (saved) require.cache[file] = saved;
    else delete require.cache[file];
  });
  const updater = fakeUpdater();
  let loads = 0;
  require.cache[file] = {
    id: file,
    filename: file,
    loaded: true,
    exports: {
      get autoUpdater() {
        loads += 1;
        return updater;
      },
    },
  };
  const source = { packaged: false, env: {}, execPath: '/opt/Axiboard/axiboard', resourcesPath: os.tmpdir() };
  assert.equal(findUpdater(source), null);
  assert.equal(loads, 0);
  assert.equal(findUpdater({ ...source, env: { FORCE_UPDATER: '1' } }), updater);
  assert.equal(loads, 1);
});

test('a Mac app signed ad hoc, or whose signature cannot be read, has no certificate', async () => {
  const asked = [];
  const says = (err, stderr) => (file, args, _options, done) => {
    asked.push([file, ...args]);
    done(err, '', stderr);
  };
  const exec = '/Applications/Axiboard.app/Contents/MacOS/Axiboard';
  assert.equal(await hasCertificate(exec, says(null, 'Identifier=x\nSignature size=1780\nAuthority=Axiboard\n')), true);
  assert.equal(await hasCertificate(exec, says(null, 'Identifier=x\nSignature=adhoc\nTeamIdentifier=not set\n')), false);
  assert.equal(await hasCertificate(exec, says(new Error('not signed'), '')), false);
  assert.deepEqual(asked[0], ['/usr/bin/codesign', '-dv', path.resolve('/Applications/Axiboard.app')]);
});
