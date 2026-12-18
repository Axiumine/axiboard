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
 * Why a run failed: quota and auth pause the provider instead of counting as a failed job; rate and transient may be tried again.
 * Only the runners of Codex and OpenCode say it: Claude Code's runner sets none (its quota is read before a stage), so a failed run of
 * Claude Code is a failed job, and it is not tried again.
 */
export type AgentErrorKind = 'quota' | 'rate' | 'auth' | 'transient' | 'timeout' | 'other';

/** What Claude's runner takes, plus who runs the stage. */
export interface AgentStageSpec extends ClaudeStageSpec {
  provider: StageProvider;
  /** A provider that names a new conversation only once it starts (Codex) says its id here, before the work, so a restart can resume it. */
  onSession?: (id: string) => void;
}

/** What Claude's runner gives back, plus who ran it, the tokens and why it failed. */
export interface AgentStageResult extends ClaudeStageResult {
  provider: StageProvider;
  usage?: { input: number; cachedInput: number; output: number; reasoning: number };
  errorKind?: AgentErrorKind;
  /** The cost is worked out from the tokens and a price list, not what the provider billed. */
  costEstimated?: boolean;
}

export type StageRunner = (spec: AgentStageSpec) => Promise<AgentStageResult>;
