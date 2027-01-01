// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in for electron-updater, from the check to the restart, with the real installer in a home of its own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { runProgram } from '../../src/engine/self-update';
import { autoUpdater, ServerUpdater, type UpdaterParts } from '../../src/electron/updater';
import type { Restart, RestartAsk } from '../../src/link/link';
import { archive, downloads, installed, publish, serve, temp, type Served } from '../support/release';

const EVENTS = ['checking-for-update', 'update-not-available', 'update-available', 'download-progress', 'update-downloaded', 'error'] as const;

/** An updater over an installed 1.0.0, what it said, and what it left for the end of the program. */
async function updaterOf(t: TestContext, changed: Partial<UpdaterParts> = {}) {
  const served = await serve(t);
  const { home, base, env } = installed(t, '1.0.0');
  publish(served, '2.0.0', archive(temp(t), '2.0.0'));
  const ends: (() => void)[] = [];
  const updater = new ServerUpdater({
    env,
    arch: process.arch,
    version: () => '1.0.0',
    home: () => home,
    uid: () => 1000,
    fetch: served.fetch,
    run: runProgram,
    gh: () => null,
    atExit: (done) => {
      ends.push(done);
    },
    ...changed,
  });
  const said: [string, unknown][] = [];
  for (const event of EVENTS) updater.on(event, (about: unknown) => said.push([event, about]));
  const asks: RestartAsk[] = [];
  const stop = updater.onRestart((asked) => asks.push(asked));
  const end = (): void => {
    for (const done of ends) done();
  };
  /** The last thing said, but for the percents. */
  const last = (): [string, unknown] => said.findLast(([event]) => event !== 'download-progress') ?? assert.fail('nothing was said');
  const errorOf = (): string => {
    const [event, error] = last();
    assert.equal(event, 'error');
    assert.ok(error instanceof Error);
    return error.message;
  };
  const folders = (): string[] => fs.readdirSync(base).filter((name) => name.startsWith('.download-'));
  return { served, home, base, env, updater, said, last, errorOf, asks, stop, end, folders };
}

const runs = (home: string): string => execFileSync(path.join(home, '.local', 'bin', 'axiboard-server'), { encoding: 'utf8' }).trim();

const asked = (asks: readonly RestartAsk[]): RestartAsk => asks.at(-1) ?? assert.fail('no restart was asked');

test('a new version is found, downloaded and checked, and put in place only at the restart', async (t) => {
  const { home, base, updater, said, last, asks, folders, stop, end } = await updaterOf(t);
  assert.equal(updater.isUpdaterActive(), true);
  assert.equal(updater.replaceable, true);
  updater.quitAndInstall();
  assert.equal(asks.length, 0);
  await updater.checkForUpdates();
  assert.deepEqual(said, [
    ['checking-for-update', undefined],
    ['update-available', { version: '2.0.0' }],
  ]);
  await updater.downloadUpdate();
  assert.ok(said.some(([event]) => event === 'download-progress'));
  const [event, about] = last();
  assert.equal(event, 'update-downloaded');
  assert.match(JSON.stringify(about), /SHA-256 is the release's\. Build provenance not checked: gh is not installed\..*--back/);
  // Nothing of what runs is touched yet.
  assert.equal(runs(home), '1.0.0');
  assert.equal(folders().length, 1);
  updater.quitAndInstall();
  asked(asks).stay();
  assert.equal(last()[0], 'update-downloaded');
  assert.equal(asked(asks).version, '2.0.0');
  const restart: Restart | null = await asked(asks).install();
  assert.deepEqual(restart, { version: '2.0.0', launcher: path.join(base, 'current', 'bin', 'axiboard-server'), goBack: 'sh ~/.local/share/axiboard-server/1.0.0/resources/install-server.sh --back' });
  assert.equal(runs(home), '2.0.0');
  assert.deepEqual(folders(), []);
  execFileSync('/bin/sh', ['-c', restart.goBack], { env: { HOME: home, PATH: process.env['PATH'] } });
  assert.equal(runs(home), '1.0.0');
  // With nobody listening any more, nothing is asked.
  stop();
  updater.quitAndInstall();
  assert.equal(asks.length, 1);
  end();
});

test('a version that is installed already is only restarted into', async (t) => {
  const { home, base, env, updater, last, asks } = await updaterOf(t);
  execFileSync('/bin/sh', [path.join(base, '1.0.0', 'resources', 'install-server.sh'), '--from', archive(temp(t), '2.0.0')], { env });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  assert.match(JSON.stringify(last()[1]), /installed already/);
  updater.quitAndInstall();
  assert.notEqual(await asked(asks).install(), null);
  assert.equal(runs(home), '2.0.0');
});

test('a download nobody installed goes with the program', async (t) => {
  const { updater, folders, end } = await updaterOf(t);
  end();
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  assert.equal(folders().length, 1);
  end();
  assert.deepEqual(folders(), []);
});

test('a broken download, a file gh refuses and an installer that fails leave the running version as it was', async (t) => {
  const refusing: UpdaterParts['run'] = (file, args, env) => (file === '/made/up/gh' ? Promise.resolve({ code: args[0] === 'auth' ? 0 : 1, text: 'Error: no attestations found' }) : runProgram(file, args, env));
  let tool: string | null = null;
  const { served, home, updater, errorOf, asks, folders } = await updaterOf(t, { run: refusing, gh: () => tool });
  await updater.checkForUpdates();
  const kept = served.routes.get(downloads('2.0.0')) ?? assert.fail('the archive');
  served.routes.delete(downloads('2.0.0'));
  await updater.downloadUpdate();
  assert.match(errorOf(), /\(404\)/);
  served.routes.set(downloads('2.0.0'), kept);
  tool = '/made/up/gh';
  await updater.downloadUpdate();
  assert.match(errorOf(), /could not verify its build provenance/);
  assert.deepEqual(folders(), []);
  tool = null;
  await updater.downloadUpdate();
  const [folder = ''] = folders();
  const base = path.join(home, '.local', 'share', 'axiboard-server');
  fs.appendFileSync(path.join(base, folder, fs.readdirSync(path.join(base, folder)).find((name) => name.endsWith('.gz')) ?? ''), 'damage');
  updater.quitAndInstall();
  assert.equal(await asked(asks).install(), null);
  assert.match(errorOf(), /Not installed: the SHA-256 of .* is not the one in/);
  assert.deepEqual([runs(home), folders()], ['1.0.0', []]);
  // It is no longer ready.
  updater.quitAndInstall();
  assert.equal(asks.length, 1);
});

test('a download gh could not check for the network is ready, and the restart says so and carries a question', async (t) => {
  const offline: UpdaterParts['run'] = (file, args, env) => (file === '/made/up/gh' ? Promise.resolve({ code: args[0] === 'auth' ? 0 : 1, text: 'error connecting to api.github.com' }) : runProgram(file, args, env));
  const { updater, last, asks, end } = await updaterOf(t, { run: offline, gh: () => '/made/up/gh' });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  assert.equal(last()[0], 'update-downloaded');
  assert.match(JSON.stringify(last()[1]), /Build provenance not checked: gh could not reach GitHub\./);
  updater.quitAndInstall();
  assert.match(asked(asks).unchecked ?? '', /Install it all the same\?$/);
  end();
});

test('a copy that moved away meanwhile is not installed over', async (t) => {
  let uid = 1000;
  const { updater, errorOf, asks, folders } = await updaterOf(t, { uid: () => uid });
  await updater.checkForUpdates();
  await updater.downloadUpdate();
  updater.quitAndInstall();
  uid = 0;
  assert.equal(await asked(asks).install(), null);
  assert.match(errorOf(), /no longer where install-server\.sh put it/);
  assert.deepEqual(folders(), []);
});

const published = async (t: TestContext, version: string): Promise<Served> => {
  const served = await serve(t);
  publish(served, version, archive(temp(t), version));
  return served;
};

test('a copy that cannot install it says the command, and downloads nothing', async (t) => {
  const { updater, last, errorOf } = await updaterOf(t, { env: { AXIBOARD_SERVER_INSTALL: 'deb' } });
  assert.equal(updater.replaceable, false);
  await updater.checkForUpdates();
  assert.match(JSON.stringify(last()), /sudo apt install/);
  await updater.downloadUpdate();
  assert.match(errorOf(), /does not install new versions by itself/);
});

test('a container is told of a version only once its image is there', async (t) => {
  const served = await published(t, '2.0.0');
  let there = false;
  const registry: typeof fetch = (input, init) => {
    if (typeof input !== 'string' || !input.startsWith('https://ghcr.io/')) return served.fetch(input, init);
    return Promise.resolve(new Response(JSON.stringify({ token: 't' }), { status: input.includes('/token?') || there ? 200 : 404 }));
  };
  const { updater, last } = await updaterOf(t, { env: { AXIBOARD_SERVER_INSTALL: 'docker' }, fetch: registry });
  await updater.checkForUpdates();
  assert.equal(last()[0], 'update-not-available');
  there = true;
  await updater.checkForUpdates();
  assert.deepEqual(last(), ['update-available', { version: '2.0.0', details: 'docker pull ghcr.io/axiumine/axiboard-server:latest' }]);
});

test('the version that runs is nothing new, and a GitHub that does not answer is an error', async (t) => {
  const { served, updater, last, errorOf } = await updaterOf(t, { version: () => '2.0.0' });
  await updater.checkForUpdates();
  assert.deepEqual(last(), ['update-not-available', { version: '2.0.0' }]);
  served.routes.clear();
  await updater.checkForUpdates();
  assert.equal(errorOf(), 'GitHub did not answer.');
});

test('a copy run from its sources does not update, and one with no kind is told no command', async (t) => {
  const { updater, last } = await updaterOf(t, { env: {} });
  assert.equal(updater.isUpdaterActive(), false);
  await updater.checkForUpdates();
  assert.deepEqual(last(), ['update-available', { version: '2.0.0' }]);
});

test('the updater of the program reads its environment, its version and GitHub', async (t) => {
  const before = process.env['AXIBOARD_SERVER_INSTALL'];
  const root = process.env['AXIBOARD_SERVER_ROOT'];
  process.env['AXIBOARD_SERVER_INSTALL'] = 'archive';
  process.env['AXIBOARD_SERVER_ROOT'] = temp(t);
  t.after(() => {
    for (const [name, value] of [
      ['AXIBOARD_SERVER_INSTALL', before],
      ['AXIBOARD_SERVER_ROOT', root],
    ] as const) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
  });
  // Not where install-server.sh puts a copy.
  assert.equal(autoUpdater.replaceable, false);
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(new Response(JSON.stringify({ tag_name: 'v0.0.1' }))));
  const heard: unknown[] = [];
  autoUpdater.on('update-available', (about: unknown) => heard.push(about));
  autoUpdater.on('update-not-available', (about: unknown) => heard.push(about));
  await autoUpdater.checkForUpdates();
  assert.match(JSON.stringify(heard), /"version":"0\.0\.1","details":"curl /);
  autoUpdater.removeAllListeners();
});
