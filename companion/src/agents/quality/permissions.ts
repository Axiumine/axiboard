// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session of an agent would be allowed to do in a folder: the folder's settings with the agent's own over them,
// as the computer starts it.
import { agentLaunchOptions, type AgentProfileRow } from '@axiboard/shared/agent-profile';
import { fieldsFor, resolveOptions } from '@axiboard/shared/session-config';

const KEYS = ['permissionMode', 'codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'];
/** The values that take the questions or the limits away. */
const LOOSE: readonly unknown[] = ['bypassPermissions', 'danger-full-access', true];

export type PermissionLine = { key: string; label: string; value: string; fromAgent: boolean; loose: boolean };

export function permissionLines(agent: Pick<AgentProfileRow, 'cli' | 'model' | 'effort' | 'permissions'>, folder: Record<string, unknown>): PermissionLine[] {
  const own = agentLaunchOptions(agent, agent.cli);
  const ofFolder: Record<string, unknown> = resolveOptions(agent.cli, folder, {});
  const options: Record<string, unknown> = { ...ofFolder, ...own };
  // As the computer starts it (launch-policy): a bypass of the folder's would cancel what the agent asks for.
  const lifted = KEYS.some((key) => Object.hasOwn(own, key)) && own.dangerouslySkipPermissions === undefined && !!ofFolder.dangerouslySkipPermissions;
  if (lifted) options.dangerouslySkipPermissions = false;
  return fieldsFor(agent.cli).flatMap((field) => {
    if (!KEYS.includes(field.key)) return [];
    const value = options[field.key];
    // Claude's has no field of its own: it shows only when it is on.
    if (field.hidden && value !== true) return [];
    const words = typeof value === 'boolean' ? (value ? 'On' : 'Off') : (field.choices?.find((choice) => choice.value === value)?.label ?? String(value ?? 'Default'));
    return [{ key: field.key, label: field.label ?? 'Skip permission prompts', value: words, fromAgent: Object.hasOwn(own, field.key) || (lifted && field.key === 'dangerouslySkipPermissions'), loose: LOOSE.includes(value) }];
  });
}
