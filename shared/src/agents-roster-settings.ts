// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings of an agent: the words of its fields, the closed list of each CLI's permissions, the parts of Axiboard
// its sessions use, and what a change of one of them saves.
//
// Shared with the phone app: no DOM, no Node.

import { AGENT_TOOL_GROUPS, type AgentCli, type AgentPermissions, type AgentProfile, type AgentProfileRow, type AgentToolGroup } from './agent-profile';
import { CODEX_APPROVAL_POLICIES, CODEX_SANDBOX_MODES, PERMISSION_MODES, type Choice } from './session-config';

const CLI_TEXT: Record<AgentCli, string> = {
  claude: 'Anthropic, with your Claude login',
  codex: 'OpenAI, with your Codex login',
  opencode: 'The providers you added to OpenCode',
};

const BILLING_WORDS: Record<'subscription' | 'usage' | 'unknown', string> = { subscription: 'subscription', usage: 'pay per use', unknown: 'not known' };

const MODEL_HINTS: Record<AgentCli, string> = {
  claude: 'Blank uses Claude’s default. An alias or a full model name.',
  codex: 'Blank uses Codex’s default.',
  opencode: 'Blank uses OpenCode’s default. provider/model, as OpenCode lists it.',
};

/** The aliases offered for Claude Code; Codex says its own models. */
const CLAUDE_MODEL_ALIASES: readonly string[] = ['fable', 'opus', 'sonnet'];

const SETTINGS_WORDS = {
  purpose: 'One line. The other sessions read it to choose whom to ask.',
  runsWith: 'The CLI installed on this computer, with the login it already has. Axiboard keeps no copy of it.',
  account: 'Used when the project has no account of its own. Automatic follows the shell.',
  accountCodex: 'Axiboard uses one Codex login: the one you already have.',
  accountOpenCode: 'The providers you added to OpenCode.',
  effortOpenCode: 'One of the model’s variants. Blank uses OpenCode’s default.',
  permission: 'For the sessions you start yourself. When a session calls it, only what is stricter than the folder’s rules applies.',
  tools: 'Which parts of Axiboard its sessions can use. It is not a barrier: it does not stop the shell. A part turned off is refused from the next call, in open sessions too; one turned on holds for new sessions.',
  callable: 'It appears in list_agents, with its description.',
  proposes: 'Memories and changes to its skills, while they work. Nothing is used until you accept it.',
  asFolder: 'Same as the folder',
} as const;

const RESET_WORDS = {
  title: 'Reset',
  label: 'Start again as new',
  catalog: 'It goes back to how the catalog has it, with no memory.',
  own: 'It forgets its memory and its past sessions. Its instructions, skills, actions, trials and settings stay.',
  button: 'Reset…',
  open: 'Close its open sessions first.',
  done: 'Done: it is as new.',
} as const;

interface ResetQuestion {
  title: string;
  text: string;
  /** The button that says yes. */
  yes: string;
}

/** Whether a reset takes the agent back to the catalog; `row` is how the list shows it. */
const goesToCatalog = ({ catalogId }: Pick<AgentProfile, 'catalogId'>, row: Pick<AgentProfileRow, 'catalogGone'> | null | undefined): boolean => catalogId !== null && !row?.catalogGone;

/** The two questions of a reset, one after the other: only a yes to both resets the agent. */
function resetQuestions(name: string, toCatalog: boolean): readonly [ResetQuestion, ResetQuestion] {
  const goes = !toCatalog
    ? 'Its memory and what waits for your yes are deleted, and its tokens of this week are counted from zero. Its instructions, skills, actions, trials and settings stay as they are.'
    : 'Its memory, its actions, its trials and every change to its instructions, skills and settings are deleted: it goes back to how the catalog has it.';
  return [
    { title: `Reset the agent "${name}"?`, text: `${goes} Its past sessions stay readable, and it no longer knows them. Its scheduled tasks and its places in your projects stay.`, yes: 'Continue…' },
    { title: 'Are you sure?', text: `What "${name}" learnt cannot be brought back. To keep a copy, cancel and export all of it first.`, yes: 'Reset now' },
  ];
}

/** A permission of the closed list, with the choices of its CLI. */
interface Permission {
  key: keyof AgentPermissions;
  label: string;
  choices: readonly { value: string | null | boolean; label: string }[];
}

const named = (choices: readonly Choice[]): Permission['choices'] => choices.map(({ value, label }) => ({ value, label }));

const ON_OFF: Permission['choices'] = [
  { value: false, label: 'Off' },
  { value: true, label: 'On' },
];

const PERMISSIONS: Record<AgentProfile['cli'], readonly Permission[]> = {
  claude: [{ key: 'permissionMode', label: 'Permissions', choices: named(PERMISSION_MODES) }],
  codex: [
    { key: 'codexSandbox', label: 'Sandbox', choices: named(CODEX_SANDBOX_MODES) },
    { key: 'codexApproval', label: 'Approval', choices: named(CODEX_APPROVAL_POLICIES) },
    { key: 'dangerouslySkipPermissions', label: 'Bypass approvals and sandbox', choices: ON_OFF },
  ],
  opencode: [{ key: 'dangerouslySkipPermissions', label: 'Auto-approve permissions', choices: ON_OFF }],
};

/** A choice as a form holds it: a value goes as JSON, as null and '' are values of their own. */
const permissionValue = (value: unknown): string => (value === undefined ? '' : JSON.stringify(value));

/** `picked` as permissionValue writes it; '' is "as the folder": the key is absent. */
function withPermission(permissions: AgentPermissions, permission: Permission, picked: string): AgentPermissions {
  const others: AgentPermissions = Object.fromEntries(Object.entries(permissions).filter(([key]) => key !== permission.key));
  const choice = permission.choices.find((one) => JSON.stringify(one.value) === picked);
  return choice ? { ...others, [permission.key]: choice.value } : others;
}

/** The groups after one was switched; null when all are on. */
function withToolGroup(groups: AgentProfile['toolGroups'], group: AgentToolGroup): AgentToolGroup[] | null {
  const now = groups ?? [...AGENT_TOOL_GROUPS];
  const next = AGENT_TOOL_GROUPS.filter((one) => (one === group ? !now.includes(one) : now.includes(one)));
  return next.length === AGENT_TOOL_GROUPS.length ? null : next;
}

/** The parts of Axiboard an agent's sessions may use, by the names the user reads. */
const TOOL_GROUPS: Readonly<Record<AgentToolGroup, { label: string; what: string }>> = {
  read: { label: 'Read', what: 'Looking at projects, sessions and what was done, and answering its own squad and you.' },
  plan: { label: 'Plan, todos and Workboard', what: 'Reading and changing the plan and the todos of projects, and changing the Workboard.' },
  sessions: { label: 'Sessions', what: 'Starting, stopping and arranging sessions, asking agents and planning tasks.' },
  projects: { label: 'Projects', what: 'Changing projects, folders and agents, running project tasks and the merge queue.' },
  devices: { label: 'Devices', what: 'Sending texts and files to your other devices.' },
  screen: { label: 'Screen', what: 'Looking at your screen and drawing on it, when that is turned on.' },
};

export type { Permission, ResetQuestion };
export { CLI_TEXT, BILLING_WORDS, MODEL_HINTS, CLAUDE_MODEL_ALIASES, SETTINGS_WORDS, RESET_WORDS, goesToCatalog, resetQuestions, PERMISSIONS, permissionValue, withPermission, withToolGroup, TOOL_GROUPS };
