// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';

// The desktop Chat's channel for a pasted image (ipc/attachments.ts): the same store and limits as the phone's.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');

const { register } = require(srcPaths.file('src/main/ipc/attachments'));
const { MAX_ATTACHMENT_BYTES, shellQuote, terminalSend } = require('../shared/src/attachment-paste.ts');

function channel(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-attachments-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const handlers = new Map();
  const store = register({ handle: (name, listener) => handlers.set(name, listener), on: () => {} }, dir);
  const save = (sessionId, name, bytes) => handlers.get('save-pasted-attachment')({}, sessionId, name, bytes);
  return { dir, store, save };
}

test('saves the bytes under the session and answers with the path', (t) => {
  const { dir, save } = channel(t);
  const saved = save('s1', 'image.png', new Uint8Array([1, 2, 3]));
  assert.equal(saved.ok, true);
  assert.equal(path.dirname(saved.path), path.join(dir, 's1'));
  assert.deepEqual([...fs.readFileSync(saved.path)], [1, 2, 3]);
});

test('refuses what is too large, what is not bytes and what is not a session', (t) => {
  const { save } = channel(t);
  assert.deepEqual(save('s1', 'a.png', new Uint8Array(MAX_ATTACHMENT_BYTES + 1)), { ok: false, error: 'Too large (max 8 MB)' });
  assert.deepEqual(save('s1', 'a.png', 'text'), { ok: false, error: 'The file is empty' });
  assert.deepEqual(save('../up', 'a.png', new Uint8Array([1])), { ok: false, error: 'Not a session id' });
});

test('the store it hands back is the one the phone saves through', (t) => {
  const { dir, store } = channel(t);
  assert.equal(path.dirname(store.save('s2', 'b.txt', Buffer.from('x')).path), path.join(dir, 's2'));
});

test('paths are quoted as their system reads them, after the text', () => {
  assert.equal(shellQuote('/a/b.png'), '/a/b.png');
  assert.equal(shellQuote("/a b/it's"), "'/a b/it'\\''s'");
  assert.equal(shellQuote('C:\\work\\a.png'), 'C:\\work\\a.png');
  assert.equal(shellQuote('C:\\my work\\a.png'), '"C:\\my work\\a.png"');
  assert.deepEqual(terminalSend('see', ['/a', '/b c']), { writes: ['see ', "\x1b[200~/a '/b c'\x1b[201~"], enterAfterMs: 300 });
  assert.deepEqual(terminalSend('see\n', ['/a']).writes[0], 'see\n');
  assert.deepEqual(terminalSend('', ['/a']).writes, ['\x1b[200~/a\x1b[201~']);
  assert.deepEqual(terminalSend('go', []), { writes: ['go'], enterAfterMs: 80 });
  assert.deepEqual(terminalSend('', []), { writes: [], enterAfterMs: 80 });
});
