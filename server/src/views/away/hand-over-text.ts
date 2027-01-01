// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is read before work is handed over: what will run and where, with which permissions, what is run before it, what
// holds it and what it may not do.
import { agentLaunchOptions, type AgentCli, type AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS, whenText } from '@axiboard/shared/agents-away-unattended';
import type { AgentPreflight } from '@axiboard/shared/remote/dto-agents-profiles';
import type { HandOverChoice } from '@axiboard/shared/remote/dto-agents-unattended';
import type { WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES } from '@axiboard/shared/session-config';
import { textOf } from '@axiboard/shared/text-of';
import { runsWith } from '../agents/model';
import { line } from './model';

export interface Plan {
  readonly agent: AgentProfileRow;
  readonly project: string;
  readonly repository: string;
  readonly entries: readonly HandOverChoice[];
  readonly parallel: number;
  readonly startAt: number;
  readonly until: number;
  /** The folder's launch settings, which the agent's go over (get-effective-settings). */
  readonly folder: Readonly<Record<string, unknown>>;
  readonly check: AgentPreflight;
  /** The command of the project that runs first in a new worktree, or ''. */
  readonly postCreate: string;
}

/** The command the computer runs first in each worktree: none for OpenCode, nor unless the project says so for agents. */
export function postCreateOf(settings: WorktreeSettings | null, cli: string): string {
  if (!settings || cli === 'opencode' || !settings.postCreateForAgents) return '';
  return settings.postCreateCmd;
}

/** The folder's settings with the agent's over them, as the computer puts them for a start of the user's. */
function optionsOf({ agent, folder }: Plan): Record<string, unknown> {
  const own = agentLaunchOptions(agent, agent.cli);
  const asks = ['permissionMode', 'codexSandbox', 'codexApproval', 'dangerouslySkipPermissions'].some((key) => key in own);
  // A bypass of the folder's would cancel what the agent asks for.
  return { ...folder, ...(asks ? { dangerouslySkipPermissions: false } : {}), ...own };
}

/** The words of a choice; unset is the first, whose value is '' or null. */
const labelOf = (choices: readonly { value: string | null; label: string }[], value: unknown): string => choices.find((one) => (one.value ?? '') === textOf(value ?? ''))?.label ?? textOf(value);

const BYPASS: Readonly<Record<AgentCli, string>> = {
  claude: 'Skip all permission prompts: every tool call is accepted, with nobody watching.',
  codex: 'Bypass approvals and sandbox: no sandbox and nothing is asked, with nobody watching.',
  opencode: 'Auto-approve permissions: nothing is asked, with nobody watching.',
};

function permissions(plan: Plan): string {
  const { cli } = plan.agent;
  const options = optionsOf(plan);
  if (options['dangerouslySkipPermissions'] === true || (cli === 'claude' && options['permissionMode'] === 'bypassPermissions')) return BYPASS[cli];
  if (cli === 'claude') {
    const mode = options['permissionMode'];
    const unasked = mode === 'dontAsk' ? 'What is not allowed is refused, with no question.' : 'A question of permission waits for you.';
    return `${labelOf(PERMISSION_MODES, mode)}. ${unasked}`;
  }
  if (cli === 'codex') return `Sandbox ${labelOf(CODEX_SANDBOX_MODES, options['codexSandbox'])}, approval ${labelOf(CODEX_APPROVAL_POLICIES, options['codexApproval'])}.`;
  return 'As OpenCode’s own configuration says.';
}

const EXTRAS: readonly (readonly [string, string])[] = [
  ['preLaunchCmd', 'Runs before the CLI'],
  ['customArgs', 'Custom arguments'],
  ['allowedTools', 'Allowed without asking'],
  ['addDirs', 'Also given the folders'],
];

/** What else of the folder's settings runs or opens something. */
function extras(plan: Plan): string[] {
  const options = optionsOf(plan);
  const first = plan.postCreate ? [`Runs first in each new worktree: ${plan.postCreate}`] : [];
  return [...first, ...EXTRAS.flatMap(([key, label]) => (options[key] ? [`${label}: ${textOf(options[key])}`] : []))];
}

function checks({ check }: Plan): string[] {
  const account = check.account ? [`Claude account: ${check.account}`] : [];
  return [...account, ...check.problems.map(({ level, text }) => `${level === 'stop' ? 'Cannot start now' : 'Warning'}: ${text}`), ...check.notes];
}

const HOLDS = [
  'Axiboard merges nothing, pushes nothing and opens no pull request. The session is told not to either: that is an instruction, and what stops it is only the permissions above.',
  'Each new worktree is attached to the project, and Claude Code is told to trust it, as for one made in the Worktrees tab.',
  'The quota reserve and the weekly limit of the agent hold a start back.',
  'It starts only while Axiboard Server runs: what misses its window is not started.',
];

export function previewText(plan: Plan): string {
  const { agent, project, repository, entries, parallel, startAt, until } = plan;
  const tasks = entries.map((entry) => `• ${line(entry.text)} (${entry.phase ? line(entry.phase) : 'Todo'})`);
  return [
    `${entries.length} to start, ${parallel} at once, from ${whenText(startAt)}, not after ${whenText(until)}:`,
    ...tasks,
    '',
    `Project: ${line(project)}`,
    `Repository: ${line(repository)}, each in a new worktree and a branch night/…`,
    `Agent: ${line(agent.name)} · ${line(runsWith(agent))}`,
    `Permissions: ${permissions(plan)}`,
    ...extras(plan).map(line),
    ...checks(plan).map(line),
    '',
    AWAY_WORDS.handOverNote,
    ...HOLDS,
  ].join('\n');
}
