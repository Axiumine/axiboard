// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of how far the factory goes by itself (FactorySettings.rules): one table of the numbers and one of the switches, each with
// its label, its hint, its limits and its default. The engine fits what is stored to them, and the desktop's settings and the phone's
// list them, so a rule is written once. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactoryRules, FactorySettings } from './factory-types';

/** The rules that are a number, and the ones that are on or off. */
type NumberRule = { [K in keyof FactoryRules]: FactoryRules[K] extends number ? K : never }[keyof FactoryRules];
type SwitchRule = { [K in keyof FactoryRules]: FactoryRules[K] extends boolean ? K : never }[keyof FactoryRules];

interface NumberRow {
  key: NumberRule;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  /** The value of a project that never set it. */
  base: number;
}

interface SwitchRow {
  key: SwitchRule;
  label: string;
  hint: string;
  base: boolean;
}

const RULE_NUMBERS: readonly NumberRow[] = [
  { key: 'checksWaitMinutes', label: 'Wait for checks', hint: 'How long a merge waits for the checks of its pull request on GitHub before it is left to you (minutes, 5-1440).', min: 5, max: 1440, step: 5, base: 120 },
];

const RULE_SWITCHES: readonly SwitchRow[] = [
  { key: 'checkBase', label: 'Check the base branch before a build', hint: 'Runs the check command once for each new commit of the base branch. While it fails, new jobs wait instead of spending their rounds on it.', base: true },
];

/** The rules of a project that never set one. */
function defaultRules(): FactoryRules {
  const entries = [...RULE_NUMBERS, ...RULE_SWITCHES].map(({ key, base }) => [key, base]);
  return Object.fromEntries(entries) as FactoryRules;
}

/** The rules of a project: the ones it set over the defaults. */
function rulesOf(settings: Pick<FactorySettings, 'rules'>): FactoryRules {
  return { ...defaultRules(), ...settings.rules };
}

/** Whatever was stored as complete rules: a number fitted to its limits, a switch that is no boolean at its default. */
function normalizeRules(raw: unknown): FactoryRules {
  const given = new Map<string, unknown>(typeof raw === 'object' && raw !== null ? Object.entries(raw) : []);
  const rules = defaultRules();
  for (const { key, min, max, step } of RULE_NUMBERS) {
    const value = given.get(key);
    if (typeof value === 'number' && Number.isFinite(value)) rules[key] = Math.min(max, Math.max(min, Number.isInteger(step) ? Math.round(value) : value));
  }
  for (const { key } of RULE_SWITCHES) {
    const value = given.get(key);
    if (typeof value === 'boolean') rules[key] = value;
  }
  return rules;
}

/** The rules as the form holds them: a number is the text of its box. */
type RulesDraft = Record<NumberRule, string> & Record<SwitchRule, boolean>;

function rulesDraftOf(settings: Pick<FactorySettings, 'rules'>): RulesDraft {
  const rules = rulesOf(settings);
  const numbers = RULE_NUMBERS.map(({ key }) => [key, String(rules[key])]);
  return Object.fromEntries([...numbers, ...RULE_SWITCHES.map(({ key }) => [key, rules[key]])]) as RulesDraft;
}

/** The text beside the box of a switch: its label is the field's. */
const RULE_ON = 'On';

export { RULE_NUMBERS, RULE_ON, RULE_SWITCHES, defaultRules, normalizeRules, rulesDraftOf, rulesOf };
export type { NumberRule, RulesDraft, SwitchRule };
