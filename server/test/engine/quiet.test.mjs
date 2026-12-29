// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing of the engine reaches the screen: the log, Node's warnings and the console of the bundle go to the log file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import log from 'electron-log';
import { console as bundled } from '../../src/engine/console.ts';
import { logToFile } from '../../src/engine/quiet.ts';

test('the log goes to its file alone, and warnings with it', () => {
  const warned = [];
  const named = [];
  const engineLog = { warn: (...data) => warned.push(data), transports: { file: { resolvePathFn: () => '', setAppName: (name) => named.push(name) }, console: { writeFn: () => assert.fail('wrote to the console') } } };
  const proc = new EventEmitter();
  proc.on('warning', () => assert.fail('Node printed it'));
  logToFile(engineLog, '/data/server/logs/main.log', proc);
  engineLog.transports.console.writeFn();
  assert.equal(engineLog.transports.file.resolvePathFn(), '/data/server/logs/main.log');
  assert.deepEqual(named, ['axiboard-server']);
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

test('the log is written from a folder with no package.json, as an installed server is started', (t) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-log-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const require = createRequire(import.meta.url);
  const file = path.join(made, 'main.log');
  const script = `
    import log from ${JSON.stringify(pathToFileURL(require.resolve('electron-log')).href)};
    import { logToFile } from ${JSON.stringify(new URL('../../src/engine/quiet.ts', import.meta.url).href)};
    logToFile(log, ${JSON.stringify(file)});
    log.info('written');
  `;
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(require.resolve('tsx')).href, '--input-type=module', '-e', script], { cwd: made, encoding: 'utf8', env: { HOME: made, PATH: process.env.PATH } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(fs.readFileSync(file, 'utf8'), /written/);
});
