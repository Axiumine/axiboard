// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// draft-index.ts, through the store that uses it: the list of the drafts stays right after set, remove,
// move and trash, and reads each draft file once.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDraftStore } = require(srcPaths.file('src/main/file-drafts'));
const { createFileLookup } = require(srcPaths.file('src/main/file-lookup'));

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-index-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'drafts');
  const at = (name) => path.join(home, name);
  /** Drafts of these files, written by an earlier run. */
  const earlier = (...names) => {
    const store = createDraftStore({ dir });
    for (const name of names) store.set(at(name), { content: name, base: '' });
  };
  return { dir, at, earlier };
}

const paths = async (store) => (await store.list()).map((draft) => draft.filePath);

test('a draft is read once, then the list follows what the store keeps and drops', async (t) => {
  const { dir, at, earlier } = setup(t);
  earlier('a.md', 'b.md');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a draft');
  const store = createDraftStore({ dir });
  assert.deepEqual(await paths(store), [at('a.md'), at('b.md')]);
  const read = fs.promises.readFile;
  fs.promises.readFile = () => assert.fail('a draft read again');
  t.after(() => {
    fs.promises.readFile = read;
  });
  store.set(at('c.md'), { content: 'c', base: '' });
  store.remove(at('a.md'));
  store.move(at('b.md'), at('z.md'));
  assert.deepEqual(await paths(store), [at('c.md'), at('z.md')]);
  store.removeUnder(at('c.md'));
  assert.deepEqual(await paths(store), [at('z.md')]);
});

test('what the store does while the folder is read is kept', async (t) => {
  const { dir, at, earlier } = setup(t);
  earlier('a.md', 'b.md');
  const store = createDraftStore({ dir });
  const read = fs.promises.readFile;
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let waiting;
  const reading = new Promise((resolve) => {
    waiting = resolve;
  });
  // Each file's text is read at once, and given only later: as old as the read.
  fs.promises.readFile = async (...args) => {
    const text = await read(...args);
    waiting();
    await held;
    return text;
  };
  t.after(() => {
    fs.promises.readFile = read;
  });
  const listing = store.list();
  await reading;
  store.remove(at('a.md'));
  store.remove(at('b.md'));
  store.set(at('b.md'), { content: 'again', base: '' });
  store.set(at('new.md'), { content: 'new', base: '' });
  release();
  assert.deepEqual(
    (await listing).map((draft) => draft.filePath),
    [at('b.md'), at('new.md')],
  );
});

test('a folder or a draft that cannot be read is tried again at the next list', async (t) => {
  const { dir, at, earlier } = setup(t);
  fs.writeFileSync(dir, 'a file where the folder should be');
  const store = createDraftStore({ dir });
  assert.deepEqual(await paths(store), []);
  fs.rmSync(dir);
  earlier('a.md');
  // A folder where a draft should be: not readable as a file.
  fs.mkdirSync(path.join(dir, 'blocked.json'));
  assert.deepEqual(await paths(store), [at('a.md')]);
  fs.rmdirSync(path.join(dir, 'blocked.json'));
  earlier('b.md');
  assert.deepEqual(await paths(store), [at('a.md'), at('b.md')]);
  // All read: a file added behind the store's back is no longer looked for.
  earlier('c.md');
  assert.deepEqual(await paths(store), [at('a.md'), at('b.md')]);
});

test('a draft that goes while the folder is read is no error', async (t) => {
  const { dir, earlier } = setup(t);
  earlier('a.md');
  const read = fs.promises.readFile;
  let reads = 0;
  fs.promises.readFile = async () => {
    reads++;
    throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  };
  t.after(() => {
    fs.promises.readFile = read;
  });
  const store = createDraftStore({ dir });
  assert.deepEqual(await paths(store), []);
  assert.deepEqual(await paths(store), []);
  assert.equal(reads, 1, 'the folder was read whole: not again');
});

test('a draft of a file that does not answer is listed, as one that is gone', async (t) => {
  const { dir, at, earlier } = setup(t);
  earlier('a.md');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stat = fs.promises.stat;
  let asked;
  const asking = new Promise((resolve) => {
    asked = resolve;
  });
  let end;
  fs.promises.stat = () => {
    asked();
    return new Promise((resolve, reject) => {
      end = reject;
    });
  };
  t.after(() => {
    fs.promises.stat = stat;
  });
  const listing = createDraftStore({ dir, lookup: createFileLookup({ timeoutMs: 100 }) }).list();
  await asking;
  t.mock.timers.tick(100);
  assert.deepEqual(
    (await listing).map((draft) => [draft.filePath, draft.exists]),
    [[at('a.md'), false]],
  );
  end(new Error('the system gave up'));
});

test('a draft file that is not JSON is no draft, and a move or a trash with no drafts folder is nothing', async (t) => {
  const { dir, at } = setup(t);
  const store = createDraftStore({ dir });
  store.move(at('a.md'), at('b.md'));
  store.removeUnder(at('a.md'));
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'half.json'), '{"filePath":');
  assert.deepEqual(await store.list(), []);
});
