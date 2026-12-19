// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-quota.ts: the quota source of OpenCode, for the engine's gate (quota.ts createQuotaSources). OpenCode has no usage
// window of its own: it runs on OpenRouter, which reports what is left on the key (openrouter-quota.ts) and, when a run hits a
// limit, says it in the run (opencode-runner.ts onLimit). Either one pauses OpenCode and nothing else: the view says
// `pausedBy: 'quota'` for OpenCode, the engine waits with the stages that run on it (engine-provider.ts), and Claude Code and
// Codex go on. When nothing says it is exhausted, nothing is measured, so nothing pauses.
import { PROVIDER_STAGES } from '../../common/factory/settings';
import type { FactorySettings, QuotaView } from '../../common/factory/types';
import { stageProvider } from './agent-run';
import type { OpenRouterPause } from './openrouter-quota';

/** What a run said of a limit: the kind, and how long the provider asks to wait (null: it does not say). */
interface LimitInfo {
  kind: 'quota' | 'rate';
  retryAfterMs: number | null;
}

interface OpenCodeQuotaDeps {
  settings: (projectId: string) => FactorySettings;
  /** OpenRouter's answer for a key that pays or one that uses the free models (openrouter-quota.ts pause). */
  pause: (usesFreeModel: boolean) => Promise<OpenRouterPause | null>;
  now: () => number;
}

const MINUTE_MS = 60_000;
/** How long OpenCode waits after a limit that says no time: a used-up quota longer than a rate limit. */
const DEFAULT_HOLD_MS = { quota: 30 * MINUTE_MS, rate: 2 * MINUTE_MS };
const MAX_HOLD_MS = 6 * 60 * MINUTE_MS;
const NOT_MEASURED: QuotaView = { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };

/** A view that says OpenCode takes no new stage until `until` (an ISO time, or null when it is not known). */
function paused(until: string | null): QuotaView {
  return { sessionPercent: null, weekPercent: null, resetsAt: until, pausedBy: 'quota' };
}

/** What the models of the stages that run on OpenCode are: free ones (an id ending in `:free`) and ones that are paid from the key. */
function modelKinds(settings: FactorySettings): { free: boolean; paid: boolean } {
  const models = PROVIDER_STAGES.filter((stage) => stageProvider(settings, stage, '').provider === 'opencode').map((stage) => settings.providerModels?.[stage] ?? '');
  const free = models.some((model) => model.endsWith(':free'));
  return { free, paid: models.some((model) => !model.endsWith(':free')) };
}

/** The limit a run reported, held until the time it asked for (or a default), never longer than six hours. */
function createLimitHold(now: () => number): { set: (info: LimitInfo) => void; until: () => number | null } {
  let until: number | null = null;
  return {
    set(info) {
      const wait = Math.min(info.retryAfterMs ?? DEFAULT_HOLD_MS[info.kind], MAX_HOLD_MS);
      until = Math.max(until ?? 0, now() + Math.max(wait, 0));
    },
    until: () => (until !== null && until > now() ? until : null),
  };
}

function createOpenCodeQuota(deps: OpenCodeQuotaDeps, hold: ReturnType<typeof createLimitHold>): { check: (projectId: string) => Promise<QuotaView> } {
  return {
    async check(projectId) {
      const held = hold.until();
      if (held !== null) return paused(new Date(held).toISOString());
      const kinds = modelKinds(deps.settings(projectId));
      const answers = [...(kinds.free ? [await deps.pause(true)] : []), ...(kinds.paid ? [await deps.pause(false)] : [])];
      const found = answers.find((answer) => answer !== null);
      return found === undefined ? NOT_MEASURED : paused(found.until);
    },
  };
}

export { createLimitHold, createOpenCodeQuota };
export type { LimitInfo, OpenCodeQuotaDeps };
