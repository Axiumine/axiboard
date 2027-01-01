// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tunnel program that cannot be started (src/main/remote-tunnels.ts): it only reports an error, or spawn throws at
// once. The status then says it is not running, and why, and it is started again with the back-off of an exit.
const srcPaths = require('../testing/paths');
const { fakeSecrets } = require('../testing/fake-secrets');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRemoteTunnels } = require(srcPaths.file('remote-tunnels'));

/**
 * A spawn that does what the test's `plan` says for each call, in order: 'runs' (a process with a pid), 'never starts'
 * (no pid, and an error after the call, as for a missing program), 'no pipes' (no pid, no stdout or stderr, as when the
 * system has no file handles left) or an Error to throw.
 */
function plannedSpawn(plan) {
  const children = [];
  const spawn = () => {
    const step = plan[Math.min(children.length + thrown.count, plan.length - 1)];
    if (step instanceof Error) {
      thrown.count += 1;
      throw step;
    }
    const child = new EventEmitter();
    child.stdout = step === 'no pipes' ? null : new EventEmitter();
    child.stderr = step === 'no pipes' ? null : new EventEmitter();
    child.pid = step === 'runs' ? 1000 + children.length : undefined;
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      setImmediate(() => child.emit('exit', null, 'SIGTERM'));
    };
    child.print = (text) => child.stdout.emit('data', Buffer.from(text));
    children.push(child);
    if (step === 'never starts' || step === 'no pipes') setImmediate(() => child.emit('error', new Error(`spawn ngrok ${step === 'no pipes' ? 'EMFILE' : 'ENOENT'}`)));
    return child;
  };
  const thrown = { count: 0 };
  return { spawn, children };
}

/**
 * `restartDelaysMs`: a test that looks at the state between a failure and the next try gives a delay it can look in.
 * `secrets`: where the stored tokens are opened; the box of `fakeSecrets` by default.
 */
async function setup(plan, restartDelaysMs = [5, 10], secrets = fakeSecrets().secrets) {
  const settings = new Map();
  const { spawn, children } = plannedSpawn(plan);
  const warns = [];
  const tunnels = createRemoteTunnels({
    getSetting: (key) => (settings.has(key) ? JSON.parse(settings.get(key)) : null),
    setSetting: (key, value) => settings.set(key, JSON.stringify(value)),
    secrets,
    spawn,
    fetch: async () => {
      throw new Error('no network in this test');
    },
    log: { info() {}, warn: (line) => warns.push(line), error() {} },
    port: () => 47100,
    configDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ax-tunnels-start-')),
    findBinary: (name) => `/opt/bin/${name}`,
    restartDelaysMs,
    onChange: () => {},
  });
  await tunnels.setupNgrok({ authtoken: 'token' });
  return { tunnels, children, warns };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waits for something that is tried again after a pause, however slow the computer is. */
async function until(condition) {
  for (const end = performance.now() + 60_000; !condition() && performance.now() < end;) await tick(10);
}
/** After what was queued with setImmediate, the error of a process that never started. */
const afterErrors = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
const published = (url) => `${JSON.stringify({ lvl: 'info', msg: 'started tunnel', url })}\n`;

test('a program that cannot start is not running, says why, and is started again with the back-off, until it runs', async (t) => {
  const { tunnels, children, warns } = await setup(['never starts', 'never starts', 'never starts', 'runs'], [100, 200]);
  t.after(() => tunnels.stop());
  tunnels.start();
  await settle();
  await afterErrors();
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [false, 'spawn ngrok ENOENT']);
  await until(() => children.length >= 4);
  assert.equal(children.length, 4, 'tried again after each failure, then it ran');
  assert.deepEqual(warns, ['[tunnel] ngrok could not be started, starting it again in 100 ms', '[tunnel] ngrok could not be started, starting it again in 200 ms', '[tunnel] ngrok could not be started, starting it again in 200 ms']);
  assert.equal(tunnels.status().ngrok.running, true);
  children[3].print(published('https://abc.ngrok-free.app'));
  assert.deepEqual([tunnels.status().ngrok.url, tunnels.status().ngrok.error], ['wss://abc.ngrok-free.app', null]);
});

test('a spawn that throws, at the start and later from the timer, is told in the status and tried again', async (t) => {
  const { tunnels, children, warns } = await setup([new Error('spawn E2BIG'), new Error('spawn E2BIG'), 'runs']);
  t.after(() => tunnels.stop());
  assert.doesNotThrow(() => tunnels.start());
  await settle();
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [false, 'spawn E2BIG']);
  await until(() => children.length >= 1);
  assert.equal(children.length, 1);
  assert.equal(tunnels.status().ngrok.running, true);
  assert.equal(warns.length, 2);
});

test('a process that has no pipes because the system is out of file handles is not running, and is started again', async (t) => {
  const { tunnels, children } = await setup(['no pipes', 'runs'], [300]);
  t.after(() => tunnels.stop());
  tunnels.start();
  await settle();
  await afterErrors();
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [false, 'spawn ngrok EMFILE']);
  await until(() => children.length >= 2);
  assert.equal(children.length, 2);
  assert.equal(tunnels.status().ngrok.running, true);
});

test('a start whose token cannot be read after access was turned off says nothing and starts nothing', async () => {
  const box = fakeSecrets().box;
  let refuse = () => undefined;
  const slow = {
    ...box,
    open: () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(new Error('keychain locked'));
      }),
  };
  const { tunnels, children } = await setup(['runs'], [5, 10], () => slow);
  tunnels.start();
  await settle();
  tunnels.stop();
  refuse();
  await tick(40);
  assert.equal(children.length, 0);
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [false, null]);
});

test('an error of a process that runs is shown, and the process is left alone', async (t) => {
  const { tunnels, children } = await setup(['runs']);
  t.after(() => tunnels.stop());
  tunnels.start();
  await settle();
  children[0].emit('error', new Error('kill EPERM'));
  assert.deepEqual([tunnels.status().ngrok.running, tunnels.status().ngrok.error], [true, 'kill EPERM']);
  await tick(40);
  assert.equal(children.length, 1);
});

test('turning access off while a start is waiting to be tried again leaves it off', async () => {
  const { tunnels, children } = await setup(['never starts', 'runs'], [300]);
  tunnels.start();
  await settle();
  await afterErrors();
  tunnels.stop();
  await tick(40);
  assert.equal(children.length, 1);
  assert.equal(tunnels.status().ngrok.running, false);
});
