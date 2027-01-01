// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How agents read in a terminal. A state is a mark or words, never a colour alone.
import type { AgentCli, AgentProfileRow } from '@axiboard/shared/agent-profile';

export const CLI_NAMES: Readonly<Record<AgentCli, string>> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

const NAMES: Readonly<Record<string, string>> = CLI_NAMES;

export const cliName = (cli: string): string => NAMES[cli] ?? cli;

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "Claude Code · opus · high" */
export const runsWith = ({ cli, model, effort }: Pick<AgentProfileRow, 'cli' | 'model' | 'effort'>): string => [cliName(cli), model || 'default model', effort].filter(Boolean).join(' · ');

/** Whether a session can start with it: active and approved. */
export const mayStartSessions = ({ status, approved }: Pick<AgentProfileRow, 'status' | 'approved'>): boolean => status === 'active' && approved;
