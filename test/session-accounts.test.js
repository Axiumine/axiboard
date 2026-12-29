// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The account field of a form of launch options (shared/src/session-accounts.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { accountChoices, withAccounts } = require(srcPaths.file('shared/src/session-accounts'));

const accounts = [{ id: 'a', dir: '/a', label: 'Work', signedIn: true }];
const fields = [
  { key: 'claudeConfigDir', type: 'text', default: '', accounts: true },
  { key: 'model', type: 'text', default: '' },
];

test('the choices are the accounts, the automatic one first', () => {
  assert.deepEqual(accountChoices(accounts), [
    { value: '', label: 'Automatic' },
    { value: 'a', label: 'Work' },
  ]);
});

test('the field of the account is a choice with accounts, and is left out without them', () => {
  const [account, model] = withAccounts(fields, accounts);
  assert.equal(account.type, 'select');
  assert.equal(account.choices.length, 2);
  assert.equal(model, fields[1]);
  assert.deepEqual(withAccounts(fields, []), [fields[1]]);
});
