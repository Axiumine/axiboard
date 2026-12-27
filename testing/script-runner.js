// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Runs one of the repository's scripts (scripts/*.js, *.mjs) as a command in a
// child process, with what it would write or ask of the world replaced: the
// build scripts write into the repository and run big tools, and a test must
// not. The child gets
//   - a preload (--require) made of `preload`, after NO_WRITES unless `writes` is false: every
//     write of a file is told to the parent instead of reaching the disk
//     (`result.writes`: { file, text, bytes, head } in the order they were made, `head` the first bytes of a buffer, `utf8` a small buffer read as text);
//   - for `stubs` (a map of module specifier to the source of an ES module),
//     a loader that answers an import of that specifier with the stub.
// With `electron`, the child is the app's own Electron run as Node (ELECTRON_RUN_AS_NODE), which has the
// native modules (better-sqlite3) built for it.
// The child's coverage counts for the script as for any other run: c8 reads
// NODE_V8_COVERAGE, which the child inherits.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

/** Keeps files off the disk: a write is appended, as one JSON line, to the file named by SCRIPT_RUNNER_WRITES. */
const NO_WRITES = `
(() => {
  const fs = require('node:fs');
  const { syncBuiltinESMExports } = require('node:module');
  const original = fs.writeFileSync;
  const record = (file, data) => original.call(fs, process.env.SCRIPT_RUNNER_WRITES, JSON.stringify({
    file: String(file),
    text: typeof data === 'string' ? data : null,
    bytes: data ? data.length : 0,
    head: data && typeof data !== 'string' ? [...data.subarray(0, 4)] : [],
    utf8: Buffer.isBuffer(data) && data.length < 65536 ? data.toString('utf8') : null,
  }) + '\\n', { flag: 'a' });
  fs.writeFileSync = (file, data) => record(file, data);
  fs.mkdirSync = () => undefined;
  fs.rmSync = () => undefined;
  fs.copyFileSync = (from, to) => record(to, null);
  syncBuiltinESMExports();
})();
`;

const HOOKS = `
const stubs = JSON.parse(process.env.SCRIPT_RUNNER_STUBS || '{}');
export async function resolve(specifier, context, next) {
  if (Object.hasOwn(stubs, specifier)) return { url: stubs[specifier], shortCircuit: true };
  return next(specifier, context);
}
`;

/**
 * @typedef {{ file: string, text: string | null, bytes: number, head: number[], utf8: string | null }} Write
 * @typedef {{ script: string, args?: string[], preload?: string, stubs?: Record<string, string>, writes?: boolean, env?: Record<string, string | undefined>, cwd?: string, input?: string, nodeArgs?: string[], electron?: boolean }} RunOptions
 * @param {RunOptions} options
 * @returns {{ status: number | null, stdout: string, stderr: string, writes: Write[] }}
 */
function runScript({ script, args = [], preload = '', stubs = {}, writes = true, env = {}, cwd = undefined, input = undefined, nodeArgs = [], electron = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-runner-'));
  try {
    const log = path.join(dir, 'writes.jsonl');
    fs.writeFileSync(log, '');
    const preloadFile = path.join(dir, 'preload.cjs');
    fs.writeFileSync(preloadFile, `${writes ? NO_WRITES : ''}\n${preload}\n`);
    const flags = ['--require', preloadFile];
    /** @type {Record<string, string>} */
    const stubUrls = {};
    for (const [specifier, source] of Object.entries(stubs)) {
      const file = path.join(dir, `stub-${Object.keys(stubUrls).length}.mjs`);
      fs.writeFileSync(file, source);
      stubUrls[specifier] = pathToFileURL(file).href;
    }
    if (Object.keys(stubUrls).length) {
      fs.writeFileSync(path.join(dir, 'hooks.mjs'), HOOKS);
      fs.writeFileSync(path.join(dir, 'register.mjs'), "import { register } from 'node:module';\nregister('./hooks.mjs', import.meta.url);\n");
      flags.push('--import', pathToFileURL(path.join(dir, 'register.mjs')).href);
    }
    const run = spawnSync(electron ? String(require('electron')) : process.execPath, [...flags, ...nodeArgs, script, ...args], {
      encoding: 'utf8',
      cwd,
      input,
      env: { ...process.env, ...(electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}), SCRIPT_RUNNER_WRITES: log, SCRIPT_RUNNER_STUBS: JSON.stringify(stubUrls), ...env },
    });
    /** @type {Write[]} */
    const made = fs
      .readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, writes: made };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { runScript, NO_WRITES };
