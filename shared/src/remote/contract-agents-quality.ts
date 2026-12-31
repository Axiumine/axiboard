// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reviews, landing, two-agent tries, trials, resume notes and the checks of a branch (the desktop's
// remote-agents-quality.ts and remote-agents-branch.ts). A part of contract-agents.ts.

import type { TrialCaseDraft, TrialOverview, TrialPlan, VersionResults } from '../agent-trials';
import type { AgentFailure, AgentDone } from './dto-agents-profiles';
import type { AgentReview, AgentReviewRequest, AgentReviewPreview, AgentLandingRule, AgentLandingSettings, AgentLandingRequest, AgentLandingCheck, AgentDuelRequest, AgentDuelView, AgentResumeNote } from './dto-agents-review';
import type { TrialAnswer, TrialDone, TrialDraftRequest } from './dto-agents-trials';
import type { ChecksFailure, SessionBranchReport, RedProofPlan, RedProofResult, FileSession, FileConflict } from './dto-agents-checks';

type AgentQualityMethods = {
  'allow-agent-landing': { params: [p1: AgentLandingRequest]; result: AgentDone };
  'ask-agent-review': { params: [p1: AgentReviewRequest]; result: AgentReview | AgentFailure };
  'cancel-red-proof': { params: []; result: { ok: true } };
  'check-agent-landing': { params: [p1: AgentLandingRequest]; result: AgentLandingCheck | AgentFailure };
  'decide-agent-proposal': { params: [p1: string, p2: boolean]; result: TrialDone };
  'decide-agent-trials': { params: [p1: string, p2: boolean]; result: TrialDone };
  'dismiss-agent-resume-note': { params: [p1: string]; result: AgentDone };
  'draft-agent-trial': { params: [p1: TrialDraftRequest]; result: TrialAnswer<TrialCaseDraft> };
  'draft-branch-findings': { params: [p1: string, p2: 'copy', p3?: string | null | undefined]; result: { ok: true; text: string } | ChecksFailure };
  'get-agent-duel': { params: [p1: string]; result: AgentDuelView | null | AgentFailure };
  'get-agent-duel-repositories': { params: [p1: string]; result: string[] };
  'get-agent-experience': { params: [p1: string]; result: Record<string, number> | ChecksFailure };
  'get-agent-landing-settings': { params: [p1: string]; result: AgentLandingSettings };
  'get-agent-results': { params: [p1: string]; result: TrialAnswer<VersionResults[]> };
  'get-agent-resume-note': { params: [p1: string]; result: AgentResumeNote | null };
  'get-agent-reviews': { params: [p1: string]; result: AgentReview[] };
  'get-agent-trial-folders': { params: [p1: string]; result: TrialAnswer<string[]> };
  'get-agent-trials': { params: [p1: string]; result: TrialAnswer<TrialOverview> };
  'get-branch-report': { params: [p1: string, p2?: string | null | undefined]; result: SessionBranchReport | ChecksFailure };
  'get-file-conflicts': { params: []; result: Record<string, FileConflict[]> | ChecksFailure };
  'get-file-sessions': { params: [p1: string]; result: FileSession[] | ChecksFailure };
  'keep-agent-duel': { params: [p1: string, p2: number]; result: AgentDone };
  'plan-agent-calibration': { params: [p1: string, p2: string, p3: string]; result: TrialAnswer<{ cli: string; model: string; questions: number }> };
  'plan-agent-trials': { params: [p1: string]; result: TrialAnswer<TrialPlan> };
  'prepare-red-proof': { params: [p1: string, p2?: string | null | undefined]; result: RedProofPlan | ChecksFailure };
  'preview-agent-review': { params: [p1: AgentReviewRequest]; result: AgentReviewPreview | AgentFailure };
  'propose-agent-instructions': { params: [p1: string, p2: string]; result: TrialDone };
  'remove-agent-trial': { params: [p1: string]; result: TrialDone };
  'run-red-proof': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: RedProofResult | ChecksFailure };
  'save-agent-trial': { params: [p1: string, p2: TrialCaseDraft]; result: TrialDone };
  'set-agent-landing-rules': { params: [p1: string, p2: AgentLandingRule[]]; result: AgentDone };
  'set-agent-project-role': { params: [p1: string, p2: string, p3: string | null]; result: AgentDone };
  'start-agent-calibration': { params: [p1: string, p2: string, p3: string]; result: TrialDone };
  'start-agent-duel': { params: [p1: AgentDuelRequest]; result: { sessionId: string } | AgentFailure };
  'start-agent-trials': { params: [p1: string]; result: TrialDone };
  'stop-agent-trials': { params: []; result: TrialDone };
};

export type { AgentQualityMethods };
