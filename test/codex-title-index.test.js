// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

const ID = '01a03f6c-fdf9-7c83-86e3-c388f81d765c';

test('the title index comes from the cache only while its file is the same one, unchanged', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-titles-'));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  const file = codex.titleIndexPath();
  const write = (title) => fs.writeFileSync(file, JSON.stringify({ id: ID, thread_name: title }) + '\n');
  write('First');
  // Whether two writes share a timestamp is up to the clock: the test sets what stat reports.
  const real = fs.statSync(file);
  let stat = { mtimeMs: real.mtimeMs, ctimeMs: real.ctimeMs, ino: real.ino, size: real.size };
  const statSync = t.mock.method(fs, 'statSync', () => stat);
  try {
    assert.equal(codex.readSessionTitles().get(ID), 'First');
    write('Not read');
    assert.equal(codex.readSessionTitles().get(ID), 'First', 'the same stat gives the cached titles');
    for (const field of ['size', 'ino', 'ctimeMs', 'mtimeMs']) {
      write(`Changed ${field}`);
      stat = { ...stat, [field]: stat[field] + 1 };
      assert.equal(codex.readSessionTitles().get(ID), `Changed ${field}`, `a changed ${field} reads the file again`);
    }
  } finally {
    statSync.mock.restore();
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
