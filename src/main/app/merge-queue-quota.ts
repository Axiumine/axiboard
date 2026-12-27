// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the account a fixer would run on has no quota left: the software factory's reading and its pause percent
// (Settings of the Factory tab). A usage that cannot be read holds nothing back, and OpenCode has none to read.

import { fetchUsage as fetchCodexUsage, getAuthMode } from '../codex-auth';
import type { ClaudeAccounts } from '../claude-accounts';
import { createCodexQuotaGate } from '../factory/codex-quota';
import { createQuotaGate } from '../factory/quota';
import { FactoryStore } from '../factory/store';
import type { DbModule } from '../main-types';
import type * as Projects from '../projects';
import { claudeUsage } from '../usage-cache';

export type QuotaAccounts = Pick<ClaudeAccounts, 'has' | 'configDir'>;

export interface QuotaReaders {
  claude: (configDir: string | null) => Promise<unknown>;
  codex: () => Promise<unknown>;
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
}

export interface QuotaCheckDeps {
  db: Pick<DbModule, 'database'>;
  projects: Pick<typeof Projects, 'claudeAccountOf'>;
  claudeAccounts: QuotaAccounts;
  usage?: QuotaReaders;
}

const APP_USAGE: QuotaReaders = { claude: claudeUsage.raw, codex: fetchCodexUsage, codexAuthMode: getAuthMode };

export function quotaCheck({ db, projects, claudeAccounts, usage = APP_USAGE }: QuotaCheckDeps): (projectId: string, cli: string) => Promise<boolean> {
  const factory = new FactoryStore(db.database);
  const settings = (projectId: string) => factory.settings(projectId);
  const now = (): number => Date.now();
  const gates = new Map([
    [
      'claude',
      createQuotaGate({
        fetchUsage: usage.claude,
        configDirOf: (projectId) => {
          const account = projects.claudeAccountOf(projectId);
          return account !== null && claudeAccounts.has(account) ? claudeAccounts.configDir(account) : null;
        },
        settings,
        now,
      }),
    ],
    ['codex', createCodexQuotaGate({ fetchUsage: usage.codex, authMode: usage.codexAuthMode, settings, now })],
  ]);
  return async (projectId, cli) => (await gates.get(cli)?.check(projectId))?.pausedBy === 'quota';
}
