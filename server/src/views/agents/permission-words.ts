// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session of an agent may do without asking, in words, for a yes that starts one: the agent's permissions over
// the folder's.
import { agentLaunchOptions, type AgentCli, type AgentProfileRow } from '@axiboard/shared/agent-profile';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } from '@axiboard/shared/session-config';
import { textOf } from '@axiboard/shared/text-of';

type Folder = Readonly<Record<string, unknown>>;

/** The folder's settings with the agent's over them, as the computer puts them for a start of the user's. */
export function optionsOf(agent: AgentProfileRow, folder: Folder): Record<string, unknown> {
  const own = agentLaunchOptions(agent, agent.cli);
  const asks = ['permissionMode', 'codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'].some((key) => key in own);
  // A bypass of the folder's would cancel what the agent asks for.
  return { ...folder, ...(asks ? { dangerouslySkipPermissions: false } : {}), ...own };
}

/** The words of a choice; unset is the first, whose value is '' or null. */
const labelOf = (choices: readonly { value: string | null; label: string }[], value: unknown): string => choices.find((one) => (one.value ?? '') === textOf(value ?? ''))?.label ?? textOf(value);

const BYPASS: Readonly<Record<AgentCli, string>> = {
  claude: 'Skip all permission prompts: every tool call is accepted',
  codex: 'Bypass approvals and sandbox: no sandbox and nothing is asked',
  opencode: 'Auto-approve permissions: nothing is asked',
};

const QUESTION = 'A question of permission waits for you.';

/**
 * What is said of a Claude mode after its name. Nothing of the one of Claude Code's own settings, which is not known
 * here, nor of Auto: as the desktop says nothing of them.
 */
const AFTER = new Map<unknown, string>([
  ['default', QUESTION],
  ['acceptEdits', QUESTION],
  ['plan', QUESTION],
  ['dontAsk', 'What is not allowed is refused, with no question.'],
]);

/** The name of what the session may do, and what follows it. */
function partsOf(agent: AgentProfileRow, folder: Folder, bypassed: string): readonly [name: string, then?: string | undefined] {
  const { cli } = agent;
  const options = optionsOf(agent, folder);
  if (options['dangerouslySkipPermissions'] === true || (cli === 'claude' && options['permissionMode'] === 'bypassPermissions')) return [`${BYPASS[cli]}${bypassed}.`];
  if (cli === 'claude') return [`${labelOf(PERMISSION_MODES, options['permissionMode'])}.`, AFTER.get(options['permissionMode'])];
  if (cli === 'codex') return [`Sandbox ${labelOf(CODEX_SANDBOX_MODES, options['codexSandbox'])}, approval ${labelOf(CODEX_APPROVAL_POLICIES, options['codexApproval'])}.`];
  return ['As OpenCode’s own configuration says.'];
}

/** `bypassed` ends what is said where nothing is asked. */
export const permissionWords = (agent: AgentProfileRow, folder: Folder, bypassed = ''): string => partsOf(agent, folder, bypassed).filter(Boolean).join(' ');

/** The name alone, for where the desktop's line on a mode that asks is said too. */
export const permissionName = (agent: AgentProfileRow, folder: Folder, bypassed = ''): string => partsOf(agent, folder, bypassed)[0];
