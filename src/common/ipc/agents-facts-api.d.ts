// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Agents tab and the Activity tab ask of the facts about the agents' knowledge
// (src/main/agents/facts-ipc.ts answers it). AgentFactsApi is part of window.api.

import type { SignalKind } from '../../../shared/src/activity-types';
import type { AgentDone, AgentFailure } from './agents-api';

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

export interface AgentFactsApi {
  getAgentRepositories(): Promise<AgentRepository[]>;
  /** Looks again at what the memories of an agent cite. */
  checkAgentMemory(id: string): Promise<{ changed: number } | AgentFailure>;
  /** `stale` is what is still missing, '' for none; with `keep` what is missing is passed over. */
  verifyAgentMemory(entryId: string, keep: boolean): Promise<{ ok: true; stale: string } | AgentFailure>;
  /** With null the first file offered. */
  getAgentMemoryMove(entryId: string, file: string | null): Promise<AgentMemoryMove | AgentFailure>;
  /** Writes the file, when it still reads as `before`, and takes the entry out of the memory. */
  moveAgentMemory(entryId: string, file: string, before: string): Promise<AgentDone>;
  getAgentLearnings(id: string): Promise<AgentLearning[] | AgentFailure>;
  proposeAgentNote(id: string, note: { projectId: string; kind: SignalKind; subject: string }): Promise<AgentDone>;
  getInvalidReferences(projectId: string): Promise<AgentInvalidReference[] | AgentFailure>;
}
