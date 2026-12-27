// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project-wide settings of the factory: where jobs go, which issues count, and the limits it keeps to.
import type { ReactElement } from 'react';
import { DEFAULT_MAX_CONCURRENCY } from '../../../common/factory/settings';
import type { FactorySettings, ProviderStatus } from '../../../common/factory/types';
import { CONCURRENCY_WARNING_TEXT, FIELD_LIMITS, FIELD_TEXT, FORM_TEXT, SWITCH_TEXT, automaticText, concurrencyHint, limitsText } from '../../../../shared/src/factory-field-text';
import { RULE_NUMBERS, RULE_ON, RULE_SWITCHES } from '../../../../shared/src/factory-rules';
import { Field } from './Field';
import { StageRows } from './StageRows';
import { CONCURRENCY_WARNING } from '../../../../shared/src/factory-settings-draft';
import type { Draft } from '../../../../shared/src/factory-settings-draft';

interface FieldsProps {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}

interface NumberBoxProps {
  label: string;
  value: string;
  min: number;
  max: number;
  step?: number;
  placeholder?: string;
  /** What the box shows when the pointer rests on it; its limits when none is given. */
  title?: string;
  onChange: (text: string) => void;
}

function NumberBox({ label, value, min, max, step = 1, placeholder = '', title = limitsText(min, max, step), onChange }: Readonly<NumberBoxProps>): ReactElement {
  return <input className="settings-input fx-number" type="number" aria-label={label} title={title} min={min} max={max} step={step} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />;
}

export function WhereFields({ draft, onChange, folders, automatic }: FieldsProps & { folders: readonly string[]; automatic: string | null }): ReactElement {
  return (
    <>
      <Field label={FIELD_TEXT.defaultFolder.label} hint={FIELD_TEXT.defaultFolder.hint}>
        <select className="settings-select" aria-label="Default folder" value={draft.defaultFolder} onChange={(event) => onChange({ defaultFolder: event.target.value })}>
          <option value="">{automaticText(automatic)}</option>
          {folders.map((folder) => (
            <option key={folder} value={folder}>
              {folder}
            </option>
          ))}
        </select>
      </Field>
      <Field label={FIELD_TEXT.issueLabel.label} hint={FIELD_TEXT.issueLabel.hint}>
        <input className="settings-input" type="text" aria-label="Issue label" value={draft.issueLabel} onChange={(event) => onChange({ issueLabel: event.target.value })} />
      </Field>
      <Field label={FIELD_TEXT.trustedBots.label} hint={FIELD_TEXT.trustedBots.hint}>
        <input className="settings-input" type="text" aria-label="Trusted bots" value={draft.trustedBots} onChange={(event) => onChange({ trustedBots: event.target.value })} />
      </Field>
    </>
  );
}

export function LimitFields({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  const ceiling = Number(draft.maxConcurrency) || DEFAULT_MAX_CONCURRENCY;
  return (
    <>
      <Field label={FIELD_TEXT.concurrency.label} hint={concurrencyHint(ceiling)}>
        <NumberBox label="Concurrency" value={draft.concurrency} min={FIELD_LIMITS.concurrency.min} max={ceiling} onChange={(concurrency) => onChange({ concurrency })} />
        {Number(draft.concurrency) > CONCURRENCY_WARNING ? (
          <div className="fx-warn" role="note">
            {CONCURRENCY_WARNING_TEXT}
          </div>
        ) : null}
      </Field>
      <Field label={FIELD_TEXT.maxConcurrency.label} hint={FIELD_TEXT.maxConcurrency.hint}>
        <NumberBox label="Highest concurrency" value={draft.maxConcurrency} min={FIELD_LIMITS.maxConcurrency.min} max={FIELD_LIMITS.maxConcurrency.max} onChange={(maxConcurrency) => onChange({ maxConcurrency })} />
      </Field>
      <Field label={FIELD_TEXT.machineRoom.label} hint={FIELD_TEXT.machineRoom.hint}>
        <NumberBox label={FORM_TEXT.maxLoad.label} value={draft.maxLoadPerCpu} min={FIELD_LIMITS.maxLoadPerCpu.min} max={FIELD_LIMITS.maxLoadPerCpu.max} step={FIELD_LIMITS.maxLoadPerCpu.step} placeholder={FORM_TEXT.maxLoad.placeholder} onChange={(maxLoadPerCpu) => onChange({ maxLoadPerCpu })} />
        <NumberBox label={FORM_TEXT.minMemory.label} value={draft.minFreeMemoryMb} min={FIELD_LIMITS.minFreeMemoryMb.min} max={FIELD_LIMITS.minFreeMemoryMb.max} step={FIELD_LIMITS.minFreeMemoryMb.step} placeholder={FORM_TEXT.minMemory.placeholder} onChange={(minFreeMemoryMb) => onChange({ minFreeMemoryMb })} />
      </Field>
      <Field label={FIELD_TEXT.maxRounds.label} hint={FIELD_TEXT.maxRounds.hint}>
        <NumberBox label="Max rounds" value={draft.maxRounds} min={FIELD_LIMITS.maxRounds.min} max={FIELD_LIMITS.maxRounds.max} onChange={(maxRounds) => onChange({ maxRounds })} />
      </Field>
      <Field label={FIELD_TEXT.dailyJobs.label} hint={FIELD_TEXT.dailyJobs.hint}>
        <NumberBox label="Daily jobs" value={draft.dailyJobs} min={FIELD_LIMITS.dailyJobs.min} max={FIELD_LIMITS.dailyJobs.max} onChange={(dailyJobs) => onChange({ dailyJobs })} />
      </Field>
      <Field label={FIELD_TEXT.quotaPausePercent.label} hint={FIELD_TEXT.quotaPausePercent.hint}>
        <NumberBox label="Quota pause percent" value={draft.quotaPausePercent} min={FIELD_LIMITS.quotaPausePercent.min} max={FIELD_LIMITS.quotaPausePercent.max} onChange={(quotaPausePercent) => onChange({ quotaPausePercent })} />
      </Field>
      <Field label={FIELD_TEXT.runWithoutQuota.label}>
        <label className="fx-check-field">
          <input type="checkbox" checked={draft.runWithoutQuota} onChange={(event) => onChange({ runWithoutQuota: event.target.checked })} />
          <span>{SWITCH_TEXT.runWithoutQuota}</span>
        </label>
      </Field>
      <RuleFields draft={draft} onChange={onChange} />
    </>
  );
}

/** How far the factory goes by itself: a row for each rule of the shared table, the switches after the numbers. */
function RuleFields({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  const set = (patch: Partial<Draft['rules']>): void => onChange({ rules: { ...draft.rules, ...patch } });
  return (
    <>
      {RULE_NUMBERS.map(({ key, label, hint, min, max, step }) => (
        <Field key={key} label={label} hint={hint}>
          <NumberBox label={label} value={draft.rules[key]} min={min} max={max} step={step} onChange={(text) => set({ [key]: text })} />
        </Field>
      ))}
      {RULE_SWITCHES.map(({ key, label, hint }) => (
        <Field key={key} label={label} hint={hint}>
          <label className="fx-check-field">
            <input type="checkbox" aria-label={label} checked={draft.rules[key]} onChange={(event) => set({ [key]: event.target.checked })} />
            <span>{RULE_ON}</span>
          </label>
        </Field>
      ))}
    </>
  );
}

export function ViewField({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  return (
    <Field label={FIELD_TEXT.gantt.label} hint={FIELD_TEXT.gantt.hint}>
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.gantt} onChange={(event) => onChange({ gantt: event.target.checked })} />
        <span>{SWITCH_TEXT.gantt}</span>
      </label>
    </Field>
  );
}

export function HoursField({ draft, onChange }: Readonly<FieldsProps>): ReactElement {
  return (
    <Field label={FIELD_TEXT.hours.label} hint={FIELD_TEXT.hours.hint}>
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.anyHours} onChange={(event) => onChange({ anyHours: event.target.checked })} />
        <span>{SWITCH_TEXT.anyHours}</span>
      </label>
      {draft.anyHours ? null : (
        <span className="fx-hours">
          <NumberBox label={FORM_TEXT.hours.from} value={draft.hoursFrom} min={FIELD_LIMITS.hour.min} max={FIELD_LIMITS.hour.max} onChange={(hoursFrom) => onChange({ hoursFrom })} />
          <span>{FORM_TEXT.hours.between}</span>
          <NumberBox label={FORM_TEXT.hours.to} value={draft.hoursTo} min={FIELD_LIMITS.hour.min} max={FIELD_LIMITS.hour.max} onChange={(hoursTo) => onChange({ hoursTo })} />
        </span>
      )}
    </Field>
  );
}

interface CostProps extends FieldsProps {
  settings: FactorySettings;
  providers: ProviderStatus | undefined;
}

export function CostFields({ draft, onChange, settings, providers }: Readonly<CostProps>): ReactElement {
  return (
    <>
      <Field label={FIELD_TEXT.models.label} hint={FIELD_TEXT.models.hint}>
        <StageRows draft={draft} onChange={onChange} settings={settings} providers={providers} />
      </Field>
      <Field label={FIELD_TEXT.budgets.label} hint={FIELD_TEXT.budgets.hint}>
        <label className="fx-model">
          <span>{FORM_TEXT.judge.name}</span>
          <NumberBox label={FORM_TEXT.judge.label} value={draft.judgeUsd} min={FIELD_LIMITS.judgeUsd.min} max={FIELD_LIMITS.judgeUsd.max} title={FORM_TEXT.judge.title} onChange={(judgeUsd) => onChange({ judgeUsd })} />
        </label>
        <label className="fx-model">
          <span>{FORM_TEXT.build.name}</span>
          <NumberBox label={FORM_TEXT.build.label} value={draft.buildUsd} min={FIELD_LIMITS.buildUsd.min} max={FIELD_LIMITS.buildUsd.max} title={FORM_TEXT.build.title} onChange={(buildUsd) => onChange({ buildUsd })} />
        </label>
      </Field>
    </>
  );
}
