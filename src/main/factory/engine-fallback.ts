// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-fallback.ts: how a stage starts: who runs it and what it may spend. When the provider the settings chose takes nothing for now (its quota is used
// up, its login is gone), another one the project agreed to takes its stages until it comes back: Claude Code, which needs no consent
// of its own, or Codex. Never OpenCode: what its model costs depends on the model, which a person chooses.
import { capabilitiesOf } from '../../../shared/src/factory-capabilities';
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob, FactorySettings, FactoryStage, QuotaView, StageProvider } from '../../common/factory/types';
import { budgetLeft } from './engine-budget';
import type { EngineCtx, Run } from './engine-core';
import { currentJob, killOpts } from './engine-core';
import { providerBlocked, providerOfStage } from './engine-provider';
import type { QuotaViews } from './engine-provider';
import type { StageOpts } from './engine-types';

const SPARES = ['claude', 'codex'] as const;

/** What the quotas said last, for a stage that starts between two looks at them. */
function lastViews(ctx: EngineCtx, projectId: string): QuotaViews {
  const unread: QuotaView = { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };
  return { claude: ctx.quotas.get(projectId) ?? unread, others: ctx.providerQuotas.get(projectId) ?? {} };
}

/** Whether the project may use the provider for a stage that was not given to it: it agreed to it, and this computer can run it. */
function isSpare(ctx: EngineCtx, settings: FactorySettings, provider: StageProvider): boolean {
  if (provider === 'claude') return true;
  const codex = ctx.deps.providerStatus?.().codex;
  return provider === 'codex' && settings.providerConsents?.codex !== undefined && codex?.supported === true && codex.auth !== null;
}

/** The provider that runs a stage in place of the settings' one, when that one takes nothing now; undefined when it does, or nobody can. */
function substituteOf(ctx: EngineCtx, projectId: string, stage: FactoryStage, views: QuotaViews = lastViews(ctx, projectId)): StageProvider | undefined {
  const settings = ctx.deps.store.settings(projectId);
  const chosen = providerOfStage(settings, stage);
  if (!rulesOf(settings).recover || !providerBlocked(ctx, views, { provider: chosen, projectId })) return undefined;
  return SPARES.find((provider) => (
    provider !== chosen && isSpare(ctx, settings, provider) && (stage !== 'build' || capabilitiesOf(provider).canCommit) && !providerBlocked(ctx, views, { provider, projectId })
  ));
}

/** Whether nobody can run a stage now: its provider takes nothing, and there is no other. */
function nobodyFor(ctx: EngineCtx, views: QuotaViews, projectId: string, stage: FactoryStage): boolean {
  const provider = providerOfStage(ctx.deps.store.settings(projectId), stage);
  return providerBlocked(ctx, views, { provider, projectId }) && substituteOf(ctx, projectId, stage, views) === undefined;
}

/** The providers whose quota a tick reads besides the ones the stages run on: Codex, when Claude Code takes nothing and Codex could. */
function sparesToRead(ctx: EngineCtx, projectId: string, claude: QuotaView): StageProvider[] {
  const settings = ctx.deps.store.settings(projectId);
  const needed = rulesOf(settings).recover && providerBlocked(ctx, { claude, others: {} }, { provider: 'claude', projectId });
  return needed && isSpare(ctx, settings, 'codex') ? ['codex'] : [];
}

/** What a stage of a job is given: how it is stopped, who runs it when its provider cannot, and what the caps leave. */
function stageOpts(run: Run, job: FactoryJob, stage: FactoryStage = job.stage): StageOpts {
  const { ctx } = run;
  const instead = substituteOf(ctx, job.projectId, stage);
  const left = budgetLeft(ctx.deps, currentJob(ctx, job));
  return { ...killOpts(run), ...(instead === undefined ? {} : { instead }), ...(left === Infinity ? {} : { budgetUsd: Math.max(0.01, left) }) };
}

export { nobodyFor, sparesToRead, stageOpts };
