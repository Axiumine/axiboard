// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The profiles of the agents and the start of one, as a paired device reads them: the answers of the desktop's own
// channels, which the .d.ts files of src/common/ipc export again.

import type { AgentCli, AgentToolGroup } from '../agent-profile';

export type AgentFailure = { error: string };

export type AgentDone = { ok: true } | AgentFailure;

export type AgentDefaultScope = 'project' | 'track';

/** The default agents of a project: its own, and those of its tracks by their ids. */
export interface AgentDefaults {
  project: string | null;
  tracks: Record<string, string>;
}

export interface AgentPreflight {
  ok: boolean;
  cli: AgentCli;
  account: string | null;
  billing: 'subscription' | 'usage' | 'unknown';
  problems: { level: 'stop' | 'warn'; code: string; text: string }[];
  notes: string[];
}

export interface AgentStartRequest {
  profileId: string;
  projectId: string | null;
  projectPath: string;
  cli?: AgentCli;
  /** The Claude account picked for this session, which comes before the project's and the agent's. */
  claudeConfigDir?: string;
  /** It is asked to change nothing (Ask an agent). */
  readOnly?: boolean;
}

/** A part of Axiboard and the tools it has, each with what it does. */
export interface AgentToolSet {
  group: AgentToolGroup;
  tools: { name: string; what: string }[];
}
