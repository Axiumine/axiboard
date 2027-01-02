// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one helper process a server runs, the dictation engine: a real process of Node, with a worker made up for the test in
// the place of src/workers/speech-engine.ts.
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { app } from '../../src/electron/app.ts';
import { utilityProcess, utilityProcessOn } from '../../src/electron/utility-process.ts';

const HOST = fileURLToPath(new URL('../../src/electron/utility-host.ts', import.meta.url));
const DICTATION = { serviceName: 'Axiboard Dictation', stdio: 'ignore' };

/** What speech-engine.ts does with its port: it hears `{ data }` and posts what it has to say. */
const WORKER = `
const { parentPort } = process;
parentPort.on('message', ({ data }) => {
  const { type, samples } = data;
  parentPort.postMessage({
    type,
    isFloats: samples instanceof Float32Array,
    sum: samples?.reduce((total, one) => total + one, 0),
    library: process.env.TRANSCRIBE_LIBRARY ?? null,
    options: process.env.NODE_OPTIONS ?? null,
    kept: process.env.AXIBOARD_KEPT ?? null,
    args: process.argv.slice(3),
  });
});
`;

function temp(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-helper-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

/** utilityProcess over the host of the sources, which tsx reads, and the children it started. */
function helpers(t, { execPath = process.execPath } = {}) {
  const children = [];
  const env = { ...process.env, TRANSCRIBE_LIBRARY: '/elsewhere/libtranscribe.so', NODE_OPTIONS: '--no-warnings', AXIBOARD_KEPT: 'yes' };
  const deps = {
    host: () => HOST,
    execPath,
    execArgv: ['--disable-sigusr1', '--import', 'tsx'],
    env,
    fork: (...args) => {
      const child = fork(...args);
      children.push(child);
      return child;
    },
  };
  t.after(() => children.forEach((child) => child.kill('SIGKILL')));
  return { made: utilityProcessOn(deps), children, env, worker: put(path.join(temp(t), 'worker.cjs'), WORKER) };
}

test('the dictation engine gets its samples as they are, and no library or option of the environment', async (t) => {
  const { made, children, env, worker } = helpers(t);
  const helper = made.fork(worker, ['--with'], DICTATION);
  // At once, before the worker listens.
  helper.postMessage({ type: 'audio', stream: 1, samples: Float32Array.of(0.25, 0.5) });
  const [heard] = await once(helper, 'message');
  assert.deepEqual(heard, { type: 'audio', isFloats: true, sum: 0.75, library: null, options: null, kept: 'yes', args: ['--with'] });
  // The environment it was made from is left as it was.
  assert.equal(env.NODE_OPTIONS, '--no-warnings');
  const [child] = children;
  assert.deepEqual(child.spawnargs.slice(1), ['--disable-sigusr1', '--import', 'tsx', HOST, worker, '--with']);
  // What fails on a process that runs says nothing of its end.
  let ends = 0;
  helper.on('exit', () => {
    ends += 1;
  });
  child.emit('error', new Error('a message did not go'));
  assert.equal(ends, 0);
  // Whoever started it is gone: it ends by itself.
  const gone = once(helper, 'exit');
  child.disconnect();
  assert.deepEqual(await gone, [0]);
  helper.postMessage({ type: 'probe' });
  assert.equal(ends, 1);
});

test('it is killed when it is told to, and says its end once', async (t) => {
  const { made, children, worker } = helpers(t);
  const helper = made.fork(worker, [], DICTATION);
  let ends = 0;
  helper.on('exit', () => {
    ends += 1;
  });
  const gone = once(helper, 'exit');
  assert.equal(helper.kill(), true);
  await gone;
  children[0].emit('exit', 1);
  assert.equal(ends, 1);
});

test('it ends with the app, and one that is gone is waited for no longer', async (t) => {
  const { made, worker } = helpers(t);
  const waiting = app.listenerCount('quit');
  const helper = made.fork(worker, [], DICTATION);
  assert.equal(app.listenerCount('quit'), waiting + 1);
  const gone = once(helper, 'exit');
  app.emit('quit');
  assert.deepEqual(await gone, [null]);
  assert.equal(app.listenerCount('quit'), waiting);
});

test('a process that does not start ends all the same', async (t) => {
  const { made, worker } = helpers(t, { execPath: '/nonexistent/node' });
  const helper = made.fork(worker, [], DICTATION);
  const gone = once(helper, 'exit');
  helper.postMessage({ type: 'probe' });
  // No code of an end: it never ran.
  assert.deepEqual(await gone, [null]);
});

test('every other helper is refused', (t) => {
  const { made, children } = helpers(t);
  assert.throws(() => made.fork('window-list.js', [], { serviceName: 'Axiboard Windows' }), /A helper process: not on a server/);
  assert.throws(() => made.fork('screen-hands.js'), /not on a server/);
  assert.equal(children.length, 0);
});

test("the program's own helper is started by the host of its build, with its Node, which no signal opens", async (t) => {
  const built = temp(t);
  put(path.join(built, 'out', 'main', 'utility-host.js'), 'process.send({ script: process.argv[2], node: process.execPath, options: process.execArgv });');
  app.describe({ version: '1.0.0', root: built });
  const helper = utilityProcess.fork('speech-engine.js', [], DICTATION);
  const [said] = await once(helper, 'message');
  assert.deepEqual(said, { script: 'speech-engine.js', node: process.execPath, options: ['--disable-sigusr1'] });
  helper.kill();
});

test('the host loads a file that says it was compiled from a module as it loads any other', async (t) => {
  // tsx, which reads the sources here, turns the host's import() into a choice between the two kinds of file.
  const file = put(path.join(temp(t), 'worker.cjs'), "exports.__esModule = true;\nprocess.parentPort.on('message', ({ data }) => process.parentPort.postMessage({ heard: data }));");
  const child = fork(HOST, [file], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  child.send('a word');
  const [said] = await once(child, 'message');
  assert.deepEqual(said, { heard: 'a word' });
  const ended = once(child, 'exit');
  child.disconnect();
  assert.deepEqual(await ended, [0, null]);
});

test('the host runs only as a helper process, with a file to load', async (t) => {
  const alone = spawnSync(process.execPath, ['--import', 'tsx', HOST, 'worker.cjs'], { encoding: 'utf8' });
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /utility-host is started by utility-process/);
  const child = fork(HOST, [], { execArgv: ['--import', 'tsx'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  const [code] = await once(child, 'exit');
  assert.equal(code, 1);
});
