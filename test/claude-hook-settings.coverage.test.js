// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-hook-settings.ts: a settings file that cannot be read, and one that cannot be written (no temporary file is
// left).
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { sideAnswersHook, setSideAnswersHook } = require(srcPaths.file('claude-hook-settings'));

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
const tmp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hook-cov-')));
  dirs.push(dir);
  return dir;
};

test('a settings file that cannot be read is not changed, and the answer says why', () => {
  const dir = tmp();
  const file = path.join(dir, 'settings.json');
  fs.mkdirSync(file);
  const state = sideAnswersHook(file);
  assert.equal(state.on, false);
  assert.match(state.error, /settings\.json was not changed: EISDIR/);
  assert.equal(sideAnswersHook(path.join(dir, 'missing.json')).on, false, 'a missing file has no hook, and is no error');
  assert.equal(sideAnswersHook(path.join(dir, 'missing.json')).error, undefined);
});

test('a hook that cannot be written leaves no temporary file behind and says why', { skip: process.getuid?.() === 0 && 'root can write anywhere' }, () => {
  const dir = tmp();
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{}\n', { mode: 0o600 });
  fs.chmodSync(dir, 0o500);
  const state = setSideAnswersHook(file, 'node btw-hook.js');
  assert.equal(state.on, false);
  assert.match(state.error, /settings\.json was not changed: EACCES/);
  fs.chmodSync(dir, 0o700);
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}\n');
});

test('an empty settings file has no hook, and adding one makes the file', () => {
  const file = path.join(tmp(), 'settings.json');
  fs.writeFileSync(file, '  \n');
  assert.deepEqual(sideAnswersHook(file), { on: false });
  assert.equal(setSideAnswersHook(file, 'node /app/btw-hook.js a.json').on, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { hooks: { SubagentStop: [{ hooks: [{ type: 'command', command: 'node /app/btw-hook.js a.json', timeout: 10 }] }] } });
});

test('a group with no hooks of its own is left alone, and the hook is added beside it', () => {
  const file = path.join(tmp(), 'settings.json');
  const others = [{ matcher: 'x' }, null, { hooks: [{ type: 'command', command: 'echo mine' }] }];
  fs.writeFileSync(file, JSON.stringify({ hooks: { SubagentStop: others } }));
  assert.deepEqual(sideAnswersHook(file), { on: false });
  const state = setSideAnswersHook(file, 'node /app/btw-hook.js a.json');
  assert.deepEqual(state, { on: true, command: 'node /app/btw-hook.js a.json' });
  const groups = JSON.parse(fs.readFileSync(file, 'utf8')).hooks.SubagentStop;
  assert.deepEqual(groups.slice(0, 3), others);
  assert.equal(groups.length, 4);
});

test('replacing the hook keeps the user\'s other hooks of the same group, and taking it out drops only ours', () => {
  const file = path.join(tmp(), 'settings.json');
  const mine = { type: 'command', command: 'echo mine' };
  fs.writeFileSync(file, JSON.stringify({ theme: 'dark', hooks: { SubagentStop: [{ matcher: 'm', hooks: [mine, { type: 'command', command: 'node /old/btw-hook.js' }] }] } }));
  assert.equal(setSideAnswersHook(file, 'node /new/btw-hook.js').command, 'node /new/btw-hook.js');
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(after.hooks.SubagentStop[0], { matcher: 'm', hooks: [mine] });
  assert.equal(after.hooks.SubagentStop[1].hooks[0].command, 'node /new/btw-hook.js');
  assert.deepEqual(setSideAnswersHook(file, null), { on: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { theme: 'dark', hooks: { SubagentStop: [{ matcher: 'm', hooks: [mine] }] } });
});

test('a write that fails reports its own error even when the temporary file cannot be removed either', () => {
  const file = path.join(tmp(), 'settings.json');
  fs.writeFileSync(file, '{}\n');
  const { renameSync, rmSync } = fs;
  fs.renameSync = () => { throw new Error('rename refused'); };
  fs.rmSync = () => { throw new Error('remove refused'); };
  try {
    const state = setSideAnswersHook(file, 'node /app/btw-hook.js a.json');
    assert.equal(state.on, false);
    assert.match(state.error, /settings\.json was not changed: rename refused/);
  } finally {
    fs.renameSync = renameSync;
    fs.rmSync = rmSync;
  }
});

test('a group whose hooks are not a list leaves the file as it is, and the answer says why', () => {
  const file = path.join(tmp(), 'settings.json');
  const written = JSON.stringify({ hooks: { SubagentStop: [{ hooks: 'mine' }] } });
  fs.writeFileSync(file, written);
  const state = setSideAnswersHook(file, 'node /app/btw-hook.js a.json');
  assert.deepEqual(state, { on: false, error: `${file} was not changed: its hooks are not in the form Claude Code uses` });
  assert.equal(fs.readFileSync(file, 'utf8'), written);
});
