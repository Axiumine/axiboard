// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of the engine, on a desktop app made up: the order, what Electron would know, and the failures.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ServerApp } from '../../src/electron/app.ts';
import { boot } from '../../src/engine/boot.ts';
import { screenRows } from '../../src/engine/screen-rows.ts';
import { attachWindow } from '../../src/link/window-client.ts';
import { SESSION_MARK, windowSocket } from '../../src/link/window-wire.ts';

function setup(t, { held = null, load = () => undefined, offers = true, failed = false, env = {}, states = null, terminals = null, login = null, voice = null } = {}) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-boot-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  fs.writeFileSync(path.join(made, 'package.json'), '{"version":"1.2.3"}');
  const dataDir = path.join(made, 'data');
  fs.mkdirSync(path.join(dataDir, 'server'), { recursive: true });
  const app = new ServerApp();
  const exits = [];
  app.leave = (code) => exits.push(code);
  const proc = Object.assign(new EventEmitter(), { argv: ['node', 'index.mjs', '--x'], env });
  const seen = { steps: [], errors: [], sinks: [], published: [], info: [] };
  let heard;
  let receive;
  let hearVoice;
  const log = {
    info: (...data) => seen.info.push(data.join(' ')),
    warn() {},
    debug() {},
    error: (...data) => seen.errors.push(data.join(' ')),
    transports: { file: { resolvePathFn: () => '', setAppName: () => undefined }, console: { writeFn: () => undefined } },
  };
  const client = {
    api: { call: async () => ({ result: null }), capabilities: () => [], forwardsEvent: () => true },
    launcher: { runSchedule: async () => ({}) },
    onClientClosed: () => seen.steps.push('client closed'),
    desktopName: 'box',
  };
  const desktop = {
    holdDataFolder: () => held,
    dataFolder: () => dataDir,
    appRoot: () => made,
    log: () => log,
    onLocalClient: (fn) => (receive = fn),
    onComputerVoice: (fn) => (hearVoice = fn),
    onScreenRows: (fn) => (seen.screenRows = fn),
    installCrashGuard: () => seen.steps.push('guard'),
    startFailed: () => failed,
    readLoginPath: async () => {
      seen.steps.push(...(login === null ? [] : ['login path asked']));
      return login;
    },
    loadMain: () => {
      seen.argvAtLoad = proc.argv;
      load({ app, heard: (text) => heard(text) });
      if (voice) hearVoice(voice);
      if (offers) receive(client);
    },
    addSink: (sink) => {
      seen.sinks.push(sink);
      return () => seen.steps.push('sink removed');
    },
    getHandler: (channel) => {
      if (channel === 'session-notices') return { fn: (_event, notices) => seen.published.push(notices) };
      if (channel === 'get-terminal-engine' && terminals) return { fn: () => terminals };
      return channel === 'get-session-states' && states ? { fn: states } : null;
    },
    forPhones: (_channel, args) => args,
  };
  const deps = { desktop, app, dialog: {}, onDialog: (listener) => (heard = listener), choosing: (_file, run) => run(), onAlert: () => () => undefined, onRestart: () => () => undefined, stopUpdate: () => undefined, process: proc };
  return { deps, app, proc, seen, exits, made, dataDir, log };
}

test('the engine: what Electron would know, the Link, the marks and the quit', async (t) => {
  const { deps, app, proc, seen, exits, made, dataDir, log } = setup(t);
  const engine = await boot(deps);
  assert.deepEqual([engine.version, engine.dataDir], ['1.2.3', dataDir]);
  assert.equal(engine.onAlert, deps.onAlert);
  assert.equal(engine.onRestart, deps.onRestart);
  assert.equal(app.getPath('userData'), path.join(dataDir, 'server'));
  assert.equal(app.getAppPath(), made);
  assert.equal(proc.resourcesPath, made);
  assert.equal(log.transports.file.resolvePathFn(), path.join(dataDir, 'server', 'logs', 'main.log'));
  assert.deepEqual(seen.argvAtLoad, ['node'], 'main.ts opens no file of the command line');
  assert.deepEqual(proc.argv, ['node', 'index.mjs', '--x']);
  assert.equal(engine.link.has('get-projects'), false);
  assert.deepEqual(seen.published, [{ ready: [], attention: [] }]);
  assert.equal(seen.sinks.length, 3);
  const stopped = engine.stop();
  assert.equal(engine.stop(), stopped);
  await stopped;
  assert.deepEqual(seen.steps, ['guard', 'sink removed', 'client closed']);
  assert.deepEqual(exits, [], 'the interface ends the process');
});

test('what was kept as waiting is checked against the sessions that run', async (t) => {
  const { deps, dataDir, seen } = setup(t, { states: () => Promise.resolve([{ sessionId: 'kept', exited: false }]) });
  fs.writeFileSync(path.join(dataDir, 'server', 'notices.json'), '{"attention":["kept","gone"]}');
  const engine = await boot(deps);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen.published.at(-1), { ready: [], attention: ['kept'] });
  await engine.stop();
});

test('what was kept as waiting stays where herdr-core did not start, as its sessions may still run', async (t) => {
  for (const [terminals, attention] of [
    [{ engine: 'inside', reason: 'herdr-core could not start: no answer' }, ['kept', 'gone']],
    [{ engine: 'inside', reason: 'Turned off in settings' }, []],
    [{ engine: 'hc' }, []],
  ]) {
    const { deps, dataDir, seen } = setup(t, { states: () => Promise.resolve([]), terminals });
    fs.writeFileSync(path.join(dataDir, 'server', 'notices.json'), '{"attention":["kept","gone"]}');
    const engine = await boot(deps);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(seen.published.at(-1), { ready: [], attention }, JSON.stringify(terminals));
    await engine.stop();
  }
});

test('the folders of the login shell join PATH, asked once the engine is loaded and not waited for', async (t) => {
  const { deps, proc, seen } = setup(t, { env: { PATH: '/usr/bin' }, login: '/home/u/.local/bin:/usr/bin' });
  const engine = await boot(deps);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(proc.env.PATH, '/usr/bin:/home/u/.local/bin');
  assert.deepEqual(seen.steps, ['guard', 'login path asked']);
  await engine.stop();
});

test('a package says where its programs are', async (t) => {
  const { deps, proc } = setup(t, { env: { AXIBOARD_SERVER_ROOT: '/opt/server' } });
  await boot(deps);
  assert.equal(proc.resourcesPath, path.join('/opt/server', 'resources'));
});

test('the signals quit in order, and the one that opens the inspector does nothing', async (t) => {
  const { deps, app, proc } = setup(t);
  let quits = 0;
  app.on('before-quit', (event) => {
    quits += 1;
    event.preventDefault();
  });
  await boot(deps);
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGUSR1']) proc.emit(signal);
  assert.equal(quits, 3);
});

test('a second window attaches once the interface says yes, and calls the engine until it stops', async (t) => {
  const { deps, dataDir, proc } = setup(t);
  const engine = await boot(deps);
  // Every session inherits the mark that keeps a second window out of it.
  assert.equal(proc.env[SESSION_MARK], '1');
  await assert.rejects(
    attachWindow(dataDir, '1.2.3', () => assert.fail('no code')),
    /not ready to ask you yet/,
  );
  const stopAsking = engine.onWindowAsk((ask) => {
    queueMicrotask(() => ask.answer(true));
    return () => undefined;
  });
  const second = await attachWindow(dataDir, '1.2.3', () => undefined);
  stopAsking();
  assert.deepEqual([await second.link.request('get-projects', true), second.link.second], [null, true]);
  // What runs on repositories is kept by the first window, and asked of it by the second.
  assert.deepEqual([await engine.link.gitRunning(), await second.link.gitRunning()], [[], []]);
  await engine.stop();
  await second.stop();
});

test('where the server that has the folder serves windows, it says how to have one', async (t) => {
  const { deps, dataDir } = setup(t, { held: 'Axiboard Server (process 2) is using it' });
  fs.mkdirSync(path.dirname(windowSocket(dataDir)), { recursive: true });
  fs.writeFileSync(windowSocket(dataDir), '');
  await assert.rejects(boot(deps), /process 2[\s\S]*axiboard-server --attach/);
});

test('a data folder another program has starts nothing', async (t) => {
  const { deps, seen } = setup(t, { held: 'The Axiboard app (process 1) is using it' });
  await assert.rejects(boot(deps), /process 1/);
  assert.deepEqual(seen.steps, []);
});

test('a main.ts that does not load says why and where the log is', async (t) => {
  for (const [thrown, said] of [
    [new Error('the database is broken'), /could not start: the database is broken\nThe log/],
    ['a text', /could not start: a text/],
  ]) {
    const { deps, proc, seen } = setup(t, {
      load: () => {
        throw thrown;
      },
    });
    await assert.rejects(boot(deps), said);
    assert.deepEqual(proc.argv, ['node', 'index.mjs', '--x']);
    assert.equal(seen.errors.length, 1);
  }
});

test("a start that fails later throws what the desktop app's box would say, and does not end the process", async (t) => {
  const { deps, app, exits } = setup(t, {
    failed: true,
    load: ({ app: made, heard }) => {
      heard('Axiboard could not start');
      made.exit(1);
    },
  });
  await assert.rejects(boot(deps), /^Error: Axiboard could not start$/);
  assert.deepEqual(exits, []);
  assert.ok(app);
  await assert.rejects(boot(setup(t, { failed: true }).deps), /The engine could not start/);
});

test('an engine that gives no remote API is an error', async (t) => {
  await assert.rejects(boot(setup(t, { offers: false }).deps), /did not give its remote API/);
});

test('a build whose package.json says nothing is refused', async (t) => {
  const { deps, made } = setup(t);
  fs.writeFileSync(path.join(made, 'package.json'), '{}');
  await assert.rejects(boot(deps), /no package\.json of a build/);
});

test('a server with no locale gets one Linux knows; one that has its own keeps it', async (t) => {
  const bare = setup(t);
  await boot(bare.deps);
  assert.equal(bare.proc.env.LC_CTYPE, 'C.UTF-8');
  for (const name of ['LC_ALL', 'LC_CTYPE', 'LANG']) {
    const set = setup(t, { env: { [name]: 'it_IT.UTF-8' } });
    await boot(set.deps);
    assert.deepEqual(set.proc.env, { [name]: 'it_IT.UTF-8', [SESSION_MARK]: '1' });
  }
});

test('the log says that the program came up, what stopped it and that it stopped', async (t) => {
  const { deps, proc, seen, dataDir } = setup(t);
  await boot(deps);
  assert.deepEqual(seen.info, [`[server] Axiboard Server 1.2.3 is up, data folder ${dataDir}`]);
  proc.emit('SIGHUP');
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.deepEqual(seen.info.slice(1), ['[server] SIGHUP: stopping', '[server] stopped']);
});

test('the door to the voice goes to both windows, its view to the first alone, and main.ts can read a screen', async (t) => {
  const shown = [];
  const voice = { turns: () => [{ id: 1 }], opened: () => shown.push('opened'), closed: () => shown.push('closed') };
  const { deps, dataDir, seen } = setup(t, { voice });
  const engine = await boot(deps);
  assert.equal(seen.screenRows, screenRows);
  assert.deepEqual(await engine.link.computer('get-voice-turns'), [{ id: 1 }]);
  engine.link.voiceShown(true);
  engine.link.voiceShown(false);
  assert.deepEqual(shown, ['opened', 'closed']);
  const stopAsking = engine.onWindowAsk((ask) => {
    queueMicrotask(() => ask.answer(true));
    return () => undefined;
  });
  const second = await attachWindow(dataDir, '1.2.3', () => undefined);
  stopAsking();
  assert.deepEqual(await second.link.computer('get-voice-turns'), [{ id: 1 }]);
  assert.equal(second.link.voiceShown, undefined);
  await engine.stop();
  await second.stop();
});

test('an engine that offers no voice has none, and says so to who asks', async (t) => {
  const engine = await boot(setup(t).deps);
  assert.equal(engine.link.voiceShown, undefined);
  await assert.rejects(engine.link.computer('get-voice-turns'), /Not available on this computer: get-voice-turns/);
  await engine.stop();
});
