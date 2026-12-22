// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Real Mercurial repositories in temporary folders for test/hg-actions*.test.js, cut off from the computer's
// own settings: an empty HGRCPATH, a user of the tests' own.
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const srcPaths = require('./paths');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-hgactions-'));
fs.writeFileSync(path.join(root, 'hgrc'), '');
process.env.HGRCPATH = path.join(root, 'hgrc');
process.env.HGUSER = 'Test <test@example.com>';
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own hg, as the app runs it
const haveHg = cp.spawnSync('hg', ['version']).status === 0;
const { runHgAction, cancelHgAction } = require(srcPaths.file('hg-actions'));

let made = 0;
const folder = (name = 'repo') => path.join(root, `${name}-${++made}`);

function hg(dir, ...args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own hg, as the app runs it
  return cp.execFileSync('hg', args, { cwd: dir, env: { ...process.env, HGPLAIN: '1' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function write(dir, file, content) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
}

const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const exists = (dir, file) => fs.existsSync(path.join(dir, file));
const node = (dir, rev = '.') => hg(dir, 'log', `--rev=${rev}`, '--template={node}');

/** Write a file, add it and commit; gives the new node. */
function commit(dir, file, content = file, message = file) {
  write(dir, file, content);
  hg(dir, 'add', file);
  hg(dir, 'commit', '-m', message, file);
  return node(dir);
}

/** A repository with one commit, `a`. */
function repo() {
  const dir = folder();
  hg(root, 'init', dir);
  commit(dir, 'a');
  return dir;
}

function clone(source) {
  const dir = folder('clone');
  hg(root, 'clone', '--quiet', source, dir);
  return dir;
}

/** Bookmarks as { name: node }. */
function marks(dir) {
  const out = hg(dir, 'bookmarks', '--template={bookmark}\t{node}\n');
  return Object.fromEntries(out.split('\n').filter(Boolean).map((line) => line.split('\t')));
}

const active = (dir) => hg(dir, 'log', '--rev=.', '--template={activebookmark}');
const status = (dir) => hg(dir, 'status');

async function ok(dir, actionId, params, options) {
  const result = await runHgAction(dir, actionId, params, options);
  assert.equal(result.error, undefined, `${actionId}: ${result.error}`);
  return result;
}

async function fails(dir, actionId, params, expected) {
  const result = await runHgAction(dir, actionId, params);
  assert.match(String(result.error), expected, `${actionId} ${JSON.stringify(params)}`);
  return result.error;
}

module.exports = {
  root, haveHg, folder, hg, write, read, exists, node, commit, repo, clone, marks, active, status, ok, fails,
  runHgAction, cancelHgAction,
};
