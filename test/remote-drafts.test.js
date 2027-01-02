// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unsaved text of a file for a paired device (src/main/remote-drafts.ts), over the real store of the drafts.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteDrafts, draftId, pathOfPlace } = require(srcPaths.file('remote-drafts'));
const { createDraftStore } = require(srcPaths.file('file-drafts'));

function world(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-drafts-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'shop');
  const outside = path.join(dir, 'notes.md');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'cart.ts'), 'one\n');
  fs.writeFileSync(outside, 'notes\n');
  const drafts = createDraftStore({ dir: path.join(dir, 'drafts') });
  const told = [];
  const methods = createRemoteDrafts({ drafts, roots: () => [root], isListed: (file) => file === outside, tell: (change) => told.push(change) });
  const api = createRemoteApi({ getHandler: () => null, localMethods: methods });
  const call = async (method, ...params) => {
    const { result, error } = await api.call(method, params);
    assert.equal(error, undefined);
    return result;
  };
  return { dir, root, outside, drafts, told, api, call, cart: { root, relativePath: 'src/cart.ts' }, file: path.join(root, 'src', 'cart.ts') };
}

test('what a device keeps is the draft the editors of the computer find, and the other way round', async (t) => {
  const { call, drafts, told, cart, file } = world(t);
  assert.deepEqual(await call('get-file-draft', cart), { ok: true, id: draftId(file), draft: null });
  const kept = await call('save-file-draft', cart, { content: 'two\n', base: 'one\n', seen: null });
  assert.equal(kept.ok, true);
  assert.equal(drafts.get(file).content, 'two\n');
  assert.equal(drafts.get(file).base, 'one\n');
  assert.deepEqual(told, [{ filePath: file, state: 'dirty', content: 'two\n', base: 'one\n' }]);
  assert.deepEqual((await call('get-file-draft', cart)).draft, { content: 'two\n', base: 'one\n', stamp: kept.stamp });
});

test('a newer draft is neither written over nor dropped by a device that did not see it', async (t) => {
  const { call, drafts, told, cart, file } = world(t);
  drafts.set(file, { content: 'typed on the computer', base: 'one\n' });
  const { stamp } = (await call('get-file-draft', cart)).draft;
  for (const seen of [null, undefined, '2020-01-01T00:00:00.000Z']) {
    assert.equal((await call('save-file-draft', cart, { content: 'old', base: 'one\n', seen })).code, 'CHANGED');
    assert.equal((await call('drop-file-draft', cart, seen)).code, 'CHANGED');
  }
  assert.equal(drafts.get(file).content, 'typed on the computer');
  assert.deepEqual(told, []);
  assert.equal((await call('save-file-draft', cart, { content: 'typed on both', base: 'one\n', seen: stamp })).ok, true);
  assert.equal(drafts.get(file).content, 'typed on both');
});

test('a draft written while a drop reads the file stays', async (t) => {
  const { call, drafts, cart, file } = world(t);
  drafts.set(file, { content: 'first', base: 'one\n' });
  const { stamp } = (await call('get-file-draft', cart)).draft;
  await new Promise((resolve) => setTimeout(resolve, 2));
  const dropping = call('drop-file-draft', cart, stamp);
  await Promise.resolve();
  drafts.set(file, { content: 'typed meanwhile', base: 'one\n' });
  assert.equal((await dropping).code, 'CHANGED');
  assert.equal(drafts.get(file).content, 'typed meanwhile');
});

test('a dropped draft leaves the other editors with the file as it is on disk', async (t) => {
  const { call, drafts, told, cart, file } = world(t);
  const { stamp } = await call('save-file-draft', cart, { content: 'two\n', base: 'one\n' });
  fs.writeFileSync(file, 'two\n');
  assert.deepEqual(await call('drop-file-draft', cart, stamp), { ok: true, stamp: null });
  assert.equal(drafts.get(file), null);
  assert.deepEqual(told.at(-1), { filePath: file, state: 'clean', content: 'two\n' });
  assert.deepEqual(await call('drop-file-draft', cart), { ok: true, stamp: null });
});

test('the unsaved text of a file that is gone is still there to read, and to lose', async (t) => {
  const { call, drafts, told, cart, file } = world(t);
  drafts.set(file, { content: 'two\n', base: 'one\n' });
  fs.rmSync(file);
  const { draft } = await call('get-file-draft', cart);
  assert.equal(draft.content, 'two\n');
  assert.equal((await call('drop-file-draft', cart, draft.stamp)).ok, true);
  assert.deepEqual(told.at(-1), { filePath: file, state: 'clean' });
});

test('a draft kept under the name of a link is found, and goes on under it', { skip: process.platform === 'win32' }, async (t) => {
  const { dir, drafts, root } = world(t);
  const linked = path.join(dir, 'linked');
  fs.symlinkSync(root, linked);
  const methods = createRemoteDrafts({ drafts, roots: () => [linked], isListed: () => false, tell: () => {} });
  const place = { root: linked, relativePath: 'src/cart.ts' };
  const named = path.join(linked, 'src', 'cart.ts');
  drafts.set(named, { content: 'from the Git tab', base: 'one\n' });
  const { draft } = methods['get-file-draft'](null, place);
  assert.equal(draft.content, 'from the Git tab');
  assert.equal(methods['save-file-draft'](null, place, { content: 'more', base: 'one\n', seen: draft.stamp }).ok, true);
  assert.equal(drafts.get(named).content, 'more');
});

test('only a file the device may read has a draft for it', async (t) => {
  const { call, api, dir, root, outside, drafts } = world(t);
  const hidden = path.join(dir, 'secret.txt');
  fs.writeFileSync(hidden, 'x');
  fs.symlinkSync(hidden, path.join(root, 'out.txt'));
  drafts.set(hidden, { content: 'never told', base: '' });
  for (const place of [{ root: dir, relativePath: 'secret.txt' }, { listed: hidden }, { root, relativePath: 'out.txt' }, { root, relativePath: '../secret.txt' }, { root, relativePath: '../gone.txt' }]) {
    assert.equal((await call('get-file-draft', place)).ok, false);
    assert.equal((await call('save-file-draft', place, { content: 'a', base: '' })).ok, false);
    assert.equal((await call('drop-file-draft', place, null)).ok, false);
  }
  assert.equal((await call('save-file-draft', { listed: outside }, { content: 'more notes', base: 'notes\n' })).ok, true);
  for (const params of [[], [{ root }], [{ listed: 'notes.md' }], [{ root, relativePath: 'a', listed: outside }]]) {
    assert.match((await api.call('get-file-draft', params)).error, /Wrong parameter/);
  }
});

test('the list has the drafts of the files a device may open, each by the deepest folder that holds it', async (t) => {
  const { dir, root, outside, drafts, file } = world(t);
  const inner = path.join(root, 'src');
  const methods = createRemoteDrafts({ drafts, roots: () => [root, inner], isListed: (each) => each === outside, tell: () => {} });
  drafts.set(file, { content: 'a', base: '' });
  drafts.set(path.join(root, 'gone.md'), { content: 'b', base: '' });
  drafts.set(outside, { content: 'c', base: '' });
  drafts.set(path.join(dir, 'hidden.md'), { content: 'd', base: '' });
  const listed = await methods['list-file-drafts']();
  assert.deepEqual(
    listed.map(({ place, filename, exists }) => [place, filename, exists]),
    [
      [{ listed: outside }, 'notes.md', true],
      [{ root, relativePath: 'gone.md' }, 'gone.md', false],
      [{ root: inner, relativePath: 'cart.ts' }, 'cart.ts', true],
    ],
  );
  assert.equal(listed[0].id, draftId(outside));
  assert.match(listed[0].updatedAt, /^\d{4}-/);
});

test('a draft with no date, one that does not answer, one too large and one that cannot be written', async () => {
  const filePath = path.resolve('/notes.md');
  const place = { listed: filePath };
  let draft = { filePath, content: 'a', base: '' };
  const drafts = {
    get: () => draft,
    set: () => ({ ok: false, error: 'The disk is full' }),
    remove: () => {},
    list: async () => [{ filePath, updatedAt: undefined, exists: false, unreachable: true }],
  };
  const methods = createRemoteDrafts({ drafts, roots: () => [], isListed: () => true, tell: () => assert.fail('nothing was kept') });
  assert.equal(methods['get-file-draft'](null, place).draft.stamp, 'undated');
  assert.deepEqual(methods['save-file-draft'](null, place, { content: 'b', base: '', seen: 'undated' }), { ok: false, error: 'The disk is full' });
  const [listed] = await methods['list-file-drafts']();
  assert.equal(listed.unreachable, true);
  assert.equal(listed.updatedAt, null);
  draft = { filePath, content: 'a'.repeat(2_000_001), base: '' };
  assert.equal(methods['get-file-draft'](null, place).code, 'TOO_LARGE');
});

test('a place is a file only when a device may read it', (t) => {
  const { root, outside, file, dir, cart } = world(t);
  const may = { roots: () => [root], isListed: (asked) => asked === outside };
  assert.equal(pathOfPlace(may, cart), file);
  assert.equal(pathOfPlace(may, { listed: outside }), outside);
  assert.equal(pathOfPlace(may, { listed: file }), null);
  assert.equal(pathOfPlace(may, { root: dir, relativePath: 'notes.md' }), null);
});
