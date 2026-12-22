// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import { draftOf } from '@axiboard/shared/factory-settings-draft';
import { RULE_NUMBERS, RULE_SWITCHES } from '@axiboard/shared/factory-rules';
import { budgetSection, hoursSection, limitSections, ruleSections, ruleSwitches, switchRows } from '../settings-fields-model';

const draft = (over = {}) => ({ ...draftOf(defaultFactorySettings(), [], []), ...over });

describe('limitSections', () => {
  it('lists the limits in the order of the desktop, each with its label', () => {
    const sections = limitSections(draft());
    expect(sections.map((section) => section.label)).toEqual(['Concurrency', 'Highest concurrency', 'Machine room', 'Max rounds', 'Daily jobs', 'Quota pause']);
  });

  it('says what the box holds, the range it takes and whether it takes a fraction', () => {
    const [concurrency, highest, machine] = limitSections(draft());
    expect(concurrency).toMatchObject({ hint: 'Jobs that run at once (1-8).', warning: null });
    expect(concurrency?.boxes).toEqual([{ key: 'concurrency', label: 'Concurrency', placeholder: '', title: '1 to 8, whole numbers', decimal: false, value: '3' }]);
    expect(highest?.hint).toBe('The most the Concurrency field accepts (1-32).');
    expect(machine?.boxes.map((box) => [box.key, box.label, box.placeholder, box.decimal])).toEqual([
      ['maxLoadPerCpu', 'Highest load per CPU', 'Load / CPU', true],
      ['minFreeMemoryMb', 'Lowest free memory in MB', 'Free MB', false],
    ]);
    expect(machine?.boxes[0]?.title).toBe('0.1 to 4');
  });

  it('follows the highest concurrency the user typed, and the default while it is not a number', () => {
    expect(limitSections(draft({ maxConcurrency: '6' }))[0]?.hint).toBe('Jobs that run at once (1-6).');
    expect(limitSections(draft({ maxConcurrency: '' }))[0]?.hint).toBe('Jobs that run at once (1-8).');
  });

  it('warns above three jobs at once', () => {
    expect(limitSections(draft({ concurrency: '3' }))[0]?.warning).toBeNull();
    expect(limitSections(draft({ concurrency: '4' }))[0]?.warning).toBe('More jobs at once use more of your quota and of this computer');
  });
});

describe('the rules of how far the factory goes by itself', () => {
  it('are the rows of the shared table, with what the draft holds of each', () => {
    expect(ruleSections(draft()).map(({ key, label }) => [key, label])).toEqual(RULE_NUMBERS.map(({ key, label }) => [key, label]));
    expect(ruleSections(draft())[0]?.box).toMatchObject({ key: 'checksWaitMinutes', value: '120', title: '5 to 1440, whole numbers', decimal: false });
    expect(ruleSwitches(draft()).map(({ key, value }) => [key, value])).toEqual(RULE_SWITCHES.map(({ key, base }) => [key, base]));
  });
});

describe('switchRows', () => {
  it('lists the quota switch and the view switch with the words of the desktop', () => {
    expect(switchRows(draft({ runWithoutQuota: true, gantt: false }))).toEqual([
      { key: 'runWithoutQuota', title: 'Quota unreadable', hint: undefined, label: 'Run when the quota cannot be read', value: true },
      { key: 'gantt', title: 'Gantt view', hint: 'A timeline of the stages of each job, beside the board.', label: 'Offer the Gantt view', value: false },
    ]);
  });
});

describe('hoursSection', () => {
  it('shows the two hours only when the factory is not set to any time', () => {
    const any = hoursSection(draft());
    expect(any).toMatchObject({ label: 'Hours', switchLabel: 'Any time', any: true, boxes: [] });
    const set = hoursSection(draft({ anyHours: false, hoursFrom: '9', hoursTo: '18' }));
    expect(set.any).toBe(false);
    expect(set.boxes.map((box) => [box.key, box.label, box.value, box.title])).toEqual([
      ['hoursFrom', 'From hour', '9', '0 to 23, whole numbers'],
      ['hoursTo', 'To hour', '18', '0 to 23, whole numbers'],
    ]);
    expect(set.between).toBe('to');
  });
});

describe('budgetSection', () => {
  it('has a box for each of the two budgets, with its range in dollars', () => {
    const section = budgetSection(draft());
    expect(section.label).toBe('Budgets');
    expect(section.hint).toMatch(/Codex has no dollar cap per run/);
    expect(section.boxes.map((box) => [box.key, box.label, box.value, box.title, box.decimal])).toEqual([
      ['judgeUsd', 'Judge budget', '2', 'More than 0, up to 20 dollars', true],
      ['buildUsd', 'Build budget', '10', 'More than 0, up to 100 dollars', true],
    ]);
    expect(section.names).toEqual(['Judge', 'Build']);
  });
});
