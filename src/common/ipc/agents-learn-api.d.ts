// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks so that a model writes a proposal for an agent: memories and skills from a session or from a
// closed phase, a draft of a new agent from a description or from a project, and a tidier memory. Each question is
// shown first (which CLI and account, how much text) and goes only when the user sends it. Handled by
// src/main/agents/learn-ipc.ts, a part of window.api (types.d.ts).

import type { AgentLearnRequest, AgentLearnPreview, AgentLearnResult, AgentLearnChoice } from '../../../shared/src/remote/dto-agents-learn';
export type { AgentLearnRequest, AgentLearnPreview, AgentLearnCommand, AgentLearnSeed, AgentLearnChange, AgentLearnProposal, AgentLearnResult, AgentLearnChoice } from '../../../shared/src/remote/dto-agents-learn';

export interface AgentLearnApi {
  prepareAgentLearn(request: AgentLearnRequest): Promise<AgentLearnPreview | { error: string }>;
  sendAgentLearn(jobId: string): Promise<AgentLearnResult | { error: string }>;
  /** Stops the question, if it is going, and forgets it. */
  cancelAgentLearn(jobId: string): Promise<{ ok: true } | { error: string }>;
  applyAgentLearn(jobId: string, choice: AgentLearnChoice): Promise<{ ok: true; profileId: string } | { error: string }>;
}
