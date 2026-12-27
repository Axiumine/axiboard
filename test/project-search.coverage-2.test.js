// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/project-search.ts in real folders: what a plain folder lists, the files a search cannot read, a search that
// runs out of time, and the replacements that are refused, stale, overlapping or the same as what is there.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const search = require(srcPaths.file('project-search'));

function folder(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-search-cov2-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const put = (root, rel, data = '') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), data);
};
/** Makes `fs[name]` throw for a path that ends with `suffix`, and run as it did for the others. */
function failFor(t, name, suffix) {
  const real = fs[name];
  t.mock.method(fs, name, (file, ...rest) => {
    if (String(file).endsWith(suffix)) throw Object.assign(new Error(`EACCES: ${name}`), { code: 'EACCES' });
    return real.call(fs, file, ...rest);
  });
}

test('a plain folder lists its files and its links, and not a folder it cannot read', { skip: process.platform === 'win32' }, (t) => {
  const root = folder(t);
  put(root, 'a.txt', 'x');
  put(root, 'sub/b.txt', 'x');
  fs.mkdirSync(path.join(root, 'locked'));
  fs.symlinkSync(path.join(root, 'a.txt'), path.join(root, 'link.txt'));
  failFor(t, 'readdirSync', 'locked');
  assert.deepEqual(search.listFiles(root), ['a.txt', 'link.txt', 'sub/b.txt']);
});

test('a search skips what it cannot read: a file too big, a file that goes away, a link to a folder, a file nobody can open, a binary one', { skip: process.platform === 'win32' }, (t) => {
  const root = folder(t);
  put(root, 'ok.txt', 'needle');
  put(root, 'big.txt');
  fs.truncateSync(path.join(root, 'big.txt'), search.MAX_FILE_BYTES + 1);
  put(root, 'gone.txt', 'needle');
  put(root, 'private.txt', 'needle');
  put(root, 'binary.txt', Buffer.from([110, 101, 101, 100, 108, 101, 0]));
  fs.mkdirSync(path.join(root, 'real-folder'));
  fs.symlinkSync(path.join(root, 'real-folder'), path.join(root, 'folder-link.txt'));
  failFor(t, 'statSync', 'gone.txt');
  failFor(t, 'readFileSync', 'private.txt');
  const result = search.searchRoot(root, { query: 'needle' });
  assert.deepEqual(
    result.files.map((file) => file.path),
    ['ok.txt'],
  );
  assert.equal(result.matchCount, 1);
});

test('a search with no options says what is missing, and one that is out of time stops where it is', (t) => {
  const root = folder(t);
  put(root, 'a.txt', 'needle');
  assert.deepEqual(search.searchRoot(root), { ok: false, error: 'Type something to search for' });
  const late = search.searchRoot(root, { query: 'needle' }, { deadline: Date.now() - 1000 });
  assert.deepEqual([late.ok, late.timedOut, late.limitHit, late.fileCount], [true, true, true, 0]);
});

test('a search is refused for a path that is a file, not a folder', async (t) => {
  const root = folder(t);
  put(root, 'a.txt');
  assert.deepEqual(await search.search(path.join(root, 'a.txt'), { query: 'a' }), { ok: false, error: 'Folder not found' });
});

test('a replacement is refused for a pattern that is not one, and for no files at all', (t) => {
  const root = folder(t);
  put(root, 'a.txt', 'foo');
  assert.equal(search.replaceInRoot(root, { query: '(', isRegex: true }).ok, false);
  assert.deepEqual(search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: 'a.txt' }), { ok: true, replaced: 0, files: 0, skipped: [] });
  assert.deepEqual(search.replaceInRoot(root, { query: 'foo', files: [{ path: 'a.txt' }] }), { ok: true, replaced: 1, files: 1, skipped: [] });
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), '', 'with no replacement given the match is deleted');
});

test('a replacement names why a file is left alone: outside the folder, not text, or not UTF-8', { skip: process.platform === 'win32' }, (t) => {
  const root = folder(t);
  const outside = folder(t);
  put(outside, 'secret.txt', 'foo');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'escape.txt'));
  put(root, 'binary.txt', Buffer.from([102, 111, 111, 0]));
  put(root, 'latin.txt', Buffer.from([102, 111, 111, 255, 254]));
  const reasons = {
    [path.relative(root, path.join(outside, 'secret.txt'))]: 'Not a file of this folder',
    [path.join(outside, 'secret.txt')]: 'Not a file of this folder',
    'a\0b': 'Not a file of this folder',
    '': 'Not a file of this folder',
    5: 'Not a file of this folder',
    '.': 'Not a file of this folder',
    'escape.txt': 'Not a file of this folder',
    'binary.txt': 'Not a text file, too big, or gone',
    'latin.txt': 'Not UTF-8 text',
  };
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [...Object.keys(reasons), 'missing.txt'].map((target) => ({ path: target === '5' ? 5 : target })) });
  const said = Object.fromEntries(result.skipped.map((skip) => [skip.path, skip.reason]));
  for (const [target, reason] of Object.entries(reasons)) assert.equal(said[target], reason, JSON.stringify(target));
  assert.match(said['missing.txt'], /ENOENT/);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a file the test made, not a secret
  assert.equal(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8'), 'foo');
  assert.equal(result.replaced, 0);
});

test('a match that moved is left alone and counted as changed since the search, one or several', (t) => {
  const root = folder(t);
  put(root, 'one.txt', 'foo bar\nsecond foo\n');
  put(root, 'two.txt', 'foo\n');
  const edit = (rel, matches) => ({ path: rel, matches });
  const result = search.replaceInRoot(root, {
    query: 'foo',
    replace: 'X',
    files: [
      edit('one.txt', [
        { line: 1, column: 0, text: 'foo' },
        { line: 9, column: 0, text: 'foo' },
      ]),
      edit('two.txt', [
        { line: 'x', column: 0, text: 'foo' },
        { line: 1, column: 1.5, text: 'foo' },
        { line: 1, column: 1, text: 'foo' },
        { line: 0, column: 0, text: 'foo' },
      ]),
    ],
  });
  assert.deepEqual(
    result.skipped.map((skip) => skip.reason),
    ['1 match changed since the search', '4 matches changed since the search'],
  );
  assert.equal(fs.readFileSync(path.join(root, 'one.txt'), 'utf8'), 'X bar\nsecond foo\n');
  assert.equal(fs.readFileSync(path.join(root, 'two.txt'), 'utf8'), 'foo\n');
  assert.deepEqual([result.replaced, result.files], [1, 1]);
});

test('two replacements of the same place count once, and one that changes nothing leaves the file as it is', (t) => {
  const root = folder(t);
  put(root, 'a.txt', 'foo\n');
  put(root, 'same.txt', 'foo\n');
  const twice = search.replaceInRoot(root, {
    query: 'foo',
    replace: 'bar',
    files: [
      {
        path: 'a.txt',
        matches: [
          { line: 1, column: 0, text: 'foo' },
          { line: 1, column: 0, text: 'foo' },
        ],
      },
    ],
  });
  assert.deepEqual([twice.replaced, twice.files], [1, 1]);
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'bar\n');
  const before = fs.statSync(path.join(root, 'same.txt')).mtimeMs;
  const same = search.replaceInRoot(root, { query: 'foo', replace: 'foo', files: [{ path: 'same.txt' }] });
  assert.deepEqual([same.replaced, same.files, same.skipped], [0, 0, []]);
  assert.equal(fs.statSync(path.join(root, 'same.txt')).mtimeMs, before);
});
