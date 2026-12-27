// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Update memory.md" and "Restore memory.md" (src/main/activity/memory-update.ts):
// the copy made before the session, what a failed start leaves, and what a
// restore brings back, on real folders of their own.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { KEPT, MAX_BYTES, memoryPrompt, memoryState, restoreMemory, startMemoryUpdate } = require(paths.file('src/main/activity/memory-update'));

const posix = { skip: process.platform === 'win32' };
let root;
let memory;
let backup;
let minute;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-update-'));
  memory = path.join(root, 'memory.md');
  backup = path.join(root, '.axiboard-backup');
  minute = 0;
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const now = () => new Date(Date.UTC(2026, 11, 20, 10, minute++));
const write = (text, file = memory) => fs.writeFileSync(file, text);
const read = (file = memory) => fs.readFileSync(file, 'utf8');
const copies = (kind = 'update') =>
  fs.existsSync(backup)
    ? fs
        .readdirSync(backup)
        .filter((name) => name.startsWith(`memory-before-${kind}-`))
        .sort()
    : [];

function deps(launch = async () => ({ sessionId: 'new1' }), place = { target: { projectPath: '/work/start' } }) {
  const launches = [];
  return {
    launches,
    deps: {
      launcher: {
        launch: (request) => {
          launches.push({ request, copies: copies() });
          return launch(request);
        },
      },
      placeOf: () => place,
      now,
    },
  };
}
const start = (given = deps()) => startMemoryUpdate(given.deps, { id: 'p1', root });
const restore = (state = memoryState(root)) => restoreMemory({ root, now }, state.copy.name, state.hash);

test('the copy is there before the session starts, which is told where the file is', async () => {
  write('one\ntwo\n');
  const given = deps();
  assert.deepEqual(await start(given), { sessionId: 'new1' });
  const [{ request, copies: before }] = given.launches;
  assert.deepEqual(before, ['memory-before-update-20261220-100000000.md']);
  assert.deepEqual(request, { mode: 'new', projectPath: '/work/start', projectId: 'p1', trackId: null, initialPrompt: memoryPrompt(memory) });
  assert.ok(request.initialPrompt.includes(`Update and tidy ${memory},`));
  assert.match(request.initialPrompt, /wait for my answer before you write/);
  assert.equal(read(path.join(backup, before[0])), 'one\ntwo\n');
  assert.equal(read(path.join(backup, '.gitignore')), '/memory-before-*\n/.gitignore\n');
  assert.equal(read(), 'one\ntwo\n');
});

test('a project with no place to start in gets its reason, and nothing is written', async () => {
  write('one\n');
  assert.deepEqual(await start(deps(undefined, { error: 'Project not found' })), { error: 'Project not found' });
  assert.equal(fs.existsSync(backup), false);
});

test('a memory.md that is not there, is empty, is too large or is not a plain file starts nothing', async () => {
  const given = deps();
  const nothing = { error: 'There is no memory.md to update yet.' };
  assert.deepEqual(await start(given), nothing);
  write('  \n\n');
  assert.deepEqual(await start(given), nothing);
  write('x'.repeat(MAX_BYTES + 1));
  assert.deepEqual(await start(given), { error: 'memory.md is too large to copy.' });
  assert.deepEqual(memoryState(root), { error: 'memory.md is too large to copy.' });
  fs.rmSync(memory);
  fs.mkdirSync(memory);
  assert.deepEqual(await start(given), { error: 'memory.md is not a plain file Axiboard can copy.' });
  assert.deepEqual(memoryState(root), { error: 'memory.md is not a plain file Axiboard can copy.' });
  assert.equal(given.launches.length, 0);
  assert.equal(fs.existsSync(backup), false);
});

test('a memory.md that cannot be opened is not copied', async (t) => {
  write('one\n');
  const held = t.mock.method(fs, 'readFileSync', () => {
    throw Object.assign(new Error('denied'), { code: 'EACCES' });
  });
  assert.deepEqual(await start(), { error: 'memory.md is not a plain file Axiboard can copy.' });
  held.mock.restore();
});

test('a link is not read as memory.md', posix, async () => {
  write('elsewhere\n', path.join(root, 'other.md'));
  fs.symlinkSync(path.join(root, 'other.md'), memory);
  assert.deepEqual(await start(), { error: 'memory.md is not a plain file Axiboard can copy.' });
});

test('a copy that cannot be written starts nothing: a folder of copies that is a link or a file, a .gitignore that is not a file', posix, async () => {
  write('one\n');
  const failed = { error: 'The copy of memory.md could not be written, so nothing was done.' };
  const given = deps();
  write('', backup);
  assert.deepEqual(await start(given), failed);
  fs.rmSync(backup);
  const elsewhere = path.join(root, 'elsewhere');
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, backup);
  assert.deepEqual(await start(given), failed);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  fs.rmSync(backup);
  fs.mkdirSync(path.join(backup, '.gitignore'), { recursive: true });
  assert.deepEqual(await start(given), failed);
  assert.equal(given.launches.length, 0);
  assert.deepEqual(copies(), []);
});

test('a .gitignore of the folder keeps its lines and gets the one for the copies', async () => {
  write('one\n');
  fs.mkdirSync(backup);
  write('README.md', path.join(backup, '.gitignore'));
  await start();
  assert.equal(read(path.join(backup, '.gitignore')), 'README.md\n/memory-before-*\n');
  write('two\n');
  await start();
  assert.equal(read(path.join(backup, '.gitignore')), 'README.md\n/memory-before-*\n');
  write('', path.join(backup, '.gitignore'));
  write('three\n');
  await start();
  assert.equal(read(path.join(backup, '.gitignore')), '/memory-before-*\n');
});

test('a copy whose name is taken is not written over', async () => {
  write('one\n');
  await start();
  write('two\n');
  minute = 0;
  assert.deepEqual(await start(), { error: 'The copy of memory.md could not be written, so nothing was done.' });
  assert.equal(read(path.join(backup, copies()[0])), 'one\n');
});

test('a second start of the same file makes no second copy', async () => {
  write('one\n');
  await start();
  await start();
  assert.equal(copies().length, 1);
});

test('a session that does not start takes away the copy made for it, and no other', async () => {
  write('one\n');
  assert.deepEqual(await start(deps(async () => ({ error: 'No CLI.' }))), { error: 'No CLI.' });
  assert.deepEqual(copies(), []);
  assert.deepEqual(await start(deps(async () => ({}))), { error: 'The update session could not start.' });
  assert.deepEqual(
    await start(
      deps(async () => {
        throw new Error('The launcher is gone.');
      }),
    ),
    { error: 'The launcher is gone.' },
  );
  assert.deepEqual(copies(), []);
  await start();
  const reused = copies();
  await start(deps(async () => ({ error: 'No CLI.' })));
  assert.deepEqual(copies(), reused);
});

test('only the newest copies are kept, and only once a session has started', async () => {
  for (let at = 1; at <= KEPT + 1; at++) {
    write(`${at}\n`);
    await start();
  }
  assert.deepEqual(
    copies().map((name) => read(path.join(backup, name))),
    ['2\n', '3\n', '4\n', '5\n', '6\n'],
  );
  write('7\n');
  await start(deps(async () => ({ error: 'No CLI.' })));
  assert.equal(copies().length, KEPT);
  assert.equal(read(path.join(backup, copies()[0])), '2\n');
});

test('an old copy that cannot be deleted does not fail the start', posix, async (t) => {
  for (let at = 1; at <= KEPT; at++) {
    write(`${at}\n`);
    await start();
  }
  const warned = t.mock.method(console, 'warn', () => {});
  const held = t.mock.method(fs, 'rmSync', () => {
    throw new Error('held');
  });
  write('6\n');
  assert.deepEqual(await start(), { sessionId: 'new1' });
  held.mock.restore();
  assert.match(warned.mock.calls[0].arguments[0], /stays: held/);
});

test('the state tells the lines, the hash and the copy a restore would bring back', async () => {
  assert.deepEqual(memoryState(root), { lines: null, hash: '', copies: 0, copy: null });
  write('one\ntwo');
  await start();
  const same = memoryState(root);
  assert.equal(same.lines, 2);
  assert.equal(same.copies, 1);
  assert.equal(same.copy, null);
  write('one\n');
  const state = memoryState(root);
  assert.notEqual(state.hash, same.hash);
  assert.deepEqual(state.copy, { name: copies()[0], at: '2026-12-20T10:00:00.000Z', lines: 2 });
});

test('a restore puts the copy back and keeps what the file held', async () => {
  write('before\n');
  await start();
  write('after\n');
  const answer = restore();
  assert.match(answer.saved, /^memory-before-restore-\d{8}-\d{9}\.md$/);
  assert.equal(read(), 'before\n');
  assert.equal(read(path.join(backup, answer.saved)), 'after\n');
});

test('the newest copy that differs is offered, so a second update does not hide the first', async () => {
  write('original\n');
  await start();
  write('edited badly\n');
  await start();
  assert.equal(read(path.join(backup, memoryState(root).copy.name)), 'original\n');
});

test('a memory.md that was deleted comes back, and there is nothing to keep of it', async () => {
  write('before\n');
  await start();
  fs.rmSync(memory);
  const state = memoryState(root);
  assert.equal(state.lines, null);
  assert.deepEqual(restore(state), { saved: null });
  assert.equal(read(), 'before\n');
});

test('a file that changed since the question is left as it is', async () => {
  write('before\n');
  await start();
  write('after\n');
  const state = memoryState(root);
  write('later\n');
  assert.deepEqual(restore(state), { error: 'memory.md changed while you were deciding. Try again.' });
  assert.equal(read(), 'later\n');
  fs.rmSync(memory);
  fs.mkdirSync(memory);
  assert.deepEqual(restore(state), { error: 'memory.md is not a plain file Axiboard can copy.' });
});

test('a name that is not one of a copy, or a copy that is not there, is refused', async () => {
  write('before\n');
  await start();
  write('after\n');
  const { hash } = memoryState(root);
  for (const name of ['../memory.md', 'memory-before-restore-20261220-100000000.md', 'memory-before-update-20261220-235959000.md']) {
    assert.deepEqual(restoreMemory({ root, now }, name, hash), { error: 'That copy of memory.md cannot be read.' }, name);
  }
  assert.equal(read(), 'after\n');
});

test('a copy that is a link is not counted and not restored', posix, async () => {
  write('secret\n', path.join(root, 'other.md'));
  write('now\n');
  fs.mkdirSync(backup);
  const name = 'memory-before-update-20261220-090000000.md';
  fs.symlinkSync(path.join(root, 'other.md'), path.join(backup, name));
  const state = memoryState(root);
  assert.equal(state.copies, 0);
  assert.deepEqual(restoreMemory({ root, now }, name, state.hash), { error: 'That copy of memory.md cannot be read.' });
  assert.equal(read(), 'now\n');
});

test('what the file holds is not lost when it cannot be kept', async () => {
  write('before\n');
  await start();
  write('after\n');
  const state = memoryState(root);
  fs.rmSync(path.join(backup, '.gitignore'));
  fs.mkdirSync(path.join(backup, '.gitignore'));
  assert.deepEqual(restore(state), { error: 'The copy of memory.md could not be written, so nothing was done.' });
  assert.equal(read(), 'after\n');
});

test('a restore that cannot write says why', posix, async (t) => {
  write('before\n');
  await start();
  write('after\n');
  const state = memoryState(root);
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  });
  assert.deepEqual(restore(state), { error: 'memory.md was not restored: disk full' });
  assert.equal(read(), 'after\n');
});

test('a copy cut by a full disk is taken away', async (t) => {
  write('one\n');
  const chmod = t.mock.method(fs, 'chmodSync', () => {
    throw new Error('no room');
  });
  assert.deepEqual(await start(), { error: 'The copy of memory.md could not be written, so nothing was done.' });
  assert.equal(chmod.mock.callCount(), 1);
  assert.deepEqual(copies(), []);
});

test('the copy and the file brought back keep the mode of the file', posix, async () => {
  write('before\n');
  fs.chmodSync(memory, 0o600);
  await start();
  assert.equal(fs.statSync(path.join(backup, copies()[0])).mode & 0o777, 0o600);
  fs.rmSync(memory);
  restore();
  assert.equal(fs.statSync(memory).mode & 0o777, 0o600);
});

test('only the newest copies of what restores replaced are kept', async () => {
  write('original\n');
  await start();
  for (let at = 0; at <= KEPT; at++) {
    write(`${at}\n`);
    restore();
  }
  assert.equal(copies('restore').length, KEPT);
});
