// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import { request, useCapability, useConnection } from '@/store/connection';

const NONE: ClaudeAccount[] = [];

/**
 * The Claude accounts of the computer (a folder each, CLAUDE_CONFIG_DIR) and
 * the one in front there. Empty with only one, and on a desktop that does not
 * know of them: then nothing here speaks of accounts.
 */
export function useClaudeAccounts(): { accounts: ClaudeAccount[]; current: string | null } {
  const online = useConnection((s) => s.status.state === 'online');
  const offered = useCapability('get-claude-accounts');
  const { data } = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && offered });
  const several = !!data && data.accounts.length > 1;
  return { accounts: several ? data.accounts : NONE, current: several ? data.current : null };
}

// The field of the account in a form, shared with Axiboard Server: shared/src/session-accounts.ts.
export { accountChoices, withAccounts } from '@axiboard/shared/session-accounts';
