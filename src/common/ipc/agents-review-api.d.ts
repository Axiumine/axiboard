// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask about reviews, what must pass before a change lands, the same work given to two agents, and
// the note of a session that is back from Later (src/main/agents/quality/).

export type ReviewVerdict = 'pass' | 'issues' | 'cannot-check' | 'override';

export interface AgentReviewFinding {
  severity: 'high' | 'medium' | 'low';
  file: string;
  line: number | null;
  text: string;
}

export interface AgentReview {
  id: string;
  projectId: string;
  folder: string;
  profileId: string;
  profileName: string;
  cli: string;
  branch: string;
  commit: string;
  /** A hash of the changes that were not committed when it was read; '' when there were none. */
  dirty: string;
  verdict: ReviewVerdict;
  summary: string;
  findings: AgentReviewFinding[];
  at: string;
  /** The branch changed since. */
  stale: boolean;
}

export interface AgentReviewRequest {
  sessionId: string;
  profileId: string;
  /** Left out: the reviewer's own, or another when that is the one of the session. */
  cli?: string;
  /** The repository to review, one of the session's; left out, the first that has work of its own. */
  folder?: string;
}

export interface AgentReviewPreview {
  provider: string;
  cli: string;
  /** The repository that would be reviewed, and those of the session. */
  folder: string;
  folders: string[];
  /** The session's CLI is the same: the reviewer is not an independent model. */
  sameCli: boolean;
  clis: { id: string; label: string }[];
  files: number;
  chars: number;
  masked: number;
  /** The diff was cut. */
  cut: boolean;
  /** What a rule of the project still asks before the last commit lands, with what passing over it takes; null when nothing. */
  landing: (AgentLandingRequest & { reason: string }) | null;
}

export interface AgentLandingRule {
  /** A glob of paths from the top of the repository; '' for every change. */
  pattern: string;
  profileId: string;
}

export interface AgentLandingSettings {
  rules: AgentLandingRule[];
  /** 'fixer', or 'factory:<reviewer role>', to the id of an agent. */
  roles: Record<string, string>;
}

export interface AgentLandingRequest {
  projectId: string;
  folderPath: string;
  commit: string;
}

/** `needsCommit`: a rule asks about a commit, and the request named none. */
export type AgentLandingCheck = { ok: true } | { ok: false; reason: string; needsCommit?: true };

export interface AgentDuelRequest {
  projectId: string;
  title: string;
  prompt: string;
  profileIds: [string, string];
  /** One of the project's repositories; left out, the first. */
  folder?: string;
}

export interface AgentDuelSide {
  slot: number;
  profileName: string;
  cli: string;
  sessionId: string;
  worktreePath: string;
  branch: string;
  running: boolean;
  files: { path: string; added: number; removed: number }[];
  diff: string;
  /** What to look at, from the paths alone. */
  risks: string[];
  /** Null when the price is not known. */
  costUsd: number | null;
  tokens: number;
}

export interface AgentDuelView {
  id: string;
  title: string;
  kept: number | null;
  sides: AgentDuelSide[];
}

export interface AgentResumeNote {
  note: string;
  lastSentence: string;
  files: string[];
  pullRequests: { url: string; state: string }[];
}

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
