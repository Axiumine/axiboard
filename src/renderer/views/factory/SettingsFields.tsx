// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project-wide settings of the factory: where jobs go, which issues count, and the limits it keeps to.
import type { ReactElement } from 'react';
import type { FactorySettings, ModelAlias } from '../../../common/factory/types';
import { Field } from './Field';
import { mergeHint } from './model';
import type { Draft } from './settings-draft';

interface FieldsProps {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}

const MODELS: readonly ModelAlias[] = ['haiku', 'sonnet', 'opus', 'fable'];
const STAGES: readonly (keyof FactorySettings['models'])[] = ['intake', 'spec', 'build', 'approve'];

function NumberBox({ label, value, min, max, disabled = false, onChange }: Readonly<{ label: string; value: string; min: number; max: number; disabled?: boolean; onChange: (text: string) => void }>): ReactElement {
  return <input className="settings-input fx-number" type="number" aria-label={label} min={min} max={max} value={value} disabled={disabled} onChange={event => onChange(event.target.value)} />;
}

export function WhereFields({ draft, onChange, folders }: FieldsProps & { folders: readonly string[] }): ReactElement {
  return (
    <>
      <Field label="Default folder" hint="Where a job works when its source names no folder.">
        <select className="settings-select" aria-label="Default folder" value={draft.defaultFolder} onChange={event => onChange({ defaultFolder: event.target.value })}>
          <option value="" disabled={draft.defaultFolder !== ''}>First folder</option>
          {folders.map(folder => <option key={folder} value={folder}>{folder}</option>)}
        </select>
      </Field>
      <Field label="Issue label" hint="The label that puts a GitHub issue in the factory.">
        <input className="settings-input" type="text" aria-label="Issue label" value={draft.issueLabel} onChange={event => onChange({ issueLabel: event.target.value })} />
      </Field>
      <Field label="Trusted bots" hint="Logins, separated by commas, whose label starts an issue by itself.">
        <input className="settings-input" type="text" aria-label="Trusted bots" value={draft.trustedBots} onChange={event => onChange({ trustedBots: event.target.value })} />
      </Field>
    </>
  );
}

export function LimitFields({ draft, onChange, mergedCount }: Readonly<FieldsProps & { mergedCount: number }>): ReactElement {
  // Several jobs at once wait until the factory has merged enough of them to be trusted with it.
  const lock = mergeHint(mergedCount);
  return (
    <>
      <Field label="Concurrency" hint={lock === null ? 'Jobs that run at once (1-3).' : `Jobs that run at once (1-3). ${lock}`}>
        <NumberBox label="Concurrency" value={draft.concurrency} min={1} max={lock === null ? 3 : 1} disabled={lock !== null} onChange={concurrency => onChange({ concurrency })} />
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
      <Field label="Models" hint="The model each stage runs on.">
        <div className="fx-models">
          {STAGES.map(stage => (
            <label key={stage} className="fx-model">
              <span>{stage}</span>
              <select
                className="settings-select" aria-label={`Model for ${stage}`} value={draft.models[stage]}
                onChange={event => onChange({ models: { ...draft.models, [stage]: event.target.value as ModelAlias } })}
              >
                {MODELS.map(model => <option key={model} value={model}>{model}</option>)}
              </select>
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
