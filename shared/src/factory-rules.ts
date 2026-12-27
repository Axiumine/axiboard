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
  { key: 'jobBudgetUsd', label: 'Cap per job', hint: 'What one job may spend, in dollars, before it stops and asks you (0: no cap). Codex says no cost, so its runs are not counted.', min: 0, max: 1000, step: 1, base: 0 },
  { key: 'dayBudgetUsd', label: 'Cap per day', hint: 'What the jobs of a day may spend, in dollars, before no new stage starts until tomorrow (0: no cap). Codex says no cost, so its runs are not counted.', min: 0, max: 5000, step: 1, base: 0 },
  { key: 'maxOpenPrs', label: 'Open pull requests', hint: 'The autopilot takes no new work while this many pull requests wait for you (0: no limit).', min: 0, max: 50, step: 1, base: 0 },
  { key: 'stallMinutes', label: 'Silent stage', hint: 'A stage that says nothing for this long, with no command running, is stopped and started again (minutes, 0: never).', min: 0, max: 240, step: 5, base: 30 },
  {
    key: 'questionHours',
    label: 'Wait for an answer',
    hint: 'How long a question waits for you before the factory goes on with the answer it would give itself, when that choice can be undone (hours, 0: for ever, but at L3 it does not wait). The pull request says what was assumed.',
    min: 0,
    max: 168,
    step: 1,
    base: 0,
  },
];

const RULE_SWITCHES: readonly SwitchRow[] = [
  { key: 'checkBase', label: 'Check the base branch before a build', hint: 'Runs the check command once for each new commit of the base branch. While it fails, new jobs wait instead of spending their rounds on it.', base: true },
  {
    key: 'recover',
    label: 'Recover by itself',
    hint: 'Before a job stops for you: failed checks run once more, the last round gets a stronger model, a used-up provider is replaced by another you agreed to, and a second opinion picks a way on. A pause after 3 failed jobs ends by itself. Never for safety, escalations or a spec to read.',
    base: true,
  },
  {
    key: 'followPrs',
    label: 'Follow pull requests',
    hint: 'While a pull request waits for you, its failed checks and the changes asked for by reviewers who can write to the repository go back to the builder, three times at most. After a merge of its own, the factory watches the base branch and prepares a draft that undoes it if checks break.',
    base: true,
  },
  { key: 'findRedCi', label: 'Find failing checks', hint: 'With the autopilot on: when the checks of the base branch fail on GitHub, a todo to repair them is added and started. One at a time.', base: false },
  { key: 'findDependabot', label: 'Find Dependabot alerts', hint: 'With the autopilot on: a todo is added and started for each high or critical Dependabot alert that has a fixed version. One at a time.', base: false },
  { key: 'splitWork', label: 'Split large items', hint: 'What does not fit in one pull request goes to the todos as parts of its own, five at most, and the autopilot goes on with them. The parts of an issue wait for your mark.', base: false },
  { key: 'lessons', label: 'Propose lessons', hint: 'Once a week, reads what went wrong in the last jobs and adds up to three small changes to the todos (an instruction, a check). None starts before you mark it.', base: false },
  {
    key: 'sandboxBuilder',
    label: 'Sandbox the builder',
    hint: 'A builder on Claude Code can write only in its worktree, the git data of its branch, the temporary folder and the package caches. The network stays open. It does not read your own Claude Code settings (hooks, permissions). macOS and Linux (bubblewrap and socat); on Windows the build stops and says so.',
    base: false,
  },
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
  for (const { key, min, max } of RULE_NUMBERS) {
    const value = given.get(key);
    if (typeof value === 'number' && Number.isFinite(value)) rules[key] = Math.min(max, Math.max(min, Math.round(value)));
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
