// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask about reviews, what must pass before a change lands, the same work given to two agents, and
// the note of a session that is back from Later (src/main/agents/quality/).

import type { AgentReview, AgentReviewRequest, AgentReviewPreview, AgentLandingRule, AgentLandingSettings, AgentLandingRequest, AgentLandingCheck, AgentDuelRequest, AgentDuelView, AgentResumeNote } from '../../../shared/src/remote/dto-agents-review';
export type { ReviewVerdict, AgentReviewFinding, AgentReview, AgentReviewRequest, AgentReviewPreview, AgentLandingRule, AgentLandingSettings, AgentLandingRequest, AgentLandingCheck, AgentDuelRequest, AgentDuelSide, AgentDuelView, AgentResumeNote } from '../../../shared/src/remote/dto-agents-review';

type Failed = { error: string };
type Done = { ok: true } | Failed;

export interface AgentReviewApi {
  previewAgentReview(request: AgentReviewRequest): Promise<AgentReviewPreview | Failed>;
  askAgentReview(request: AgentReviewRequest): Promise<AgentReview | Failed>;
  getAgentReviews(sessionId: string): Promise<AgentReview[]>;
  getAgentLandingSettings(projectId: string): Promise<AgentLandingSettings>;
  setAgentLandingRules(projectId: string, rules: AgentLandingRule[]): Promise<Done>;
  setAgentProjectRole(projectId: string, role: string, profileId: string | null): Promise<Done>;
  checkAgentLanding(request: AgentLandingRequest): Promise<AgentLandingCheck | Failed>;
  allowAgentLanding(request: AgentLandingRequest): Promise<Done>;
  /** The folders of the project that are git repositories. */
  getAgentDuelRepositories(projectId: string): Promise<string[]>;
  startAgentDuel(request: AgentDuelRequest): Promise<{ sessionId: string } | Failed>;
  getAgentDuel(sessionId: string): Promise<AgentDuelView | null | Failed>;
  keepAgentDuel(duelId: string, slot: number): Promise<Done>;
  getAgentResumeNote(sessionId: string): Promise<AgentResumeNote | null>;
  dismissAgentResumeNote(sessionId: string): Promise<Done>;
}
