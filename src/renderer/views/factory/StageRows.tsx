// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One row for each stage that has a provider and a model: who runs it, and on which model.
import type { ReactElement } from 'react';
import type { FactorySettings, ModelAlias, ProviderStage, ProviderStatus, StageProvider } from '../../../common/factory/types';
import { PROVIDER_STAGES } from '../../../../shared/src/factory-settings';
import { CODEX_SUGGESTIONS, MODEL_DEFAULTS, PROVIDER_LABELS, STAGE_HELP } from '../../../../shared/src/factory-labels';
import { showModelPicker } from './ModelPicker';
import { providerChoices } from '../../../../shared/src/factory-provider-choice';
import type { Draft } from '../../../../shared/src/factory-settings-draft';

const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const OPENROUTER = 'openrouter/';
const CODEX_LIST = 'fx-codex-models';

interface RowsProps {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  settings: FactorySettings;
  providers: ProviderStatus | undefined;
}

interface RowProps extends Omit<RowsProps, 'settings' | 'providers'> {
  stage: ProviderStage;
}

/** A copy of `record` with `stage` set to `value`, or left out when `value` is undefined. */
function withStage<T>(record: Partial<Record<ProviderStage, T>>, stage: ProviderStage, value: T | undefined): Partial<Record<ProviderStage, T>> {
  const rest = Object.fromEntries(Object.entries(record).filter(([key]) => key !== stage));
  return value === undefined ? rest : { ...rest, [stage]: value };
}

/** The model of a stage on Claude Code: a select, except for review, whose reviewers keep the model of their own role. */
function ClaudeModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  if (stage === 'review') return <span className="fx-hint">Each reviewer keeps its Claude model</span>;
  const alias = stage;
  return (
    <select
      className="settings-select" aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`} value={draft.models[alias]}
      onChange={event => onChange({ models: { ...draft.models, [alias]: event.target.value as ModelAlias } })}
    >
      {MODELS.map(model => <option key={model} value={model}>{model === MODEL_DEFAULTS[alias] ? `${model} (default)` : model}</option>)}
    </select>
  );
}

/** The model of a stage on Codex: free text with suggestions, blank for Codex's own default. */
function CodexModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  return (
    <>
      <input
        className="settings-input fx-codex-model" type="text" list={CODEX_LIST} aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`}
        placeholder="Codex default" value={draft.providerModels[stage] ?? ''}
        onChange={event => onChange({ providerModels: withStage(draft.providerModels, stage, event.target.value.trim() === '' ? undefined : event.target.value) })}
      />
      <datalist id={CODEX_LIST}>{CODEX_SUGGESTIONS.map(model => <option key={model} value={model} />)}</datalist>
    </>
  );
}

/** The model of a stage on OpenCode: the one picked from OpenRouter's list. */
function OpenCodeModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  const chosen = draft.providerModels[stage];
  const pick = (): void => {
    showModelPicker({
      current: chosen?.startsWith(OPENROUTER) ? chosen.slice(OPENROUTER.length) : null,
      onPick: id => onChange({ providerModels: withStage(draft.providerModels, stage, `${OPENROUTER}${id}`) }),
    });
  };
  return (
    <button type="button" className="fx-btn fx-model-button" aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`} title={chosen} onClick={pick}>
      <span className="fx-model-button-text">{chosen === undefined ? 'Choose a model...' : chosen}</span>
    </button>
  );
}

const MODEL_CONTROLS: Readonly<Record<StageProvider, (props: Readonly<RowProps>) => ReactElement>> = {
  claude: ClaudeModel,
  codex: CodexModel,
  opencode: OpenCodeModel,
};

function StageRow({ stage, settings, providers, draft, onChange }: Readonly<RowProps & Pick<RowsProps, 'settings' | 'providers'>>): ReactElement {
  const provider = draft.providers[stage] ?? 'claude';
  const Control = MODEL_CONTROLS[provider];
  const choose = (next: StageProvider): void => {
    onChange({
      providers: withStage(draft.providers, stage, next === 'claude' ? undefined : next),
      // A model belongs to the provider it was picked for.
      providerModels: withStage(draft.providerModels, stage, undefined),
    });
  };
  return (
    <div className="fx-stage-row">
      <label className="fx-model" title={STAGE_HELP[stage]}>
        <span>{stage}</span>
        <Control stage={stage} draft={draft} onChange={onChange} />
      </label>
      <select className="settings-select" aria-label={`Provider for ${stage}`} value={provider} onChange={event => choose(event.target.value as StageProvider)}>
        {providerChoices(stage, settings, providers).map(({ provider: one, reason }) => (
          // The provider the stage is already set to stays selectable, whatever has changed since.
          <option key={one} value={one} disabled={reason !== undefined && one !== provider} title={reason}>{PROVIDER_LABELS[one]}</option>
        ))}
      </select>
      <span id={`fx-help-${stage}`} className="settings-description fx-model-help">{STAGE_HELP[stage]}</span>
    </div>
  );
}

export function StageRows({ settings, providers, draft, onChange }: Readonly<RowsProps>): ReactElement {
  return (
    <div className="fx-models">
      {PROVIDER_STAGES.map(stage => <StageRow key={stage} stage={stage} settings={settings} providers={providers} draft={draft} onChange={onChange} />)}
    </div>
  );
}
