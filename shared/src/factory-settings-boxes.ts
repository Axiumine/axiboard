// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { CONCURRENCY_WARNING_TEXT, FIELD_LIMITS, FIELD_TEXT, FORM_TEXT, SWITCH_TEXT, concurrencyHint, limitsText } from './factory-field-text';
import { RULE_NUMBERS, RULE_SWITCHES, type NumberRule, type SwitchRule } from './factory-rules';
import { DEFAULT_MAX_CONCURRENCY } from './factory-settings';
import { CONCURRENCY_WARNING, type Draft } from './factory-settings-draft';

// The numbers and switches of the Settings view of the Factory tab (the desktop's SettingsFields): the labels, hints and limits are
// @axiboard/shared/factory-field-text, one copy. A box holds text; the engine fits the number to its limits when it is saved.

/** The fields of the form that are typed as a number. */
type NumberKey = 'concurrency' | 'maxConcurrency' | 'maxLoadPerCpu' | 'minFreeMemoryMb' | 'maxRounds' | 'dailyJobs' | 'quotaPausePercent' | 'hoursFrom' | 'hoursTo' | 'judgeUsd' | 'buildUsd';

type NumberBoxView<K extends string = NumberKey> = {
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

function box(draft: Draft, key: NumberKey, { label, limit, placeholder, title }: { label: string; limit: Limit; placeholder?: string; title?: string }): NumberBoxView {
  return {
    key,
    label,
    placeholder: placeholder ?? '',
    title: title ?? limitsText(limit.min, limit.max, limit.step),
    decimal: !Number.isInteger(limit.step) || title !== undefined,
    value: draft[key],
  };
}

type LimitSection = { key: string; label: string; hint: string | undefined; warning: string | null; boxes: NumberBoxView[] };

/** The limits of the factory, in the order the desktop lists them: how many jobs at once, the machine room, rounds, jobs a day and the quota. */
function limitSections(draft: Draft): LimitSection[] {
  const ceiling = Number(draft.maxConcurrency) || DEFAULT_MAX_CONCURRENCY;
  const { concurrency, maxConcurrency, maxLoadPerCpu, minFreeMemoryMb, maxRounds, dailyJobs, quotaPausePercent } = FIELD_LIMITS;
  const section = (key: string, { label, hint }: { label: string; hint?: string }, boxes: NumberBoxView[]): LimitSection => ({ key, label, hint, warning: null, boxes });
  const single = (key: 'maxConcurrency' | 'maxRounds' | 'dailyJobs' | 'quotaPausePercent', limit: Limit): LimitSection => section(key, FIELD_TEXT[key], [box(draft, key, { label: FIELD_TEXT[key].label, limit })]);
  const tooMany = Number(draft.concurrency) > CONCURRENCY_WARNING ? CONCURRENCY_WARNING_TEXT : null;
  const atOnce = { label: FIELD_TEXT.concurrency.label, hint: concurrencyHint(ceiling) };
  return [
    { ...section('concurrency', atOnce, [box(draft, 'concurrency', { label: atOnce.label, limit: { ...concurrency, max: ceiling } })]), warning: tooMany },
    single('maxConcurrency', maxConcurrency),
    section('machineRoom', FIELD_TEXT.machineRoom, [
      box(draft, 'maxLoadPerCpu', { label: FORM_TEXT.maxLoad.label, limit: maxLoadPerCpu, placeholder: FORM_TEXT.maxLoad.placeholder }),
      box(draft, 'minFreeMemoryMb', { label: FORM_TEXT.minMemory.label, limit: minFreeMemoryMb, placeholder: FORM_TEXT.minMemory.placeholder }),
    ]),
    single('maxRounds', maxRounds),
    single('dailyJobs', dailyJobs),
    single('quotaPausePercent', quotaPausePercent),
  ];
}

type RuleSection = { key: NumberRule; label: string; hint: string; box: NumberBoxView<NumberRule> };

/** The rules of how far the factory goes by itself that are a number, in the order of the shared table. */
function ruleSections(draft: Draft): RuleSection[] {
  return RULE_NUMBERS.map(({ key, label, hint, min, max, step }) => ({
    key,
    label,
    hint,
    box: { key, label, placeholder: '', title: limitsText(min, max, step), decimal: !Number.isInteger(step), value: draft.rules[key] },
  }));
}

type RuleSwitchView = { key: SwitchRule; label: string; hint: string; value: boolean };

/** The rules that are on or off. */
function ruleSwitches(draft: Draft): RuleSwitchView[] {
  return RULE_SWITCHES.map(({ key, label, hint }) => ({ key, label, hint, value: draft.rules[key] }));
}

type SwitchKey = 'runWithoutQuota' | 'gantt';

type SwitchRowView = { key: SwitchKey; /** The field's label. */ title: string; hint: string | undefined; /** The text beside the switch. */ label: string; value: boolean };

/** The switches of the form: run when the quota cannot be read, and offer the Gantt view. */
function switchRows(draft: Draft): SwitchRowView[] {
  return [
    { key: 'runWithoutQuota', title: FIELD_TEXT.runWithoutQuota.label, hint: undefined, label: SWITCH_TEXT.runWithoutQuota, value: draft.runWithoutQuota },
    { key: 'gantt', title: FIELD_TEXT.gantt.label, hint: FIELD_TEXT.gantt.hint, label: SWITCH_TEXT.gantt, value: draft.gantt },
  ];
}

type HoursSectionView = { label: string; hint: string; switchLabel: string; any: boolean; boxes: NumberBoxView[]; between: string };

/** The hours the autopilot may start work: any time, or from one hour to another. */
function hoursSection(draft: Draft): HoursSectionView {
  return {
    label: FIELD_TEXT.hours.label,
    hint: FIELD_TEXT.hours.hint,
    switchLabel: SWITCH_TEXT.anyHours,
    any: draft.anyHours,
    boxes: draft.anyHours ? [] : [box(draft, 'hoursFrom', { label: FORM_TEXT.hours.from, limit: FIELD_LIMITS.hour }), box(draft, 'hoursTo', { label: FORM_TEXT.hours.to, limit: FIELD_LIMITS.hour })],
    between: FORM_TEXT.hours.between,
  };
}

type BudgetSectionView = { label: string; hint: string; names: [string, string]; boxes: NumberBoxView[] };

/** The most a run of a judge and of a build may cost, in dollars. */
function budgetSection(draft: Draft): BudgetSectionView {
  const { judgeUsd, buildUsd } = FIELD_LIMITS;
  return {
    label: FIELD_TEXT.budgets.label,
    hint: FIELD_TEXT.budgets.hint,
    names: [FORM_TEXT.judge.name, FORM_TEXT.build.name],
    boxes: [box(draft, 'judgeUsd', { label: FORM_TEXT.judge.label, limit: judgeUsd, title: FORM_TEXT.judge.title }), box(draft, 'buildUsd', { label: FORM_TEXT.build.label, limit: buildUsd, title: FORM_TEXT.build.title })],
  };
}

export type { NumberKey, NumberBoxView, LimitSection, RuleSection, RuleSwitchView, SwitchKey, SwitchRowView, HoursSectionView, BudgetSectionView };
export { limitSections, ruleSections, ruleSwitches, switchRows, hoursSection, budgetSection };
