// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { getFolderIndexMtimeMs, transcriptGrewPast } = require(srcPaths.file('folder-index-state'));

test('folder index timestamp advances when an existing session file is appended', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-folder-index-'));

  try {
    const sessionPath = path.join(tmpDir, 'session.jsonl');
    fs.writeFileSync(sessionPath, '{"type":"user","message":"first"}\n', 'utf8');

    const before = getFolderIndexMtimeMs(tmpDir);

    await new Promise(resolve => setTimeout(resolve, 1100));

    fs.appendFileSync(sessionPath, '{"type":"assistant","message":"second"}\n', 'utf8');

    const after = getFolderIndexMtimeMs(tmpDir);

    assert.ok(after > before, `expected index mtime to increase (${before} -> ${after})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a transcript grew past its row only when the row has a byte offset and the file is longer', () => {
  assert.equal(transcriptGrewPast(100, 150), true);
  assert.equal(transcriptGrewPast(100, 100), false, 'read to its end');
  assert.equal(transcriptGrewPast(100, 40), false, 'shorter: replaced, which its mtime tells');
  for (const offset of [0, null, undefined]) assert.equal(transcriptGrewPast(offset, 150), false, String(offset));
});
