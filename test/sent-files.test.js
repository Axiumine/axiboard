// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files devices send each other (sent-files.ts): they come in a piece at a
// time or are copied from this computer, and wait here for those they were sent
// to, and for nobody else.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { KEEP_MS, SentFiles, UNSENT_MS } = require(paths.file('sent-files'));
const { NotificationStore } = require(paths.file('notification-center'));
const { DESKTOP, MAX_SENT_FILE_BYTES, SENT_PIECE_BYTES } = require(paths.file('shared/src/send-model'));

function setup(t, deps = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sent-files-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'sent');
  const clock = { now: 1000 };
  const db = memoryDatabase();
  const files = new SentFiles({ db, dir, now: () => clock.now, ...deps });
  const store = new NotificationStore(db, files);
  let uploads = 0;
  /** A whole file from a device, in one piece. */
  const bring = (owner, name = 'a.txt', text = 'hello') =>
    files.take(owner, name, {
      upload: `upload-number-${String(uploads++).padStart(4, '0')}`,
      offset: 0,
      size: text.length,
      base64: Buffer.from(text).toString('base64'),
      last: true,
    }).file;
  /** A notification that names a share, for one device. */
  const name = (target, shareId) => store.add({ sessionId: '', kind: 'sent', title: 'From Phone', body: '', session: 'From Phone', project: null, target, shareId, at: clock.now });
  const onDisk = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
  return { home, dir, clock, db, files, store, bring, name, onDisk };
}

const base64 = (text) => Buffer.from(text).toString('base64');

test('a file comes in pieces, and is there once whole', (t) => {
  const h = setup(t);
  const upload = 'abcdefabcdefabcdef';
  assert.deepEqual(h.files.take('phone', 'a.txt', { upload, offset: 0, size: 6, base64: base64('abc') }), { ok: true, received: 3 });
  const done = h.files.take('phone', 'a.txt', { upload, offset: 3, base64: base64('def'), last: true });
  assert.deepEqual([done.ok, done.received, done.file.name, done.file.size], [true, 6, 'a.txt', 6]);
  assert.deepEqual(h.onDisk(), [done.file.id]);
  assert.equal(fs.readFileSync(path.join(h.dir, done.file.id), 'utf8'), 'abcdef');
  assert.deepEqual(h.files.take('phone', 'a.txt', { upload, offset: 3, base64: base64('def'), last: true }), done, 'sent again, its answer was lost');
  assert.equal(h.onDisk().length, 1);
});

test('an empty file is a file too', (t) => {
  const h = setup(t);
  assert.equal(h.files.take('phone', 'empty', { upload: 'abcdefabcdefabcdef', offset: 0, last: true }).file.size, 0);
});

test('an upload given up or interrupted leaves nothing', (t) => {
  const h = setup(t);
  const upload = 'abcdefabcdefabcdef';
  h.files.take('phone', 'a.txt', { upload, offset: 0, size: 6, base64: base64('abc') });
  assert.deepEqual(h.files.take('phone', 'a.txt', { upload, offset: 0, abort: true }), { ok: true });
  assert.deepEqual(h.onDisk(), []);
  assert.match(h.files.take('phone', 'a.txt', { upload, offset: 3, base64: base64('def'), last: true }).error, /interrupted/);
});

test('one too large, or that the disk has no room for, is refused before it comes', (t) => {
  const h = setup(t, { freeBytes: () => 100 });
  const first = (size, extra) => h.files.take('phone', 'film.mp4', { upload: 'abcdefabcdefabcdef', offset: 0, size, base64: base64('abc'), ...extra });
  assert.equal(first(MAX_SENT_FILE_BYTES + 1).error, 'film.mp4 is larger than 500 MB');
  assert.equal(first(101).error, 'There is no room on the computer for film.mp4');
  assert.deepEqual(h.onDisk(), []);
  assert.equal(first(100).ok, true);
  const late = h.files.take('phone', 'film.mp4', { upload: 'abcdefabcdefabcdef', offset: MAX_SENT_FILE_BYTES, base64: base64('abc') });
  assert.equal(late.error, 'film.mp4 is larger than 500 MB', 'larger than it said');
  assert.deepEqual(h.onDisk(), []);
});

test('the disk is asked how much room it has', (t) => {
  const h = setup(t);
  assert.equal(h.bring('phone').size, 5);
});

test('a name is a name, not a place', (t) => {
  const h = setup(t);
  for (const name of ['../a.txt', 'a/b', '..', ' ']) assert.match(h.files.take('phone', name, { upload: 'abcdefabcdefabcdef', offset: 0, last: true }).error, /without path separators/);
  assert.deepEqual(h.onDisk(), []);
});

test('a file of this computer is copied as it is now', async (t) => {
  const h = setup(t);
  const source = path.join(h.home, 'notes.txt');
  fs.writeFileSync(source, 'before');
  const file = await h.files.copyIn(DESKTOP, source);
  fs.writeFileSync(source, 'after it was sent');
  assert.deepEqual([file.name, file.size], ['notes.txt', 6]);
  assert.equal(fs.readFileSync(path.join(h.dir, file.id), 'utf8'), 'before');
});

test('a copy that cannot be made leaves nothing', async (t) => {
  const h = setup(t, { freeBytes: () => 3 });
  const source = path.join(h.home, 'notes.txt');
  fs.writeFileSync(source, 'before');
  await assert.rejects(h.files.copyIn(DESKTOP, h.home), /is not a file/);
  await assert.rejects(h.files.copyIn(DESKTOP, path.join(h.home, 'missing')), { code: 'ENOENT' });
  await assert.rejects(h.files.copyIn(DESKTOP, source), /no room/);
  fs.writeFileSync(source, 'ok');
  t.mock.method(fs.promises, 'copyFile', async () => {
    throw new Error('The disk failed');
  });
  await assert.rejects(h.files.copyIn(DESKTOP, source), /The disk failed/);
  assert.deepEqual(h.onDisk(), []);
  assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM sent_files').get().n, 0);
});

test('a device sends only what it brought, and once', (t) => {
  const h = setup(t);
  const [one, two] = [h.bring('phone', 'one'), h.bring('phone', 'two')];
  const other = h.bring('tablet', 'other');
  assert.equal(h.files.send([one.id, other.id], 'phone', 's1'), null);
  assert.deepEqual(h.files.ofShare('s1'), [], 'none of them, then');
  assert.deepEqual(h.files.send([one.id, two.id, one.id], 'phone', 's1'), [one, two]);
  assert.deepEqual(h.files.ofShare('s1'), [one, two]);
  assert.equal(h.files.send([one.id], 'phone', 's2'), null);
  assert.deepEqual(h.files.send([], 'phone', 's3'), []);
});

test('only who it was sent to reads a file', (t) => {
  const h = setup(t);
  const file = h.bring('phone', 'a.txt', 'hello');
  h.files.send([file.id], 'phone', 's1');
  h.name('tablet', 's1');
  h.name(DESKTOP, 's1');
  const read = h.files.read(file.id, 'tablet', 1);
  assert.deepEqual([read.ok, read.size, Buffer.from(read.base64, 'base64').toString()], [true, 5, 'ello']);
  assert.deepEqual(h.files.find(file.id, DESKTOP), { file: path.join(h.dir, file.id), name: 'a.txt' });
  for (const stranger of ['phone', 'watch', '']) assert.match(h.files.read(file.id, stranger, 0).error, /no longer available/);
  assert.equal(h.files.find('nothing', 'tablet'), null);
});

test('a large file comes a piece at a time', (t) => {
  const h = setup(t);
  const text = 'x'.repeat(SENT_PIECE_BYTES + 3);
  const file = h.bring('phone', 'a.bin', text);
  h.files.send([file.id], 'phone', 's1');
  h.name('tablet', 's1');
  const piece = (offset) => Buffer.from(h.files.read(file.id, 'tablet', offset).base64, 'base64').length;
  assert.deepEqual([piece(0), piece(SENT_PIECE_BYTES)], [SENT_PIECE_BYTES, 3]);
});

test('a file that is not in its folder any more is said to be gone', (t) => {
  const h = setup(t);
  const file = h.bring('phone');
  h.files.send([file.id], 'phone', 's1');
  h.name('tablet', 's1');
  fs.rmSync(path.join(h.dir, file.id));
  assert.match(h.files.read(file.id, 'tablet', 0).error, /no longer available/);
});

test('the files go with the last notification that names them', (t) => {
  const h = setup(t);
  const file = h.bring('phone');
  h.files.send([file.id], 'phone', 's1');
  h.name('tablet', 's1');
  h.name(DESKTOP, 's1');
  h.store.removeDevice('tablet');
  assert.deepEqual(h.onDisk(), [file.id]);
  h.store.removeAll('unread', h.clock.now);
  assert.deepEqual(h.onDisk(), []);
  assert.deepEqual(h.files.ofShare('s1'), []);
});

test('after a month the file goes and its notification says so; what was never sent goes after a day', (t) => {
  const h = setup(t);
  const sent = h.bring('phone', 'sent');
  h.files.send([sent.id], 'phone', 's1');
  const id = h.name('tablet', 's1');
  const waiting = h.bring('phone', 'waiting');
  h.clock.now += UNSENT_MS - 1;
  h.store.sweep({ archiveDays: 0, deleteDays: 0 }, h.clock.now);
  assert.deepEqual(h.onDisk(), [sent.id, waiting.id].sort());
  h.clock.now += 1;
  h.store.sweep({ archiveDays: 0, deleteDays: 0 }, h.clock.now);
  assert.deepEqual(h.onDisk(), [sent.id]);
  h.clock.now = 1000 + KEEP_MS;
  h.store.sweep({ archiveDays: 0, deleteDays: 0 }, h.clock.now);
  assert.deepEqual(h.onDisk(), []);
  assert.deepEqual(h.store.seenBy('tablet').get(id).files, [{ ...sent, gone: true }]);
  assert.equal(h.files.find(sent.id, 'tablet'), null);
});

/** Makes `fs.rmSync` refuse the files named in `held`, as a program that holds them open does on Windows. */
function hold(t, held) {
  const rmSync = fs.rmSync;
  fs.rmSync = (target, ...rest) => {
    if (held.has(path.basename(String(target)))) throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${target}'`), { code: 'EBUSY' });
    return rmSync(target, ...rest);
  };
  t.after(() => {
    fs.rmSync = rmSync;
  });
}

test('a file that is held open does not stop the sweep: it is told, kept, and removed by the next one', (t) => {
  const warnings = [];
  const h = setup(t, { log: { warn: (...args) => warnings.push(args.join(' ')) } });
  const waiting = h.bring('phone', 'waiting');
  const sentHeld = h.bring('phone', 'held');
  const sentFree = h.bring('phone', 'free');
  h.files.send([sentHeld.id, sentFree.id], 'phone', 's1');
  h.name('tablet', 's1');
  const holding = new Set([waiting.id, sentHeld.id]);
  hold(t, holding);
  h.clock.now = 1000 + KEEP_MS;
  assert.doesNotThrow(() => h.files.expire());
  assert.deepEqual(h.onDisk(), [waiting.id, sentHeld.id].sort(), 'the one that could go went');
  assert.equal(warnings.length, 2);
  assert.ok(
    warnings.some((line) => line.includes(waiting.id) && line.includes('EBUSY')),
    'it says which file, and why',
  );
  assert.ok(h.files.find(sentHeld.id, 'tablet'), 'not marked gone, so that the next sweep sees it');
  assert.equal(h.files.find(sentFree.id, 'tablet'), null, 'the other is marked gone');

  holding.clear();
  h.files.expire();
  assert.deepEqual(h.onDisk(), []);
  assert.equal(h.files.find(sentHeld.id, 'tablet'), null);
  assert.equal(warnings.length, 2, 'nothing more to say');
});

test('a file that cannot be dropped keeps its record while the others are dropped', (t) => {
  const warnings = [];
  const h = setup(t, { log: { warn: (...args) => warnings.push(args.join(' ')) } });
  const held = h.bring('phone', 'held');
  const free = h.bring('phone', 'free');
  hold(t, new Set([held.id]));
  h.files.drop([held.id, free.id]);
  assert.deepEqual(h.onDisk(), [held.id]);
  assert.equal(warnings.length, 1);
  assert.ok(h.files.send([held.id], 'phone', 's1'), 'its record is still there');
});

test('with no logger given, what cannot be removed is told on the console', (t) => {
  const h = setup(t);
  const held = h.bring('phone', 'held');
  hold(t, new Set([held.id]));
  const told = [];
  const warn = console.warn;
  console.warn = (...args) => told.push(args.join(' '));
  t.after(() => {
    console.warn = warn;
  });
  h.files.drop([held.id]);
  assert.equal(told.length, 1);
});
