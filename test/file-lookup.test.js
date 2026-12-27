// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-lookup.ts: the few threads the lookups may hold, what happens to a path that does not answer,
// the list asked again after the look, and jobs that keep their order.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createFileLookup, lookEach, inTurns, placeOf } = require(srcPaths.file('src/main/file-lookup'));

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Works that run until they are told how to end, and the order they were started in. */
function works() {
  const started = [];
  const ends = new Map();
  const work = (name) => () => {
    started.push(name);
    return new Promise((resolve, reject) => ends.set(name, { resolve, reject }));
  };
  return { started, ends, work };
}

/** How a promise ended: its value, or its error's code or message. */
const outcome = (promise) =>
  promise.then(
    (value) => ({ value }),
    (err) => ({ error: err.code || err.message }),
  );

test('a path is on the drive or mounted folder its name tells, else in its own folder', () => {
  const places = [
    ['\\\\server\\share\\dir\\a.md', '\\\\server\\share'],
    ['Z:\\dir\\a.md', 'Z:'],
    ['/Volumes/disk/dir/a.md', '/Volumes/disk'],
    ['/mnt/disk/a.md', '/mnt/disk'],
    ['/net/host/a.md', '/net/host'],
    ['/media/user/disk/dir/a.md', '/media/user/disk'],
    ['/run/media/user/disk/a.md', '/run/media/user/disk'],
    ['/demo/dir/a.md', '/demo/dir'],
  ];
  for (const [filePath, place] of places) assert.equal(placeOf(filePath), place);
});

test('three at once, two of them at most for one drive; the rest wait their turn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lookup = createFileLookup();
  const { started, ends, work } = works();
  const answers = ['/mnt/a/1', '/mnt/a/2', '/mnt/a/3', '/mnt/b/1', '/mnt/b/2'].map((file) => outcome(lookup.run(file, work(file))));
  assert.deepEqual(started, ['/mnt/a/1', '/mnt/a/2', '/mnt/b/1']);
  ends.get('/mnt/b/1').resolve('b1');
  await tick();
  assert.deepEqual(started.slice(3), ['/mnt/b/2'], 'the third of a waits for one of a to end');
  ends.get('/mnt/a/1').reject(new Error('gone'));
  await tick();
  assert.deepEqual(started.slice(4), ['/mnt/a/3']);
  for (const name of ['/mnt/a/2', '/mnt/a/3', '/mnt/b/2']) ends.get(name).resolve(name);
  assert.deepEqual(await Promise.all(answers), [{ error: 'gone' }, { value: '/mnt/a/2' }, { value: '/mnt/a/3' }, { value: 'b1' }, { value: '/mnt/b/2' }]);
});

test('a drive that does not answer keeps its two threads and no more; the others are still served', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lookup = createFileLookup({ timeoutMs: 100 });
  const { started, ends, work } = works();
  const dead = ['/mnt/dead/1', '/mnt/dead/2', '/mnt/dead/3'].map((file) => outcome(lookup.run(file, work(file))));
  t.mock.timers.tick(100);
  assert.deepEqual(await Promise.all(dead), [{ error: 'ETIMEDOUT' }, { error: 'ETIMEDOUT' }, { error: 'ETIMEDOUT' }]);
  assert.deepEqual(started, ['/mnt/dead/1', '/mnt/dead/2'], 'the third was never started');
  assert.deepEqual(await outcome(lookup.run('/mnt/dead/4', work('/mnt/dead/4'))), { error: 'ETIMEDOUT' });
  const alive = lookup.run('/demo/alive', work('/demo/alive'));
  ends.get('/demo/alive').resolve('here');
  assert.equal(await alive, 'here');
  // The system gives up on one: its thread is free again, and the drive is asked again.
  ends.get('/mnt/dead/1').reject(new Error('gave up'));
  await tick();
  const again = lookup.run('/mnt/dead/5', work('/mnt/dead/5'));
  ends.get('/mnt/dead/5').resolve('back');
  assert.equal(await again, 'back');
  ends.get('/mnt/dead/2').resolve('late');
});

test('with every thread held by paths that do not answer, what waits is answered too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lookup = createFileLookup({ timeoutMs: 100 });
  const { started, ends, work } = works();
  const answers = ['/mnt/a/1', '/mnt/b/1', '/mnt/c/1', '/demo/waiting'].map((file) => outcome(lookup.run(file, work(file), { key: file })));
  t.mock.timers.tick(100);
  assert.deepEqual(await Promise.all(answers), Array(4).fill({ error: 'ETIMEDOUT' }));
  assert.equal(started.includes('/demo/waiting'), false);
  for (const name of started) ends.get(name).resolve();
  await tick();
  // What was given up without starting is asked again.
  const again = lookup.run('/demo/waiting', work('/demo/waiting'), { key: '/demo/waiting' });
  ends.get('/demo/waiting').resolve('now');
  assert.equal(await again, 'now');
});

test('the same question still being answered is not asked twice, and has its own time when one is given', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lookup = createFileLookup({ timeoutMs: 100 });
  const { started, ends, work } = works();
  const first = lookup.run('/demo/a', work('a'), { key: 'a', timeoutMs: 1000 });
  assert.equal(lookup.run('/demo/a', work('a'), { key: 'a' }), first);
  t.mock.timers.tick(999);
  t.mock.timers.tick(1);
  const late = outcome(first);
  assert.deepEqual(await late, { error: 'ETIMEDOUT' });
  assert.equal(lookup.run('/demo/a', work('a'), { key: 'a' }), first, 'not asked again while it holds its thread');
  assert.deepEqual(started, ['a']);
  ends.get('a').resolve();
  await tick();
  assert.notEqual(lookup.run('/demo/a', work('a'), { key: 'a' }), first);
  ends.get('a').resolve();
});

test('a work that throws at once frees its thread', async () => {
  const lookup = createFileLookup({ atOnce: 1 });
  assert.deepEqual(
    await outcome(
      lookup.run('/demo/a', () => {
        throw new Error('broken');
      }),
    ),
    { error: 'broken' },
  );
  assert.equal(await lookup.run('/demo/a', async () => 'next'), 'next');
});

test('stat answers as fs.promises.stat does', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-lookup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lookup = createFileLookup();
  assert.equal((await lookup.stat(dir)).isDirectory(), true);
  await assert.rejects(lookup.stat(path.join(dir, 'gone')), { code: 'ENOENT' });
});

test('a path the list gains while the others are looked up is looked up too', async () => {
  let listed = ['/a', '/a'];
  const asked = [];
  const answer = await lookEach(
    () => listed,
    async (filePath) => {
      asked.push(filePath);
      if (filePath === '/a') listed = ['/b'];
      return filePath.toUpperCase();
    },
    (looked) => ({ looked: [...looked], listed }),
  );
  assert.deepEqual(asked, ['/a', '/b']);
  assert.deepEqual(answer, {
    looked: [
      ['/a', '/A'],
      ['/b', '/B'],
    ],
    listed: ['/b'],
  });
});

test('jobs run in the order they were asked, and one that fails does not stop the next', async () => {
  const inTurn = inTurns();
  const order = [];
  let release;
  const slow = inTurn(
    () =>
      new Promise((resolve, reject) => {
        release = () => {
          order.push('slow');
          reject(new Error('slow failed'));
        };
      }),
  );
  const quick = inTurn(async () => {
    order.push('quick');
    return 'done';
  });
  await tick();
  assert.deepEqual(order, []);
  release();
  await assert.rejects(slow, /slow failed/);
  assert.equal(await quick, 'done');
  assert.deepEqual(order, ['slow', 'quick']);
});
