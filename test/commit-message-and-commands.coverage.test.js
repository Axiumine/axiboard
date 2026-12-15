// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A diff that names a binary file or a submodule is not a change of whitespace (commit-message.ts), a plugin whose
// root is one skill (claude-local-commands.ts), and what codex-local-commands.ts hands on.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { generateCommitMessage } = require(srcPaths.file('commit-message'));
const { scanClaudeLocal } = require(srcPaths.file('claude-local-commands'));
const codexLocal = require(srcPaths.file('codex-local-commands'));
const claudeLocal = require(srcPaths.file('claude-local-commands'));

const reindented = [
  'diff --git a/src/a.js b/src/a.js', 'index 1..2 100644', '--- a/src/a.js', '+++ b/src/a.js',
  '@@ -1,2 +1,3 @@', '-const a = {b: 1,', '-  c: 2};', '+const a = {', '+    b: 1, c: 2', '+};', '',
].join('\n');

const message = diff => generateCommitMessage({ nameStatus: 'M\0src/a.js\0', numstat: '3\t2\tsrc/a.js\0', diff }).subject;

test('a diff that also names a binary file or a submodule is not read as a change of whitespace', () => {
  assert.equal(message(reindented), 'style(a): update a.js');
  assert.equal(message(`${reindented}Binary files a/x.bin and b/x.bin differ\n`), 'fix(a): update a.js');
  assert.equal(message(`${reindented}Subproject commit 1234567\n`), 'fix(a): update a.js');
});

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

test('a synced plugin whose root is one skill gives it the plugin prefix, unless its name has it already', () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'local-cov-')));
  try {
    const config = path.join(home, '.claude');
    const plugin = (org, name, skillText) => {
      const dir = path.join(config, 'plugins', 'synced', org, name);
      write(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name }));
      write(path.join(dir, 'SKILL.md'), skillText);
    };
    plugin('acme', 'tools', '---\nname: review\ndescription: Review the change\n---\nbody\n');
    plugin('acme', 'bare', '---\ndescription: No name of its own\n---\nbody\n');
    plugin('acme', 'prefixed', '---\nname: prefixed:check\ndescription: Already named\n---\nbody\n');
    const names = scanClaudeLocal({ cwd: null, home, env: {} }).filter(entry => entry.kind === 'skill').map(entry => entry.name).sort();
    assert.deepEqual(names, ['bare:bare', 'prefixed:check', 'tools:review']);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('codex-local-commands hands on the boolean reader of the claude ones', () => {
  assert.equal(codexLocal.boolField, claudeLocal.boolField);
  assert.equal(codexLocal.boolField('yes'), true);
  assert.equal(codexLocal.boolField('off'), false);
});
