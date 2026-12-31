// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The facts about the agents' knowledge (the desktop's src/main/agents/facts-ipc.ts). The memories, skills and
// actions themselves are the types of shared/src/agent-knowledge.ts.

import type { SignalKind } from '../activity-types';

/** A repository attached to some project. Its key is of this computer alone. */
export interface AgentRepository {
  key: string;
  name: string;
  projectIds: string[];
}

/** "Move to the repository…": the change the file would get. */
export interface AgentMemoryMove {
  targets: { file: string; label: string }[];
  file: string;
  before: string;
  after: string;
}

/** Something counted in the sessions of an agent that could be a note of it. */
export interface AgentLearning {
  kind: SignalKind;
  subject: string;
  detail: string;
  projectId: string;
  noted: boolean;
}

export interface AgentInvalidReference {
  where: string;
  /** The agent to open, for a memory or a skill. */
  profileId: string | null;
  tab: 'memory' | 'skills' | null;
  text: string;
}
