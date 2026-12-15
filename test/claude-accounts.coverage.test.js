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
  accounts = accountsModule.createClaudeAccounts({ home, env: {}, getSetting: k => settings[k] ?? null, setSetting: (k, v) => { settings[k] = v; } });
  fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const signedIn = id => accounts.list().find(account => account.id === id).signedIn;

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
