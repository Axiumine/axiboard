// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Does not answer" is not "gone": what the Files tab, the drafts, an explicit open and a paired
// phone are told of a path on a drive that does not answer (file-lookup.ts, the app's own lookups).
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { describeOpenedFiles, checkDroppedPaths } = require(srcPaths.file('src/main/opened-files'));
const { createDraftStore } = require(srcPaths.file('src/main/file-drafts'));
const { createListedFiles } = require(srcPaths.file('src/main/remote-listed-files'));
const { addSink } = require(srcPaths.file('src/main/broadcast'));

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'not-answering-')));
after(() => fs.rmSync(home, { recursive: true, force: true }));
const healthy = path.join(home, 'healthy.md');
fs.writeFileSync(healthy, '# here\n');
const gone = path.join(home, 'gone.md');

const tick = () => new Promise((resolve) => setImmediate(resolve));
/** Waits for what happens (the real file calls take their own time); what never does fails the test. */
async function until(happened) {
  const limit = process.hrtime.bigint() + 60_000_000_000n;
  while (!happened()) {
    assert.ok(process.hrtime.bigint() < limit, `never happened: ${happened}`);
    await tick();
  }
}

/**
 * `fs.promises[name]` of a path under /mnt/ answers only when the test says so: `held` by path.
 * `held.over` counts the real ones that are over: the mocked timers must not run before them.
 */
function slowDrives(t, name = 'stat') {
  const real = fs.promises[name].bind(fs.promises);
  const held = new Map();
  held.over = 0;
  t.mock.method(fs.promises, name, (file) =>
    file.startsWith('/mnt/')
      ? new Promise((resolve, reject) => held.set(file, { resolve, reject }))
      : real(file).finally(() => {
          held.over += 1;
        }),
  );
  return held;
}

/** The system gives up on what is held, and on what starts once a thread is free. */
async function giveUp(held) {
  while (held.size) {
    for (const [file, { reject }] of held) {
      held.delete(file);
      reject(Object.assign(new Error('no such file'), { code: 'ENOENT' }));
    }
    await tick();
  }
}

/** The times the Files tab was told to read its lists again. */
function told(t) {
  const events = [];
  t.after(
    addSink((channel) => {
      if (channel === 'opened-files-changed') events.push(channel);
    }),
  );
  return events;
}

const dead = ['/mnt/a/1', '/mnt/b/1', '/mnt/c/1'];
const listOf =
  (...paths) =>
  () => ({ opened: paths.map((filePath) => ({ filePath, openedAt: '2026-01-01T00:00:00.000Z' })), pinned: [] });
const stateOf = (rows) => Object.fromEntries(rows.map((row) => [row.filePath, { exists: row.exists, unreachable: row.unreachable === true }]));
const isFile = { isFile: () => true, isDirectory: () => false, mtime: new Date(0) };

/** The three threads of the lists held by drives that do not answer. */
async function holdThreads(t, held) {
  const described = describeOpenedFiles(listOf(...dead));
  await until(() => held.size === dead.length);
  t.mock.timers.tick(5000);
  await described;
}

test('a file that does not answer is not one that is gone, and one refused untried is looked up again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = slowDrives(t);
  const events = told(t);
  const list = listOf(...dead, healthy, gone);
  const first = describeOpenedFiles(list);
  await until(() => held.size === dead.length);
  t.mock.timers.tick(5000);
  const away = { exists: false, unreachable: true };
  assert.deepEqual(stateOf((await first).opened), Object.fromEntries([...dead, healthy, gone].map((file) => [file, away])));
  assert.deepEqual(events, []);

  // One drive gives up: its thread is free, the list is read again, once, and the healthy files with it.
  held.get('/mnt/c/1').reject(new Error('gave up'));
  held.delete('/mnt/c/1');
  await until(() => events.length);
  assert.equal(events.length, 1);
  const second = describeOpenedFiles(list);
  // That drive does not answer again: it takes the free thread only after the others asked with it.
  await until(() => held.has('/mnt/c/1'));
  t.mock.timers.tick(5000);
  const rows = stateOf((await second).opened);
  assert.deepEqual(rows[healthy], { exists: true, unreachable: false });
  assert.deepEqual(rows[gone], { exists: false, unreachable: false });
  assert.deepEqual(rows['/mnt/c/1'], away);
  await giveUp(held);
});

test('a file the user opens is not turned away because other places hold the threads, and has longer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = slowDrives(t);
  await holdThreads(t, held);
  assert.deepEqual(await checkDroppedPaths([healthy]), { files: [healthy], rejected: [] });

  // A drive that wakes late, past the time of a list's lookup.
  const slow = checkDroppedPaths(['/mnt/d/slow']);
  await until(() => held.has('/mnt/d/slow'));
  t.mock.timers.tick(29999);
  held.get('/mnt/d/slow').resolve(isFile);
  held.delete('/mnt/d/slow');
  assert.deepEqual(await slow, { files: ['/mnt/d/slow'], rejected: [] });
  await giveUp(held);
});

test('a path that never answers holds the drops after it no longer than its own time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = slowDrives(t);
  const answered = [];
  const never = checkDroppedPaths(['/mnt/e/never']).then((answer) => {
    answered.push('never');
    return answer;
  });
  const next = checkDroppedPaths([healthy]).then((answer) => {
    answered.push('next');
    return answer;
  });
  await until(() => held.has('/mnt/e/never') && held.over === 1);
  t.mock.timers.tick(30000);
  assert.deepEqual(await never, { files: [], rejected: [{ filePath: '/mnt/e/never', reason: 'The file cannot be reached' }] });
  assert.deepEqual(await next, { files: [healthy], rejected: [] });
  assert.deepEqual(answered, ['never', 'next']);
  await giveUp(held);
});

test('a draft of a file that does not answer says so, not that the file is gone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = slowDrives(t);
  const store = createDraftStore({ dir: path.join(home, 'drafts') });
  for (const filePath of ['/mnt/f/1', healthy, gone]) store.set(filePath, { content: 'x', base: '' });
  const listed = store.list();
  await until(() => held.has('/mnt/f/1') && held.over === 2);
  t.mock.timers.tick(5000);
  assert.deepEqual(stateOf(await listed), {
    '/mnt/f/1': { exists: false, unreachable: true },
    [healthy]: { exists: true, unreachable: false },
    [gone]: { exists: false, unreachable: false },
  });
  await giveUp(held);
});

test('a phone is told a listed file cannot be reached, not that it is not listed, and gets no other', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = slowDrives(t, 'realpath');
  const listed = '/mnt/g/listed.md';
  const files = createListedFiles({ listed: () => [listed], pinnable: () => [listed] });
  const answers = Promise.all([files.read(listed), files.save(listed, 'x'), files.change(listed, () => assert.fail('pinned without being looked up')), files.read('/mnt/g/other.md'), files.canPin(listed)]);
  await until(() => held.size === 2);
  t.mock.timers.tick(5000);
  const late = { ok: false, code: 'ETIMEDOUT', error: 'The file cannot be reached now: try again' };
  assert.deepEqual(await answers, [late, late, { error: late.error }, { ok: false, error: 'Not a file of the Files tab' }, false]);
  await giveUp(held);
});

test('what the system does answer is as before: a refusal or a loop is no silence', async (t) => {
  const rows = [];
  for (const code of ['EACCES', 'EPERM', 'ELOOP', 'ENOTDIR', 'EHOSTDOWN']) {
    const stat = async () => {
      throw Object.assign(new Error(code), { code });
    };
    rows.push((await describeOpenedFiles(listOf(`/demo/${code}`), { stat })).opened[0].unreachable === true);
  }
  assert.deepEqual(rows, [false, false, false, false, true]);
  t.mock.method(fs.promises, 'realpath', async () => {
    throw Object.assign(new Error('denied'), { code: 'EPERM' });
  });
  const files = createListedFiles({ listed: () => ['/demo/h.md'] });
  assert.deepEqual(await files.read('/demo/h.md'), { ok: false, error: 'Not a file of the Files tab' });
});
