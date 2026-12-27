// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts of the computer (claude-accounts.ts): which folders are
// known, where each one keeps its things, and what the user may write.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createClaudeAccounts, claudeFolderPath } = require(srcPaths.file('claude-accounts'));

let home;
let settings;
const make = (env = {}) =>
  createClaudeAccounts({
    home,
    env,
    getSetting: (key) => settings[key] ?? null,
    setSetting: (key, value) => {
      settings[key] = value;
    },
  });

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-accounts-')));
  settings = {};
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

test('a folder a session uses is remembered once, as it was written', () => {
  const accounts = make();
  const work = path.join(home, '.claude-work');
  fs.mkdirSync(work);
  assert.deepEqual(accounts.remember(null), { id: 'default', added: false });
  assert.deepEqual(accounts.remember(work), { id: work, added: true });
  assert.deepEqual(accounts.remember(`${work}/`), { id: work, added: false }, 'the same folder');
  assert.deepEqual(accounts.remember(path.join(home, '.claude')), { id: 'default', added: false });
  assert.deepEqual(
    accounts.list().map((a) => [a.id, a.label]),
    [
      ['default', '~/.claude'],
      [work, '~/.claude-work'],
    ],
  );
  fs.rmdirSync(work);
  assert.deepEqual(accounts.ids(), ['default'], 'a folder that is gone is left out');
});

test('the user may write ~/ or a whole path, and the folder is made', () => {
  const accounts = make();
  const work = path.join(home, '.claude-work');
  assert.deepEqual(accounts.add(' ~/.claude-work/ '), { ok: true, id: work, added: true });
  assert.equal(fs.statSync(work).mode & 0o777, 0o700);
  assert.deepEqual(accounts.add(work), { ok: true, id: work, added: false }, 'already known');
  assert.deepEqual(accounts.add('~/.claude'), { ok: true, id: 'default', added: false });
  for (const wrong of ['', 'claude-work', './x', '~other/.claude', '~', '/', 'a\nb']) {
    assert.ok(accounts.add(wrong).error, JSON.stringify(wrong));
  }
  fs.writeFileSync(path.join(home, 'file'), '');
  assert.match(accounts.add('~/file').error, /not a folder/);
});

test('a folder with other files is asked about first', () => {
  const accounts = make();
  fs.mkdirSync(path.join(home, 'photos'));
  fs.writeFileSync(path.join(home, 'photos', 'a.jpg'), '');
  assert.ok(accounts.add('~/photos').confirm);
  assert.deepEqual(accounts.ids(), ['default']);
  assert.equal(accounts.add('~/photos', { confirmed: true }).ok, true);
});

test('a folder key is the name for ~/.claude and the whole path for any other account', () => {
  const accounts = make();
  const { id } = accounts.add('~/.claude-work');
  const key = accounts.folderKey(id, '-a-b');
  assert.equal(accounts.folderKey('default', '-a-b'), '-a-b');
  assert.equal(key, path.join(home, '.claude-work', 'projects', '-a-b'));
  assert.equal(accounts.idOfFolder(key), id);
  assert.equal(accounts.idOfFolder('-a-b'), 'default');
  assert.equal(claudeFolderPath('/root', key), key);
  assert.equal(claudeFolderPath('/root', '-a-b'), path.join('/root', '-a-b'));
});

test('accounts that share their conversations with a link are read once', () => {
  const accounts = make();
  const { id } = accounts.add('~/.claude-work');
  fs.symlinkSync(path.join(home, '.claude', 'projects'), path.join(id, 'projects'));
  assert.deepEqual(
    accounts.projectsRoots().map((r) => r.id),
    ['default'],
  );
  assert.equal(accounts.folderKey(id, '-a-b'), '-a-b');
});

test('the account a folder used last is what the next session is expected to use, until it is forgotten', () => {
  const accounts = make();
  const { id } = accounts.add('~/.claude-work');
  assert.equal(accounts.lastUsedIn('/p'), 'default');
  accounts.noteUsed('/p', id);
  assert.equal(accounts.lastUsedIn('/p'), id);
  accounts.forget(id);
  assert.equal(accounts.lastUsedIn('/p'), 'default');
  assert.deepEqual(accounts.ids(), ['default']);
  assert.ok(fs.existsSync(id), 'its files stay');
});

test("the app's own CLAUDE_CONFIG_DIR is the account of a session that says nothing", () => {
  const work = path.join(home, '.claude-work');
  fs.mkdirSync(work);
  const accounts = make({ CLAUDE_CONFIG_DIR: work });
  assert.equal(accounts.fallback(), work);
  assert.equal(accounts.configFile(work), path.join(work, '.claude.json'));
  assert.equal(accounts.configFile('default'), path.join(home, '.claude.json'));
});
