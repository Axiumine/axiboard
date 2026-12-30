// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every first-party source file carries the licence header: SPDX line, then the copyright line.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FOLDERS = ['src', 'shared/src', 'scripts', 'test', 'testing', 'companion', 'server', 'mac', 'agent-guard.js', 'btw-hook.js'];
// Frozen copies, generated files and what the build writes are not first-party source.
const SKIP = [/(^|\/)node_modules\//, /^test\/fixtures\//, /^testing\/classic\//, /\.generated\./, /^companion\/(ios|android|dist|\.expo|desktop\/out|desktop\/licenses)\//, /^companion\/modules\/[^/]+\/android\/(build|\.cxx)\//, /^server\/(dist|out|coverage)\//];
const SOURCE = /\.(ts|tsx|js|mjs|mts|cjs)$|^(companion|mac)\/.*\.(kt|swift)$/;
// What may come before the header: a #! line, and the environment Jest reads from a file's first comment alone.
const FIRST = /^#!|^\/\*\* @jest-environment /;
const SPDX = '// SPDX-License-Identifier: GPL-3.0-only';
const COPYRIGHT = '// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni';

/**
 * @param {string} relative the path to walk, relative to the repository root
 * @param {string[]} out the first-party source files found so far
 */
function walk(relative, out) {
  const full = path.join(ROOT, relative);
  if (!fs.existsSync(full)) return out;
  if (fs.statSync(full).isDirectory()) {
    if (SKIP.some((re) => re.test(`${relative}/`))) return out; // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the patterns are the test's own, over paths of this repository
    for (const name of fs.readdirSync(full)) walk(`${relative}/${name}`, out);
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored or fixed patterns with no nested repetition, over paths of this repository
  } else if (SOURCE.test(relative) && !SKIP.some((re) => re.test(relative))) out.push(relative);
  return out;
}

test('every source file starts with the GPL-3.0-only header and the copyright line', () => {
  const missing = [];
  for (const file of FOLDERS.flatMap((folder) => walk(folder, []))) {
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
    const at = FIRST.test(lines[0]) ? 1 : 0;
    if (lines[at] !== SPDX || lines[at + 1] !== COPYRIGHT) missing.push(file);
  }
  assert.deepEqual(missing, [], `these files need the two header lines:\n${SPDX}\n${COPYRIGHT}`);
});
