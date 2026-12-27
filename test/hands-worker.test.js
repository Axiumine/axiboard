// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the process of the hands (src/workers/screen-hands.ts), run as the
// app runs it, with the real library of this computer and no display to touch.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const srcPaths = require('../testing/paths');

const appPaths = require(srcPaths.file('src/main/app-paths'));

// Loaded in place of hands/hands-of: hands that are made up, with something down that goes up only at the second try.
const HELD = `
const Module = require('node:module');
let tries = 0;
const native = { front: () => null, letGoOfAll: () => (tries += 1) > 1 };
const resolve = Module._resolveFilename;
Module._resolveFilename = function held(request, ...rest) {
  return /\\/hands\\/hands-of([.]ts)?$/.test(request) ? __filename : resolve.call(this, request, ...rest);
};
module.exports = { handsOf: () => native };
`;

/** `flags`: what Node is told first; `app`: the processes of the app, as it says them. */
function startWith(flags, ...app) {
  const child = spawn(process.execPath, [...flags, '--import', pathToFileURL(require.resolve('tsx')).href, appPaths.worker('screen-hands'), ...app], { env: { ...process.env, DISPLAY: ':99' } });
  child.stdout.setEncoding('utf8');
  return child;
}

const start = (...app) => startWith([], ...app);

test('asked something it answers, if only with why it cannot, and it ends with the app', async () => {
  const child = start('1,2');
  child.stdin.write('{"id":5,"do":"front"}\n');
  const [said] = await once(child.stdout, 'data');
  assert.match(said, /^\{"id":5,"(target|error)":/);
  child.stdin.end();
  assert.deepEqual(await once(child, 'exit'), [0, null]);
});

test('it ends by itself too when it is told to, also after nobody reads it any more', async () => {
  const child = start('1,2');
  child.stdin.write('{"id":5,"do":"front"}\n');
  await once(child.stdout, 'data');
  child.stdout.destroy();
  child.stdin.write('{"id":6,"do":"front"}\n');
  child.kill('SIGTERM');
  assert.deepEqual(await once(child, 'exit'), [0, null]);
});

test('started by hand, with no processes of an app, it answers and ends all the same', async () => {
  const child = start();
  child.stdin.write('{"id":7,"do":"front"}\n');
  const [said] = await once(child.stdout, 'data');
  assert.match(said, /^\{"id":7,"(target|error)":/);
  child.stdin.end();
  assert.deepEqual(await once(child, 'exit'), [0, null]);
});

test('with something still down as the app goes, it says that it waits, and tries again until it is up', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hands-held-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const preload = path.join(dir, 'held.cjs');
  fs.writeFileSync(preload, HELD);
  const child = startWith(['--require', preload], '1,2');
  child.stdin.write('{"id":8,"do":"front"}\n');
  const [answer] = await once(child.stdout, 'data');
  assert.equal(answer, '{"id":8,"target":null}\n');
  let last = '';
  child.stdout.on('data', (chunk) => {
    last += chunk;
  });
  child.stdin.end();
  assert.deepEqual(await once(child, 'close'), [0, null]);
  assert.equal(last, '{"event":"waits"}\n');
});
