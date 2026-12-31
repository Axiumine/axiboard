// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as a paired device sees them (the desktop's remote-agents.ts): what a list and a page show, never
// instructions, memory, permissions or accounts.

import type { AgentCli, AgentHow } from '../agent-profile';

export type RemoteAgent = {
  id: string;
  name: string;
  slug: string;
  role: string;
  cli: AgentCli;
  /** Names of AGENT_ICONS and AGENT_COLORS. */
  icon: string;
  color: string;
  /** How many of its sessions are open. */
  running: number;
};

/** `model` and `effort`: '' is the CLI's own. */
export type RemoteAgentPage = RemoteAgent & { model: string; effort: string };

export type RemoteAgentSessions = {
  sessionId: string;
  title: string;
  projectId: string | null;
  how: AgentHow;
  startedAt: string;
  running: boolean;
  attention: boolean;
  cli: AgentCli | null;
}[];

/** A `stop` problem means the session does not start. */
export type RemoteAgentCheck = {
  ok: boolean;
  cli: AgentCli;
  billing: 'subscription' | 'usage' | 'unknown';
  problems: { level: 'stop' | 'warn'; code: string; text: string }[];
  notes: string[];
};

export type RemoteAgentDefaults = { project: string | null; tracks: Record<string, string> };
