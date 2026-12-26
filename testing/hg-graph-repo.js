// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Throwaway Mercurial repositories for the hg-graph tests: real hg, with none of the computer's own settings.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/find-binary')} */
const { findBinary } = require(srcPaths.file('find-binary'));
const HG = findBinary(process.platform === 'win32' ? 'hg.exe' : 'hg');

const AUTHOR = 'Ann Lee <ann@example.com>';
const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hg-graph-')));
const hgrc = path.join(scratch, 'hgrc');
fs.writeFileSync(hgrc, '');
process.env.HGRCPATH = hgrc;
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the author of the commits the tests make, not a credential
process.env.HGUSER = AUTHOR;

const skip = HG ? false : 'hg not installed';
let count = 0;

/**
 * Run hg in `cwd`; a failure of the setup is the test's failure.
 * @param {string} cwd
 * @param {...string} args
 */
function hg(cwd, ...args) {
  const done = spawnSync(String(HG), args, { cwd, encoding: 'utf8', env: { ...process.env, HGPLAIN: '1', HGENCODING: 'utf-8' } });
  if (done.status !== 0) throw new Error(`hg ${args.join(' ')} failed: ${done.stderr || done.stdout}`);
  return done.stdout.trim();
}

function folder() {
  count += 1;
  const dir = path.join(scratch, `repo-${count}`);
  fs.mkdirSync(dir);
  return dir;
}

/**
 * A new repository; `config` are `--config` values of `hg init`.
 * @param {...string} config
 */
function newRepo(...config) {
  const dir = folder();
  hg(dir, 'init', ...config.map((value) => `--config=${value}`), '.');
  return dir;
}

/**
 * @param {string} dir
 * @param {string} name
 * @param {string} content
 */
function write(dir, name, content) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

/** @type {(dir: string, rev?: string) => string} */
const nodeOf = (dir, rev = '.') => hg(dir, 'log', '--hidden', `--rev=${rev}`, '--template={node}');

/**
 * Write the files, add the new ones and commit at `date` seconds; gives the commit's node.
 * @param {string} dir
 * @param {string} message
 * @param {{ files?: Record<string, string>, date?: number, args?: string[] }} [options]
 */
function commit(dir, message, { files = {}, date = 1000, args = [] } = {}) {
  for (const [name, content] of Object.entries(files)) write(dir, name, content);
  hg(dir, 'addremove', '--quiet');
  hg(dir, 'commit', '--quiet', '--message', message, '--date', `${date} 0`, ...args);
  return nodeOf(dir);
}

const cleanup = () => fs.rmSync(scratch, { recursive: true, force: true });

module.exports = { AUTHOR, hgrc, skip, hg, folder, newRepo, write, commit, nodeOf, cleanup };
