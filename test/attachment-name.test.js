// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name a file goes to the computer with (shared/src/attachment-paste.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { attachmentName, pasteText } = require(srcPaths.file('shared/src/attachment-paste'));

test('slashes and control characters go, and what is left of nothing gets a name', () => {
  assert.equal(attachmentName('a/b\\c\nd.png'), 'a_b_c_d.png');
  for (const none of ['', '  ', '.', '..']) assert.equal(attachmentName(none), 'attachment');
});

test('a long name is cut, and keeps a short extension', () => {
  assert.equal(attachmentName(`${'x'.repeat(200)}.jpeg`), `${'x'.repeat(115)}.jpeg`);
  assert.equal(attachmentName(`${'y'.repeat(200)}.not an extension`).length, 120);
  assert.equal(attachmentName('.hidden'), '.hidden');
});

test('the paths go in one paste, each quoted for the shell where it needs it', () => {
  assert.equal(pasteText(['/tmp/a.png', '/tmp/b c.png']), "\x1b[200~/tmp/a.png '/tmp/b c.png'\x1b[201~");
});
