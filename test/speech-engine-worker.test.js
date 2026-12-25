// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the engine's process, run as Electron runs it, with the real library of this computer: whether it opens
// or not (a computer may have none for its system), the process answers. The models are tried in speech-real.test.js.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const appPaths = require(srcPaths.file('src/main/app-paths'));

/** Run the entry in a process of its own, with a port made up in Electron's place, and answer what it said to `messages`. */
function run(port, messages) {
  const script = `
    const { EventEmitter } = require('node:events');
    process.parentPort = ${port};
    if (process.parentPort) process.parentPort.postMessage = (message) => { console.log(JSON.stringify(message)); process.exit(0); };
    require(${JSON.stringify(appPaths.worker('speech-engine'))});
    for (const data of ${JSON.stringify(messages)}) process.parentPort.emit('message', { data });
    setTimeout(() => { console.log('no answer'); process.exit(1); }, 30000);
  `;
  return spawnSync(process.execPath, ['--import', pathToFileURL(require.resolve('tsx')).href, '-e', script], { encoding: 'utf8' });
}

test('asked about the graphics card, the process opens the library and answers', () => {
  const { stdout, stderr } = run('new EventEmitter()', [{ type: 'probe' }]);
  assert.match(stdout, /^\{"type":"(probed","gpu":(true|false)|unusable","message":".+")\}$/m, stderr);
});

test('it runs only as a process of the app', () => {
  const { stderr, status } = run('null', []);
  assert.notEqual(status, 0);
  assert.match(stderr, /must run in a utility process/);
});
