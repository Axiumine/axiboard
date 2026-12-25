// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the process that reads the windows, run as Electron runs it, with
// the real library of this computer: where there is none it still answers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const srcPaths = require('../testing/paths');

const appPaths = require(srcPaths.file('src/main/app-paths'));

/** Run the entry in a process of its own, with a port made up in Electron's place and no display to look at. */
function run(port) {
  const script = `
    const { EventEmitter } = require('node:events');
    process.parentPort = ${port};
    if (process.parentPort) process.parentPort.postMessage = (message) => { console.log(JSON.stringify(message)); process.exit(0); };
    require(${JSON.stringify(appPaths.worker('window-list'))});
    process.parentPort.emit('message', { data: { id: 5 } });
  `;
  return spawnSync(process.execPath, ['--import', pathToFileURL(require.resolve('tsx')).href, '-e', script], { encoding: 'utf8', env: { ...process.env, DISPLAY: ':99' } });
}

test('asked which windows there are, the process opens the library and answers', () => {
  const { stdout, stderr } = run('new EventEmitter()');
  assert.match(stdout, /^\{"id":5,"(windows":\[.*\]|error":".+")\}$/m, stderr);
});

test('it runs only as a process of the app', () => {
  const { stderr, status } = run('null');
  assert.notEqual(status, 0);
  assert.match(stderr, /must run in a utility process/);
});
