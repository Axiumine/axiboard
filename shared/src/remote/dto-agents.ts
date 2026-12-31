// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as a paired device sees them in what it could read first (the desktop's remote-agents.ts): what a list and
// a page show. The whole profiles, with what changes them, are in the dto-agents-*.ts files.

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
  /** The Claude account it would start with; a computer from before the agents could be made on a device sends none. */
  account?: string | null;
  problems: { level: 'stop' | 'warn'; code: string; text: string }[];
  notes: string[];
};

export type RemoteSavedAgent = { id: string; name: string };

/**
 * `project` and `tracks` hold only an agent that can start. `saved` says each saved default by its name, one that cannot
 * start too; a computer from before the agents could be made on a device sends none.
 */
export type RemoteAgentDefaults = {
  project: string | null;
  tracks: Record<string, string>;
  saved?: { project: RemoteSavedAgent | null; tracks: Record<string, RemoteSavedAgent> };
};
