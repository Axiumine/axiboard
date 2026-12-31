// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What "Runs with" shows of a session of an agent, and what is sent of it: what the form shows is what runs
// (src/main/remote-launch.ts and src/main/agents/launch-policy.ts read it).

import type { AgentCli, AgentProfile } from '@axiboard/shared/agent-profile';
import { agentFormDefaults, agentStartOptions } from '@axiboard/shared/agents-actions-start';
import { fieldsFor } from '@axiboard/shared/session-config';

export type Values = Record<string, unknown>;

/** The keys that say what the session may do, hidden while it is asked to change nothing. */
export const PERMISSION_FIELDS = ['permissionMode', 'codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'] as const;

/** A read-only start, as the computer makes it (agents/launch-policy.ts). */
const READ_ONLY: Values = { permissionMode: 'plan', codexSandbox: 'read-only', dangerouslySkipPermissions: false };

export type Source = {
  profile: Pick<AgentProfile, 'cli' | 'model' | 'effort' | 'permissions' | 'claudeConfigDir'>;
  cli: AgentCli;
  /** The folder's effective settings. */
  folder: Values;
  projectAccount?: string | null;
  readOnly?: boolean;
};

const only = (cli: AgentCli, values: Values): Values => {
  const keys = new Set(fieldsFor(cli).map((field) => field.key));
  return Object.fromEntries(Object.entries(values).filter(([key]) => keys.has(key)));
};

/** The folder's settings, the agent's over them, and what was changed here over both. */
export function shownValues({ profile, cli, folder, projectAccount, readOnly }: Source, changed: Values): Values {
  const base = only(cli, folder);
  const agent = agentFormDefaults({ agent: profile, cli, folder: base, projectAccount });
  // Only what this CLI has: an agent of another CLI asks it for nothing, and the folder's bypass stays.
  const asks = Object.keys(only(cli, { ...profile.permissions })).length > 0;
  // A bypass of the folder's would cancel the mode the agent asks for: the computer takes it off.
  if (asks && profile.permissions.dangerouslySkipPermissions === undefined && base.dangerouslySkipPermissions) agent.dangerouslySkipPermissions = false;
  return only(cli, { ...agent, ...changed, ...(readOnly ? READ_ONLY : {}) });
}

/** One edit of the form, as what was changed by hand. Picking a permission mode drops the skip, as on the desktop. */
export function changedBy(changed: Values, before: Values, next: Values): Values {
  const edits = Object.fromEntries(Object.entries(next).filter(([key, value]) => before[key] !== value));
  return { ...changed, ...edits, ...('permissionMode' in edits && !('dangerouslySkipPermissions' in edits) ? { dangerouslySkipPermissions: false } : {}) };
}

/** A start of New session: all that was shown, with what was changed by hand named beside it. */
export function formOptions(agentId: string, cli: AgentCli, shown: Values, changed: Values, readOnly: boolean): Values {
  if (!readOnly) return agentStartOptions(agentId, cli, shown, changed);
  // A permission picked before Read only was switched on is not sent over it.
  const kept = Object.fromEntries(Object.entries(changed).filter(([key]) => !PERMISSION_FIELDS.some((one) => one === key)));
  return { ...agentStartOptions(agentId, cli, shown, kept), agentReadOnly: true };
}
