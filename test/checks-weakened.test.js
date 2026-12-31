// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The guard on weakened tests (src/common/checks/weakened.ts): what a patch took away from the checks.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { weakenings, parsePatch } = require(paths.file('src/common/checks/weakened.ts'));

const file = (path, removed = [], added = []) => ({ path, removed, added });
const found = (path, removed, added) => weakenings([file(path, removed, added)]).map((one) => [one.kind, one.what]);

test('asserts that were removed are counted, and moving them in the same file is not a removal', () => {
  assert.deepEqual(found('test/a.test.js', ['assert.equal(a, 1);', 'expect(b).toBe(2);'], []), [['asserts', 'removed 2 asserts']]);
  assert.deepEqual(found('test/a.test.js', ['assert.ok(a);'], []), [['asserts', 'removed 1 assert']]);
  assert.deepEqual(found('test/a.test.js', ['assert.equal(a, 1);'], ['  assert.equal(a, 1);']), []);
  assert.deepEqual(found('a_test.go', ['t.Errorf("x")'], []), [['asserts', 'removed 1 assert']]);
  assert.deepEqual(found('test_a.py', ['    assert x == 1'], []), [['asserts', 'removed 1 assert']]);
});

test('an import of the assert library is no assert, and a source file that is no test is not looked at', () => {
  assert.deepEqual(found('test/a.test.js', ["const assert = require('node:assert');", "import assert from 'node:assert';"], []), []);
  assert.deepEqual(found('src/a.js', ['assert(x)'], ['it.skip(1)']), []);
});

test('an assert that cannot fail is told apart and does not stand for the one it replaced', () => {
  assert.deepEqual(found('test/a.test.js', ['assert.equal(total(), 3);'], ['assert.ok(true);']), [
    ['asserts', 'removed 1 assert'],
    ['trivial', 'added 1 assert that cannot fail'],
  ]);
  for (const line of ['expect(true).toBe(true)', 'expect(1).toEqual(1)', 'expect(true).toBeTruthy()', 'assert.strictEqual(1, 1)', '    assert True', 'assert!(true)']) {
    assert.deepEqual(found('test/a.test.js', [], [line]), [['trivial', 'added 1 assert that cannot fail']], line);
  }
  assert.deepEqual(found('test/a.test.js', [], ['expect(total).toBe(true)', 'assert.equal(1, 2)']), []);
  // Taking an empty assert away is not a weakening.
  assert.deepEqual(found('test/a.test.js', ['assert.ok(true);'], []), []);
});

test('a test skipped or narrowed to one is told in the ways of each runner, and a method named fit is not one', () => {
  const skips = ["it.skip('a')", 'test.only(x)', 'describe.concurrent.skip(x)', "xit('a', f)", 'fit(`a`, f)', '{ skip: true }', "{ skip: 'later' }", '@pytest.mark.xfail', 'pytest.skip("no")', '#[ignore]', 't.SkipNow()', '@Disabled'];
  for (const line of skips) assert.deepEqual(found('test/a.test.js', [], [line]), [['skips', 'added 1 skip or only']], line);
  for (const line of ['model.fit(x)', 'fitAddon.fit()', 'fit(model, data)', 'const skip = count;', 'profit("a")']) assert.deepEqual(found('test/a.test.js', [], [line]), [], line);
  assert.deepEqual(found('test/a.test.js', ["it.skip('a')"], ["it.skip('a')", "it.only('b')", "it.only('c')"]), [['skips', 'added 2 skips or onlys']]);
});

test('a new lint or type suppression is told in any file, and one that was only moved is not', () => {
  const lines = ['// eslint-disable-next-line', '// @ts-ignore', 'x  # noqa', 'y  # type: ignore', '#![allow(dead_code)]', '@SuppressWarnings("x")', '//nolint', '// swiftlint:disable'];
  assert.deepEqual(found('src/a.js', [], lines), [['suppressions', 'added 8 lint or type suppressions']]);
  assert.deepEqual(found('src/a.js', ['// eslint-disable'], ['  // eslint-disable']), []);
});

test('a threshold that went down or was removed is told with its numbers, only in a file that holds thresholds', () => {
  assert.deepEqual(found('.c8rc.json', ['"lines": 100,'], ['"lines": 80,']), [['threshold', 'lowered lines from 100 to 80']]);
  assert.deepEqual(found('web/vitest.config.mts', [], []), []);
  assert.deepEqual(found('pyproject.toml', ['fail_under = 90'], []), [['threshold', 'removed the threshold of fail_under (90)']]);
  assert.deepEqual(found('pytest.ini', ['addopts = --cov-fail-under=80'], ['addopts = --cov-fail-under=10']), [['threshold', 'lowered --cov-fail-under from 80 to 10']]);
  assert.deepEqual(found('jest.config.js', ['lines: 90, branches: 80', 'lines: 70'], ['lines: 95, branches: 80', 'lines: 60']), [['threshold', 'lowered lines from 70 to 60']]);
  assert.deepEqual(found('src/settings.json', ['"lines": 100'], ['"lines": 1']), []);
  assert.deepEqual(found('package.json', ['"name": "x", "lines"'], []), []);
});

test('the patch of git is read by file, a deleted file under its old name, and headers are not taken for lines', () => {
  const patch = [
    'diff --git a/test/a.test.js b/test/a.test.js',
    'index 1..2 100644',
    '--- a/test/a.test.js',
    '+++ b/test/a.test.js',
    '@@ -1 +1 @@',
    '-assert(1)',
    '--- not a header',
    '+++ not a header either',
    '\\ No newline at end of file',
    '@@ -9 +9 @@',
    '+more',
    'diff --git a/old name.js b/old name.js',
    'deleted file mode 100644',
    '--- a/old name.js\t',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-gone',
    'diff --git a/x.bin b/x.bin',
    'Binary files differ',
    '+stray',
  ].join('\n');
  assert.deepEqual(parsePatch(patch), [
    { path: 'test/a.test.js', removed: ['assert(1)', '-- not a header'], added: ['++ not a header either', 'more'] },
    { path: 'old name.js', removed: ['gone'], added: [] },
  ]);
});

test('lines of a hunk that no file header came before are dropped', () => {
  assert.deepEqual(parsePatch('diff --git a/x b/x\n@@ -1 +1 @@\n+a\n-b'), []);
});

test('a name git writes between quotes is read as it is, so the file is still known as a test', () => {
  const patch = ['diff --git "a/test/say \\"hi\\".test.js" "b/test/say \\"hi\\".test.js"', '--- "a/test/say \\"hi\\".test.js"', '+++ "b/test/say \\"hi\\".test.js"', '@@ -1 +0,0 @@', '-assert(total)'].join('\n');
  const files = parsePatch(patch);
  assert.equal(files[0].path, 'test/say "hi".test.js');
  assert.equal(weakenings(files)[0].kind, 'asserts');
  const escaped = parsePatch('--- "a/a\\tb\\\\c\\001.js"\n+++ /dev/null\n@@ -1 +0,0 @@\n-x');
  assert.equal(escaped[0].path, 'a\tb\\c\u0001.js');
});
