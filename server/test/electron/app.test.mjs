// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in's app: its paths and the order of a quit.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { app as shared, ServerApp } from '../../src/electron/app.ts';

const fresh = () => {
  const app = new ServerApp();
  const steps = [];
  app.leave = (code) => steps.push(['leave', code]);
  for (const name of ['before-quit', 'will-quit', 'quit']) app.on(name, () => steps.push([name]));
  return { app, steps };
};
const pause = () => new Promise((resolve) => setTimeout(resolve, 400));

test('what the build knows of the program', () => {
  const { app } = fresh();
  app.describe({ version: '1.2.3', root: '/built' });
  assert.deepEqual([app.getName(), app.getVersion(), app.getAppPath(), app.isPackaged], ['axiboard', '1.2.3', '/built', true]);
  assert.ok(shared instanceof ServerApp);
});

test('the paths, those that were set first', () => {
  const { app } = fresh();
  const home = os.homedir();
  assert.equal(app.getPath('userData'), path.join(home, '.axiboard', 'server'));
  app.setPath('userData', '/data/server');
  assert.equal(app.getPath('userData'), '/data/server');
  assert.equal(app.getPath('logs'), path.join('/data/server', 'logs'));
  assert.equal(app.getPath('home'), home);
  assert.equal(app.getPath('temp'), os.tmpdir());
  assert.equal(app.getPath('downloads'), path.join(home, 'Downloads'));
  const config = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = '/config';
  assert.equal(app.getPath('appData'), '/config');
  delete process.env.XDG_CONFIG_HOME;
  assert.equal(app.getPath('appData'), path.join(home, '.config'));
  if (config !== undefined) process.env.XDG_CONFIG_HOME = config;
});

test('the language of the user is the one of the locale, as Electron names it', (t) => {
  const { app } = fresh();
  const names = ['LC_ALL', 'LC_MESSAGES', 'LANG'];
  const before = names.map((name) => [name, process.env[name]]);
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const speaking = (locale) => {
    for (const name of names) delete process.env[name];
    Object.assign(process.env, locale);
    return app.getPreferredSystemLanguages();
  };
  assert.deepEqual(speaking({ LANG: 'it_IT.UTF-8' }), ['it-IT']);
  assert.deepEqual(speaking({ LC_MESSAGES: 'de_AT@euro', LANG: 'it_IT.UTF-8' }), ['de-AT']);
  assert.deepEqual(speaking({ LC_ALL: 'fr', LC_MESSAGES: 'de_AT', LANG: 'it_IT' }), ['fr']);
  assert.deepEqual(speaking({ LANG: 'C.UTF-8' }), ['en-US']);
  assert.deepEqual(speaking({ LANG: 'POSIX' }), ['en-US']);
  assert.deepEqual(speaking({ LANG: '' }), ['en-US']);
  assert.deepEqual(speaking({}), ['en-US']);
});

test('it is ready at once, holds its own lock and takes what only a desktop would', async () => {
  const { app } = fresh();
  assert.equal(app.isReady(), true);
  await app.whenReady();
  assert.equal(app.requestSingleInstanceLock(), true);
  app.setAboutPanelOptions();
  app.setAppUserModelId();
  app.focus();
});

test('a quit goes through its steps once, with a pause between them', async () => {
  const { app, steps } = fresh();
  app.closeWindows = () => steps.push(['windows']);
  app.quit();
  app.quit();
  assert.deepEqual(steps, [['before-quit'], ['windows']]);
  await pause();
  app.exit();
  assert.deepEqual(steps, [['before-quit'], ['windows'], ['will-quit'], ['quit'], ['leave', 0]]);
});

test('a step that says no keeps the program', async () => {
  const { app, steps } = fresh();
  app.once('before-quit', (event) => event.preventDefault());
  app.quit();
  await pause();
  assert.deepEqual(steps, [['before-quit']]);
});

test('a step that holds the quit ends it itself', async () => {
  const { app, steps } = fresh();
  app.once('will-quit', (event) => event.preventDefault());
  app.quit();
  await pause();
  assert.deepEqual(steps, [['before-quit'], ['will-quit']]);
  app.exit(3);
  assert.deepEqual(steps.at(-1), ['leave', 3]);
});

test('left to itself, leaving ends the process', (t) => {
  const exit = t.mock.method(process, 'exit', () => undefined);
  new ServerApp().exit(2);
  assert.deepEqual(exit.mock.calls[0].arguments, [2]);
});
