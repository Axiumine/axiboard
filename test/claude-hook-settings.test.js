// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Earlier versions could add a hook to Claude Code's settings to save the answers of side questions: the app takes it
// out at its start (claude-hook-settings.ts), and touches nothing else of the user's file.
const srcPaths = require('../testing/paths');
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { removeSideAnswersHooks } = require(srcPaths.file('src/main/claude-hook-settings.ts'));

const OURS = { type: 'command', command: 'if [ -x "/a" ]; then "/a" "/x/btw-hook.js" "/x/answers"; fi', timeout: 10 };
const THEIRS = { type: 'command', command: 'say done' };

function settingsFile(t, value) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-hook-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  if (value !== undefined) fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o640 });
  return file;
}
const clean = (...files) => removeSideAnswersHooks({ installed: true, files: () => files });
const readBack = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test("only our hook goes: the user's own hooks, groups and settings stay", (t) => {
  const file = settingsFile(t, {
    model: 'opus',
    hooks: { Stop: [{ hooks: [THEIRS] }], SubagentStop: [{ matcher: 'a', hooks: [THEIRS, OURS] }, { hooks: [OURS] }, { hooks: [THEIRS] }, { matcher: 'empty' }] },
  });
  clean(file);
  assert.deepEqual(readBack(file), {
    model: 'opus',
    hooks: { Stop: [{ hooks: [THEIRS] }], SubagentStop: [{ matcher: 'a', hooks: [THEIRS] }, { hooks: [THEIRS] }, { matcher: 'empty' }] },
  });
  assert.equal(fs.statSync(file).mode & 0o777, 0o640, 'the file keeps its permissions');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json'], 'nothing is left beside it');
});

test('what held our hook alone goes with it', (t) => {
  const alone = settingsFile(t, { model: 'opus', hooks: { SubagentStop: [{ hooks: [OURS] }] } });
  const beside = settingsFile(t, { hooks: { Stop: [], SubagentStop: [{ hooks: [OURS] }] } });
  clean(alone, beside);
  assert.deepEqual(readBack(alone), { model: 'opus' });
  assert.deepEqual(readBack(beside), { hooks: { Stop: [] } });
});

test('a file without our hook is not written at all', (t) => {
  const texts = ['{"hooks":{"SubagentStop":[{"hooks":[{"command":"say done"}]}]}}', '{ "model":"opus" }', '', '{"hooks":{}}'];
  const files = texts.map((text) => settingsFile(t, text));
  const missing = settingsFile(t);
  clean(...files, missing);
  assert.deepEqual(
    files.map((file) => fs.readFileSync(file, 'utf8')),
    texts,
  );
  assert.equal(fs.existsSync(missing), false);
});

test('a file that cannot be read or understood stays as it is, and the others are still done', (t) => {
  const texts = ['{ not json', '[]', '{"hooks":[]}', '{"hooks":{"SubagentStop":{}}}', JSON.stringify({ hooks: { SubagentStop: [{ hooks: [OURS] }, { hooks: OURS }] } })];
  const files = texts.map((text) => settingsFile(t, text));
  const good = settingsFile(t, { hooks: { SubagentStop: [{ hooks: [OURS] }] } });
  clean(...files, path.dirname(files[0]), good);
  assert.deepEqual(
    files.map((file) => fs.readFileSync(file, 'utf8')),
    texts,
  );
  assert.deepEqual(readBack(good), {});
});

test('a write that fails leaves the file whole and nothing beside it', (t) => {
  const file = settingsFile(t, { hooks: { SubagentStop: [{ hooks: [OURS] }] } });
  const before = fs.readFileSync(file, 'utf8');
  const rename = mock.method(fs, 'renameSync', () => {
    throw new Error('EPERM');
  });
  clean(file);
  // Even when what was written beside it cannot be taken away.
  const remove = mock.method(fs, 'rmSync', () => {
    throw new Error('EBUSY');
  });
  clean(file);
  remove.mock.restore();
  rename.mock.restore();
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a file that goes while it is read is written again in its folder', (t) => {
  const file = settingsFile(t, { hooks: { SubagentStop: [{ hooks: [OURS] }] } });
  const real = mock.method(fs, 'realpathSync', () => {
    throw new Error('ENOENT');
  });
  clean(file);
  real.mock.restore();
  assert.deepEqual(readBack(file), {});
});

test('a version that is not installed changes nothing, and accounts that cannot be listed do not stop the start', (t) => {
  const file = settingsFile(t, { hooks: { SubagentStop: [{ hooks: [OURS] }] } });
  const before = fs.readFileSync(file, 'utf8');
  removeSideAnswersHooks({ installed: false, files: () => [file] });
  removeSideAnswersHooks({
    installed: true,
    files: () => {
      throw new Error('no accounts');
    },
  });
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
