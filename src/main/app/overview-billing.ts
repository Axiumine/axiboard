// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude account a project's sessions use, and how each CLI is paid for in it, put together from what main.ts has, for the
// readers of the Overview that need them.
import type { ClaudeAccounts } from '../claude-accounts';
import { getAuthMode } from '../codex-auth';
import type { DbModule } from '../main-types';
import { createBilling, type BillingDeps, type BillingOf } from '../overview/billing';

export interface ProjectBillingDeps {
  db: Pick<DbModule, 'getProject'>;
  claudeAccounts: ClaudeAccounts;
  /** The environment sessions start with (pty-env.ts). */
  env: BillingDeps['env'];
}

export function projectBilling({ db, claudeAccounts: accounts, env }: ProjectBillingDeps): { accountOf: BillingDeps['accountOf']; billingOf: BillingOf } {
  const accountOf: BillingDeps['accountOf'] = ({ id, root }) => db.getProject(id)?.claudeConfigDir || accounts.lastUsedIn(root);
  return { accountOf, billingOf: createBilling({ env, accountOf, accounts, codexAuthMode: getAuthMode }) };
}
