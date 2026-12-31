// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage of the account a session about to be started would run on, for the limit on how full it may be when a session
// starts another one (launch-limits.ts). Read through the software factory's quota gates (factory/quota.ts): one question
// a minute for each account, and the last good reading standing in for a while when the provider says to wait. Nothing
// that cannot be read holds a start back: an API key, or a CLI with no usage to read, has no percent to compare.
import { normalizeFactorySettings } from '../common/factory/settings';
import { createCodexQuotaGate } from './factory/codex-quota';
import { createQuotaGate, createQuotaSources } from './factory/quota';

/** What launch-limits.ts compares with the limit: each window's percent, null when it is not known. */
export interface UsageReading {
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
}

/** `account` is the Claude account to read when the session would not run on its project's: null is the default one. */
export type ReadUsage = (cli: string, projectId: string | null, account?: string | null) => Promise<UsageReading>;

export interface LaunchQuotaDeps {
  /** usage-cache.ts, shared with the status bar and the factory. */
  claudeUsage: (configDir: string | null) => Promise<unknown>;
  codexUsage: () => Promise<unknown>;
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
  claudeAccountOf: (projectId: string) => string | null;
  accounts: { has(id: string): boolean; configDir(id: string): string | null };
  now: () => number;
}

export function createLaunchQuota(deps: LaunchQuotaDeps): ReadUsage {
  // The gates ask by account: '' is the default one.
  const settings = () => normalizeFactorySettings({});
  const configDirOf = (id: string): string | null => (id !== '' && deps.accounts.has(id) ? deps.accounts.configDir(id) : null);
  const projectAccount = (projectId: string | null): string | null => (projectId ? deps.claudeAccountOf(projectId) : null);
  const sources = createQuotaSources({
    claude: createQuotaGate({ fetchUsage: deps.claudeUsage, configDirOf, settings, now: deps.now }),
    codex: createCodexQuotaGate({ fetchUsage: deps.codexUsage, authMode: deps.codexAuthMode, settings, now: deps.now }),
  });
  return (cli, projectId, account) => sources.check((account === undefined ? projectAccount(projectId) : account) ?? '', cli === 'codex' || cli === 'opencode' ? cli : 'claude');
}
