// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// agent-run.ts: the runners of the providers behind one function. A stage names its provider in its spec; a provider this
// computer cannot run fails in plain words, and a stage the settings give to a provider without the project's consent runs
// on Claude Code.

import type { FactorySettings, ProviderStage, StageProvider } from '../../common/factory/types';
import type { AgentStageResult, AgentStageSpec, StageRunner } from './agent-stage';

const PROVIDER_NAMES: Record<StageProvider, string> = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

/** The answer of a provider that has no runner here. */
function unavailable(provider: StageProvider): AgentStageResult {
  return {
    ok: false,
    structured: null,
    costUsd: 0,
    sessionId: null,
    denials: [],
    durationMs: 0,
    error: `${PROVIDER_NAMES[provider]} cannot run stages on this computer.`,
    timedOut: false,
    cancelled: false,
    provider,
    errorKind: 'other',
  };
}

/** One runner for every provider: it hands each spec to the runner of its provider. */
function createAgentRunner(runners: Partial<Record<StageProvider, StageRunner>>): StageRunner {
  return async (spec: AgentStageSpec) => {
    const runner = runners[spec.provider];
    return runner === undefined ? unavailable(spec.provider) : runner(spec);
  };
}

/**
 * Who runs a stage, and on which model: the settings' choice when the project consented to that provider, else Claude Code
 * on its own model. An empty model for Codex or OpenCode means the provider's default.
 */
function stageProvider(settings: FactorySettings, stage: ProviderStage, claudeModel: string): { provider: StageProvider; model: string } {
  const chosen = settings.providers?.[stage] ?? 'claude';
  if (chosen === 'claude' || settings.providerConsents?.[chosen] === undefined) return { provider: 'claude', model: claudeModel };
  return { provider: chosen, model: settings.providerModels?.[stage] ?? '' };
}

export { createAgentRunner, PROVIDER_NAMES, stageProvider };
