// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// agent-run.ts: the runners of the providers behind one function. A stage names its provider in its spec; a provider this
// computer cannot run fails in plain words, and a stage the settings give to a provider without the project's consent runs
// on Claude Code.

import type { FactorySettings, ProviderStage, StageProvider } from '../../common/factory/types';
import type { AgentStageResult, AgentStageSpec, StageRunner } from './agent-stage';
import { createStallWatch } from './stall-watch';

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

/** A run that was stopped because it went nowhere: a passing fault, tried again in the conversation it had started, if it had one. */
function stalledResult(spec: AgentStageSpec, result: AgentStageResult, why: string): AgentStageResult {
  const sessionId = result.sessionId ?? spec.resume ?? spec.sessionId ?? null;
  return { ...result, ok: false, structured: null, sessionId, cancelled: false, error: `The run ${why} and was stopped.`, errorKind: 'transient' };
}

/** The run of a provider under the stall watch: one that goes nowhere is killed. A run that is to answer all the same keeps its answer. */
async function watched(runner: StageRunner, spec: AgentStageSpec, stallMs: number): Promise<AgentStageResult> {
  let kill = (): void => {};
  const stalls: string[] = [];
  const holdSteps = spec.provider === 'opencode' && spec.mode === 'builder';
  const watch = createStallWatch({
    ms: stallMs,
    holdSteps,
    onStall: (why) => {
      stalls.push(why);
      kill();
    },
  });
  try {
    const result = await runner({
      ...spec,
      onOutput: watch.push,
      onKill: (own) => {
        kill = own;
        spec.onKill?.(own);
      },
    });
    const why = stalls.at(0);
    return why === undefined || result.ok ? result : stalledResult(spec, result, why);
  } finally {
    watch.end();
  }
}

/** One runner for every provider: it hands each spec to the runner of its provider. */
function createAgentRunner(runners: Partial<Record<StageProvider, StageRunner>>): StageRunner {
  return async (spec: AgentStageSpec) => {
    const runner = runners[spec.provider];
    if (runner === undefined) return unavailable(spec.provider);
    return (spec.stallMs ?? 0) > 0 ? watched(runner, spec, Number(spec.stallMs)) : runner(spec);
  };
}

/** Whether the project agreed to this provider running this stage; the builder on OpenCode has a consent of its own. */
function consented(settings: FactorySettings, provider: 'codex' | 'opencode', stage: ProviderStage): boolean {
  const consent = provider === 'opencode' && stage === 'build' ? 'opencodeBuilder' : provider;
  return settings.providerConsents?.[consent] !== undefined;
}

/**
 * Who runs a stage, and on which model: the settings' choice when the project consented to that provider, else Claude Code
 * on its own model. An empty model for Codex or OpenCode means the provider's default.
 */
function stageProvider(settings: FactorySettings, stage: ProviderStage, claudeModel: string): { provider: StageProvider; model: string } {
  const chosen = settings.providers?.[stage] ?? 'claude';
  if (chosen === 'claude' || !consented(settings, chosen, stage)) return { provider: 'claude', model: claudeModel };
  return { provider: chosen, model: settings.providerModels?.[stage] ?? '' };
}

/** Who runs a stage when the engine names another provider in place of the settings' one (engine-fallback.ts): on its own model, or its default. */
function runnerOf(settings: FactorySettings, stage: ProviderStage, claudeModel: string, instead?: StageProvider): { provider: StageProvider; model: string } {
  if (instead === undefined) return stageProvider(settings, stage, claudeModel);
  return { provider: instead, model: instead === 'claude' ? claudeModel : '' };
}

export { createAgentRunner, PROVIDER_NAMES, runnerOf, stageProvider };
