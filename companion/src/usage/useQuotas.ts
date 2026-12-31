// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { request, useCapability, useConnection } from '@/store/connection';
import { useClaudeAccounts } from './accounts';
import { quotaGroup, type QuotaGroup } from './quotas';

/** How often the quotas are read again: the pace of the desktop's own status bar. */
const QUOTA_MS = 5 * 60_000;
/** It polls: no SyncBar for it. */
const QUIET = { quiet: true };

/** The quotas of Claude (the account in front on the computer) and Codex, from the Stats tab's own queries; empty when the computer has none. `shown`: they are read while what shows them is on screen. */
export function useQuotas(shown = true): QuotaGroup[] {
  const online = useConnection((s) => s.status.state === 'online');
  const hasClaude = useCapability('get-usage');
  const hasCodex = useCapability('get-codex-usage');
  const { accounts, current } = useClaudeAccounts();
  const claude = useQuery({
    queryKey: ['usage', 'claude', current],
    queryFn: () => request('get-usage', current ? [current] : []),
    enabled: online && hasClaude && shown,
    refetchInterval: QUOTA_MS,
    meta: QUIET,
  });
  const codex = useQuery({
    queryKey: ['usage', 'codex'],
    queryFn: () => request('get-codex-usage'),
    enabled: online && hasCodex && shown,
    refetchInterval: QUOTA_MS,
    meta: QUIET,
  });
  if (!online) return [];
  const account = accounts.find((one) => one.id === current)?.label ?? null;
  return [quotaGroup('Claude', claude.data, account), quotaGroup('Codex', codex.data)].filter((group) => group !== null);
}
