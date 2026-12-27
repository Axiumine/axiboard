// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-name-search.ts: the files a session names without their whole path,
// looked for in real folders: a Git checkout (what Git knows, not what it
// ignores), a plain folder (walked, minus the folders an editor leaves out),
// links, the cache of the lists and the limits of the search.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('child_process');
const { run: git } = require(srcPaths.file('git'));
const { findFilesByName, wantedSuffix, clearFileNameCache, MAX_MATCHES } = require(srcPaths.file('file-name-search'));

beforeEach(() => clearFileNameCache());

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'name-search-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(dir, rel, text = '') {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}
const relatives = (found) => found.map((match) => match.relativePath);

test('what a reference asks for is a relative path with slashes, or nothing', () => {
  assert.equal(wantedSuffix('components/ChatView.tsx'), 'components/ChatView.tsx');
  assert.equal(wantedSuffix('  .\\src\\a.ts  '), 'src/a.ts');
  assert.equal(wantedSuffix('../../up/a.ts'), 'up/a.ts');
  for (const bad of [5, null, '', '   ', '..', '/etc/hosts', '~/x', 'https://example.com/a.ts', 'c:/a.ts', 'a//b', 'a/./b', 'a/../b', 'a\0b', `${'x/'.repeat(600)}y`]) {
    assert.equal(wantedSuffix(bad), null, String(bad));
  }
});

test('a Git checkout offers what Git knows and the untracked files it does not ignore', async (t) => {
  const dir = folder(t);
  await git(['init', '-q'], dir);
  put(dir, '.gitignore', 'ignored.ts\n');
  put(dir, 'src/view.ts');
  put(dir, 'src/ignored.ts');
  put(dir, 'node_modules/pkg/view.ts');
  const found = await findFilesByName('view.ts', [dir]);
  assert.deepEqual(relatives(found), ['src/view.ts']);
  assert.equal(found[0].filePath, path.join(dir, 'src', 'view.ts'));
  assert.equal(found[0].folder, dir);
  assert.deepEqual(await findFilesByName('ignored.ts', [dir]), []);
});

test('a git that does not answer in time gives the folder no files, and is not waited for', async (t) => {
  const dir = folder(t);
  put(dir, 'a.ts');
  const children = [];
  t.mock.method(cp, 'execFile', () => {
    const child = {
      stdin: { end() {} },
      kill() {
        child.killed = true;
      },
    };
    children.push(child);
    return child;
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = findFilesByName('a.ts', [dir]);
  t.mock.timers.tick(60000);
  assert.deepEqual(await pending, [], 'the walk of a folder that stalls would stall too');
  assert.equal(children.length, 1);
  assert.equal(children[0].killed, true);
});

test('a plain folder is walked, minus the folders an editor leaves out, at a folder boundary, the shallow files first', async (t) => {
  const dir = folder(t);
  for (const rel of ['a/ChatView.tsx', 'ChatView.tsx', 'deep/er/ChatView.tsx', 'chat/MessageRows.tsx', 'node_modules/x/ChatView.tsx', '.git/ChatView.tsx', 'dist/__pycache__/ChatView.tsx']) put(dir, rel);
  assert.deepEqual(relatives(await findFilesByName('ChatView.tsx', [dir])), ['ChatView.tsx', 'a/ChatView.tsx', 'deep/er/ChatView.tsx']);
  assert.deepEqual(relatives(await findFilesByName('View.tsx', [dir])), [], 'a name ends at a folder boundary');
  assert.deepEqual(relatives(await findFilesByName('chat/MessageRows.tsx', [dir])), ['chat/MessageRows.tsx']);
});

test('the same file reached twice is listed once, and a link to a folder or to nothing is no file', { skip: process.platform === 'win32' }, async (t) => {
  const dir = folder(t);
  put(dir, 'real/x.ts');
  fs.mkdirSync(path.join(dir, 'where'));
  fs.symlinkSync(path.join(dir, 'real', 'x.ts'), path.join(dir, 'where', 'x.ts'));
  fs.mkdirSync(path.join(dir, 'folder-link'));
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'folder-link', 'y.ts'));
  fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'where', 'z.ts'));
  assert.deepEqual(relatives(await findFilesByName('x.ts', [dir])), ['real/x.ts']);
  assert.deepEqual(await findFilesByName('y.ts', [dir]), [], 'a link to a folder');
  assert.deepEqual(await findFilesByName('z.ts', [dir]), [], 'a link to nothing');
});

test('the folders searched are absolute, listed once, and neither the home folder nor the disk', async (t) => {
  const dir = folder(t);
  put(dir, 'a.ts');
  const found = await findFilesByName('a.ts', ['relative', 7, dir, dir, os.homedir(), path.parse(os.homedir()).root]);
  assert.deepEqual(relatives(found), ['a.ts']);
  assert.deepEqual(await findFilesByName('a.ts', 'not a list'), []);
  assert.deepEqual(await findFilesByName('..', [dir]), []);
});

test('at most MAX_MATCHES files are given, the first folders first', async (t) => {
  const first = folder(t);
  const second = folder(t);
  for (let i = 0; i < MAX_MATCHES + 5; i++) put(first, `d${String(i).padStart(2, '0')}/same.ts`);
  put(second, 'other/same.ts');
  const found = await findFilesByName('same.ts', [first, second]);
  assert.equal(found.length, MAX_MATCHES);
  assert.equal(
    found.every((match) => match.folder === first),
    true,
  );
});

test('a folder that cannot be read has no files, and the others are still searched', async (t) => {
  const dir = folder(t);
  put(dir, 'ok/a.ts');
  fs.mkdirSync(path.join(dir, 'locked'));
  put(dir, 'locked/a.ts');
  const real = fs.promises.readdir;
  t.mock.method(fs.promises, 'readdir', (target, ...rest) => (String(target).endsWith('locked') ? Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' })) : real.call(fs.promises, target, ...rest)));
  assert.deepEqual(relatives(await findFilesByName('a.ts', [dir])), ['ok/a.ts']);
  assert.deepEqual(await findFilesByName('a.ts', [path.join(dir, 'missing')]), []);
});

test('a list is kept for a while, and the oldest of 64 folders is forgotten', async (t) => {
  const dir = folder(t);
  put(dir, 'a.ts');
  assert.deepEqual(relatives(await findFilesByName('a.ts', [dir])), ['a.ts']);
  put(dir, 'b.ts');
  assert.deepEqual(await findFilesByName('b.ts', [dir]), [], 'the cached list does not know b.ts yet');
  clearFileNameCache();
  assert.deepEqual(relatives(await findFilesByName('b.ts', [dir])), ['b.ts']);
  const many = Array.from({ length: 70 }, (_, i) => path.join(dir, `gone-${i}`));
  assert.deepEqual(await findFilesByName('a.ts', many), []);
  put(dir, 'c.ts');
  assert.deepEqual(relatives(await findFilesByName('c.ts', [dir])), ['c.ts'], 'the first folder was dropped from the cache, so it is listed again');
});
