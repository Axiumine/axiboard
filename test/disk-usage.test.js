// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDiskUsage, summarize, duBytes, walkBytes } = require(srcPaths.file('disk-usage'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-disk-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dir = (...parts) => {
    const p = path.join(temp, ...parts);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { temp, dir };
}

test('a project counts its folder and attached folders once, nested ones included', (t) => {
  const { dir } = fixture(t);
  const root = dir('projects', 'demo');
  const checkout = dir('projects', 'demo', 'repos', 'app');
  const work = dir('work');
  const inner = dir('work', 'api');
  const sizes = new Map([
    [root, 100],
    [checkout, 40],
    [work, 500],
    [inner, 200],
  ]);
  const { projects, totalBytes } = summarize([{ id: 'p', name: 'Demo', root, folders: [checkout, work, inner] }], sizes);
  const [demo] = projects;
  assert.equal(demo.bytes, 600, 'the root (with its checkout) and work (with api)');
  assert.equal(demo.ringBytes, 600);
  assert.equal(totalBytes, 600);
  const byName = Object.fromEntries(demo.folders.map((f) => [f.name, f]));
  assert.equal(byName.demo.isRoot, true);
  assert.equal(byName.app.inside, 'demo');
  assert.equal(byName.api.inside, 'work');
  assert.equal(byName.work.inside, null);
  assert.deepEqual(byName.api.alsoIn, []);
});

test('a folder attached to two projects goes in the ring once, to the larger project', (t) => {
  const { dir } = fixture(t);
  const a = dir('projects', 'a');
  const b = dir('projects', 'b');
  const shared = dir('shared');
  const sub = dir('shared', 'sub');
  const sizes = new Map([
    [a, 10],
    [b, 5],
    [shared, 300],
    [sub, 100],
  ]);
  const { projects, totalBytes } = summarize(
    [
      { id: 'a', name: 'Alpha', root: a, folders: [shared] },
      { id: 'b', name: 'Beta', root: b, folders: [sub] },
    ],
    sizes,
  );
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  assert.equal(byId.a.bytes, 310);
  assert.equal(byId.b.bytes, 105, 'its own size still counts the folder');
  assert.equal(byId.a.ringBytes, 310);
  assert.equal(byId.b.ringBytes, 5, "sub is already in Alpha's shared folder");
  assert.equal(totalBytes, 315);
  assert.deepEqual(byId.b.folders.find((f) => f.name === 'sub').alsoIn, ['Alpha']);
  assert.deepEqual(
    projects.map((p) => p.id),
    ['a', 'b'],
    'largest first',
  );
});

test('missing folders are skipped and unmeasured ones count as nothing', (t) => {
  const { dir, temp } = fixture(t);
  const root = dir('p');
  const { projects } = summarize([{ id: 'p', name: 'P', root, folders: [path.join(temp, 'gone')] }], new Map([[root, null]]));
  assert.equal(projects[0].bytes, 0);
  assert.equal(projects[0].folders.length, 1);
  assert.equal(projects[0].folders[0].bytes, null);
});

test('get answers at once, measures in the background and keeps the result', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  let calls = 0;
  let clock = 1000;
  const usage = createDiskUsage({
    listProjects: () => [{ id: 'p', name: 'P', root, folders: [] }],
    measure: async () => {
      calls++;
      return 2048;
    },
    now: () => clock,
    maxAgeMs: 100,
  });
  const first = usage.get();
  assert.equal(first.measuring, true);
  assert.equal(first.projects, null);
  await usage.idle();
  const second = usage.get();
  assert.equal(second.measuring, false);
  assert.equal(second.projects[0].bytes, 2048);
  assert.equal(calls, 1);
  clock += 50;
  usage.get();
  assert.equal(calls, 1, 'still fresh');
  usage.get({ force: true });
  await usage.idle();
  assert.equal(calls, 2, 'Measure again');
  clock += 500;
  assert.equal(usage.get().measuring, true, 'old: measured again');
  await usage.idle();
  assert.equal(calls, 3);
});

test('du and the walk measure a real folder', async (t) => {
  const { dir } = fixture(t);
  const d = dir('m');
  fs.writeFileSync(path.join(d, 'a.bin'), Buffer.alloc(64 * 1024));
  fs.mkdirSync(path.join(d, 'sub'));
  fs.writeFileSync(path.join(d, 'sub', 'b.bin'), Buffer.alloc(32 * 1024));
  assert.equal(await walkBytes(d), 96 * 1024);
  if (process.platform !== 'win32') assert.ok((await duBytes(d)) >= 96 * 1024);
});

test('the projects are measured several at a time, not one after the other', async (t) => {
  const { dir } = fixture(t);
  const roots = ['a', 'b', 'c', 'd'].map((name) => dir('p', name));
  let running = 0;
  let peak = 0;
  const usage = createDiskUsage({
    listProjects: () => roots.map((root, i) => ({ id: `p${i}`, name: `P${i}`, root, folders: [] })),
    measure: async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 15));
      running--;
      return 1024;
    },
    concurrency: 4,
  });
  usage.get();
  await usage.idle();
  assert.equal(peak, 4);
  assert.equal(usage.get().totalBytes, 4 * 1024);
});

test('a measure that fails counts as unknown and is logged', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const warned = [];
  const usage = createDiskUsage({
    listProjects: () => [{ id: 'p', name: 'P', root, folders: [] }],
    measure: async () => {
      throw new Error('no du');
    },
    log: { warn: (...args) => warned.push(args[0]) },
  });
  usage.get();
  await usage.idle();
  assert.equal(usage.get().projects[0].bytes, 0);
  assert.deepEqual(warned, ['[disk-usage]']);
});

test('without a measure of its own, the real du measures the folders', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  fs.writeFileSync(path.join(root, 'a.bin'), Buffer.alloc(128 * 1024));
  const usage = createDiskUsage({ listProjects: () => [{ id: 'p', name: 'P', root }] });
  usage.get();
  await usage.idle();
  assert.ok(usage.get().projects[0].bytes >= 128 * 1024);
  const answer = await usage.children(root);
  assert.equal(answer.ok, true);
  assert.deepEqual(
    answer.entries.map((e) => e.name),
    ['a.bin'],
  );
});

test('measureMany gives the sizes of the entries a folder is opened to', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const sub = dir('p', 'sub');
  const asked = [];
  const usage = createDiskUsage({
    listProjects: () => [{ id: 'p', name: 'P', root, folders: [] }],
    measure: async () => 1,
    measureMany: async (dirs) => {
      asked.push(dirs);
      return new Map(dirs.map((d) => [d, 77]));
    },
  });
  const answer = await usage.children(root);
  assert.deepEqual(asked, [[sub]]);
  assert.equal(answer.entries[0].bytes, 77);
});

test('a new measurement forgets what was listed before', async (t) => {
  const { dir } = fixture(t);
  const root = dir('p');
  const sub = dir('p', 'sub');
  let size = 100;
  const usage = createDiskUsage({
    listProjects: () => [{ id: 'p', name: 'P', root, folders: [] }],
    measure: async (d) => (d === sub ? size : 0),
  });
  assert.equal((await usage.children(root)).entries[0].bytes, 100);
  size = 900;
  usage.get({ force: true });
  await usage.idle();
  assert.equal((await usage.children(root)).entries[0].bytes, 900);
});

test('a disk is opened by its mount point', async (t) => {
  const { dir } = fixture(t);
  const disk = dir('disk');
  const root = dir('disk', 'work', 'p');
  const usage = createDiskUsage({
    listProjects: () => [{ id: 'p', name: 'P', root, folders: [] }],
    listMounts: () => [disk],
    measure: async () => 5,
  });
  const answer = await usage.children(disk);
  assert.equal(answer.ok, true);
  assert.equal(answer.entries[0].hasProjects, true);
});
