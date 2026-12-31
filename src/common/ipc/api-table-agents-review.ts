// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reviews, landing rules, two-agent tries and resume notes: their members of window.api, a part of AGENTS_TABLE
// (api-table-agents.ts). Their handlers are in src/main/agents/quality/ipc.ts, their types in agents-review-api.d.ts.

export const AGENTS_REVIEW_TABLE = {
  previewAgentReview: { kind: 'invoke', channel: 'preview-agent-review', args: ['request'] },
  askAgentReview: { kind: 'invoke', channel: 'ask-agent-review', args: ['request'] },
  getAgentReviews: { kind: 'invoke', channel: 'get-agent-reviews', args: ['sessionId'] },
  getAgentLandingSettings: { kind: 'invoke', channel: 'get-agent-landing-settings', args: ['projectId'] },
  setAgentLandingRules: { kind: 'invoke', channel: 'set-agent-landing-rules', args: ['projectId', 'rules'] },
  setAgentProjectRole: { kind: 'invoke', channel: 'set-agent-project-role', args: ['projectId', 'role', 'profileId'] },
  checkAgentLanding: { kind: 'invoke', channel: 'check-agent-landing', args: ['request'] },
  allowAgentLanding: { kind: 'invoke', channel: 'allow-agent-landing', args: ['request'] },
  getAgentDuelRepositories: { kind: 'invoke', channel: 'get-agent-duel-repositories', args: ['projectId'] },
  startAgentDuel: { kind: 'invoke', channel: 'start-agent-duel', args: ['request'] },
  getAgentDuel: { kind: 'invoke', channel: 'get-agent-duel', args: ['sessionId'] },
  keepAgentDuel: { kind: 'invoke', channel: 'keep-agent-duel', args: ['duelId', 'slot'] },
  getAgentResumeNote: { kind: 'invoke', channel: 'get-agent-resume-note', args: ['sessionId'] },
  dismissAgentResumeNote: { kind: 'invoke', channel: 'dismiss-agent-resume-note', args: ['sessionId'] },
} as const;
