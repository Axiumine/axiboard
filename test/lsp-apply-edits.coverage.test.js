// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/apply-edits.ts: edits that start at the same place, and the reasons a write is refused.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { applyTextEdits, textsOf, writeFileEdits } = require(srcPaths.file('lsp/apply-edits'));

const range = (l1, c1, l2, c2) => ({ start: { line: l1, character: c1 }, end: { line: l2, character: c2 } });
const edit = (r, newText) => ({ range: r, newText });

test('edits that start at the same place are applied the longer first, so an insertion stays before what it replaces', () => {
  const text = 'abcdef';
  const out = applyTextEdits(text, [edit(range(0, 1, 0, 1), '>'), edit(range(0, 1, 0, 3), 'XY')]);
  assert.equal(out, 'a>XYdef');
  assert.equal(applyTextEdits(text, [edit(range(0, 1, 0, 3), 'XY'), edit(range(0, 1, 0, 1), '>')]), 'a>XYdef');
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

test('a file changed since the edits were worked out stops the whole write', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-lsp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [a, b] = ['a.ts', 'b.ts'].map((name) => path.join(dir, name));
  fs.writeFileSync(a, 'old();\n');
  fs.writeFileSync(b, 'old();\n');
  const edits = { [a]: [edit(range(0, 0, 0, 3), 'renamed')], [b]: [edit(range(0, 0, 0, 3), 'renamed')] };
  const asRead = textsOf(edits);
  fs.writeFileSync(b, '// added by an agent\nold();\n');
  assert.deepEqual(writeFileEdits(edits, { folderOf: () => dir, asRead }), { error: `${b} changed while you were asked, so no file that is not open was written: undo in the open ones, then rename again.` });
  assert.equal(fs.readFileSync(a, 'utf8'), 'old();\n');
  assert.equal(fs.readFileSync(b, 'utf8'), '// added by an agent\nold();\n');
  assert.deepEqual(writeFileEdits(edits, { folderOf: () => dir, asRead: textsOf(edits) }), { ok: true, files: 2 });
  assert.equal(fs.readFileSync(a, 'utf8'), 'renamed();\n');
  // One that cannot be read is left out, for the write to say why.
  assert.deepEqual([...textsOf({ [path.join(dir, 'gone.ts')]: [] })], []);
  assert.deepEqual([...textsOf(null)], []);
});
