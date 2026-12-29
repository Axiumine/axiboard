// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { CODEX_SUGGESTIONS, PROVIDER_LABELS, STAGE_HELP, type ModelStage } from './factory-labels';
import { CLAUDE_MODELS, STAGE_TEXT, chooseProvider, claudeOptionLabel, codexModel, openRouterId, openRouterModel, providerChoices } from './factory-provider-choice';
import { PROVIDER_STAGES } from './factory-settings';
import type { Draft } from './factory-settings-draft';
import type { FactorySettings, ModelAlias, ProviderStage, ProviderStatus, StageProvider } from './factory-types';
import type { Choice } from './factory-settings-form';

// The models of the Settings view (the desktop's StageRows): who runs each stage and on which model. Which providers a stage may be
// set to, and what changing one does to the draft, are @axiboard/shared/factory-provider-choice, one copy.

type StageControl =
  | { kind: 'claude'; value: ModelAlias; options: Choice[] }
  | { kind: 'review'; text: string }
  | { kind: 'codex'; value: string; placeholder: string; suggestions: readonly string[] }
  /** `value` is what the settings hold; `current` the id in the list of OpenRouter, or null. */
  | { kind: 'opencode'; value: string | undefined; label: string; current: string | null };

type StageRow = {
  stage: ProviderStage;
  help: string;
  provider: StageProvider;
  /** A provider the stage cannot be set to says why; the one it is already set to stays selectable. */
  choices: (Choice & { reason?: string })[];
  control: StageControl;
  /** What to know about the provider the stage is set to. */
  note?: string;
};

function controlOf(stage: ProviderStage, provider: StageProvider, draft: Draft): StageControl {
  if (provider === 'codex') return { kind: 'codex', value: draft.providerModels[stage] ?? '', placeholder: STAGE_TEXT.codexPlaceholder, suggestions: CODEX_SUGGESTIONS };
  if (provider === 'opencode') {
    const value = draft.providerModels[stage];
    return { kind: 'opencode', value, label: value ?? STAGE_TEXT.chooseModel, current: openRouterId(value) };
  }
  if (stage === 'review') return { kind: 'review', text: STAGE_TEXT.reviewKeeps };
  return { kind: 'claude', value: draft.models[stage], options: CLAUDE_MODELS.map((model) => ({ key: model, label: claudeOptionLabel(model, stage) })) };
}

/** One row for each stage that has a provider and a model: who runs it, on which model, and the providers it may be set to. */
function stageRows(draft: Draft, settings: FactorySettings, providers: ProviderStatus | undefined): StageRow[] {
  return PROVIDER_STAGES.map((stage) => {
    const provider = draft.providers[stage] ?? 'claude';
    const choices = providerChoices(stage, settings, providers);
    const note = choices.find((choice) => choice.provider === provider)?.note;
    return {
      stage,
      help: STAGE_HELP[stage],
      provider,
      ...(note === undefined ? {} : { note }),
      choices: choices.map(({ provider: one, reason }) => ({
        key: one,
        label: PROVIDER_LABELS[one],
        ...(reason !== undefined && one !== provider ? { disabled: true } : {}),
        ...(reason === undefined ? {} : { reason }),
      })),
      control: controlOf(stage, provider, draft),
    };
  });
}

const chooseStageProvider = (draft: Draft, stage: ProviderStage, next: StageProvider): Pick<Draft, 'providers' | 'providerModels'> => chooseProvider(draft, stage, next);

/** A Claude model for one of the four stages that have one (review keeps the model of each reviewer's role). */
const setStageAlias = (draft: Draft, stage: ModelStage, model: ModelAlias): Pick<Draft, 'models'> => ({ models: { ...draft.models, [stage]: model } });

const setCodexModel = (draft: Draft, stage: ProviderStage, text: string): Pick<Draft, 'providerModels'> => codexModel(draft, stage, text);

const setOpenRouterModel = (draft: Draft, stage: ProviderStage, id: string): Pick<Draft, 'providerModels'> => openRouterModel(draft, stage, id);

export type { StageControl, StageRow };
export { stageRows, chooseStageProvider, setStageAlias, setCodexModel, setOpenRouterModel };
