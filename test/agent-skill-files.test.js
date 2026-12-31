// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a skill brings (src/main/agents/skill-files.ts): only texts, inside the skill's folder, within limits, and
// always ones that can be written to the disk as they are.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { isSkillPath, readSkillFiles, filesHashOf, shownFiles } = require(paths.file('src/main/agents/skill-files.ts'));

const file = (path, text = 'x') => ({ path, text });
const pathsOf = (files) => files.map((one) => one.path);

test('a file stays inside the folder of its skill', () => {
  for (const path of ['notes.md', 'LICENSE.txt', 'scripts/run.sh', 'references/Fernwood Shop (v2).md', 'a/b/c/d.json', 'examples/SKILL.md', 'app/[id]/page.tsx']) {
    assert.equal(isSkillPath(path), true, path);
  }
  const outside = ['../x', 'a/../../x', 'a/..', '/etc/hosts', 'a//b', 'a/', './x', '', 'C:\\x', 'a\\..\\b', 'C:x', 'a\0b'];
  const hidden = ['.env', 'a/.git/config', 'name.', 'name ', ' name', 'a./b'];
  const reserved = ['con', 'NUL.txt', 'a/com1', 'lpt9.md/x'];
  for (const path of [...outside, ...hidden, ...reserved, 'a'.repeat(201)]) assert.equal(isSkillPath(path), false, path);
});

test('nothing takes the place of the SKILL.md, neither a file nor a folder of that name', () => {
  for (const path of ['SKILL.md', 'skill.md', 'Skill.MD', 'skill.md/notes', 'SKILL.md/a/b', 'scripts/__pycache__/run.pyc']) assert.equal(isSkillPath(path), false, path);
});

test('the files are kept in the order of their paths, and a skill may bring none', () => {
  assert.deepEqual(readSkillFiles(undefined), []);
  assert.deepEqual(readSkillFiles([]), []);
  assert.deepEqual(pathsOf(readSkillFiles([file('z.md'), file('a/two'), file('a/one')])), ['a/one', 'a/two', 'z.md']);
  assert.deepEqual(readSkillFiles([{ path: 'a', text: '', mode: 'x' }]), [{ path: 'a', text: '' }]);
});

test('what is no file of a skill is refused with the reason', () => {
  assert.throws(() => readSkillFiles('notes.md'), /60 files at most/);
  assert.throws(() => readSkillFiles([null]), /a path that cannot be used/);
  assert.throws(() => readSkillFiles([file('../out')]), /a path that cannot be used/);
  assert.throws(() => readSkillFiles([file(7)]), /a path that cannot be used/);
  assert.throws(() => readSkillFiles([file('a.bin', 'PK\0\0')]), /a\.bin is not a text/);
  assert.throws(() => readSkillFiles([{ path: 'a.md' }]), /a\.md is not a text/);
});

test('the number of files and their length have limits', () => {
  const many = (count) => Array.from({ length: count }, (_one, at) => file(`f${at}`));
  assert.equal(readSkillFiles(many(60)).length, 60);
  assert.throws(() => readSkillFiles(many(61)), /60 files at most/);
  assert.equal(readSkillFiles([file('a', 'x'.repeat(300_000))]).length, 1);
  assert.throws(() => readSkillFiles([file('a', 'x'.repeat(300_001))]), /a is too long: 300000/);
  const full = ['a', 'b', 'c'].map((path) => file(path, 'x'.repeat(300_000)));
  assert.equal(readSkillFiles([...full, file('d', 'x'.repeat(100_000))]).length, 4);
  assert.throws(() => readSkillFiles([...full, file('d', 'x'.repeat(100_001))]), /too long: 1000000 characters/);
});

test('two files cannot have one path, whatever its case', () => {
  assert.throws(() => readSkillFiles([file('a.md'), file('a.md')]), /have the same path/);
  assert.throws(() => readSkillFiles([file('Docs/a.md'), file('docs/A.md')]), /have the same path/);
});

test('paths that a disk cannot hold together are refused', () => {
  const clash = /cannot be on one disk/;
  assert.throws(() => readSkillFiles([file('run'), file('run/fast.sh')]), clash);
  assert.throws(() => readSkillFiles([file('a/b/c'), file('a/B')]), clash);
  assert.throws(() => readSkillFiles([file('Docs/one.md'), file('docs/two.md')]), clash);
  assert.equal(readSkillFiles([file('docs/one.md'), file('docs/two.md'), file('docs.md')]).length, 3);
});

test('the hash changes with a path or a text, and is empty with no file', () => {
  const hash = filesHashOf([file('a', 'one')]);
  assert.equal(filesHashOf([]), '');
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(filesHashOf([file('a', 'one')]), hash);
  assert.notEqual(filesHashOf([file('a', 'two')]), hash);
  assert.notEqual(filesHashOf([file('b', 'one')]), hash);
});

test('a list shows each file by its path and size, without its text', () => {
  assert.deepEqual(shownFiles([file('a', 'four')]), [{ path: 'a', size: 4 }]);
});
