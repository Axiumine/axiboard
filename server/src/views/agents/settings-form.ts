// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of an agent as fields of a form, and what the form holds as the change to save. What belongs to a CLI is
// kept under its name, so that another CLI starts from nothing.
import { AGENT_COLORS, AGENT_ICONS, AGENT_TOOL_GROUPS, type AgentDraft, type AgentPermissions, type AgentProfile } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import { CLAUDE_MODEL_ALIASES, CLI_TEXT, MODEL_HINTS, SETTINGS_WORDS } from '@axiboard/shared/agents-roster-settings';
import { CLAUDE_EFFORTS, CODEX_APPROVAL_POLICIES, CODEX_EFFORTS, CODEX_SANDBOX_MODES, PERMISSION_MODES } from '@axiboard/shared/session-config';
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import type { Choice } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';
import { CLI_NAMES } from './model';

export interface ToolSet {
  readonly group: string;
  readonly tools: readonly { readonly name: string }[];
}

export interface FormSources {
  readonly accounts: readonly ClaudeAccount[];
  readonly toolSets: readonly ToolSet[];
  /** The models Codex says it has; none before it was ever read. */
  readonly codexModels: readonly string[];
  /** The most tokens a week; 0 for no limit, or before it is read. */
  readonly weeklyTokens: number;
}

/** A model the list does not have, written below it. */
const OTHER_MODEL = '~other';

const HINTS: Readonly<Record<string, string>> = MODEL_HINTS;
const CLI_HELP: Readonly<Record<string, string>> = CLI_TEXT;

/** Nothing of the agent's own: the folder's rules. */
const FOLDER = 'folder';
/** The CLI's own default, where the value the CLI takes is null or ''. Never a value of a choice: 'default' is Manual, and the main Claude account. */
const USUAL = 'usual';

const GROUP_NAMES: Readonly<Record<(typeof AGENT_TOOL_GROUPS)[number], string>> = { read: 'Read', plan: 'Plan and todos', sessions: 'Sessions', projects: 'Projects', devices: 'Devices', screen: 'Screen' };

interface PermissionField {
  readonly key: keyof AgentPermissions;
  readonly label: string;
  readonly choices: readonly { value: string | boolean | null; label: string }[];
}

const SKIP = [
  { value: false, label: 'Off' },
  { value: true, label: 'On' },
];

const PERMISSIONS: Readonly<Record<string, readonly PermissionField[]>> = {
  claude: [
    { key: 'permissionMode', label: 'Permissions', choices: PERMISSION_MODES },
    { key: 'dangerouslySkipPermissions', label: 'Skip all permission prompts', choices: SKIP },
  ],
  codex: [
    { key: 'codexSandbox', label: 'Sandbox', choices: CODEX_SANDBOX_MODES },
    { key: 'codexApproval', label: 'Approval', choices: CODEX_APPROVAL_POLICIES },
    { key: 'dangerouslySkipPermissions', label: 'Bypass approvals and sandbox', choices: SKIP },
  ],
  opencode: [{ key: 'dangerouslySkipPermissions', label: 'Auto-approve permissions', choices: SKIP }],
};

const idOfValue = (value: string | boolean | null): string => (value === null || value === '' ? USUAL : String(value));

const textOf = (values: FormValues, id: string, was: string): string => {
  const value = values[id];
  return typeof value === 'string' ? value : was;
};

const choicesOf = (list: readonly string[]): Choice[] => list.map((id) => ({ id, title: id }));

const effortChoices = (cli: string): Choice[] => (cli === 'claude' ? CLAUDE_EFFORTS : CODEX_EFFORTS).map(({ value, label }) => ({ id: idOfValue(value), title: label }));

const own = (agent: AgentProfile, cli: string): { model: string; effort: string } => (agent.cli === cli ? { model: agent.model, effort: agent.effort } : { model: '', effort: '' });

/** The aliases of Claude Code and the models of Codex; OpenCode says its own to its service alone. */
function suggestionsOf(cli: string, codexModels: readonly string[]): readonly string[] {
  if (cli === 'claude') return CLAUDE_MODEL_ALIASES;
  return cli === 'codex' ? codexModels : [];
}

/** The model as a choice of the suggested ones, with "Another" and its own field; a text where none is suggested. */
function modelField(cli: string, model: string, values: FormValues, codexModels: readonly string[]): Field[] {
  const known = suggestionsOf(cli, codexModels);
  const help = HINTS[cli];
  if (!known.length) return [{ kind: 'text', id: `${cli}:model`, label: 'Model', value: model, placeholder: 'default', help }];
  const listed = model === '' || known.includes(model);
  const value = listed ? model : OTHER_MODEL;
  const choices = [{ id: '', title: 'Default of the CLI' }, ...choicesOf(known), { id: OTHER_MODEL, title: 'Another, written below' }];
  const field: Field = { kind: 'choice', id: `${cli}:model`, label: 'Model', value, choices, help };
  if (textOf(values, field.id, value) !== OTHER_MODEL) return [field];
  return [field, { kind: 'text', id: `${cli}:model-name`, label: 'Name of the model', value: listed ? '' : model }];
}

function effortField(cli: string, effort: string): Field {
  if (cli === 'opencode') return { kind: 'text', id: `${cli}:effort`, label: 'Effort', value: effort, placeholder: 'default' };
  return { kind: 'choice', id: `${cli}:effort`, label: 'Effort', value: effort || USUAL, choices: effortChoices(cli) };
}

function accountField(agent: AgentProfile, accounts: readonly ClaudeAccount[]): Field {
  const saved = agent.claudeConfigDir;
  // A folder forgotten since stays in the list, as on the desktop.
  const lost = saved && !accounts.some((account) => account.id === saved) ? [{ id: saved, title: `${saved} (not known)` }] : [];
  const choices = [{ id: USUAL, title: 'Automatic (the project’s, then the shell’s)' }, ...accounts.map((account) => ({ id: account.id, title: account.label })), ...lost];
  return { kind: 'choice', id: 'account', label: 'Claude account', value: agent.claudeConfigDir || USUAL, choices };
}

function permissionFields(agent: AgentProfile, cli: string): Field[] {
  return (PERMISSIONS[cli] ?? []).map((field): Field => {
    // Bypassing was asked of the agent's own CLI: it never carries over to another one.
    const value = agent.cli === cli ? agent.permissions[field.key] : undefined;
    const choices = [{ id: FOLDER, title: 'Same as the folder' }, ...field.choices.map((choice) => ({ id: idOfValue(choice.value), title: choice.label }))];
    return { kind: 'choice', id: `${cli}:${field.key}`, label: field.label, value: value === undefined ? FOLDER : idOfValue(value), choices, help: 'For the sessions you start. When a session calls it, only what is stricter than the folder’s rules applies.' };
  });
}

function toolFields(agent: AgentProfile, toolSets: readonly ToolSet[]): Field[] {
  return AGENT_TOOL_GROUPS.map((group): Field => {
    const tools = toolSets.find((set) => set.group === group)?.tools.map((tool) => tool.name) ?? [];
    return { kind: 'switch', id: `tools:${group}`, label: `Axiboard tools: ${GROUP_NAMES[group]}`, value: agent.toolGroups?.includes(group) ?? true, help: tools.join(', ') };
  });
}

export function settingsFields(agent: AgentProfile, values: FormValues, sources: FormSources): Field[] {
  const cli = textOf(values, 'cli', agent.cli);
  return [
    // A choice first: a text field takes every letter and digit, and the page's keys would wait behind it.
    { kind: 'choice', id: 'cli', label: 'CLI', value: agent.cli, choices: Object.entries(CLI_NAMES).map(([id, title]) => ({ id, title })), help: CLI_HELP[cli] },
    { kind: 'text', id: 'name', label: 'Name', value: agent.name },
    { kind: 'text', id: 'role', label: 'What it is for', value: agent.role, help: SETTINGS_WORDS.purpose },
    ...modelField(cli, own(agent, cli).model, values, sources.codexModels),
    effortField(cli, own(agent, cli).effort),
    ...(cli === 'claude' ? [accountField(agent, sources.accounts)] : []),
    ...permissionFields(agent, cli),
    ...toolFields(agent, sources.toolSets),
    { kind: 'switch', id: 'callable', label: 'Other sessions can ask it', value: agent.callable },
    { kind: 'switch', id: 'proposes', label: 'Its sessions can propose memories and skills', value: agent.proposes, help: 'Nothing is used until you accept it' },
    { kind: 'choice', id: 'icon', label: 'Icon', value: agent.icon, choices: choicesOf(AGENT_ICONS), help: 'Shown in the computer and phone apps' },
    { kind: 'choice', id: 'color', label: 'Color', value: agent.color, choices: choicesOf(AGENT_COLORS) },
    { kind: 'text', id: 'weeklyLimit', label: AWAY_WORDS.weeklyLabel, value: sources.weeklyTokens ? String(sources.weeklyTokens) : '', placeholder: AWAY_WORDS.noLimit, help: AWAY_WORDS.weeklyText },
  ];
}

const stored = (value: string): string => (value === USUAL ? '' : value);

function permissionsOf(cli: string, values: FormValues): Record<string, unknown> {
  const out: [string, unknown][] = [];
  for (const field of PERMISSIONS[cli] ?? []) {
    const picked = values[`${cli}:${field.key}`];
    const choice = field.choices.find((one) => idOfValue(one.value) === picked);
    if (choice) out.push([field.key, choice.value]);
  }
  return Object.fromEntries(out);
}

const asDraft = (fields: Record<string, unknown>): AgentDraft => fields;

/** `values` holds every field shown (Form gives them all). The engine checks each one. */
export function changeOf(values: FormValues): AgentDraft {
  const cli = String(values['cli']);
  const groups = AGENT_TOOL_GROUPS.filter((group) => values[`tools:${group}`] === true);
  const account = values['account'];
  const picked = textOf(values, `${cli}:model`, '');
  return asDraft({
    name: values['name'],
    role: values['role'],
    cli,
    model: (picked === OTHER_MODEL ? textOf(values, `${cli}:model-name`, '') : picked).trim(),
    effort: stored(textOf(values, `${cli}:effort`, '').trim()),
    claudeConfigDir: typeof account === 'string' ? stored(account) : '',
    permissions: permissionsOf(cli, values),
    toolGroups: groups.length === AGENT_TOOL_GROUPS.length ? null : groups,
    callable: values['callable'],
    proposes: values['proposes'],
    icon: values['icon'],
    color: values['color'],
  });
}
