// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the agents and the head of one: their order, their search, the lines and words said of them, and why one
// cannot start a session.
//
// Shared with the phone app: no DOM, no Node.

import { whyNotStartable } from './agents-actions-model';
import type { AgentProfile, AgentProfileRow } from './agent-profile';

type AgentsOrder = 'recent' | 'name';

/** The agents the search keeps: by name or by what they are for. */
function matchingAgents<A extends Pick<AgentProfileRow, 'name' | 'role'>>(rows: readonly A[], query: string): readonly A[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((row) => words.every((word) => `${row.name}\n${row.role}`.toLowerCase().includes(word))) : rows;
}

/** Recent: the working ones first, then the last changed. */
function orderedAgents<A extends Pick<AgentProfileRow, 'name' | 'updatedAt' | 'figures'>>(rows: readonly A[], order: AgentsOrder): A[] {
  const byName = (a: A, b: A): number => a.name.localeCompare(b.name);
  if (order === 'name') return [...rows].sort(byName);
  const open = (row: A): number => Number(row.figures.running + row.figures.attention > 0);
  return [...rows].sort((a, b) => open(b) - open(a) || b.updatedAt.localeCompare(a.updatedAt) || byName(a, b));
}

const counted = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** The second line of a row: what it runs on, and what it has learned. */
function agentSubLine({ model, effort, figures }: Pick<AgentProfileRow, 'model' | 'effort' | 'figures'>): string {
  const parts = [model || 'default model', effort];
  if (figures.memory) parts.push(counted(figures.memory, 'memory', 'memories'));
  if (figures.skills) parts.push(counted(figures.skills, 'skill'));
  return parts.filter(Boolean).join(' · ');
}

type AgentStateTone = 'done' | 'snoozed' | 'active' | '';

/** What it is doing now, as the chip beside its name says. */
function agentStateOf(agent: Pick<AgentProfile, 'status' | 'approved'>, row: Pick<AgentProfileRow, 'figures'> | undefined, isBusy: boolean, isAwaiting = false): { text: string; tone: AgentStateTone } {
  if (agent.status === 'archived') return { text: 'Archived', tone: 'done' };
  if (!agent.approved) return { text: 'Not approved', tone: 'snoozed' };
  if (row?.figures.attention) return { text: 'Needs you', tone: 'snoozed' };
  if (!row?.figures.running) return { text: 'Ready', tone: '' };
  if (isBusy) return { text: 'Working', tone: 'active' };
  // One of its sessions waits for others, a time, checks or a file, and goes on by itself.
  return { text: isAwaiting ? 'Awaiting' : 'Idle', tone: '' };
}

const deleteAgentQuestion = (name: string): string => `Delete the agent "${name}"?\n\nIts instructions, memory, skills and actions are deleted. Its past sessions stay readable, and its scheduled tasks are paused.`;

/** What is said after a delete; '' when no task was paused. */
function pausedTasksText(paused: number): string {
  if (paused <= 0) return '';
  return paused === 1 ? '1 scheduled task of this agent was paused.' : `${paused} scheduled tasks of this agent were paused.`;
}

/** The entries of New agent, before the ready ones. */
const NEW_AGENT_WORDS = {
  blank: 'Blank agent',
  describe: 'Describe it, Axiboard writes it…',
  project: 'From this project…',
  import: 'Import an agent or a subagent…',
  templates: 'Start from',
} as const;

const AGENT_LIST_WORDS = {
  none: 'No agent yet. An agent is a role you give Claude Code, Codex or OpenCode: its instructions, model and permissions.',
  noMatch: 'No agent matches your search.',
  unread: 'The agents could not be read.',
  loading: 'Loading agents…',
  first: 'Create your first agent',
  firstText: 'An agent is a profile Axiboard starts a normal Claude Code, Codex or OpenCode session with. The login stays the one of the CLI.',
  yours: 'Your agents',
  scheduled: 'On a schedule',
  archived: 'Archived',
} as const;

export type { AgentsOrder, AgentStateTone };
export { matchingAgents, orderedAgents, counted, agentSubLine, agentStateOf, whyNotStartable, deleteAgentQuestion, pausedTasksText, NEW_AGENT_WORDS, AGENT_LIST_WORDS };
