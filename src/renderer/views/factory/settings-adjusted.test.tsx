// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { defaultFactorySettings, normalizeFactorySettings } from '../../../common/factory/settings';
import type { FactorySettings } from '../../../common/factory/types';
import { adjustedFields, adjustedNote } from '../../../../shared/src/factory-settings-adjusted';

/** What the engine answers to a patch: the stored settings with the patch applied and clamped. */
const answer = (patch: Partial<FactorySettings>): FactorySettings => normalizeFactorySettings({ ...defaultFactorySettings(), ...patch });

describe('adjustedFields', () => {
  test('is empty when the engine kept every number as it was sent', () => {
    const patch: Partial<FactorySettings> = { concurrency: 2, maxRounds: 3, dailyJobs: 10, quotaPausePercent: 80, hours: { from: 9, to: 18 }, budgets: { judgeUsd: 3, buildUsd: 10 } };
    expect(adjustedFields(patch, answer(patch))).toEqual([]);
    expect(adjustedFields({}, answer({}))).toEqual([]);
  });

  test('names each number that came back different, with what was sent and what it became', () => {
    const patch: Partial<FactorySettings> = { concurrency: 99, maxRounds: 9, dailyJobs: 0, quotaPausePercent: 5 };
    expect(adjustedFields(patch, answer(patch))).toEqual(['Concurrency 99 to 8', 'Max rounds 9 to 5', 'Daily jobs 0 to 1', 'Quota pause 5 to 10']);
  });

  test('covers the highest concurrency and the machine room, a decimal kept where decimals are allowed', () => {
    const patch: Partial<FactorySettings> = { maxConcurrency: 40, concurrency: 20, resources: { maxLoadPerCpu: 9.5, minFreeMemoryMb: -5 } };
    expect(adjustedFields(patch, answer(patch))).toEqual(['Highest concurrency 40 to 32', 'Highest load per CPU 9.5 to 4', 'Lowest free memory -5 to 0']);
    const kept: Partial<FactorySettings> = { resources: { maxLoadPerCpu: 0.35, minFreeMemoryMb: 2048 } };
    expect(adjustedFields(kept, answer(kept))).toEqual([]);
  });

  test('a decimal given where a whole number is wanted is rounded, and says so', () => {
    const patch: Partial<FactorySettings> = { concurrency: 2.4, dailyJobs: 7.6 };
    expect(adjustedFields(patch, answer(patch))).toEqual(['Concurrency 2.4 to 2', 'Daily jobs 7.6 to 8']);
  });

  test('a budget that is not positive is ignored and the one it was keeps its value', () => {
    const patch: Partial<FactorySettings> = { budgets: { judgeUsd: -1, buildUsd: 500 } };
    const stored = defaultFactorySettings().budgets;
    expect(adjustedFields(patch, answer(patch))).toEqual([`Judge budget -1 to ${stored.judgeUsd}`, 'Build budget 500 to 100']);
  });

  test('hours that are not whole hours of the day come back as any time', () => {
    for (const [from, to, text] of [
      [9, 24, 'Hours 9-24 to any time'],
      [-1, 18, 'Hours -1-18 to any time'],
      [9.5, 18, 'Hours 9.5-18 to any time'],
    ] as const) {
      const patch: Partial<FactorySettings> = { hours: { from, to } };
      expect(adjustedFields(patch, answer(patch))).toEqual([text]);
    }
  });

  test('hours turned to any time by the user are not a change of the engine', () => {
    expect(adjustedFields({ hours: null }, answer({ hours: null }))).toEqual([]);
  });

  test('a field that was not sent is not compared, and neither is one the answer does not hold', () => {
    expect(adjustedFields({ maxRounds: 9 }, answer({ maxRounds: 9 }))).toEqual(['Max rounds 9 to 5']);
    const without = answer({});
    delete without.resources;
    expect(adjustedFields({ resources: { maxLoadPerCpu: 1, minFreeMemoryMb: 100 } }, without)).toEqual([]);
  });
});

describe('adjustedFields, with the settings from before the save', () => {
  test('a number the user did not send that the engine moved to fit another is named: a lower highest concurrency lowers the concurrency', () => {
    const before = answer({ maxConcurrency: 8, concurrency: 5 });
    const patch: Partial<FactorySettings> = { maxConcurrency: 2 };
    const after = normalizeFactorySettings({ ...before, ...patch });
    expect(after.concurrency).toBe(2);
    expect(adjustedFields(patch, after)).toEqual([]);
    expect(adjustedFields(patch, after, before)).toEqual(['Concurrency 5 to 2']);
  });

  test('a number the save left as it was is not named, and one that was sent is named once, from what was sent', () => {
    const before = answer({ maxConcurrency: 8, concurrency: 5 });
    const patch: Partial<FactorySettings> = { maxConcurrency: 40, maxRounds: 9 };
    const after = normalizeFactorySettings({ ...before, ...patch });
    expect(adjustedFields(patch, after, before)).toEqual(['Highest concurrency 40 to 32', 'Max rounds 9 to 5']);
    const none: Partial<FactorySettings> = { maxRounds: 3 };
    expect(adjustedFields(none, normalizeFactorySettings({ ...before, ...none }), before)).toEqual([]);
  });

  test('a number the settings from before do not hold is not compared', () => {
    const before = answer({});
    delete before.resources;
    expect(adjustedFields({ maxRounds: 3 }, answer({ maxRounds: 3 }), before)).toEqual([]);
  });
});

describe('adjustedNote', () => {
  test('says it in the tone of the note on blank fields', () => {
    expect(adjustedNote(['Concurrency 99 to 8', 'Max rounds 9 to 5'])).toBe('Changed to fit the limits: Concurrency 99 to 8, Max rounds 9 to 5.');
    expect(adjustedNote(['Daily jobs 0 to 1'])).toBe('Changed to fit the limits: Daily jobs 0 to 1.');
  });
});
