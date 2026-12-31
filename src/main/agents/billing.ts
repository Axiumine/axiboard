// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether an agent's session would be paid by a subscription or by use, for a CLI and an account. It is what
// overview/billing.ts knows of a project, plus the names of the variables the folder's local.sh files set: a name is
// matched and no value is kept, shown or logged. What cannot be told is `unknown`.

import fs from 'node:fs';
import type { AgentCli } from '../../../shared/src/agent-profile';
import type { AgentPreflight } from '../../common/ipc/agents-api';
import type { Billing } from '../../../shared/src/overview/cost';
import { createBilling, type BillingDeps } from '../overview/billing';

type AgentBilling = AgentPreflight['billing'];

interface AgentBillingQuestion {
  cli: AgentCli;
  /** The Claude account the session would use. */
  account: string;
  /** The folder it would start in. */
  root: string;
  /** The local.sh files its shell would source. */
  envFiles: readonly string[];
}

export interface AgentBillingAnswer {
  billing: AgentBilling;
  /** A local.sh of the folder sets ANTHROPIC_API_KEY, or the shell's environment does. */
  hasKey: boolean;
}

export type AgentBillingOf = (question: AgentBillingQuestion) => Promise<AgentBillingAnswer>;

/** The variables that change who pays. */
const PAYING: ReadonlySet<string> = new Set(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']);
const EMPTY: ReadonlySet<string> = new Set(['', '""', "''"]);

/** The name a line assigns something to, when it is one that pays; the value is looked at only to see it is there. */
function payingName(line: string): string | null {
  const at = line.indexOf('=');
  const name = line
    .slice(0, Math.max(at, 0))
    .trim()
    .replace(/^export\s+/, '');
  return PAYING.has(name) && !EMPTY.has(line.slice(at + 1).trim()) ? name : null;
}

async function namesSetIn(files: readonly string[]): Promise<Set<string>> {
  const names = new Set<string>();
  for (const file of files) {
    try {
      for (const line of (await fs.promises.readFile(file, 'utf8')).split('\n')) {
        const name = payingName(line);
        if (name) names.add(name);
      }
    } catch {
      // A file that cannot be read sets nothing that is known; it is not told, as an error could quote it.
    }
  }
  return names;
}

const WORDS: Record<Billing, AgentBilling> = { plan: 'subscription', api: 'usage', own: 'unknown', unknown: 'unknown' };

export function createAgentBilling(deps: Omit<BillingDeps, 'accountOf'>): AgentBillingOf {
  return async ({ cli, account, root, envFiles }) => {
    const shellSets = cli === 'claude' ? await namesSetIn(envFiles) : new Set<string>();
    const billing = await createBilling({ ...deps, accountOf: () => account })(cli, { id: '', root }, shellSets);
    const hasKey = cli === 'claude' && (shellSets.has('ANTHROPIC_API_KEY') || !!deps.env.ANTHROPIC_API_KEY);
    return { billing: WORDS[billing], hasKey };
  };
}
