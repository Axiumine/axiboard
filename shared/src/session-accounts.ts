// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The field of the Claude account in a form of launch options, filled with the accounts the computer has. The phone app
// and Axiboard Server read it.

import type { ClaudeAccount } from './remote/dto';
import type { Choice, Field } from './session-config';

/** The choices of an account, what the project or the computer's shell says first. */
function accountChoices(accounts: readonly ClaudeAccount[]): Choice[] {
  return [{ value: '', label: 'Automatic' }, ...accounts.map((account) => ({ value: account.id, label: account.label }))];
}

/** A form's fields with the one for the account as a choice, or without it when there is only one. */
function withAccounts(fields: readonly Field[], accounts: readonly ClaudeAccount[]): Field[] {
  return fields.flatMap((field): Field[] => {
    if (!field.accounts) return [field];
    return accounts.length ? [{ ...field, type: 'select', choices: accountChoices(accounts) }] : [];
  });
}

export { accountChoices, withAccounts };
