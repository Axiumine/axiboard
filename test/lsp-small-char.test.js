// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// Characterization of the small lsp modules' exports the other tests do not reach.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const framing = require(srcPaths.file('lsp/framing'));
const { applyTextEdits } = require(srcPaths.file('lsp/apply-edits'));
const { offsetAt } = require('../shared/src/text-edits.ts');
const detect = require(srcPaths.file('lsp/detect'));
const { within } = require(srcPaths.file('lsp/project-servers'));
const { wellKnownDirs, serverPath, searchDirs } = require(srcPaths.file('lsp/locate'));

test('framing: MAX_MESSAGE, encoding of strings and objects, errors of the reader', () => {
  assert.equal(framing.MAX_MESSAGE, 64 * 1024 * 1024);
  assert.equal(framing.encodeMessage('héllo').toString('utf8'), 'Content-Length: 6\r\n\r\nhéllo');
  assert.equal(framing.encodeMessage({ a: 1 }).toString('utf8'), 'Content-Length: 7\r\n\r\n{"a":1}');
  assert.throws(() => new framing.MessageReader().push(Buffer.from('X: 1\r\n\r\n')), /without a Content-Length: X: 1/);
  assert.throws(() => new framing.MessageReader().push(Buffer.from('Content-Length: 99999999999\r\n\r\n')), /too large \(99999999999 bytes\)/);
  assert.throws(() => new framing.MessageReader().push(Buffer.alloc(9000, 65)), /without a message header/);
  const reader = new framing.MessageReader();
  assert.deepEqual(reader.push(Buffer.from('Content-Length: 2\r\n\r\n{}Content-Le')), ['{}']);
  assert.deepEqual(reader.push(Buffer.from('ngth: 2\r\nContent-Type: x\r\n\r\n[]')), ['[]']);
});

test('apply-edits: offsetAt clamps to the line end and the text end', () => {
  const text = 'ab\r\ncd\nef';
  const starts = [0, 4, 7];
  assert.equal(offsetAt(text, starts, { line: 0, character: 99 }), 2);
  assert.equal(offsetAt(text, starts, { line: 1, character: 1 }), 5);
  assert.equal(offsetAt(text, starts, { line: 2, character: 99 }), 9);
  assert.equal(offsetAt(text, starts, { line: 9, character: 0 }), text.length);
  assert.equal(applyTextEdits('a\nb', [{ range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } }, newText: 'X' }]), 'a\nX');
});

test('detect: constants, walkFiles skips dependency folders and dot folders, gitFiles uses the runner', async () => {
  assert.equal(detect.MAX_FILES, 20000);
  assert.ok(detect.SKIP_DIRS.has('node_modules') && detect.SKIP_DIRS.has('.git'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-detect-char-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.mkdirSync(path.join(dir, '.hidden'));
    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), '');
    fs.writeFileSync(path.join(dir, 'top.py'), '');
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.js'), '');
    fs.writeFileSync(path.join(dir, '.hidden', 'y.js'), '');
    assert.deepEqual((await detect.walkFiles(dir)).sort(), [path.join('src', 'a.ts'), 'top.py']);
    assert.deepEqual(await detect.walkFiles(path.join(dir, 'missing')), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  let seen;
  const ok = await detect.gitFiles('/f', {
    run: (cmd, args, opts, cb) => {
      seen = { cmd, args, opts };
      cb(null, 'a.ts\0b.py\0');
    },
  });
  assert.deepEqual(ok, ['a.ts', 'b.py']);
  assert.equal(seen.cmd, 'git');
  assert.deepEqual(seen.args, ['-C', '/f', 'ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  assert.deepEqual([seen.opts.timeout, seen.opts.windowsHide], [15000, true]);
  assert.equal(await detect.gitFiles('/f', { run: (c, a, o, cb) => cb(new Error('no')) }), null);
});

test('project-servers: within', () => {
  assert.equal(within('/a/b', '/a/b'), true);
  assert.equal(within('/a/b', '/a/b/c/d.ts'), true);
  assert.equal(within('/a/b', '/a/bc/d.ts'), false);
  assert.equal(within('/a/b', '/a/x.ts'), false);
});

test('locate: wellKnownDirs, searchDirs, serverPath', () => {
  const posix = wellKnownDirs('/h', 'linux');
  assert.equal(posix[0], path.join('/h', '.local', 'bin'));
  assert.ok(posix.includes('/usr/bin') && posix.includes('/usr/local/sbin'));
  assert.equal(posix.length, 12 + require(srcPaths.file('find-binary')).HOMEBREW_BINS.length + 2);
  const win = wellKnownDirs('/h', 'win32');
  assert.equal(win.length, 13);
  assert.ok(!win.includes('/usr/bin'));
  const opts = { login: ['/l1', '/shared'].join(path.delimiter), envPath: ['/shared', '/e1'].join(path.delimiter), home: '/h', platform: 'linux' };
  const dirs = searchDirs(opts);
  assert.deepEqual(dirs.slice(0, 3), ['/l1', '/shared', '/e1']);
  assert.equal(new Set(dirs).size, dirs.length);
  assert.equal(serverPath(opts), dirs.join(path.delimiter));
});
