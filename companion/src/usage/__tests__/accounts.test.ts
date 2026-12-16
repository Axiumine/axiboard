// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { fieldsFor } from '@axiboard/shared/session-config';

import { accountChoices, withAccounts } from '../accounts';

const accounts = [
  { id: 'default', dir: '/home/me/.claude', label: '~/.claude', signedIn: true },
  { id: '/home/me/.claude-work', dir: '/home/me/.claude-work', label: '~/.claude-work', signedIn: true },
];

test('a launch offers the accounts of the computer, and leaves them out with only one', () => {
  const field = withAccounts(fieldsFor('claude'), accounts).find((f) => f.key === 'claudeConfigDir');
  expect(field).toMatchObject({ type: 'select', choices: accountChoices(accounts) });
  expect(field?.choices?.map((c) => c.value)).toEqual(['', 'default', '/home/me/.claude-work']);
  expect(withAccounts(fieldsFor('claude'), []).some((f) => f.accounts)).toBe(false);
  expect(withAccounts(fieldsFor('codex'), accounts)).toEqual(fieldsFor('codex'));
});
