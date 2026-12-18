// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project-wide settings of the factory: where jobs go, which issues count, and the limits it keeps to.
import type { ReactElement } from 'react';
import { DEFAULT_MAX_CONCURRENCY } from '../../../common/factory/settings';
import type { FactorySettings, ModelAlias } from '../../../common/factory/types';
import { Field } from './Field';
import { MODEL_DEFAULTS, PHASE_HELP } from './labels';
import { CONCURRENCY_WARNING } from './settings-draft';
import type { Draft } from './settings-draft';

interface FieldsProps {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}

const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const STAGES: readonly (keyof FactorySettings['models'])[] = ['intake', 'spec', 'build', 'approve'];

interface NumberBoxProps {
  label: string;
  value: string;
  min: number;
  max: number;
  step?: number;
  placeholder?: string;
  onChange: (text: string) => void;
}

function NumberBox({ label, value, min, max, step = 1, placeholder = '', onChange }: Readonly<NumberBoxProps>): ReactElement {
  return <input className="settings-input fx-number" type="number" aria-label={label} min={min} max={max} step={step} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />;
}

/** The folder the factory picks by itself, named in the first option of the default folder's list. */
const automaticText = (automatic: string | null): string => (automatic === null ? 'Automatic' : `Automatic: ${automatic}`);

export function WhereFields({ draft, onChange, folders, automatic }: FieldsProps & { folders: readonly string[]; automatic: string | null }): ReactElement {
  return (
    <>
      <Field label="Default folder" hint="Where a job works when its source names no folder. Automatic is the project folder when it is a repository, else the first one.">
        <select className="settings-select" aria-label="Default folder" value={draft.defaultFolder} onChange={event => onChange({ defaultFolder: event.target.value })}>
          <option value="">{automaticText(automatic)}</option>
          {folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
        </select>
      </Field>
      <Field label="Issue label" hint="The label that puts a GitHub issue in the factory.">
        <input className="settings-input" type="text" aria-label="Issue label" value={draft.issueLabel} onChange={event => onChange({ issueLabel: event.target.value })} />
      </Field>
      <Field label="Trusted bots" hint="Logins, separated by commas, whose label starts an issue by itself. A bot that labeled an issue can be trusted from the list of issues.">
        <input className="settings-input" type="text" aria-label="Trusted bots" value={draft.trustedBots} onChange={event => onChange({ trustedBots: event.target.value })} />
      </Field>
    </>
  );
}

export function LimitFields({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  const ceiling = Number(draft.maxConcurrency) || DEFAULT_MAX_CONCURRENCY;
  return (
    <>
      <Field label="Concurrency" hint={`Jobs that run at once (1-${ceiling}).`}>
        <NumberBox label="Concurrency" value={draft.concurrency} min={1} max={ceiling} onChange={concurrency => onChange({ concurrency })} />
        {Number(draft.concurrency) > CONCURRENCY_WARNING ? <div className="fx-warn" role="note">More jobs at once use more of your quota and of this computer</div> : null}
      </Field>
      <Field label="Highest concurrency" hint="The most the Concurrency field accepts (1-32).">
        <NumberBox label="Highest concurrency" value={draft.maxConcurrency} min={1} max={32} onChange={maxConcurrency => onChange({ maxConcurrency })} />
      </Field>
      <Field label="Machine room" hint="A new stage starts beside running ones only while the load per CPU is under the first number and the free memory is over the second. Blank is the engine's own.">
        <NumberBox label="Highest load per CPU" value={draft.maxLoadPerCpu} min={0.1} max={16} step={0.1} placeholder="Load / CPU" onChange={maxLoadPerCpu => onChange({ maxLoadPerCpu })} />
        <NumberBox label="Lowest free memory in MB" value={draft.minFreeMemoryMb} min={0} max={1048576} step={256} placeholder="Free MB" onChange={minFreeMemoryMb => onChange({ minFreeMemoryMb })} />
      </Field>
      <Field label="Max rounds" hint="Rounds of build and review for a job (1-5).">
        <NumberBox label="Max rounds" value={draft.maxRounds} min={1} max={5} onChange={maxRounds => onChange({ maxRounds })} />
      </Field>
      <Field label="Daily jobs" hint="Jobs the factory starts in a day.">
        <NumberBox label="Daily jobs" value={draft.dailyJobs} min={1} max={50} onChange={dailyJobs => onChange({ dailyJobs })} />
      </Field>
      <Field label="Quota pause" hint="Pause when the 5-hour window is this full (percent).">
        <NumberBox label="Quota pause percent" value={draft.quotaPausePercent} min={10} max={100} onChange={quotaPausePercent => onChange({ quotaPausePercent })} />
      </Field>
      <Field label="Quota unreadable">
        <label className="fx-check-field">
          <input type="checkbox" checked={draft.runWithoutQuota} onChange={event => onChange({ runWithoutQuota: event.target.checked })} />
          <span>Run when the quota cannot be read</span>
        </label>
      </Field>
    </>
  );
}

export function ViewField({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  return (
    <Field label="Gantt view" hint="A timeline of the stages of each job, beside the board.">
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.gantt} onChange={event => onChange({ gantt: event.target.checked })} />
        <span>Offer the Gantt view</span>
      </label>
    </Field>
  );
}

export function HoursField({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  return (
    <Field label="Hours" hint="The hours the autopilot may start work, local time.">
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.anyHours} onChange={event => onChange({ anyHours: event.target.checked })} />
        <span>Any time</span>
      </label>
      {draft.anyHours ? null : (
        <span className="fx-hours">
          <NumberBox label="From hour" value={draft.hoursFrom} min={0} max={23} onChange={hoursFrom => onChange({ hoursFrom })} />
          <span>to</span>
          <NumberBox label="To hour" value={draft.hoursTo} min={0} max={23} onChange={hoursTo => onChange({ hoursTo })} />
        </span>
      )}
    </Field>
  );
}

export function CostFields({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  return (
    <>
      <Field label="Models" hint="The model each phase runs on, with what the phase is for.">
        <div className="fx-models">
          {STAGES.map(stage => (
            <label key={stage} className="fx-model" title={PHASE_HELP[stage]}>
              <span>{stage}</span>
              <select
                className="settings-select" aria-label={`Model for ${stage}`} aria-describedby={`fx-help-${stage}`} value={draft.models[stage]}
                onChange={event => onChange({ models: { ...draft.models, [stage]: event.target.value as ModelAlias } })}
              >
                {MODELS.map(model => <option key={model} value={model}>{model === MODEL_DEFAULTS[stage] ? `${model} (default)` : model}</option>)}
              </select>
              <span id={`fx-help-${stage}`} className="settings-description fx-model-help">{PHASE_HELP[stage]}</span>
            </label>
          ))}
        </div>
      </Field>
      <Field label="Budgets" hint="The most a run of a stage may cost, in dollars.">
        <label className="fx-model"><span>Judge</span><NumberBox label="Judge budget" value={draft.judgeUsd} min={0} max={20} onChange={judgeUsd => onChange({ judgeUsd })} /></label>
        <label className="fx-model"><span>Build</span><NumberBox label="Build budget" value={draft.buildUsd} min={0} max={100} onChange={buildUsd => onChange({ buildUsd })} /></label>
      </Field>
    </>
  );
}
