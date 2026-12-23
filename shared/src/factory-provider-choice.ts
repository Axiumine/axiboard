// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which providers a stage may be set to: one that is on this computer and that the project agreed to.
import type { FactorySettings, ModelAlias, ProviderStage, ProviderStatus, StageProvider } from './factory-types';
import { MODEL_DEFAULTS, PROVIDER_ORDER } from './factory-labels';
import type { ModelStage } from './factory-labels';
import type { Draft } from './factory-settings-draft';

interface ProviderChoice {
  provider: StageProvider;
  /** Why it is not offered; undefined when it is. */
  reason?: string;
  /** What to know before choosing it for this stage, shown while it is the choice. */
  note?: string;
}

/** Said where the builder is chosen, for OpenCode. */
const OPENCODE_BUILDER_NOTE = 'A free model does not reach the end of a job: OpenRouter allows about 50 free requests a day, and one build makes dozens. '
  + 'This builder has no system sandbox: its shell can read and write outside the worktree.';

/** Why Codex cannot run a stage here, or undefined when it can. */
function codexReason(status: ProviderStatus | undefined): string | undefined {
  if (status === undefined) return 'Not read from this computer yet';
  if (!status.codex.available) return 'Codex is not installed on this computer';
  return status.codex.supported ? undefined : (status.codex.why ?? 'This version of Codex cannot run stages here');
}

/** Why OpenCode cannot run stages here, or undefined when it can. */
function opencodeReason(status: ProviderStatus | undefined): string | undefined {
  if (status === undefined) return 'Not read from this computer yet';
  return status.opencode.available ? undefined : 'OpenCode is not installed on this computer';
}

const NO_CONSENT: Readonly<Record<'codex' | 'opencode', string>> = {
  codex: 'Allow Codex for this project first, in the Providers section',
  opencode: 'Allow OpenCode for this project first, in the Providers section',
};

const BEFORE_BUILDER = 'This project agreed before OpenCode could build: revoke it and allow it again in the Providers section';

/** Why the project's consent does not cover `provider` on `stage`, or undefined when it does. */
function consentReason(provider: 'codex' | 'opencode', stage: ProviderStage, { providerConsents }: FactorySettings): string | undefined {
  if (!providerConsents?.[provider]) return NO_CONSENT[provider];
  return provider === 'opencode' && stage === 'build' && !providerConsents.opencodeBuilder ? BEFORE_BUILDER : undefined;
}

/** The providers for `stage`, each with the reason it is not offered; OpenCode is not even listed until the project offers it. */
function providerChoices(stage: ProviderStage, settings: FactorySettings, status: ProviderStatus | undefined): ProviderChoice[] {
  return PROVIDER_ORDER.filter((provider) => provider !== 'opencode' || settings.opencodeOffered === true).map((provider): ProviderChoice => {
    if (provider === 'claude') return { provider };
    const missing = provider === 'codex' ? codexReason(status) : opencodeReason(status);
    const reason = missing ?? consentReason(provider, stage, settings);
    const note = provider === 'opencode' && stage === 'build' ? { note: OPENCODE_BUILDER_NOTE } : {};
    return reason === undefined ? { provider, ...note } : { provider, reason, ...note };
  });
}

/** The Claude models a stage may be set to. */
const CLAUDE_MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];

/** What OpenRouter's models are called in the settings: the provider's name, then the id. */
const OPENROUTER_PREFIX = 'openrouter/';

/** The words of a stage's model control. */
const STAGE_TEXT = {
  reviewKeeps: 'Each reviewer keeps its Claude model',
  codexPlaceholder: 'Codex default',
  chooseModel: 'Choose a model...',
} as const;

/** A Claude model as its list names it: the one the stage starts with says so. */
const claudeOptionLabel = (model: ModelAlias, stage: ModelStage): string => (model === MODEL_DEFAULTS[stage] ? `${model} (default)` : model);

/** The id of the OpenRouter model a stage is set to (without openrouter/), or null when it is set to none. */
const openRouterId = (chosen: string | undefined): string | null => (chosen?.startsWith(OPENROUTER_PREFIX) ? chosen.slice(OPENROUTER_PREFIX.length) : null);

/** A copy of `record` with `stage` set to `value`, or left out when `value` is undefined. */
function withStage<T>(record: Partial<Record<ProviderStage, T>>, stage: ProviderStage, value: T | undefined): Partial<Record<ProviderStage, T>> {
  const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== stage));
  return value === undefined ? rest : { ...rest, [stage]: value };
}

type StageDraft = Pick<Draft, 'providers' | 'providerModels'>;

/** Choosing who runs a stage: Claude Code is the absence of a choice, and a model belongs to the provider it was picked for. */
function chooseProvider(draft: StageDraft, stage: ProviderStage, next: StageProvider): StageDraft {
  return { providers: withStage(draft.providers, stage, next === 'claude' ? undefined : next), providerModels: withStage(draft.providerModels, stage, undefined) };
}

/** Typing the model of a stage on Codex: a blank is Codex's own default. */
function codexModel(draft: StageDraft, stage: ProviderStage, text: string): Pick<Draft, 'providerModels'> {
  return { providerModels: withStage(draft.providerModels, stage, text.trim() === '' ? undefined : text) };
}

/** Choosing the model of a stage on OpenCode, from OpenRouter's list. */
function openRouterModel(draft: StageDraft, stage: ProviderStage, id: string): Pick<Draft, 'providerModels'> {
  return { providerModels: withStage(draft.providerModels, stage, `${OPENROUTER_PREFIX}${id}`) };
}

export { CLAUDE_MODELS, OPENROUTER_PREFIX, STAGE_TEXT, chooseProvider, claudeOptionLabel, codexModel, openRouterId, openRouterModel, providerChoices, withStage };
export type { ProviderChoice, StageDraft };
