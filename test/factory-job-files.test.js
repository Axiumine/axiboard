// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a factory job (src/main/factory/job-files.ts): where they live,
// the names and ids it accepts, and what it lists.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createJobFiles } = require(paths.file('src/main/factory/job-files'));

const PROJECT = '2f1c9d7e-3b4a-4c55-9e0f-1a2b3c4d5e6f';
const JOB = '007-add-csv-export';
let root;
let files;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-job-files-'));
  files = createJobFiles(root);
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

test('a job has its own folder under the root', () => {
  assert.equal(files.dir(PROJECT, JOB), path.join(root, PROJECT, JOB));
});

test('a file is written, creating the folders, and read back', () => {
  files.write(PROJECT, JOB, 'item.md', '# Item\n');
  files.write(PROJECT, JOB, 'round-1/checks.md', 'GATE: PASS\n');
  assert.equal(fs.readFileSync(path.join(root, PROJECT, JOB, 'item.md'), 'utf8'), '# Item\n');
  assert.equal(files.read(PROJECT, JOB, 'item.md'), '# Item\n');
  assert.equal(files.read(PROJECT, JOB, 'round-1/checks.md'), 'GATE: PASS\n');
});

test('writing again replaces the file whole', () => {
  files.write(PROJECT, JOB, 'spec.md', 'long first text');
  files.write(PROJECT, JOB, 'spec.md', 'short');
  assert.equal(files.read(PROJECT, JOB, 'spec.md'), 'short');
  assert.deepEqual(files.list(PROJECT, JOB), ['spec.md']);
});

test('a file that is not there reads as null, a job that is not there lists nothing', () => {
  assert.equal(files.read(PROJECT, JOB, 'spec.md'), null);
  files.write(PROJECT, JOB, 'item.md', 'x');
  assert.equal(files.read(PROJECT, JOB, 'round-1/checks.md'), null);
  assert.deepEqual(files.list(PROJECT, 'other-job'), []);
});

test('a folder where a file should be is an error, not a missing file', () => {
  fs.mkdirSync(path.join(root, PROJECT, JOB, 'spec.md'), { recursive: true });
  assert.throws(() => files.read(PROJECT, JOB, 'spec.md'), { code: 'EISDIR' });
});

test('the list has files only, sorted, with the round folders', () => {
  files.write(PROJECT, JOB, 'spec.md', 'x');
  files.write(PROJECT, JOB, 'item.md', 'x');
  files.write(PROJECT, JOB, 'round-2/diff.patch', 'x');
  files.write(PROJECT, JOB, 'round-1/checks.log', 'x');
  files.write(PROJECT, JOB, 'round-1/checks.md', 'x');
  files.write(PROJECT, JOB, 'build.json', '{}');
  const dir = files.dir(PROJECT, JOB);
  fs.mkdirSync(path.join(dir, 'empty-round'));
  fs.mkdirSync(path.join(dir, 'round-1', 'deeper'));
  fs.writeFileSync(path.join(dir, 'round-1', 'deeper', 'too-deep.md'), 'x');
  fs.writeFileSync(path.join(dir, 'Stray.TXT'), 'x');
  fs.writeFileSync(path.join(dir, 'spec.md.123.tmp'), 'x');
  assert.deepEqual(files.list(PROJECT, JOB), [
    'build.json', 'item.md', 'round-1/checks.log', 'round-1/checks.md', 'round-2/diff.patch', 'spec.md',
  ]);
});

test('an id that is not a plain word is refused everywhere', () => {
  for (const bad of ['', '..', '.', 'a/b', 'a\\b', '../x', 'a b', 'é']) {
    assert.throws(() => files.dir(bad, JOB), /Not a project id/);
    assert.throws(() => files.dir(PROJECT, bad), /Not a job id/);
    assert.throws(() => files.write(bad, JOB, 'item.md', 'x'), /Not a project id/);
    assert.throws(() => files.read(PROJECT, bad, 'item.md'), /Not a job id/);
    assert.throws(() => files.list(bad, JOB), /Not a project id/);
  }
  assert.equal(fs.readdirSync(root).length, 0);
});

test('a name outside the pattern is refused', () => {
  const bad = ['', '../item.md', '/etc/passwd', 'item', 'item.txt', 'Item.md', 'a/b/c.md', 'round-1/../x.md', 'item.md/', 'a b.md', '.md', 'a.md\n', 'round-1\\x.md'];
  for (const name of bad) {
    assert.throws(() => files.write(PROJECT, JOB, name, 'x'), /Not a job file name/, name);
    assert.throws(() => files.read(PROJECT, JOB, name), /Not a job file name/, name);
  }
  assert.equal(fs.readdirSync(root).length, 0);
});

test('the files of a job are deleted, or those of every job of a project', () => {
  files.write(PROJECT, JOB, 'item.md', 'x');
  files.write(PROJECT, 'job-2', 'round-1/checks.md', 'x');
  files.write('other', JOB, 'item.md', 'x');
  files.remove(PROJECT, JOB);
  files.remove(PROJECT, JOB);
  assert.deepEqual([files.list(PROJECT, JOB), files.list(PROJECT, 'job-2')], [[], ['round-1/checks.md']]);
  files.remove(PROJECT);
  assert.deepEqual(fs.readdirSync(root), ['other']);
  assert.throws(() => files.remove('..'), /Not a project id/);
  assert.throws(() => files.remove(PROJECT, '..'), /Not a job id/);
  assert.deepEqual(files.list('other', JOB), ['item.md']);
});
