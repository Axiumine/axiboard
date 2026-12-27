// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/page-load.ts: a window's load that fails is logged under the window's name, not left as an unhandled rejection.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const logFile = require.resolve('electron-log');
const loaderFile = srcPaths.file('src/main/app/page-load.ts');
const lines = [];

afterEach(() => {
  delete require.cache[logFile];
  delete require.cache[loaderFile];
  lines.length = 0;
});

function loader() {
  require.cache[logFile] = { id: logFile, filename: logFile, loaded: true, children: [], paths: [], exports: { warn: (...args) => lines.push(args) } };
  return require(loaderFile);
}

test('a load that fails is logged with the name of the window', async () => {
  const { logLoad } = loader();
  const err = new Error('ERR_FILE_NOT_FOUND');
  logLoad(Promise.reject(err), 'the web window');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(lines, [['[window] the web window did not load', err]]);
});

test('a load that goes through says nothing', async () => {
  const { logLoad } = loader();
  logLoad(Promise.resolve(), 'the web window');
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(lines, []);
});
