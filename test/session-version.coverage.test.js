// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The readers of src/main/session-version.ts on real files in a temporary folder: the version a Claude transcript ends with,
// the one the native installer's link points to, the one a Codex session starts with and the one its cache names, and what
// each says when it has nothing.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const versions = require(srcPaths.file('session-version'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'session-version-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the last version a transcript carries, from the end of the file only', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 's.jsonl');
  fs.writeFileSync(file, '{"version":"2.0.1"}\n{"version":"2.1.5","x":1}\nnot json\n');
  assert.equal(versions.lastVersionInFile(file), '2.1.5');
  fs.writeFileSync(file, `{"version":"9.9.9"}\n${'x'.repeat(100)}\n{"version":"2.1.6"}\n`);
  assert.equal(versions.lastVersionInFile(file, { tailBytes: 60 }), '2.1.6');
  assert.equal(versions.lastVersionInFile(file, { tailBytes: 10 }), null);
  assert.equal(versions.lastVersionInFile(path.join(dir, 'missing.jsonl')), null);
});

test('the version the native installer links to', (t) => {
  const home = tempDir(t);
  assert.equal(versions.nativeClaudeVersion({ home }), null, 'no link');
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  fs.symlinkSync(path.join(home, '.local', 'share', 'claude', 'versions', '2.1.7'), path.join(home, '.local', 'bin', 'claude'));
  assert.equal(versions.nativeClaudeVersion({ home }), '2.1.7');
  fs.rmSync(path.join(home, '.local', 'bin', 'claude'));
  fs.symlinkSync('/usr/bin/claude', path.join(home, '.local', 'bin', 'claude'));
  assert.equal(versions.nativeClaudeVersion({ home }), null, 'a link that is not to a version');
});

test('the version a Codex session starts with, and the one its cache names', (t) => {
  const home = tempDir(t);
  const file = path.join(home, 'rollout.jsonl');
  fs.writeFileSync(file, '{"type":"session_meta","payload":{"cli_version":"0.80.1"}}\n{"cli_version":"9.9.9"}\n');
  assert.equal(versions.codexSessionVersion(file), '0.80.1');
  fs.writeFileSync(file, '{"type":"event"}\n{"cli_version":"9.9.9"}\n');
  assert.equal(versions.codexSessionVersion(file), null, 'only the first line counts');
  assert.equal(versions.codexSessionVersion(path.join(home, 'missing.jsonl')), null);

  assert.equal(versions.codexInstalledVersion({ home, env: {} }), null, 'no cache');
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'models_cache.json'), '{"client_version":"0.81.0-alpha.2"}');
  assert.equal(versions.codexInstalledVersion({ home, env: {} }), '0.81.0');
  fs.mkdirSync(path.join(home, 'elsewhere'));
  fs.writeFileSync(path.join(home, 'elsewhere', 'models_cache.json'), '{"client_version":"0.90.0"}');
  assert.equal(versions.codexInstalledVersion({ home, env: { CODEX_HOME: path.join(home, 'elsewhere') } }), '0.90.0');
  fs.writeFileSync(path.join(home, 'elsewhere', 'models_cache.json'), '{"client_version":5}');
  assert.equal(versions.codexInstalledVersion({ home, env: { CODEX_HOME: path.join(home, 'elsewhere') } }), null);
});

test('the versions of a session: its transcript first, then what is installed, then nothing', (t) => {
  const home = tempDir(t);
  const claude = path.join(home, 'c.jsonl');
  fs.writeFileSync(claude, '{"version":"2.1.5"}\n');
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  fs.symlinkSync('/x/versions/2.1.9', path.join(home, '.local', 'bin', 'claude'));
  assert.deepEqual(versions.versionsFor({ cli: 'claude', transcript: claude, home }), { session: '2.1.5', installed: '2.1.9', source: 'transcript' });
  assert.deepEqual(versions.versionsFor({ cli: 'claude', transcript: null, home }), { installed: '2.1.9', source: 'install' });
  const codex = path.join(home, 'x.jsonl');
  fs.writeFileSync(codex, '{"cli_version":"0.80.1"}\n');
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'models_cache.json'), '{"client_version":"0.82.0"}');
  assert.deepEqual(versions.versionsFor({ cli: 'codex', transcript: codex, home, env: {} }), { session: '0.80.1', installed: '0.82.0', source: 'transcript' });
  assert.deepEqual(versions.versionsFor({ cli: 'codex', home, env: {} }), { installed: '0.82.0', source: 'install' });
  assert.deepEqual(versions.versionsFor({ cli: 'opencode', home }), { source: 'unknown' });
  assert.deepEqual(versions.versionsFor(), { source: 'unknown' });
});

test('a file that cannot be closed after it was read still gives its version', (t) => {
  const dir = tempDir(t);
  const closing = {
    ...fs,
    closeSync() {
      throw new Error('EIO');
    },
  };
  const claude = path.join(dir, 'c.jsonl');
  fs.writeFileSync(claude, '{"version":"2.1.5"}\n');
  assert.equal(versions.lastVersionInFile(claude, { fsImpl: closing }), '2.1.5');
  const codex = path.join(dir, 'x.jsonl');
  fs.writeFileSync(codex, '{"cli_version":"0.80.1"}\n');
  assert.equal(versions.codexSessionVersion(codex, { fsImpl: closing }), '0.80.1');
});
