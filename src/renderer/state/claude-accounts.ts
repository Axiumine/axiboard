// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts of the computer (src/main/claude-accounts.ts), kept in
// the page so that a menu can be built without waiting. With one account,
// nothing in the page speaks of accounts but the way to add another.
import type { ClaudeAccount, ClaudeAccountsAnswer } from '../../../shared/src/remote/dto';
import { ObservableValue } from './observable';

export type { ClaudeAccount, ClaudeAccountsAnswer };

/** The known accounts, the default one first. */
export const claudeAccounts = new ObservableValue<ClaudeAccount[]>([]);

/** The session in front: the status bar follows its account (status-bar.ts). */
export const sessionInFront = new ObservableValue<string | null>(null);

export const severalAccounts = (): boolean => claudeAccounts.get().length > 1;

/** An account's folder for the screen (~/.claude-work). */
export const accountLabel = (id: string): string => claudeAccounts.get().find(account => account.id === id)?.label || id;

/** Read the list again. A failure keeps the one there is. */
export async function loadClaudeAccounts(): Promise<void> {
  try {
    const answer = await window.api.getClaudeAccounts(null) as ClaudeAccountsAnswer | null | undefined;
    if (Array.isArray(answer?.accounts)) claudeAccounts.set(answer.accounts);
  } catch { /* the list stays */ }
}
