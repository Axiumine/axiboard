// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line ends of a file, chosen on a paired device (src/main/remote-line-ends.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createRemoteLineEnds } = require(srcPaths.file('remote-line-ends'));
const { sha1Hex } = require(srcPaths.file('project-files'));
const { lineEndsOf, withLineEnds } = require('../shared/src/line-ends.ts');

function world(t, bytes, probe = async () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-ends-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, bytes);
  const methods = createRemoteLineEnds({ pathOf: ({ relativePath }) => (relativePath === 'a.txt' ? file : null), probe });
  const api = createRemoteApi({ getHandler: () => null, localMethods: methods });
  const client = { device: { id: 'phone' } };
  const set = async (ends, version = sha1Hex(fs.readFileSync(file)), relativePath = 'a.txt') => (await api.call('set-file-line-ends', [{ root: dir, relativePath }, ends, version], client)).result;
  return { file, set, read: () => fs.readFileSync(file, 'utf8') };
}

test('a device changes every line end of the file, which a save of its own never does', async (t) => {
  const { set, read, file } = world(t, 'one\ntwo\r\nthree\rfour');
  const { ok, version } = await set('crlf');
  assert.equal(ok, true);
  assert.equal(read(), 'one\r\ntwo\r\nthree\r\nfour');
  assert.equal(version, sha1Hex(fs.readFileSync(file)));
  await set('lf', version);
  assert.equal(read(), 'one\ntwo\nthree\nfour');
});

test('a file with two names keeps them both', { skip: process.platform === 'win32' }, async (t) => {
  const { set, file } = world(t, 'one\n');
  fs.linkSync(file, `${file}.other`);
  await set('crlf');
  assert.equal(fs.readFileSync(`${file}.other`, 'utf8'), 'one\r\n');
});

test('nothing is written when the file changed, is not text, or cannot be read by the device', async (t) => {
  const { set, read } = world(t, 'one\n');
  assert.equal((await set('crlf', 'a'.repeat(40))).code, 'CHANGED');
  assert.equal((await set('crlf', 'a'.repeat(40), 'b.txt')).error, 'Not a file this device can read');
  assert.equal(read(), 'one\n');
  const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
  const latin = world(t, bytes);
  assert.equal((await latin.set('crlf')).ok, false);
  assert.deepEqual(fs.readFileSync(latin.file), bytes);
  const closed = world(t, 'one\n', async () => {
    throw new Error('EPERM');
  });
  assert.deepEqual(await closed.set('crlf'), { ok: false, error: 'EPERM' });
});

test('what is not a text is left as it is, also when its bytes could be one', async (t) => {
  const bytes = Buffer.from('a\r\n\0b\n');
  const binary = world(t, bytes);
  assert.deepEqual(await binary.set('lf'), { ok: false, error: 'This is not a text file' });
  assert.deepEqual(fs.readFileSync(binary.file), bytes);
  const large = world(t, 'one\n'.repeat(3_000_000));
  assert.equal((await large.set('crlf')).error, 'This is not a text file');
});

test('the kind of a text is that of most of its lines', () => {
  assert.equal(lineEndsOf('one'), 'lf');
  assert.equal(lineEndsOf('a\r\nb\n'), 'crlf');
  assert.equal(lineEndsOf('a\r\nb\nc\n'), 'lf');
  assert.equal(withLineEnds('a\r\nb\rc\n', 'lf'), 'a\nb\nc\n');
});
