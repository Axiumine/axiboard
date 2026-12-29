// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing of the engine reaches the screen: the log, Node's warnings and the console of the bundle go to the log file.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import log from 'electron-log';
import { console as bundled } from '../../src/engine/console.ts';
import { logToFile } from '../../src/engine/quiet.ts';

test('the log goes to its file alone, and warnings with it', () => {
  const warned = [];
  const engineLog = { warn: (...data) => warned.push(data), transports: { file: { resolvePathFn: () => '' }, console: { writeFn: () => assert.fail('wrote to the console') } } };
  const proc = new EventEmitter();
  proc.on('warning', () => assert.fail('Node printed it'));
  logToFile(engineLog, '/data/server/logs/main.log', proc);
  engineLog.transports.console.writeFn();
  assert.equal(engineLog.transports.file.resolvePathFn(), '/data/server/logs/main.log');
  proc.emit('warning', 'careful');
  assert.deepEqual(warned, [['[node]', 'careful']]);
});

test("the console of the engine's bundle is the log", (t) => {
  const levels = { log: 'info', info: 'info', warn: 'warn', error: 'error', debug: 'debug', trace: 'debug' };
  const seen = [];
  for (const level of new Set(Object.values(levels))) t.mock.method(log, level, (text) => seen.push([level, text]));
  for (const method of Object.keys(levels)) bundled[method](method);
  assert.deepEqual(
    seen,
    Object.entries(levels).map(([method, level]) => [level, method]),
  );
});
