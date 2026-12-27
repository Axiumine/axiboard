// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-accounts.ts: whether an account is signed in (read from its config file, kept while the file is the same, and
// the last answer kept while the file is being written), and a folder that cannot be made.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const accountsModule = require(srcPaths.file('claude-accounts'));

let home;
let accounts;
beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-cov-')));
  const settings = {};
  accounts = accountsModule.createClaudeAccounts({
    home,
    env: {},
    getSetting: (k) => settings[k] ?? null,
    setSetting: (k, v) => {
      settings[k] = v;
    },
  });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const signedIn = (id) => accounts.list().find((account) => account.id === id).signedIn;

test('the default account id is exported', () => {
  assert.equal(accountsModule.DEFAULT_ACCOUNT, 'default');
});

test('an account is signed in when its config file has a login or an API key, and it is read again only when the file changes', () => {
  const work = accounts.add('~/.claude-work').id;
  const config = path.join(work, '.claude.json');
  assert.equal(signedIn(work), false, 'no config file');
  fs.writeFileSync(config, JSON.stringify({ oauthAccount: { emailAddress: 'someone@example.com' } }));
  assert.equal(signedIn(work), true);
  const read = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (...args) => {
    if (args[0] === config) reads += 1;
    return Reflect.apply(read, fs, args);
  };
  try {
    assert.equal(signedIn(work), true);
    assert.equal(reads, 0, 'the same file is not read again');
  } finally {
    fs.readFileSync = read;
  }
  fs.writeFileSync(config, JSON.stringify({ primaryApiKey: 'sk-key', padding: 'x' }));
  assert.equal(signedIn(work), true);
  fs.writeFileSync(config, JSON.stringify({ theme: 'dark', padding: 'longer than before' }));
  assert.equal(signedIn(work), false);
  fs.writeFileSync(config, 'null');
  assert.equal(signedIn(work), false, 'a file with nothing in it signs nobody in');
});

test('a config file that is being written keeps the last answer, and one never read is not signed in', () => {
  const work = accounts.add('~/.claude-work').id;
  const config = path.join(work, '.claude.json');
  fs.writeFileSync(config, '{ "oauthAccount": { "emailAddress": "someone@example.com" }, "pad": 1 }');
  assert.equal(signedIn(work), true);
  fs.writeFileSync(config, '{ "oauthAccount": { "emai');
  assert.equal(signedIn(work), true, 'what it said before');
  const other = accounts.add('~/.claude-other').id;
  fs.writeFileSync(path.join(other, '.claude.json'), '{ half');
  assert.equal(signedIn(other), false);
});

test('a folder that cannot be made is refused with the system error', () => {
  const blocker = path.join(home, 'a-file');
  fs.writeFileSync(blocker, 'x');
  const result = accounts.add(path.join(blocker, 'inside'));
  assert.equal(result.ok, false);
  assert.match(result.error, /ENOTDIR|not a directory/i);
});

test('a CLAUDE_CONFIG_DIR that is the default folder, or a link to it, is not a second account', () => {
  const settings = {};
  const viaLink = path.join(home, 'link-to-default');
  fs.symlinkSync(path.join(home, '.claude'), viaLink);
  for (const dir of [path.join(home, '.claude'), viaLink]) {
    const same = accountsModule.createClaudeAccounts({
      home,
      env: { CLAUDE_CONFIG_DIR: dir },
      getSetting: (k) => settings[k] ?? null,
      setSetting: (k, v) => {
        settings[k] = v;
      },
    });
    assert.deepEqual(same.ids(), ['default']);
  }
});

test('an account outside the home is labelled with its whole path', () => {
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-out-')));
  try {
    assert.equal(accounts.add(outside).ok, true);
    assert.equal(accounts.label(outside), outside);
    assert.equal(accounts.label('default'), '~/.claude');
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('a folder that is not there yet is the id of an account that is not listed, and add() wants text', () => {
  const missing = path.join(home, 'not-made-yet');
  assert.deepEqual(accounts.remember(missing), { id: missing, added: false });
  assert.equal(accounts.ids().includes(missing), false);
  for (const text of [undefined, null, 42, {}, '   ']) assert.deepEqual(accounts.add(text), { ok: false, error: 'Write a folder, for example ~/.claude-work' });
});

test('the key of a folder of an account that is not known is under that account', () => {
  const stranger = path.join(home, 'stranger');
  assert.equal(accounts.folderKey(stranger, '-x-y'), path.join(stranger, 'projects', '-x-y'));
  assert.equal(accounts.folderKey('default', '-x-y'), '-x-y');
});

test('the account of a folder with nothing to go by is the fallback, and a note of the account already used changes nothing', () => {
  const settings = {};
  const own = accountsModule.createClaudeAccounts({
    home,
    env: {},
    getSetting: (k) => settings[k] ?? null,
    setSetting: (k, v) => {
      settings[k] = v;
    },
  });
  assert.equal(own.lastUsedIn(null), 'default');
  assert.equal(own.lastUsedIn(undefined), 'default');
  own.noteUsed(null, 'default');
  own.noteUsed(path.join(home, 'proj'), 'default');
  assert.deepEqual(settings, {}, 'nothing was saved');
  const work = own.add('~/.claude-work').id;
  own.noteUsed(path.join(home, 'proj'), work);
  assert.equal(own.lastUsedIn(path.join(home, 'proj')), work);
});
