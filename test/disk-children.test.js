// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createChildren } = require(srcPaths.file('disk-usage'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-disk-children-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dir = (...parts) => {
    const p = path.join(temp, ...parts);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { temp, dir };
}

/** A lister over `folders` whose du says what `sizes` says; `clock.now` is the time. */
function lister({ folders, mounts, sizes = new Map(), clock = { now: 1000 }, calls = [], maxEntries }) {
  return createChildren({
    maxEntries,
    folders: () => folders,
    mounts,
    sizesOf: async (dirs) => { calls.push(dirs); return new Map(dirs.map(d => [d, sizes.get(d) ?? 0])); },
    now: () => clock.now,
  });
}

test('the ten largest entries, folders and files, with the rest summed up', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const sizes = new Map();
  for (let i = 1; i <= 12; i++) sizes.set(dir('p', `d${String(i).padStart(2, '0')}`), i * 1000);
  fs.writeFileSync(path.join(root, 'big.bin'), Buffer.alloc(64 * 1024));
  const { children } = lister({ folders: [root], sizes });
  const answer = await children(root);
  assert.equal(answer.ok, true);
  assert.equal(answer.path, root);
  assert.equal(answer.entries.length, 10);
  assert.equal(answer.entries[0].name, 'big.bin', 'a file can be the largest');
  assert.equal(answer.entries[0].isDir, false);
  assert.ok(answer.entries[0].bytes >= 64 * 1024);
  assert.deepEqual(answer.entries.slice(1, 4).map(e => e.name), ['d12', 'd11', 'd10']);
  assert.equal(answer.entries[1].isDir, true);
  assert.equal(answer.entries[1].hasProjects, undefined);
  assert.deepEqual(answer.others, { count: 3, bytes: 3000 + 2000 + 1000 });
});

test('asked for more, a folder lists as many entries as asked, from the same measurement', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const sizes = new Map();
  for (let i = 1; i <= 25; i++) sizes.set(dir('p', `d${String(i).padStart(2, '0')}`), i * 1000);
  const calls = [];
  const { children } = lister({ folders: [root], sizes, calls });
  assert.deepEqual((await children(root)).others, { count: 15, bytes: 120_000 });
  const more = await children(root, { limit: 22 });
  assert.equal(more.entries.length, 22);
  assert.deepEqual(more.entries.slice(9, 12).map(e => e.name), ['d16', 'd15', 'd14']);
  assert.deepEqual(more.others, { count: 3, bytes: 6000 });
  const all = await children(root, { limit: 500 });
  assert.equal(all.entries.length, 25);
  assert.deepEqual(all.others, { count: 0, bytes: 0 });
  assert.equal(calls.length, 1, 'measured once');
  for (const bad of [0, -1, 1.5, Number.NaN, '50', null, undefined]) {
    assert.equal((await children(root, { limit: bad })).entries.length, 10, String(bad));
  }
});

test('folders with a great many entries do not pile up in the kept answers', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const [a, b] = [dir('p', 'a'), dir('p', 'b')];
  for (let i = 0; i < 4; i++) { fs.writeFileSync(path.join(a, `f${i}`), 'x'); fs.writeFileSync(path.join(b, `f${i}`), 'x'); }
  const calls = [];
  const { children } = lister({ folders: [root], calls, maxEntries: 6 });
  await children(a);
  await children(a);
  assert.equal(calls.length, 1, 'kept');
  await children(b);
  await children(b);
  assert.equal(calls.length, 2, 'kept too');
  await children(a);
  assert.equal(calls.length, 3, 'the first made room for the second');
});

test('entries of the same size come in the order of their names, and links are left out', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  dir('p', 'b');
  dir('p', 'a');
  fs.symlinkSync(path.join(root, 'a'), path.join(root, 'link'));
  const answer = await lister({ folders: [root] }).children(root);
  assert.deepEqual(answer.entries.map(e => e.name), ['a', 'b']);
});

test('a folder that holds a project says so, in the entries shown', async (t) => {
  const { dir } = fixture(t);
  const disk = dir('disk');
  const project = dir('disk', 'work', 'p');
  dir('disk', 'other');
  fs.writeFileSync(path.join(disk, 'file.txt'), 'x');
  const answer = await lister({ folders: [project], mounts: () => [disk] }).children(disk);
  const byName = Object.fromEntries(answer.entries.map(e => [e.name, e]));
  assert.equal(byName.work.hasProjects, true);
  assert.equal(byName.other.hasProjects, undefined);
  assert.equal(byName['file.txt'].hasProjects, undefined);
});

test('only a folder of a project, or on a disk, can be opened', async (t) => {
  const { dir, temp } = fixture(t);
  const root = dir('p');
  const inner = dir('p', 'repos', 'app');
  const disk = dir('disk');
  const outside = dir('elsewhere');
  const calls = [];
  const { children } = lister({ folders: [root], mounts: async () => [disk, path.join(temp, 'not-a-disk')], calls });
  assert.equal((await children(inner)).ok, true, 'inside a project');
  assert.equal((await children(disk)).ok, true, 'a disk');
  assert.equal((await children(path.join(disk, 'sub-that-is-not-there'))).ok, false);
  for (const bad of [outside, temp, path.join(root, '..'), path.join(root, '..', 'elsewhere'), 'relative/path', '', null, undefined, 42]) {
    const refused = await children(bad);
    assert.equal(refused.ok, false, String(bad));
    assert.deepEqual(refused.entries, []);
    assert.deepEqual(refused.others, { count: 0, bytes: 0 });
  }
  assert.equal((await children(outside)).path, outside);
  assert.equal((await children(42)).path, '');
});

test('without mounts, or when listing them fails, no disk can be opened', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const disk = dir('disk');
  assert.equal((await lister({ folders: [root] }).children(disk)).ok, false);
  assert.equal((await lister({ folders: [root], mounts: async () => { throw new Error('no disks'); } }).children(disk)).ok, false);
});

test('a folder that cannot be read is refused', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  t.mock.method(fs.promises, 'readdir', async () => { throw new Error('denied'); });
  const answer = await lister({ folders: [root] }).children(root);
  assert.equal(answer.ok, false);
  assert.equal(answer.path, root);
});

test('a file that cannot be stat is unknown, and sorts last', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  fs.writeFileSync(path.join(root, 'a.bin'), 'x');
  const sub = dir('p', 'sub');
  t.mock.method(fs.promises, 'lstat', async () => { throw new Error('gone'); });
  const answer = await lister({ folders: [root], sizes: new Map([[sub, 5]]) }).children(root);
  assert.deepEqual(answer.entries.map(e => [e.name, e.bytes]), [['sub', 5], ['a.bin', null]]);
  assert.deepEqual(answer.others, { count: 0, bytes: 0 });
});

test('on Windows a file takes its size, which has no blocks', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  fs.writeFileSync(path.join(root, 'a.bin'), Buffer.alloc(1234));
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', original));
  const answer = await lister({ folders: [root] }).children(root);
  assert.equal(answer.entries[0].bytes, 1234);
});

test('answers are kept for ten minutes, and force measures again', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  dir('p', 'sub');
  const clock = { now: 1000 };
  const calls = [];
  const { children, forget } = lister({ folders: [root], clock, calls });
  await children(root);
  await children(root);
  assert.equal(calls.length, 1, 'kept');
  clock.now += 9 * 60 * 1000;
  await children(root);
  assert.equal(calls.length, 1, 'still fresh');
  clock.now += 2 * 60 * 1000;
  await children(root);
  assert.equal(calls.length, 2, 'old');
  await children(root, { force: true });
  assert.equal(calls.length, 3, 'force');
  await children(root, { force: false });
  assert.equal(calls.length, 3);
  forget();
  await children(root);
  assert.equal(calls.length, 4, 'forgotten');
});

test('two questions for the same folder at once are one measurement', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  dir('p', 'sub');
  const calls = [];
  const { children } = lister({ folders: [root], calls });
  const [a, b] = await Promise.all([children(root), children(root, { limit: 50 })]);
  assert.deepEqual(a, b);
  assert.equal(calls.length, 1);
});

test('after 200 folders the kept answers start over', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const subs = Array.from({ length: 201 }, (_, i) => dir('p', `d${i}`));
  const calls = [];
  const { children } = lister({ folders: [root], calls });
  for (const sub of subs) await children(sub);
  assert.equal(calls.length, 201);
  await children(subs[200]);
  assert.equal(calls.length, 201, 'the last one is kept');
  await children(subs[0]);
  assert.equal(calls.length, 202, 'the first is gone');
});

test('entries with no size are unknown, sort by name, and add up to nothing in the rest', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  dir('p', 'sub');
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(root, `f${String(i).padStart(2, '0')}.bin`), 'x');
  t.mock.method(fs.promises, 'lstat', async () => { throw new Error('gone'); });
  const { children } = createChildren({ folders: () => [root], mounts: undefined, sizesOf: async () => new Map(), now: () => 0 });
  const answer = await children(root, {});
  assert.equal(answer.entries.length, 10);
  assert.ok(answer.entries.every(e => e.bytes === null));
  assert.deepEqual(answer.entries.map(e => e.name).slice(0, 3), ['f00.bin', 'f01.bin', 'f02.bin']);
  assert.deepEqual(answer.others, { count: 3, bytes: 0 });
});

test('the window\'s question reaches children() with its folder, its force and its limit', async () => {
  const { register } = require(srcPaths.file('ipc/process-usage'));
  const handlers = new Map();
  const asked = [];
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, () => ({ diskUsage: { children: async (...args) => { asked.push(args); return 'answer'; } } }));
  const ask = handlers.get('get-disk-folder-children');
  assert.equal(await ask(null, '/work/demo', true, 110), 'answer');
  await ask(null, '/work/demo', 'yes');
  assert.deepEqual(asked, [['/work/demo', { force: true, limit: 110 }], ['/work/demo', { force: false, limit: undefined }]]);
});
