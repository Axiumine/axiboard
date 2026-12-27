// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { CONCURRENCY_WARNING_TEXT, FIELD_LIMITS, FIELD_TEXT, FORM_TEXT, SWITCH_TEXT, concurrencyHint, limitsText } from '@axiboard/shared/factory-field-text';
import { RULE_NUMBERS, RULE_SWITCHES, type NumberRule, type SwitchRule } from '@axiboard/shared/factory-rules';
import { DEFAULT_MAX_CONCURRENCY } from '@axiboard/shared/factory-settings';
import { CONCURRENCY_WARNING, type Draft } from '@axiboard/shared/factory-settings-draft';

// The numbers and switches of the Settings view of the Factory tab (the desktop's SettingsFields): the labels, hints and limits are
// @axiboard/shared/factory-field-text, one copy. A box holds text; the engine fits the number to its limits when it is saved.

/** The fields of the form that are typed as a number. */
export type NumberKey = 'concurrency' | 'maxConcurrency' | 'maxLoadPerCpu' | 'minFreeMemoryMb' | 'maxRounds' | 'dailyJobs' | 'quotaPausePercent' | 'hoursFrom' | 'hoursTo' | 'judgeUsd' | 'buildUsd';

export type NumberBoxView<K extends string = NumberKey> = {
  key: K;
  /** What the box is called, for a screen reader and above it when it is one of several. */
  label: string;
  placeholder: string;
  /** The range it takes. */
  title: string;
  /** The box takes a fraction. */
  decimal: boolean;
  value: string;
};

type Limit = { min: number; max: number; step: number };

function box(draft: Draft, key: NumberKey, label: string, limit: Limit, more: { placeholder?: string; title?: string } = {}): NumberBoxView {
  return {
    key,
    label,
    placeholder: more.placeholder ?? '',
    title: more.title ?? limitsText(limit.min, limit.max, limit.step),
    decimal: !Number.isInteger(limit.step) || more.title !== undefined,
    value: draft[key],
  };
}

export type LimitSection = { key: string; label: string; hint: string | undefined; warning: string | null; boxes: NumberBoxView[] };

/** The limits of the factory, in the order the desktop lists them: how many jobs at once, the machine room, rounds, jobs a day and the quota. */
export function limitSections(draft: Draft): LimitSection[] {
  const ceiling = Number(draft.maxConcurrency) || DEFAULT_MAX_CONCURRENCY;
  const { concurrency, maxConcurrency, maxLoadPerCpu, minFreeMemoryMb, maxRounds, dailyJobs, quotaPausePercent } = FIELD_LIMITS;
  const section = (key: string, label: string, hint: string | undefined, boxes: NumberBoxView[], warning: string | null = null): LimitSection => ({ key, label, hint, warning, boxes });
  const tooMany = Number(draft.concurrency) > CONCURRENCY_WARNING ? CONCURRENCY_WARNING_TEXT : null;
  return [
    section('concurrency', FIELD_TEXT.concurrency.label, concurrencyHint(ceiling), [box(draft, 'concurrency', FIELD_TEXT.concurrency.label, { ...concurrency, max: ceiling })], tooMany),
    section('maxConcurrency', FIELD_TEXT.maxConcurrency.label, FIELD_TEXT.maxConcurrency.hint, [box(draft, 'maxConcurrency', FIELD_TEXT.maxConcurrency.label, maxConcurrency)]),
    section('machineRoom', FIELD_TEXT.machineRoom.label, FIELD_TEXT.machineRoom.hint, [
      box(draft, 'maxLoadPerCpu', FORM_TEXT.maxLoad.label, maxLoadPerCpu, { placeholder: FORM_TEXT.maxLoad.placeholder }),
      box(draft, 'minFreeMemoryMb', FORM_TEXT.minMemory.label, minFreeMemoryMb, { placeholder: FORM_TEXT.minMemory.placeholder }),
    ]),
    section('maxRounds', FIELD_TEXT.maxRounds.label, FIELD_TEXT.maxRounds.hint, [box(draft, 'maxRounds', FIELD_TEXT.maxRounds.label, maxRounds)]),
    section('dailyJobs', FIELD_TEXT.dailyJobs.label, FIELD_TEXT.dailyJobs.hint, [box(draft, 'dailyJobs', FIELD_TEXT.dailyJobs.label, dailyJobs)]),
    section('quotaPausePercent', FIELD_TEXT.quotaPausePercent.label, FIELD_TEXT.quotaPausePercent.hint, [box(draft, 'quotaPausePercent', FIELD_TEXT.quotaPausePercent.label, quotaPausePercent)]),
  ];
}

export type RuleSection = { key: NumberRule; label: string; hint: string; box: NumberBoxView<NumberRule> };

/** The rules of how far the factory goes by itself that are a number, in the order of the shared table. */
export function ruleSections(draft: Draft): RuleSection[] {
  return RULE_NUMBERS.map(({ key, label, hint, min, max, step }) => ({
    key,
    label,
    hint,
    box: { key, label, placeholder: '', title: limitsText(min, max, step), decimal: !Number.isInteger(step), value: draft.rules[key] },
  }));
}

export type RuleSwitchView = { key: SwitchRule; label: string; hint: string; value: boolean };

/** The rules that are on or off. */
export function ruleSwitches(draft: Draft): RuleSwitchView[] {
  return RULE_SWITCHES.map(({ key, label, hint }) => ({ key, label, hint, value: draft.rules[key] }));
}

export type SwitchKey = 'runWithoutQuota' | 'gantt';

export type SwitchRowView = { key: SwitchKey; /** The field's label. */ title: string; hint: string | undefined; /** The text beside the switch. */ label: string; value: boolean };

/** The switches of the form: run when the quota cannot be read, and offer the Gantt view. */
export function switchRows(draft: Draft): SwitchRowView[] {
  return [
    { key: 'runWithoutQuota', title: FIELD_TEXT.runWithoutQuota.label, hint: undefined, label: SWITCH_TEXT.runWithoutQuota, value: draft.runWithoutQuota },
    { key: 'gantt', title: FIELD_TEXT.gantt.label, hint: FIELD_TEXT.gantt.hint, label: SWITCH_TEXT.gantt, value: draft.gantt },
  ];
}

export type HoursSectionView = { label: string; hint: string; switchLabel: string; any: boolean; boxes: NumberBoxView[]; between: string };

/** The hours the autopilot may start work: any time, or from one hour to another. */
export function hoursSection(draft: Draft): HoursSectionView {
  return {
    label: FIELD_TEXT.hours.label,
    hint: FIELD_TEXT.hours.hint,
    switchLabel: SWITCH_TEXT.anyHours,
    any: draft.anyHours,
    boxes: draft.anyHours ? [] : [box(draft, 'hoursFrom', FORM_TEXT.hours.from, FIELD_LIMITS.hour), box(draft, 'hoursTo', FORM_TEXT.hours.to, FIELD_LIMITS.hour)],
    between: FORM_TEXT.hours.between,
  };
}

export type BudgetSectionView = { label: string; hint: string; names: [string, string]; boxes: NumberBoxView[] };

/** The most a run of a judge and of a build may cost, in dollars. */
export function budgetSection(draft: Draft): BudgetSectionView {
  const { judgeUsd, buildUsd } = FIELD_LIMITS;
  return {
    label: FIELD_TEXT.budgets.label,
    hint: FIELD_TEXT.budgets.hint,
    names: [FORM_TEXT.judge.name, FORM_TEXT.build.name],
    boxes: [box(draft, 'judgeUsd', FORM_TEXT.judge.label, judgeUsd, { title: FORM_TEXT.judge.title }), box(draft, 'buildUsd', FORM_TEXT.build.label, buildUsd, { title: FORM_TEXT.build.title })],
  };
}
