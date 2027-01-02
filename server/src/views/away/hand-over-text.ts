// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is read before work is handed over: what will run and where, with which permissions, what is run before it, what
// holds it and what it may not do.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS, whenText } from '@axiboard/shared/agents-away-unattended';
import type { AgentPreflight } from '@axiboard/shared/remote/dto-agents-profiles';
import type { HandOverChoice } from '@axiboard/shared/remote/dto-agents-unattended';
import type { WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { AGENTS_MODE_HINT, askingModeNote, bypassNote, type StartAsked } from '@axiboard/shared/start-permissions';
import { textOf } from '@axiboard/shared/text-of';
import { runsWith } from '../agents/model';
import { optionsOf, permissionName, permissionWords } from '../agents/permission-words';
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

const EXTRAS: readonly (readonly [string, string])[] = [
  ['preLaunchCmd', 'Runs before the CLI'],
  ['customArgs', 'Custom arguments'],
  ['allowedTools', 'Allowed without asking'],
  ['addDirs', 'Also given the folders'],
];

/** What else of the folder's settings runs or opens something. */
function extras(plan: Plan): string[] {
  const options = optionsOf(plan.agent, plan.folder);
  const first = plan.postCreate ? [`Runs first in each new worktree: ${plan.postCreate}`] : [];
  return [...first, ...EXTRAS.flatMap(([key, label]) => (options[key] ? [`${label}: ${textOf(options[key])}`] : []))];
}

function checks({ check }: Plan): string[] {
  const account = check.account ? [`Claude account: ${check.account}`] : [];
  return [...account, ...check.problems.map(({ level, text }) => `${level === 'stop' ? 'Cannot start now' : 'Warning'}: ${text}`), ...check.notes];
}

/** The start of a hand over: the folder's settings with the agent's over them. */
const startOf = (agent: AgentProfileRow, folder: Readonly<Record<string, unknown>>): StartAsked => ({ cli: agent.cli, agent, options: folder });

/** The desktop's lines on it: a mode that stops at a question with nobody there, or one that nothing stops. */
export function askingLines(agent: AgentProfileRow, folder: Readonly<Record<string, unknown>>): string[] {
  const start = startOf(agent, folder);
  return [askingModeNote(start, AGENTS_MODE_HINT), bypassNote(start)].flatMap((note) => note ?? []);
}

const HOLDS = [
  'Axiboard merges nothing, pushes nothing and opens no pull request. The session is told not to either: that is an instruction, and what stops it is only the permissions above.',
  'Each new worktree is attached to the project, and Claude Code is told to trust it, as for one made in the Worktrees tab.',
  'The quota reserve and the weekly limit of the agent hold a start back.',
  'It starts only while Axiboard Server runs: what misses its window is not started.',
];

/** What the agent may do. A mode that asks is said by the desktop's line under it, and not here too. */
function permissionLines({ agent, folder }: Plan): string[] {
  const words = askingModeNote(startOf(agent, folder), AGENTS_MODE_HINT) === null ? permissionWords : permissionName;
  return [`Permissions: ${words(agent, folder, ', with nobody watching')}`, ...askingLines(agent, folder)];
}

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
    ...permissionLines(plan),
    ...extras(plan).map(line),
    ...checks(plan).map(line),
    '',
    AWAY_WORDS.handOverNote,
    ...HOLDS,
  ].join('\n');
}
