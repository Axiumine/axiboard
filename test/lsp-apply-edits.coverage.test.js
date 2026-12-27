// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/apply-edits.ts: edits that start at the same place, workspace edits with only one of the two forms or none,
// edits that do not name a file, and the reasons a write is refused.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const { applyTextEdits, editsByFile, writeFileEdits } = require(srcPaths.file('lsp/apply-edits'));

const range = (l1, c1, l2, c2) => ({ start: { line: l1, character: c1 }, end: { line: l2, character: c2 } });
const edit = (r, newText) => ({ range: r, newText });

test('edits that start at the same place are applied the longer first, so an insertion stays before what it replaces', () => {
  const text = 'abcdef';
  const out = applyTextEdits(text, [edit(range(0, 1, 0, 1), '>'), edit(range(0, 1, 0, 3), 'XY')]);
  assert.equal(out, 'a>XYdef');
  assert.equal(applyTextEdits(text, [edit(range(0, 1, 0, 3), 'XY'), edit(range(0, 1, 0, 1), '>')]), 'a>XYdef');
});

test('a workspace edit gives its files from changes, from documentChanges, from both, or from neither', () => {
  const a = pathToFileURL('/p/a.txt').href;
  const b = pathToFileURL('/p/b.txt').href;
  const one = [edit(range(0, 0, 0, 0), 'x')];
  assert.deepEqual(editsByFile({ changes: { [a]: one } }), { '/p/a.txt': one });
  assert.deepEqual(editsByFile({ documentChanges: [{ textDocument: { uri: b }, edits: one }] }), { '/p/b.txt': one });
  assert.deepEqual(editsByFile({ changes: { [a]: one }, documentChanges: [{ textDocument: { uri: a }, edits: one }] }), { '/p/a.txt': [...one, ...one] });
  assert.deepEqual(editsByFile({}), {});
  assert.deepEqual(editsByFile(null), {});
  assert.deepEqual(editsByFile(undefined), {});
});

test('what does not name a file, has no edits, or is not a file address is left out', () => {
  const a = pathToFileURL('/p/a.txt').href;
  const one = [edit(range(0, 0, 0, 0), 'x')];
  const out = editsByFile({
    changes: { [a]: [], 'http://example.com/x.txt': one, 'not an address': one, [pathToFileURL('/p/c.txt').href]: 'not a list' },
    documentChanges: [null, { kind: 'rename' }, { textDocument: { uri: '' }, edits: one }, { textDocument: { uri: a }, edits: undefined }],
  });
  assert.deepEqual(out, {});
});

test('writing nothing is ok, a file outside every project is refused, and a file that cannot be read or written says which', () => {
  const inside = () => '/p';
  assert.deepEqual(writeFileEdits(null, { folderOf: inside }), { ok: true, files: 0 });
  assert.deepEqual(writeFileEdits(undefined, { folderOf: inside }), { ok: true, files: 0 });
  assert.deepEqual(writeFileEdits({ '/x/a': [], '/p/b': [] }, { folderOf: (file) => (file.startsWith('/p') ? '/p' : null) }), { error: 'Not in a project: /x/a' });
  const edits = { '/p/a.txt': [edit(range(0, 0, 0, 0), 'x')] };
  assert.deepEqual(
    writeFileEdits(edits, {
      folderOf: inside,
      readFile: () => {
        throw new Error('EACCES');
      },
    }),
    { error: 'Could not read /p/a.txt: EACCES' },
  );
  assert.deepEqual(
    writeFileEdits(edits, {
      folderOf: inside,
      readFile: () => {
        throw { message: 'odd' };
      },
    }),
    { error: 'Could not read /p/a.txt: odd' },
  );
  const written = [];
  assert.deepEqual(writeFileEdits(edits, { folderOf: inside, readFile: () => 'abc', writeFile: (file, text) => written.push([file, text]) }), { ok: true, files: 1 });
  assert.deepEqual(written, [['/p/a.txt', 'xabc']]);
  assert.deepEqual(
    writeFileEdits(edits, {
      folderOf: inside,
      readFile: () => 'abc',
      writeFile: () => {
        throw new Error('ENOSPC');
      },
    }),
    { error: 'Could not write /p/a.txt: ENOSPC' },
  );
});
