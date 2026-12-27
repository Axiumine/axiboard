// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { trashProjectEntries } = require(srcPaths.file('file-management'));

test('trashProjectEntries tells apart a pick that vanished while the question was open and one the Trash refused', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-trash-failures-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'project');
  fs.mkdirSync(root);
  for (const name of ['a.md', 'b.md', 'c.md']) fs.writeFileSync(path.join(root, name), name);
  const result = await trashProjectEntries(root, ['a.md', 'b.md', 'c.md'], {
    shell: {
      trashItem: async (file) => {
        if (path.basename(file) === 'c.md') throw new Error('The Trash is full');
        fs.rmSync(file);
      },
    },
    confirm: async () => {
      fs.rmSync(path.join(root, 'a.md'));
      return true;
    },
  });
  assert.deepEqual(result.removed, ['b.md']);
  assert.deepEqual(result.failed, [
    { rel: 'a.md', error: 'No longer exists' },
    { rel: 'c.md', error: 'The Trash is full' },
  ]);
});
