// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a save changed of the numbers the user sent: the engine fits every number to its limits, and the form says which and to what.
// It is worked out by comparing what was sent with what came back, so the limits live in one place only (the engine's).
import type { FactorySettings } from './factory-types';
import { RULE_NUMBERS } from './factory-rules';
import { FIELD_NAMES } from './factory-settings-draft';

type Patch = Partial<FactorySettings>;

/** A number of the settings: what a patch holds of it and what the stored settings hold. */
interface NumberField {
  name: string;
  sent: (patch: Patch) => number | undefined;
  stored: (settings: FactorySettings) => number | undefined;
}

const NUMBER_FIELDS: readonly NumberField[] = [
  { name: FIELD_NAMES.concurrency, sent: (patch) => patch.concurrency, stored: (settings) => settings.concurrency },
  { name: FIELD_NAMES.maxConcurrency, sent: (patch) => patch.maxConcurrency, stored: (settings) => settings.maxConcurrency },
  { name: FIELD_NAMES.maxLoadPerCpu, sent: (patch) => patch.resources?.maxLoadPerCpu, stored: (settings) => settings.resources?.maxLoadPerCpu },
  { name: FIELD_NAMES.minFreeMemoryMb, sent: (patch) => patch.resources?.minFreeMemoryMb, stored: (settings) => settings.resources?.minFreeMemoryMb },
  { name: FIELD_NAMES.maxRounds, sent: (patch) => patch.maxRounds, stored: (settings) => settings.maxRounds },
  { name: FIELD_NAMES.dailyJobs, sent: (patch) => patch.dailyJobs, stored: (settings) => settings.dailyJobs },
  { name: FIELD_NAMES.quotaPausePercent, sent: (patch) => patch.quotaPausePercent, stored: (settings) => settings.quotaPausePercent },
  { name: FIELD_NAMES.judgeUsd, sent: (patch) => patch.budgets?.judgeUsd, stored: (settings) => settings.budgets.judgeUsd },
  { name: FIELD_NAMES.buildUsd, sent: (patch) => patch.budgets?.buildUsd, stored: (settings) => settings.budgets.buildUsd },
  ...RULE_NUMBERS.map(({ key, label }): NumberField => ({ name: label, sent: (patch) => patch.rules?.[key], stored: (settings) => settings.rules?.[key] })),
];

/** The hours, which the engine turns into "any time" when they are not whole hours of the day. */
function hoursChange(sent: Patch['hours'], stored: FactorySettings['hours']): string[] {
  if (sent === undefined || sent === null || stored !== null) return [];
  return [`Hours ${sent.from}-${sent.to} to any time`];
}

/**
 * The numbers of `sent` (the patch of a save) that `stored` (the settings the engine answered with) holds differently, as "Name sent to stored".
 * With `before` (the settings from before the save), also a number that was not sent and that the engine moved to fit one that was
 * ("Concurrency 5 to 2" after a lower highest concurrency).
 */
function adjustedFields(sent: Patch, stored: FactorySettings, before?: FactorySettings): string[] {
  const numbers = NUMBER_FIELDS.flatMap(({ name, sent: sentOf, stored: storedOf }) => {
    const now = storedOf(stored);
    const was = sentOf(sent) ?? (before === undefined ? undefined : storedOf(before));
    return was === undefined || now === undefined || was === now ? [] : [`${name} ${was} to ${now}`];
  });
  return [...numbers, ...hoursChange(sent.hours, stored.hours)];
}

/** The line that says what a save fitted to the limits, in the tone of the one about blank fields. */
function adjustedNote(changes: readonly string[]): string {
  return `Changed to fit the limits: ${changes.join(', ')}.`;
}

export { adjustedFields, adjustedNote };
