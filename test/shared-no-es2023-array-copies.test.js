// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The phone runs shared/ and its own code on Hermes, which has no Array.prototype.toSorted, toReversed or toSpliced: a call to
// one of them throws "undefined is not a function" there and closes the app (it did, on the Factory tab's Timeline).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const FOLDERS = ['shared/src', 'companion/src'];
const SOURCE_EXTENSIONS = ['.ts', '.tsx'];
const SKIPPED_FOLDERS = ['node_modules', '__tests__', 'testing'];
const BANNED = /\.(toSorted|toReversed|toSpliced)\(/;

/**
 * @param {string} relative the path of a source file, relative to the repository root
 * @returns {boolean} true for what the walk leaves out: the tests, the folders of tools and the generated files
 */
function skipped(relative) {
  const parts = relative.split('/');
  const name = parts[parts.length - 1];
  return parts.slice(0, -1).some((part) => SKIPPED_FOLDERS.includes(part)) || name.endsWith('.test.ts') || name.endsWith('.test.tsx') || relative.includes('.generated.');
}

/**
 * @param {string} relative the path to walk, relative to the repository root
 * @param {string[]} out the source files found so far
 */
function walk(relative, out) {
  const full = path.join(ROOT, relative);
  if (fs.statSync(full).isDirectory()) {
    for (const name of fs.readdirSync(full)) walk(`${relative}/${name}`, out);
  } else if (SOURCE_EXTENSIONS.includes(path.extname(relative)) && !skipped(relative)) out.push(relative);
  return out;
}

test('no source of shared/ or of the companion app calls a method Hermes does not have', () => {
  const found = FOLDERS.flatMap((folder) => walk(folder, [])).filter((file) => {
    const code = fs
      .readFileSync(path.join(ROOT, file), 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'));
    return code.some((line) => BANNED.test(line));
  });
  assert.deepEqual(found, [], 'use [...list].sort(), [...list].reverse() or slice() instead');
});
