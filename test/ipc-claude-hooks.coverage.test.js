// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/claude-hooks.ts with settings files of its own: a file that is not understood, a hook that an update moved, no
// settings file at all, and a list of files that cannot be made.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { register } = require(srcPaths.file('ipc/claude-hooks'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-hooks-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function start({ files, isPackaged = false, execPath = '/app/axiboard' }) {
  const handlers = {};
  const hooks = register(
    { handle: (channel, fn) => { handlers[channel] = (...args) => fn(null, ...args); } },
    { settingsFiles: files, answersFile: () => '/answers/side.jsonl', execPath, script: '/app/btw-hook.js', isPackaged },
  );
  return { handlers, hooks };
}

const hookIn = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).hooks?.SubagentStop?.[0]?.hooks?.[0]?.command;

test('a settings file that is not understood is told with its error, and the answers file is always told', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  fs.writeFileSync(file, '{ not json');
  const { handlers } = start({ files: () => [file] });
  const told = handlers['get-side-answers']();
  assert.equal(told.on, false);
  assert.equal(told.file, '/answers/side.jsonl');
  assert.match(told.error, /settings\.json was not changed/);
  assert.match(handlers['set-side-answers'](true).error, /settings\.json was not changed/);
});

test('an installed app moves a hook that names another program or file to its own, and an app run from sources leaves it', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ hooks: { SubagentStop: [{ hooks: [{ type: 'command', command: 'old /gone/btw-hook.js' }] }] } }));
  const sources = start({ files: () => [file] });
  assert.equal(sources.handlers['get-side-answers']().on, true);
  assert.equal(hookIn(file), 'old /gone/btw-hook.js');
  const installed = start({ files: () => [file], isPackaged: true });
  assert.equal(installed.handlers['get-side-answers']().on, true);
  assert.match(hookIn(file), /\/app\/axiboard/);
  assert.match(hookIn(file), /\/answers\/side\.jsonl/);
});

test('with no settings file there is nothing on, and turning it on or off changes nothing', () => {
  const { handlers, hooks } = start({ files: () => [], isPackaged: true });
  assert.deepEqual(handlers['get-side-answers'](), { on: false, file: '/answers/side.jsonl' });
  assert.deepEqual(handlers['set-side-answers'](true), { on: false, file: '/answers/side.jsonl' });
  assert.deepEqual(handlers['set-side-answers']('yes'), { on: false, file: '/answers/side.jsonl' });
  assert.doesNotThrow(() => hooks.accountsChanged());
});

test('a new account is given the hook only when the hook is on; a list of files that cannot be made changes nothing and says nothing', (t) => {
  const dir = tempDir(t);
  const first = path.join(dir, 'a', 'settings.json');
  const second = path.join(dir, 'b', 'settings.json');
  const { handlers, hooks } = start({ files: () => [first, second], isPackaged: true });
  hooks.accountsChanged();
  assert.equal(fs.existsSync(second), false, 'the hook is off: a new account is left alone');
  assert.equal(handlers['set-side-answers'](true).on, true);
  fs.rmSync(second);
  hooks.accountsChanged();
  assert.equal(hookIn(second), hookIn(first));
  let asked = 0;
  const unreadableAfterTheFirst = () => {
    asked += 1;
    if (asked > 1) throw new Error('accounts unreadable');
    return [first];
  };
  const broken = start({ files: unreadableAfterTheFirst, isPackaged: true });
  assert.doesNotThrow(() => broken.hooks.accountsChanged());
  const never = start({ files: () => { throw new Error('accounts unreadable'); }, isPackaged: true });
  assert.ok(never.handlers['get-side-answers'], 'the handlers are there even when the first look failed');
});
