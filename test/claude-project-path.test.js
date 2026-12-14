// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { deriveProjectPath } = require(srcPaths.file('harnesses/claude'));

/** A transcript whose one line carries `cwd`, or none when cwd is undefined. */
function transcript(file, cwd) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ type: 'user', ...(cwd && { cwd }), message: { role: 'user', content: 'hello' } }) + '\n');
}

test('the project of a Claude folder is the cwd of a transcript in it, or in one of its session folders', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-project-path-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = (name) => path.join(root, name);

  transcript(path.join(folder('direct'), 'a.jsonl'), '/work/direct');
  assert.equal(deriveProjectPath(folder('direct')), '/work/direct');

  // Only a session folder holds a transcript, as when the folder's own was deleted.
  transcript(path.join(folder('nested'), '0b7f2c7e', 'b.jsonl'), '/work/nested');
  assert.equal(deriveProjectPath(folder('nested')), '/work/nested');

  transcript(path.join(folder('agents'), '0b7f2c7e', 'subagents', 'agent-1.jsonl'), '/work/agents');
  assert.equal(deriveProjectPath(folder('agents')), '/work/agents');

  transcript(path.join(folder('no-cwd'), 'c.jsonl'));
  transcript(path.join(folder('no-cwd'), '0b7f2c7e', 'd.jsonl'));
  fs.mkdirSync(path.join(folder('no-cwd'), '0b7f2c7e', 'subagents'));
  assert.equal(deriveProjectPath(folder('no-cwd')), null, 'no transcript says where it ran');

  assert.equal(deriveProjectPath(folder('missing')), null);
});
