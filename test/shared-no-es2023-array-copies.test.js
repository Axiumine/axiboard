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
const SKIP = /(^|\/)(node_modules|__tests__|testing)\/|\.test\.tsx?$|\.generated\./;
const BANNED = /\.(toSorted|toReversed|toSpliced)\(/;

/**
 * @param {string} relative the path to walk, relative to the repository root
 * @param {string[]} out the source files found so far
 */
function walk(relative, out) {
  const full = path.join(ROOT, relative);
  if (fs.statSync(full).isDirectory()) {
    for (const name of fs.readdirSync(full)) walk(`${relative}/${name}`, out);
  } else if (SOURCE_EXTENSIONS.includes(path.extname(relative)) && !SKIP.test(relative)) out.push(relative);
  return out;
}

test('no source of shared/ or of the companion app calls a method Hermes does not have', () => {
  const found = FOLDERS.flatMap(folder => walk(folder, [])).filter(file => {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n').filter(line => !line.trimStart().startsWith('//'));
    return code.some(line => BANNED.test(line));
  });
  assert.deepEqual(found, [], 'use [...list].sort(), [...list].reverse() or slice() instead');
});
