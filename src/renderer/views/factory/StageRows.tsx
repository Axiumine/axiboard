// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One row for each stage that has a provider and a model: who runs it, and on which model.
import type { ReactElement } from 'react';
import type { FactorySettings, ProviderStage, ProviderStatus, StageProvider } from '../../../common/factory/types';
import { PROVIDER_STAGES } from '../../../../shared/src/factory-settings';
import { CODEX_SUGGESTIONS, PROVIDER_LABELS, STAGE_HELP } from '../../../../shared/src/factory-labels';
import { showModelPicker } from './ModelPicker';
import { CLAUDE_MODELS, STAGE_TEXT, chooseProvider, claudeOptionLabel, codexModel, openRouterId, openRouterModel, providerChoices } from '../../../../shared/src/factory-provider-choice';
import type { Draft } from '../../../../shared/src/factory-settings-draft';
import { present } from '../../../common/present';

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

/** The model of a stage on Claude Code: a select, except for review, whose reviewers keep the model of their own role. */
function ClaudeModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  if (stage === 'review') return <span className="fx-hint">{STAGE_TEXT.reviewKeeps}</span>;
  const alias = stage;
  return (
    <select
      className="settings-select"
      aria-label={`Model for ${stage}`}
      aria-describedby={`fx-help-${stage}`}
      value={draft.models[alias]}
      onChange={(event) =>
        onChange({
          models: {
            ...draft.models,
            [alias]: present(
              CLAUDE_MODELS.find((model) => model === event.target.value),
              'model',
            ),
          },
        })
      }
    >
      {CLAUDE_MODELS.map((model) => (
        <option key={model} value={model}>
          {claudeOptionLabel(model, alias)}
        </option>
      ))}
    </select>
  );
}

/** The model of a stage on Codex: free text with suggestions, blank for Codex's own default. */
function CodexModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  return (
    <>
      <input className="settings-input fx-codex-model" type="text" list={CODEX_LIST} aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`} placeholder={STAGE_TEXT.codexPlaceholder} value={draft.providerModels[stage] ?? ''} onChange={(event) => onChange(codexModel(draft, stage, event.target.value))} />
      <datalist id={CODEX_LIST}>
        {CODEX_SUGGESTIONS.map((model) => (
          <option key={model} value={model} />
        ))}
      </datalist>
    </>
  );
}

/** The model of a stage on OpenCode: the one picked from OpenRouter's list. */
function OpenCodeModel({ stage, draft, onChange }: Readonly<RowProps>): ReactElement {
  const chosen = draft.providerModels[stage];
  const pick = (): void => {
    showModelPicker({
      current: openRouterId(chosen),
      onPick: (id) => onChange(openRouterModel(draft, stage, id)),
    });
  };
  return (
    <button type="button" className="fx-btn fx-model-button" aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`} title={chosen} onClick={pick}>
      <span className="fx-model-button-text">{chosen === undefined ? STAGE_TEXT.chooseModel : chosen}</span>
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
  const choices = providerChoices(stage, settings, providers);
  const note = choices.find((choice) => choice.provider === provider)?.note;
  const choose = (next: string): void => {
    onChange(
      chooseProvider(
        draft,
        stage,
        present(
          choices.find((choice) => choice.provider === next),
          'provider',
        ).provider,
      ),
    );
  };
  return (
    <div className="fx-stage-row">
      <label className="fx-model" title={STAGE_HELP[stage]}>
        <span>{stage}</span>
        <Control stage={stage} draft={draft} onChange={onChange} />
      </label>
      <select className="settings-select" aria-label={`Provider for ${stage}`} value={provider} onChange={(event) => choose(event.target.value)}>
        {choices.map(({ provider: one, reason }) => (
          // The provider the stage is already set to stays selectable, whatever has changed since.
          <option key={one} value={one} disabled={reason !== undefined && one !== provider} title={reason}>
            {PROVIDER_LABELS[one]}
          </option>
        ))}
      </select>
      <span id={`fx-help-${stage}`} className="settings-description fx-model-help">
        {STAGE_HELP[stage]}
        {note === undefined ? null : <span className="fx-hint fx-stage-note">{` ${note}`}</span>}
      </span>
    </div>
  );
}

export function StageRows({ settings, providers, draft, onChange }: Readonly<RowsProps>): ReactElement {
  return (
    <div className="fx-models">
      {PROVIDER_STAGES.map((stage) => (
        <StageRow key={stage} stage={stage} settings={settings} providers={providers} draft={draft} onChange={onChange} />
      ))}
    </div>
  );
}
