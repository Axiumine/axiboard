// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How agents read in a terminal. A state is a mark or words, never a colour alone.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { ListRow } from '../../ui/kit';

export const CLI_NAMES: Readonly<Record<string, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

export const cliName = (cli: string): string => CLI_NAMES[cli] ?? cli;

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "Claude Code · opus · high" */
export const runsWith = ({ cli, model, effort }: Pick<AgentProfileRow, 'cli' | 'model' | 'effort'>): string => [cliName(cli), model || 'default model', effort].filter(Boolean).join(' · ');

/** What the list says of an agent after its name. */
export function agentDetail(agent: AgentProfileRow): string {
  const { figures } = agent;
  const marks = [agent.approved ? '' : 'to approve', figures.proposals ? plural(figures.proposals, 'proposal') : '', figures.running ? `${figures.running} running` : '', agent.scheduled ? 'scheduled' : '', agent.status === 'archived' ? 'archived' : ''];
  return [...marks, cliName(agent.cli), agent.role].filter(Boolean).join(' · ');
}

export function agentRow(agent: AgentProfileRow): ListRow {
  const { running, attention } = agent.figures;
  const title = agent.name;
  const detail = agentDetail(agent);
  if (attention) return { title, detail, mark: '!', tone: 'warning' };
  if (!agent.approved) return { title, detail, mark: '?', tone: 'warning' };
  if (running) return { title, detail, mark: '●', tone: 'ok' };
  return { title, detail, mark: '◇', tone: agent.status === 'archived' ? 'muted' : 'accent' };
}

/** Whether a session can start with it: active and approved. */
export const mayStartSessions = ({ status, approved }: Pick<AgentProfileRow, 'status' | 'approved'>): boolean => status === 'active' && approved;
