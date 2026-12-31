// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks so that a model writes a proposal for an agent: memories and skills from a session or from a
// closed phase, a draft of a new agent from a description or from a project, and a tidier memory. Each question is
// shown first (which CLI and account, how much text) and goes only when the user sends it. Handled by
// src/main/agents/learn-ipc.ts, a part of window.api (types.d.ts).

import type { AgentCli } from '../../../shared/src/agent-profile';
import type { AgentMemoryKind, AgentSkillDraft } from '../../../shared/src/agent-knowledge';

export type AgentLearnRequest =
  /** At most five memories or skills, which wait with the agent's proposals. */
  | { kind: 'session'; sessionId: string; profileId: string; cli?: AgentCli }
  /** A draft of one skill, to correct in the editor. */
  | { kind: 'skill'; sessionId: string; profileId: string; cli?: AgentCli }
  /** Two or three short questions about the agent the user describes. */
  | { kind: 'questions'; description: string; cli?: AgentCli }
  | { kind: 'draft'; description: string; answers: { question: string; answer: string }[]; cli?: AgentCli }
  | { kind: 'project'; projectId: string; cli?: AgentCli }
  | { kind: 'tidy'; profileId: string; cli?: AgentCli }
  | { kind: 'lessons'; projectId: string; phaseId: string; profileId: string; cli?: AgentCli };

/** What would leave the computer, and to whom. Nothing has been sent yet. */
export interface AgentLearnPreview {
  jobId: string;
  cli: AgentCli;
  /** The CLIs that are on, to send it to another one. */
  clis: AgentCli[];
  /** The account or login it runs with. */
  account: string;
  /** The company that gets the text. */
  provider: string;
  /** The whole text that goes, as it goes. */
  text: string;
  characters: number;
  /** A rough figure: four characters make about one token. */
  tokens: number;
  /** How many secrets of a known shape were masked. */
  masked: number;
}

export interface AgentLearnCommand {
  command: string;
  purpose: string;
  source: string;
}

export interface AgentLearnSeed {
  text: string;
  kind: AgentMemoryKind;
  source: string;
}

export interface AgentLearnChange {
  type: 'merge' | 'remove';
  /** The entries it changes, as they are now. */
  before: { id: string; text: string }[];
  /** The one entry that stays; '' for a removal. */
  text: string;
  reason: string;
}

export interface AgentLearnProposal {
  type: 'memory' | 'skill';
  /** The text of a memory, or the name of a skill. */
  title: string;
  quote: string;
}

export type AgentLearnResult =
  /** Saved as proposals of the agent. `skipped`: what it has already, or what had no quote of the text that was sent. */
  | { kind: 'proposals'; profileId: string; items: AgentLearnProposal[]; skipped: number }
  | { kind: 'skill'; profileId: string; draft: AgentSkillDraft; warnings: string[] }
  | { kind: 'questions'; questions: string[] }
  | { kind: 'draft'; name: string; role: string; instructions: string }
  | { kind: 'project'; name: string; role: string; instructions: string; commands: AgentLearnCommand[]; memories: AgentLearnSeed[] }
  | { kind: 'tidy'; profileId: string; changes: AgentLearnChange[] };

export type AgentLearnChoice =
  /** Creates the agent from a 'project' result, with what was ticked, by its place in the lists. */
  | { kind: 'create'; name: string; role: string; commands: number[]; memories: number[] }
  /** Makes one change of a 'tidy' result. */
  | { kind: 'change'; index: number };

export interface AgentLearnApi {
  prepareAgentLearn(request: AgentLearnRequest): Promise<AgentLearnPreview | { error: string }>;
  sendAgentLearn(jobId: string): Promise<AgentLearnResult | { error: string }>;
  /** Stops the question, if it is going, and forgets it. */
  cancelAgentLearn(jobId: string): Promise<{ ok: true } | { error: string }>;
  applyAgentLearn(jobId: string, choice: AgentLearnChoice): Promise<{ ok: true; profileId: string } | { error: string }>;
}
