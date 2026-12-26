// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// agent-stage.d.ts: one headless stage on any provider (Claude Code, Codex, OpenCode). Every runner takes an AgentStageSpec
// and gives back an AgentStageResult of the same shape, so the stages, the engine and Ask the factory never ask which
// provider ran: agent-run.ts picks the runner.

import type { StageProvider } from '../../common/factory/types';
import type { ClaudeStageSpec } from './claude-args';
import type { runClaudeStage } from './claude-runner';

type ClaudeStageResult = Awaited<ReturnType<typeof runClaudeStage>>;

/**
 * Why a run failed: quota and auth pause the provider instead of counting as a failed job; rate and transient are tried again, twice at most.
 * Every runner says it, from the provider's own words (claude-errors.ts for Claude Code); a failure with no kind is a failed job.
 */
export type AgentErrorKind = 'quota' | 'rate' | 'auth' | 'transient' | 'timeout' | 'other';

/** What Claude's runner takes, plus who runs the stage. */
export interface AgentStageSpec extends ClaudeStageSpec {
  provider: StageProvider;
  /** A provider that names a new conversation only once it starts (Codex) says its id here, before the work, so a restart can resume it. */
  onSession?: (id: string) => void;
  /** A run that is silent for this long, or goes round in a loop, is stopped and tried again (stall-watch.ts); left out or 0, never. */
  stallMs?: number;
}

/** What Claude's runner gives back, plus who ran it, the tokens and why it failed. */
export interface AgentStageResult extends Omit<ClaudeStageResult, 'errorKind'> {
  provider: StageProvider;
  usage?: { input: number; cachedInput: number; output: number; reasoning: number };
  errorKind?: AgentErrorKind;
  /** The cost is worked out from the tokens and a price list, not what the provider billed. */
  costEstimated?: boolean;
  /** The run has a cost the provider does not report and no price list gives (Codex): `costUsd` is then 0 as a placeholder, never a measured zero. */
  costNotMeasured?: true;
}

export type StageRunner = (spec: AgentStageSpec) => Promise<AgentStageResult>;
