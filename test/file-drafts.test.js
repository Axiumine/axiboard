// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDraftStore } = require(srcPaths.file('file-drafts'));

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'file-drafts-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'drafts');
  return { home, dir, store: createDraftStore({ dir }) };
}

test('a draft is found again by a new store, as after a restart', async (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  assert.equal(store.get(filePath), null);
  assert.deepEqual(store.set(filePath, { content: 'typed', base: 'saved' }), { ok: true });
  store.set(filePath, { content: 'typed more', base: 'saved' });
  const again = createDraftStore({ dir });
  assert.equal(again.get(filePath).content, 'typed more');
  assert.equal(again.get(filePath).base, 'saved');
  assert.deepEqual(
    (await again.list()).map((d) => [d.filePath, d.exists]),
    [[filePath, false]],
  );
  fs.writeFileSync(filePath, 'saved');
  assert.equal((await again.list())[0].exists, true);
  assert.equal(fs.readdirSync(dir).length, 1, 'no temporary file left');
  again.remove(filePath);
  assert.equal(again.get(filePath), null);
  assert.deepEqual(await again.list(), []);
});

test('a draft says that the user picked its kind of line end, and says nothing of it otherwise', (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  store.set(filePath, { content: 'a\r\n', base: 'a\n', eolChosen: true });
  assert.equal(createDraftStore({ dir }).get(filePath).eolChosen, true);
  store.set(filePath, { content: 'a\r\n', base: 'a\n', eolChosen: 'yes' });
  assert.equal('eolChosen' in store.get(filePath), false);
});

test('drafts are readable by their owner alone', { skip: process.platform === 'win32' }, (t) => {
  const { home, dir, store } = setup(t);
  store.set(path.join(home, 'local.sh'), { content: 'x', base: '' });
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, fs.readdirSync(dir)[0])).mode & 0o777, 0o600);
});

test('a path that is not absolute, or content that is not text, is refused', (t) => {
  const { home, store } = setup(t);
  assert.equal(store.set('a.txt', { content: 'x' }).ok, false);
  assert.equal(store.set(path.join(home, 'a.txt'), { content: null }).ok, false);
  assert.equal(store.get('a.txt'), null);
});

test('a draft that cannot be written is remembered until one is, or it is dropped', (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  // A file where the folder should be.
  fs.writeFileSync(dir, '');
  const result = store.set(filePath, { content: 'x', base: '' });
  assert.equal(result.ok, false);
  assert.ok(result.error);
  assert.deepEqual(store.failed(), [filePath]);
  fs.rmSync(dir);
  assert.equal(store.set(filePath, { content: 'x', base: '' }).ok, true);
  assert.deepEqual(store.failed(), []);
});

test('drafts follow a file or folder renamed, moved or trashed', async (t) => {
  const { home, store } = setup(t);
  const at = (...parts) => path.join(home, ...parts);
  for (const file of [at('src', 'a.js'), at('src', 'deep', 'b.js'), at('src-old', 'c.js')]) {
    store.set(file, { content: file, base: '' });
  }
  const names = async () => (await store.list()).map((d) => d.filePath).sort();
  store.follow({ ok: true, action: 'rename', filePath: at('src'), newFilePath: at('lib') });
  assert.deepEqual(await names(), [at('lib', 'a.js'), at('lib', 'deep', 'b.js'), at('src-old', 'c.js')].sort());
  assert.equal(store.get(at('lib', 'a.js')).content, at('src', 'a.js'));
  store.follow({ ok: true, action: 'move', cancelled: true, filePath: at('lib'), newFilePath: at('x') });
  assert.equal((await names()).length, 3);
  store.follow({ ok: true, action: 'trash', filePath: at('lib', 'deep') });
  assert.deepEqual(await names(), [at('lib', 'a.js'), at('src-old', 'c.js')].sort());
  store.follow({ ok: true, action: 'trash-many', changes: [{ filePath: at('lib') }, { filePath: at('src-old', 'c.js') }] });
  assert.deepEqual(await names(), []);
});

test('trashing several files reads the drafts once, not once for each file', async (t) => {
  const { home, dir, store } = setup(t);
  const at = (...parts) => path.join(home, ...parts);
  const files = ['a', 'b', 'c', 'd'].map((name) => at('lib', `${name}.js`));
  for (const file of files) store.set(file, { content: file, base: '' });
  store.set(at('keep.js'), { content: 'kept', base: '' });
  const readFileSync = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (file, ...rest) => {
    if (path.dirname(String(file)) === dir) reads++;
    return readFileSync(file, ...rest);
  };
  t.after(() => {
    fs.readFileSync = readFileSync;
  });
  store.follow({ ok: true, action: 'trash-many', changes: [{ filePath: files[0] }, { filePath: files[1] }, { filePath: at('lib') }, { filePath: at('nothing') }] });
  assert.equal(reads, 5, 'each of the five drafts once');
  assert.deepEqual(
    (await store.list()).map((d) => d.filePath),
    [at('keep.js')],
  );
  reads = 0;
  store.follow({ ok: true, action: 'trash-many', changes: [] });
  assert.equal(reads, 0, 'no change, nothing to read');
});

const nameOf = (filePath) => `${crypto.createHash('sha256').update(filePath).digest('hex')}.json`;

test('a draft with no base is kept with an empty one, and a store with no folder yet lists nothing', async (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  assert.deepEqual(await store.list(), []);
  assert.equal(store.set(filePath, { content: 'typed' }).ok, true);
  assert.equal(store.get(filePath).base, '');
  assert.equal(store.set(filePath, { content: 'typed', base: 7 }).ok, true);
  assert.equal(store.get(filePath).base, '');
  fs.writeFileSync(path.join(dir, 'stray.json'), 'null');
  assert.equal(store.get(filePath).content, 'typed');
  assert.deepEqual(
    (await store.list()).map((d) => d.filePath),
    [filePath],
  );
});

test('a draft file that holds null is no draft', (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, nameOf(filePath)), 'null');
  assert.equal(store.get(filePath), null);
});

test('removing, moving or trashing what is not an absolute path touches nothing', async (t) => {
  const { home, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  store.set(filePath, { content: 'x', base: '' });
  store.remove('a.txt');
  store.remove(null);
  store.move(filePath, 'relative.txt');
  store.removeUnder('a.txt');
  store.follow({ ok: true, action: 'trash-many' });
  assert.deepEqual(
    (await store.list()).map((d) => d.filePath),
    [filePath],
  );
  assert.equal(store.get(filePath).content, 'x');
});

test('a draft that cannot be removed is left where it is, with no error', { skip: process.platform === 'win32' }, (t) => {
  const { home, dir, store } = setup(t);
  const stuck = path.join(home, 'stuck.txt');
  fs.mkdirSync(path.join(dir, nameOf(stuck)), { recursive: true });
  assert.doesNotThrow(() => store.remove(stuck));
  assert.equal(fs.statSync(path.join(dir, nameOf(stuck))).isDirectory(), true);
});

test('a draft read back holds only what a draft holds, with its date when that is a text', (t) => {
  const { home, dir, store } = setup(t);
  const filePath = path.join(home, 'a.txt');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, nameOf(filePath)), JSON.stringify({ filePath, content: 'c', base: '' }));
  assert.deepEqual(store.get(filePath), { filePath, content: 'c', base: '' });
  fs.writeFileSync(path.join(dir, nameOf(filePath)), JSON.stringify({ filePath, content: 'c', base: '', updatedAt: 5, other: 1 }));
  assert.deepEqual(store.get(filePath), { filePath, content: 'c', base: '' });
});
