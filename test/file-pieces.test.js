// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that travel a piece at a time (file-pieces.ts), as a project's
// uploads and Send use them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { FinishedUploads, STALE_UPLOAD_MS, dropPart, moveIntoPlace, partFile, readPiece, removeStaleParts, writePiece } = require(paths.file('file-pieces'));

const UPLOAD = 'aaaaaaaaaaaaaaaa1';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-pieces-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const piece = (offset, text) => ({ upload: UPLOAD, offset, data: Buffer.from(text) });

test('pieces come in order, and one sent again takes the place of itself', (t) => {
  const dir = path.join(folder(t), 'made');
  assert.equal(writePiece(dir, piece(0, 'abcd')), 4);
  assert.equal(writePiece(dir, piece(4, 'efgh')), 8);
  assert.equal(writePiece(dir, piece(4, 'EFGH')), 8);
  assert.equal(writePiece(dir, piece(8, '')), 8, 'nothing more to add');
  assert.equal(fs.readFileSync(partFile(dir, UPLOAD), 'utf8'), 'abcdEFGH');
});

test('a piece without those before it is an interrupted upload', (t) => {
  const dir = folder(t);
  assert.equal(writePiece(dir, piece(4, 'efgh')), null, 'none came');
  writePiece(dir, piece(0, 'ab'));
  assert.equal(writePiece(dir, piece(4, 'efgh')), null, 'some are missing');
  dropPart(dir, UPLOAD);
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.mkdirSync(partFile(dir, UPLOAD));
  assert.throws(() => writePiece(dir, piece(4, 'efgh')), { code: 'EISDIR' });
});

test('what nobody finished goes after a day, and nothing else does', (t) => {
  const dir = folder(t);
  for (const name of ['old.part', 'new.part', 'kept']) fs.writeFileSync(path.join(dir, name), 'x');
  fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'lost.part'));
  const now = Date.now();
  const old = new Date(now - STALE_UPLOAD_MS - 1000);
  for (const name of ['old.part', 'kept']) fs.utimesSync(path.join(dir, name), old, old);
  removeStaleParts(dir, now);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['kept', 'lost.part', 'new.part']);
  removeStaleParts(path.join(dir, 'missing'), now);
});

test('a part file goes where it was going, on another disk too', (t) => {
  const dir = folder(t);
  const [part, target] = [path.join(dir, 'x.part'), path.join(dir, 'x')];
  fs.writeFileSync(part, 'one');
  moveIntoPlace(part, target);
  assert.deepEqual(fs.readdirSync(dir), ['x']);
  fs.writeFileSync(part, 'two');
  const fails = (code) =>
    t.mock.method(fs, 'renameSync', () => {
      throw Object.assign(new Error(code), { code });
    });
  const other = fails('EXDEV');
  moveIntoPlace(part, target);
  assert.equal(fs.readFileSync(target, 'utf8'), 'two');
  assert.deepEqual(fs.readdirSync(dir), ['x']);
  other.mock.restore();
  fails('EPERM');
  assert.throws(() => moveIntoPlace(target, part), { code: 'EPERM' });
});

test('a file is read from where the phone got to, up to its end', (t) => {
  const file = path.join(folder(t), 'a.bin');
  fs.writeFileSync(file, 'abcdef');
  const read = (offset) => {
    const { modified, base64, ...answer } = readPiece(file, offset, 4);
    assert.equal(modified, fs.statSync(file).mtimeMs);
    return { ...answer, text: Buffer.from(base64, 'base64').toString() };
  };
  assert.deepEqual(read(0), { ok: true, size: 6, text: 'abcd' });
  assert.deepEqual(read(4), { ok: true, size: 6, text: 'ef' });
  assert.deepEqual(read(6), { ok: true, size: 6, text: '' });
  for (const offset of [7, -1, 1.5]) assert.equal(readPiece(file, offset).error, 'The file changed on the computer');
  assert.equal(readPiece(path.dirname(file), 0).error, 'This is not a file');
});

test('the last hundred uploads that finished are remembered', () => {
  const finished = new FinishedUploads();
  for (let i = 0; i <= 100; i++) finished.keep(`u${i}`, i);
  assert.equal(finished.get('u0'), undefined);
  assert.equal(finished.get('u1'), 1);
  assert.equal(finished.get('u100'), 100);
});
