// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// Real Mercurial repositories for the tests of hg*.ts, cut off from the computer's own settings: an empty
// HGRCPATH and a user of their own. Loading this sets them for the whole test process.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hg-test-'));
process.env.HGRCPATH = path.join(scratch, 'hgrc');
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the author of the commits the tests make, not a credential
process.env.HGUSER = 'Test <test@example.com>';
fs.writeFileSync(process.env.HGRCPATH, '');
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

const HG =
  (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, process.platform === 'win32' ? 'hg.exe' : 'hg'))
    .find((file) => fs.existsSync(file)) ?? '';
const skip = !HG && 'hg not installed';
/** For the tests that stand a shell script in for hg, or make links. */
const skipPosix = skip || (process.platform === 'win32' && 'needs a POSIX shell and links');

/**
 * Run hg in `repo`; a failure throws unless its exit code is in `allow`.
 * @param {string} repo
 * @param {string[]} args
 * @param {number[]} [allow]
 */
function hg(repo, args, allow = []) {
  const result = spawnSync(HG, ['--noninteractive', '--config=ui.merge=internal:merge', ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, HGPLAIN: '1' },
  });
  if (result.status !== 0 && !allow.includes(result.status ?? -1)) throw new Error(`hg ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

/**
 * Write files (name -> text) in `repo`, making their folders.
 * @param {string} repo
 * @param {Record<string, string>} files
 */
function write(repo, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), content);
  }
}

/** @type {(repo: string, name: string) => string} */
const read = (repo, name) => fs.readFileSync(path.join(repo, name), 'utf8');
/** @type {(repo: string, name: string) => boolean} */
const exists = (repo, name) => fs.existsSync(path.join(repo, name));

/** @typedef {import('node:test').TestContext} TestContext */

/**
 * A folder that goes when the test ends.
 * @param {TestContext} t
 */
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(scratch, 'r-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * @param {string} repo
 * @param {string} message
 * @param {Record<string, string>} [files]
 */
function commit(repo, message, files = {}) {
  write(repo, files);
  hg(repo, ['commit', '--addremove', '-m', message]);
}

/**
 * A new repository, with one commit of `files` when there are any.
 * @param {TestContext} t
 * @param {Record<string, string>} [files]
 */
function makeRepo(t, files = { 'f.txt': 'one\ntwo\nthree\n' }) {
  const repo = tempDir(t);
  hg(repo, ['init']);
  if (Object.keys(files).length) commit(repo, 'init', files);
  return repo;
}

/**
 * A repository in the middle of a merge: `f.txt` in conflict, `o.txt` changed by the other side.
 * @param {TestContext} t
 */
function mergingRepo(t) {
  const repo = makeRepo(t, { 'f.txt': '1\n', 'o.txt': 'o\n' });
  commit(repo, 'other side', { 'f.txt': '2\n', 'o.txt': 'o2\n' });
  hg(repo, ['update', '-q', '-r', '0']);
  commit(repo, 'this side', { 'f.txt': '3\n' });
  hg(repo, ['merge', '-r', '1'], [1]);
  return repo;
}

/**
 * Put a shell script before hg on PATH until the test ends: `body` runs with the arguments of the call, and
 * `"$REAL_HG" "$@"` passes it on.
 * @param {TestContext} t
 * @param {string} body
 */
function fakeHg(t, body) {
  const bin = tempDir(t);
  fs.writeFileSync(path.join(bin, 'hg'), `#!/bin/sh\nREAL_HG='${HG}'\n${body}\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  t.after(() => {
    process.env.PATH = before;
  });
}

module.exports = { skip, skipPosix, hg, write, read, exists, tempDir, commit, makeRepo, mergingRepo, fakeHg };
